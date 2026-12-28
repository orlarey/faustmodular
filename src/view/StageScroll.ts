/*				STAGESCROLL.TS
    How the stage is moved, besides the wheel (Scene): the page itself never scrolls (css/Theme.css).

    - Two scrollbars, along the bottom and the right edges, always there: what they cover is the modules, with half a
      window of room around them, and the part shown.
    - The arrows of the keyboard, in the four directions; with Shift, by most of a window. In a control that has the
      focus (a slider), they are its own.
    - The hand: Space held, or the middle button, and a drag, from anywhere, the modules included.
*/

export const ARROW_STEP = 60;           // px of an arrow
const PAGE = 0.8;                       // of the window, with Shift
const ROOM = 0.5;                       // of the window, around the modules
const THUMB_MIN = 30;                   // px
const TOP = 42;                         // the toolbar

export interface Span {
    from: number;
    to: number;
}

// What a scrollbar covers, in screen pixels: the modules and the room around them, and the part shown.
export function covered(content: Span | null, shown: Span): Span {
    if (!content) return { from: shown.from - (shown.to - shown.from) * ROOM, to: shown.to + (shown.to - shown.from) * ROOM };
    const room = (shown.to - shown.from) * ROOM;
    return { from: Math.min(content.from - room, shown.from), to: Math.max(content.to + room, shown.to) };
}

// The thumb of a scrollbar of `length` pixels: its place and its size.
export function thumb(range: Span, shown: Span, length: number): { at: number; size: number } {
    const total = Math.max(1, range.to - range.from), part = shown.to - shown.from;
    const size = Math.min(length, Math.max(THUMB_MIN, (part / total) * length));
    const free = total - part;
    return { at: free > 0 ? ((shown.from - range.from) / free) * (length - size) : 0, size };
}

export interface StageScrollHost {
    view(): { zoom: number; x: number; y: number };
    pan(dx: number, dy: number): void;                      // the stage moved by screen pixels
    boxes(): Array<{ x: number; y: number; width: number; height: number }>;    // the modules, on the stage
}

const KEYS: Record<string, [number, number]> = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
// what uses the keys when it has the focus
const OWN_KEYS = "input, select, textarea, button, [contenteditable=true], .orbit-ui-root, .context-menu, .quick-add, #menuContainer, #dialogue";

interface Measure {
    range: Span;
    shown: Span;
    length: number;             // of the bar
}

class Bar {
    readonly element = document.createElement("div");
    private readonly fThumb = document.createElement("div");
    // the range stays the same during a drag: the thumb follows the pointer, up to the ends
    private fDrag: { pointer: number; start: number; from: number; range: Span } | null = null;

    constructor(private readonly horizontal: boolean, private readonly host: StageScrollHost) {
        this.element.className = "stage-scrollbar " + (horizontal ? "horizontal" : "vertical");
        this.element.append(this.fThumb);
        this.element.addEventListener("dblclick", (e) => e.stopPropagation());
        this.element.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            if (e.button != 0) return;
            e.preventDefault();
            const { range, shown, length } = this.measure();
            const { at, size } = thumb(range, shown, length);
            const place = this.along(e) - this.along(this.element.getBoundingClientRect());
            this.element.setPointerCapture(e.pointerId);
            this.element.classList.add("dragged");
            // out of the thumb: its middle comes under the pointer
            const start = place < at || place > at + size ? this.along(e) - (place - at - size / 2) : this.along(e);
            this.fDrag = { pointer: e.pointerId, start, from: shown.from, range };
            this.drag(e);
        });
        this.element.addEventListener("pointermove", (e) => {
            if (this.fDrag?.pointer == e.pointerId) this.drag(e);
        });
        const end = () => {
            this.fDrag = null;
            this.element.classList.remove("dragged");
            this.update();
        };
        this.element.addEventListener("pointerup", end);
        this.element.addEventListener("pointercancel", end);
    }

    update(): void {
        const { range, shown, length } = this.measure();
        const { at, size } = thumb(range, shown, length);
        this.fThumb.style[this.horizontal ? "left" : "top"] = at + "px";
        this.fThumb.style[this.horizontal ? "width" : "height"] = size + "px";
    }

    private drag(e: PointerEvent): void {
        const { start, from } = this.fDrag!;
        const { range, shown, length } = this.measure();
        const part = shown.to - shown.from, free = range.to - range.from - part;
        const rate = free / Math.max(1, length - thumb(range, shown, length).size);
        const wanted = Math.max(range.from, Math.min(range.to - part, from + (this.along(e) - start) * rate));
        const distance = shown.from - wanted;
        if (this.horizontal) this.host.pan(distance, 0); else this.host.pan(0, distance);
    }

    private along(p: { x: number; y: number }): number {
        return this.horizontal ? p.x : p.y;
    }

    private measure(): Measure {
        const { zoom, x, y } = this.host.view();
        const boxes = this.host.boxes();
        const shown = this.horizontal ? { from: -x, to: window.innerWidth - x } : { from: TOP - y, to: window.innerHeight - y };
        const content = boxes.length == 0 ? null : {
            from: Math.min(...boxes.map((b) => this.along(b))) * zoom,
            to: Math.max(...boxes.map((b) => this.horizontal ? b.x + b.width : b.y + b.height)) * zoom,
        };
        const length = this.horizontal ? this.element.clientWidth : this.element.clientHeight;
        return { range: this.fDrag?.range ?? covered(content, shown), shown, length };
    }
}

