/*				MAGNIFIER.TS
    The magnifier of the modules: when the stage is zoomed out (under 75 %), a module is shown at its real size (100 %
    on the screen), above the others, without moving them, once the pointer has rested on one of its controls. It is
    the module itself, scaled: its widgets, its value fields, its Orbit work; its cables and ports follow it. The
    point under the pointer stays in place; the module is moved back into the window if it would leave it, and made
    smaller if it would not fit.

    To rest is not to move by more than 4 pixels for 600 ms. A control is what is set or read: a slider, a knob, a
    button, a menu, a value, a meter, the screen of a Scope, an Orbit. The rest of the module (its panel, its title, its jacks)
    never magnifies it, nor does a pointer that passes: the modules are moved and connected at their size on the
    stage. The same holds while a cable is drawn: held still on a control, it magnifies its module, so that the control can
    be aimed at (a modulation).

    A control used before it is magnified answers at once, and does not magnify its module afterwards, as long as the
    pointer stays on it.

    A module stays magnified while the pointer is on it, whatever is under it, and goes back when the pointer leaves
    it. While a button is pressed (a slider moved, a module moved, a selection drawn) nothing changes, except while a
    cable is drawn. A magnified module that is moved keeps its size, and is aligned at its size on the stage
    (PatchView). It goes back when the stage is zoomed or moved.
*/

export const MAGNIFY_BELOW = 0.75;      // the zoom of the stage under which the modules are magnified
export const MAGNIFY_DELAY = 600;       // ms at rest on a control before its module is magnified
export const REST = 4;                  // px the pointer may move and still be at rest
// what is set or read in a module
export const CONTROLS = [".control-group :is(input, select, svg.knob, .value, .entry-box, .choice-radios, .led, .bar-track)",
    ".display-frame", ".orbit-frame"].join(",");
const MARGIN = 8;                       // px between a magnified module and the edges of the window
export const TOP = 48;                  // px of the toolbar, not covered
const GLIDE = 120;                      // ms of the change of size

export interface MagnifierHost {
    zoom(): number;                                         // of the stage
    containerAt(clientX: number, clientY: number): HTMLElement | null;  // the module under a point
    controlAt(clientX: number, clientY: number): { container: HTMLElement; control: Element } | null;  // its control there
    state(): "free" | "frozen" | "cable";                   // a drag of the stage: nothing changes, but a cable
    redraw(container: HTMLElement): void;                   // its ports and cables, where it is shown
}

export class Magnifier {
    private fActive: HTMLElement | null = null;
    private fTimer = 0;                             // 0: the pointer does not rest on a control
    private fRest = { x: 0, y: 0 };                 // where it rests
    private fUsed: Element | null = null;           // the control pressed, until the pointer leaves it
    private fLast = { x: 0, y: 0 };
    private fButtons = 0;

    constructor(private fHost: MagnifierHost) {
        document.addEventListener("pointermove", (e) => {
            if (e.pointerType == "touch") return;
            this.fLast = { x: e.clientX, y: e.clientY };
            this.fButtons = e.buttons;
            this.update();
        }, true);
        document.addEventListener("pointerdown", (e) => {
            if (e.pointerType == "touch") return;
            this.cancel();
            this.fUsed = this.fHost.controlAt(e.clientX, e.clientY)?.control ?? null;
        }, true);
        document.addEventListener("pointerleave", () => this.release());
        window.addEventListener("blur", () => this.release());
    }

    get active(): HTMLElement | null {
        return this.fActive;
    }

    // The magnified module goes back, and nothing is waiting; at once (instant) when its place is about to be
    // read (a module moved, the view changed).
    release(instant = false): void {
        this.cancel();
        this.shrink(instant);
    }

    private cancel(): void {
        window.clearTimeout(this.fTimer);
        this.fTimer = 0;
    }

    // A button pressed (a slider moved, a drag): nothing changes, except while a cable is drawn.
    private held(): boolean {
        const state = this.fHost.state();
        return state == "frozen" || (this.fButtons != 0 && state != "cable");
    }

    private update(): void {
        if (this.held()) return;
        if (this.fHost.zoom() >= MAGNIFY_BELOW) {
            this.release();
            return;
        }
        const { x, y } = this.fLast;
        if (this.fActive) {
            if (this.fHost.containerAt(x, y) === this.fActive) return;
            this.shrink();
        }
        const control = this.fHost.controlAt(x, y)?.control ?? null;
        if (control !== this.fUsed) this.fUsed = null;
        if (!control || this.fUsed) {
            this.cancel();
            return;
        }
        if (this.fTimer && Math.hypot(x - this.fRest.x, y - this.fRest.y) <= REST) return;
        this.cancel();
        this.fRest = { x, y };
        this.fTimer = window.setTimeout(() => {
            this.fTimer = 0;
            if (this.held() || this.fHost.zoom() >= MAGNIFY_BELOW) return;
            const hit = this.fHost.controlAt(this.fLast.x, this.fLast.y);
            if (hit) this.magnify(hit.container, this.fLast.x, this.fLast.y);
        }, MAGNIFY_DELAY);
    }

    // The module at 100 % on the screen around a point, kept inside the window.
    magnify(container: HTMLElement, clientX: number, clientY: number): void {
        this.shrink();
        const zoom = this.fHost.zoom();
        const box = container.getBoundingClientRect();
        const width = container.offsetWidth, height = container.offsetHeight;
        if (!width || !height) return;
        // the scale in the stage: 1 / zoom gives 100 % on the screen, less if it would not fit
        const room = { width: window.innerWidth - 2 * MARGIN, height: window.innerHeight - TOP - 2 * MARGIN };
        const screen = Math.min(1, room.width / width, room.height / height);  // the size on the screen, 1 = real
        const scale = Math.max(1, screen / zoom);
        // the point under the pointer stays (its place in the module, in its own pixels)
        const ox = (clientX - box.left) / zoom, oy = (clientY - box.top) / zoom;
        // where it would be on the screen, and the shift that keeps it in the window
        const size = { width: width * zoom * scale, height: height * zoom * scale };
        const left = clientX - ox * zoom * scale, top = clientY - oy * zoom * scale;
        const dx = Math.max(MARGIN - left, Math.min(0, window.innerWidth - MARGIN - (left + size.width)));
        const dy = Math.max(TOP + MARGIN - top, Math.min(0, window.innerHeight - MARGIN - (top + size.height)));
        container.style.transformOrigin = `${ox}px ${oy}px`;
        container.style.transform = `translate(${dx / zoom}px, ${dy / zoom}px) scale(${scale})`;
        container.classList.add("magnified");
        this.fActive = container;
        this.follow(container);
    }

    private shrink(instant = false): void {
        const container = this.fActive;
        if (!container) return;
        this.fActive = null;
        if (instant) {
            container.style.transition = "none";
            container.style.transform = "";
            container.classList.remove("magnified");
            void container.offsetWidth;        // the size applied now, without the transition
            container.style.transition = "";
            this.fHost.redraw(container);
            return;
        }
        container.style.transform = "";
        container.classList.remove("magnified");
        // above the others until it is back
        container.classList.add("unmagnifying");
        window.setTimeout(() => container.classList.remove("unmagnifying"), GLIDE);
        this.follow(container);
    }

    // The ports and cables follow the module while it changes size.
    private follow(container: HTMLElement): void {
        const end = performance.now() + GLIDE + 40;
        const step = () => {
            this.fHost.redraw(container);
            if (performance.now() < end) requestAnimationFrame(step);
        };
        step();
        if (this.fActive && container !== this.fActive) this.fHost.redraw(this.fActive);
    }
}
