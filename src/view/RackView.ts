/*				RACKVIEW.TS
    The racks on the stage (Documentation/RACK-SPEC.md, model/Racks.ts): their frames, under the cables and the modules;
    the modules side by side in them, extended downwards to the height of the tallest one; where a module is put.

    The natural height of a module is the one it has without the extension (a min-height): measured again whenever its
    interface may have changed (its code, the view of a Scope, a tab, the Orbit, minimized).

    The frames do not take the pointer: the cables over them can be clicked. PatchView asks what is under it (hit). Their
    title bars (RackBar.ts) are over these cables.
*/

import { RACK, rackLayout, RackLayout, Racks, RackState, Size, slotAt, slotX } from "../model/Racks";
import type { ModuleId } from "../model/Patch";
import { RackBar, RackBarHost } from "./RackBar";

export interface RackViewHost {
    container(id: ModuleId): HTMLElement | undefined;       // the element of a module
    place(id: ModuleId, x: number, y: number): void;        // moves it on the stage, its cables with it
    redraw(): void;                                         // the cables, once the modules are placed
}

export class RackView {
    private readonly fLayer = document.createElement("div");
    private readonly fBarLayer = document.createElement("div");
    private readonly fMark = document.createElement("div");
    private fBars = new Map<string, RackBar>();
    private fCheck = 0;
    private fFrames = new Map<string, HTMLElement>();
    private fLayouts = new Map<string, RackLayout>();
    private fRacked = new Set<ModuleId>();
    private fLifted = new Set<ModuleId>();          // being dragged: their places are kept until they are dropped
    private fObserved = new Map<HTMLElement, HTMLElement[]>();
    private fObserver?: ResizeObserver;
    private fFrame = 0;
    private fSelected: string | null = null;

    constructor(stage: HTMLElement, private readonly racks: Racks, private readonly host: RackViewHost, private readonly bars: RackBarHost) {
        this.fLayer.id = "racks";
        this.fMark.className = "rack-mark";
        stage.prepend(this.fLayer);         // under the cables
        this.fBarLayer.id = "rackBars";
        stage.querySelector(":scope > #svgCanvas")!.after(this.fBarLayer);
        stage.append(this.fMark);
        this.fMark.hidden = true;
        if (typeof ResizeObserver != "undefined") this.fObserver = new ResizeObserver(() => this.later());
        racks.subscribe(() => this.update());
    }

    /******************** LAYOUT ********************/

    // Once per frame: the sizes of modules changed.
    later(): void {
        if (this.fFrame) return;
        this.fFrame = requestAnimationFrame(() => {
            this.fFrame = 0;
            this.update();
        });
    }

    // Everything at its place, at once.
    update(): void {
        const racks = this.racks.list();
        const racked = new Set<ModuleId>();
        const sizes = new Map<ModuleId, Size>();
        for (const rack of racks) for (const id of rack.modules) racked.add(id);
        const stopped = this.racks.stopped();
        // out of a rack: its own height again
        this.fRacked.forEach((id) => { if (!racked.has(id) || this.fLifted.has(id)) this.free(id); });
        // measured together, then placed together: one layout of the page
        const containers = new Map([...racked].map((id) => [id, this.host.container(id)] as const).filter((e): e is [ModuleId, HTMLElement] => !!e[1]));
        containers.forEach((c, id) => { c.style.minHeight = ""; c.classList.add("racked"); c.classList.toggle("stopped", stopped.has(id)); });
        containers.forEach((c, id) => sizes.set(id, { width: c.offsetWidth, height: c.offsetHeight }));
        this.fRacked = new Set([...containers.keys()].filter((id) => !this.fLifted.has(id)));
        this.fLayouts = new Map(racks.map((rack) => [rack.id, this.layoutOf(rack, sizes)]));
        this.fLayouts.forEach((layout) => layout.places.forEach(({ id, x, y }) => {
            if (this.fLifted.has(id)) return this.free(id);
            containers.get(id)!.style.minHeight = layout.height + "px";
            this.host.place(id, x, y);
        }));
        this.observe(containers);
        this.drawFrames(racks);
        this.host.redraw();
    }

    private layoutOf(rack: RackState, sizes: Map<ModuleId, Size>): RackLayout {
        return rackLayout({ ...rack, modules: rack.modules.filter((id) => sizes.has(id)) }, (id) => sizes.get(id)!);
    }

    private free(id: ModuleId): void {
        const container = this.host.container(id);
        if (!container) return;
        container.style.minHeight = "";
        container.classList.remove("racked", "stopped");
    }