export class StageScroll {
    private readonly fBars: Bar[];
    private fFrame = 0;
    private fSpace = false;
    private fHand: { pointer: number; x: number; y: number } | null = null;

    constructor(private readonly stage: HTMLElement, private readonly host: StageScrollHost) {
        this.fBars = [new Bar(true, host), new Bar(false, host)];
        stage.append(...this.fBars.map((b) => b.element));
        window.addEventListener("resize", () => this.update());
        document.addEventListener("keydown", (e) => this.onKey(e));
        document.addEventListener("keyup", (e) => { if (e.key == " ") this.setSpace(false); });
        window.addEventListener("blur", () => this.setSpace(false));
        this.attachHand();
        this.update();
    }

    // Once per frame, after the changes of the view or of the modules.
    update(): void {
        if (this.fFrame) return;
        this.fFrame = requestAnimationFrame(() => {
            this.fFrame = 0;
            this.fBars.forEach((b) => b.update());
        });
    }

    private onKey(e: KeyboardEvent): void {
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const target = e.target as Element | null;
        // a slider does nothing of Space
        if (e.key == " " && !target?.closest?.(OWN_KEYS.replace("input", "input:not([type=range])"))) {
            e.preventDefault();
            this.setSpace(true);
            return;
        }
        const way = KEYS[e.key];
        if (!way || target?.closest?.(OWN_KEYS)) return;
        e.preventDefault();
        const step = e.shiftKey ? { x: window.innerWidth * PAGE, y: (window.innerHeight - TOP) * PAGE } : { x: ARROW_STEP, y: ARROW_STEP };
        this.host.pan(way[0] * step.x, way[1] * step.y);
    }

    private setSpace(held: boolean): void {
        this.fSpace = held;
        this.stage.classList.toggle("hand", held);
    }

    private attachHand(): void {
        const { stage } = this;
        // before the modules and the empty stage see it
        stage.addEventListener("pointerdown", (e) => {
            if (e.pointerType == "touch" || !(e.button == 1 || (e.button == 0 && this.fSpace))) return;
            if ((e.target as Element).closest("#menuContainer, #dialogue, .stage-scrollbar")) return;
            e.preventDefault();
            e.stopPropagation();
            stage.setPointerCapture(e.pointerId);
            stage.classList.add("grabbing");
            this.fHand = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
        }, true);
        // the mouse events too: no focus, no click, no scrolling of the browser by its middle button
        stage.addEventListener("mousedown", (e) => {
            if (!this.fHand) return;
            e.preventDefault();
            e.stopPropagation();
        }, true);
        stage.addEventListener("pointermove", (e) => {
            if (this.fHand?.pointer != e.pointerId) return;
            e.stopPropagation();
            this.host.pan(e.clientX - this.fHand.x, e.clientY - this.fHand.y);
            this.fHand.x = e.clientX;
            this.fHand.y = e.clientY;
        }, true);
        const end = (e: PointerEvent) => {
            if (this.fHand?.pointer != e.pointerId) return;
            this.fHand = null;
            stage.classList.remove("grabbing");
        };
        stage.addEventListener("pointerup", end, true);
        stage.addEventListener("pointercancel", end, true);
    }
}