    // The interface of a module as well as the module: extended, a module that gets smaller does not change its size.
    private observe(containers: Map<ModuleId, HTMLElement>): void {
        const wanted = new Set(containers.values());
        this.fObserved.forEach((elements, container) => {
            if (wanted.has(container)) return;
            elements.forEach((e) => this.fObserver?.unobserve(e));
            this.fObserved.delete(container);
        });
        wanted.forEach((container) => {
            if (this.fObserved.has(container)) return;
            const elements = [container, ...Array.from(container.querySelectorAll<HTMLElement>(":scope > .content, :scope > .module-title"))];
            elements.forEach((e) => this.fObserver?.observe(e));
            this.fObserved.set(container, elements);
        });
    }

    private drawFrames(racks: RackState[]): void {
        this.fFrames.forEach((frame, id) => {
            if (this.fLayouts.has(id)) return;
            frame.remove();
            this.fFrames.delete(id);
            this.fBars.get(id)?.element.remove();
            this.fBars.delete(id);
        });
        for (const rack of racks) {
            let frame = this.fFrames.get(rack.id);
            if (!frame) {
                frame = document.createElement("div");
                frame.className = "rack";
                frame.dataset.rack = rack.id;
                this.fFrames.set(rack.id, frame);
                this.fLayer.append(frame);
            }
            const { x, y, width, height } = this.fLayouts.get(rack.id)!.frame;
            Object.assign(frame.style, { left: x + "px", top: y + "px", width: width + "px", height: height + "px" });
            frame.classList.toggle("selected", rack.id == this.fSelected);
            frame.classList.toggle("stopped", rack.on === false);
            let bar = this.fBars.get(rack.id);
            if (!bar) {
                bar = new RackBar(rack, this.bars);
                this.fBars.set(rack.id, bar);
                this.fBarLayer.append(bar.element);
            } else {
                bar.update(rack);
            }
            Object.assign(bar.element.style, { left: x + "px", top: y + "px", width: width + "px", height: RACK.bar + "px" });
        }
        if (this.fSelected && !this.fLayouts.has(this.fSelected)) this.fSelected = null;
    }

    // The settings changed: the marks of the presets, a few times a second at most.
    settingsChanged(): void {
        if (this.fCheck || this.fBars.size == 0) return;
        this.fCheck = window.setTimeout(() => {
            this.fCheck = 0;
            this.fBars.forEach((bar) => bar.check());
        }, 150);
    }

    rename(rack: string): void {
        this.fBars.get(rack)?.edit();
    }

    /******************** WHAT IS WHERE (stage coordinates) ********************/

    // The rack under a point, its frame included; the last one drawn first.
    hit(x: number, y: number): string | null {
        for (const [id, { frame }] of Array.from(this.fLayouts).reverse()) {
            if (x >= frame.x && x < frame.x + frame.width && y >= frame.y && y < frame.y + frame.height) return id;
        }
        return null;
    }

    slot(rack: string, x: number): number {
        const layout = this.fLayouts.get(rack);
        return layout ? slotAt(layout, x, this.fLifted) : 0;
    }

    frame(rack: string): { x: number; y: number; width: number; height: number } | undefined {
        return this.fLayouts.get(rack)?.frame;
    }

    frames(): Array<{ id: string; x: number; y: number; width: number; height: number }> {
        return Array.from(this.fLayouts, ([id, l]) => ({ id, ...l.frame }));
    }

    isRacked(id: ModuleId): boolean {
        return this.fRacked.has(id);
    }

    /******************** SELECTION, DRAGS ********************/

    get selected(): string | null {
        return this.fSelected;
    }

    select(id: string | null): void {
        this.fSelected = id;
        this.fFrames.forEach((frame, rack) => frame.classList.toggle("selected", rack == id));
    }

    // Modules dragged: at their own height, out of the layout; the racks do not change until they are dropped, so that a
    // small movement does not exchange two modules.
    lift(ids: ModuleId[]): void {
        this.fLifted = new Set(ids);
        this.update();
    }

    drop(): void {
        this.fLifted.clear();
        this.mark(null);
        this.update();
    }

    // Where the dragged modules would go.
    mark(target: { rack: string; slot: number } | null): void {
        const layout = target && this.fLayouts.get(target.rack);
        this.fMark.hidden = !layout;
        if (!layout) return;
        Object.assign(this.fMark.style, { left: slotX(layout, target.slot, this.fLifted) + "px", top: layout.frame.y + "px", height: layout.frame.height + "px" });
    }
}
