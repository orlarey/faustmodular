/*				PATCHVIEW.TS
    Graphical view of the patch: ports of the modules, one SVG cable per connection,
    and the pointer interactions (mouse, touch and pen through Pointer Events):

    - drag a module by its body: the selected modules move with it. Their edges are pulled onto the
      edges of the other modules within 4 screen pixels (not with Alt), and each coincidence is shown
      as a thin line (Alignment.ts). Shift (or Ctrl, Cmd) and click
      adds a module to the selection or removes it; dragging on the empty stage draws a rectangle
      that selects the modules it touches; a click on the stage clears the selection;
    - drag from a port to start a cable, then release
        - on a port of the other direction: port-to-port connection,
        - on the body of another module: bus connection between the two modules (cyclic rule);
        - on a widget (from an output): modulates the widget with the mode of its kind ("modulate"
          for sliders, "add" for pitch sliders, "linear" for [mod:lin] sliders, "drive" for buttons and checkboxes; Documentation/widget-modulation/PLAN.md);
    - drag from an input that has a cable to take its plug: it is plugged where it is dropped, unplugged on the empty
      stage. From an output, a drag adds a cable; with Cmd (Ctrl), the reverse. Of several cables, the last one plugged
      comes; a right click on a port lists them (Scene.portCablesMenu), to take one in the hand, without a button pressed;
    - click on a cable to delete it.

    - racks (view/RackView.ts, Documentation/RACK-SPEC.md): a module dropped over a rack takes its rank there, a line
      shows where; dropped out of its rack, it leaves it; the frame of a rack moves it, a click on it selects it.

    Each pointer is tracked separately (pointerId), so several cables can be drawn at once
    on a touch screen. Cables are redrawn when a module moves or changes size; cables closing
    a cycle (delayed in the audio graph) are dashed.

    Audio ports are jacks along the side edges, in a zone at the bottom of the modules, under the last
    widget: inputs on the left, outputs on the right. Each modulation has its own port, on the left of
    its widget, on its axis: an
    icon shows its type and, for "modulate" and "add", a ring shows its depth (arc length = |depth|,
    clockwise when positive). Dragging such a port vertically sets the depth live (0.01 per pixel, 0.001
    with Shift, ten times more for "linear", whose deviation goes from −10 to 10); a double click sets it
    back to its default (0.5 for "modulate", 1 for "add" and "linear").
    Modulation cables end on these ports; dropping a cable on one adds a source to the modulation.
*/

import { CONTROLS, Magnifier, TOP } from "./Magnifier";
import { AutoScroll } from "./AutoScroll";
import { Cords, Point } from "./Cords";
import type { RackView } from "./RackView";
import { hueOf } from "../model/ModulationLight";
import { Signal, signalOf } from "../model/Signals";
import type { Racks } from "../model/Racks";
import { mayHaveChannels } from "../model/Channels";
import type { ModulationMode } from "../model/Modulation";
import { defaultDepth, depthRange, hasDepth } from "../model/Modulation";
import { align, Guide, Rect } from "./Alignment";
import { Connection, ConnectionId, ModuleId, Patch, PatchError, PatchEvent, PortRef } from "../model/Patch";
import type { ModuleClass } from "../Modules/ModuleClass";
import { ModuleView } from "../Modules/ModuleView";
import { Utilitary } from "../Utilitary";

export const MODE_SYMBOLS: Record<ModulationMode, string> = { modulate: "±", add: "+", linear: "~", multiply: "×", scale: "×", drive: "→" };

// Stroke icons of the modulation types (24 x 24 viewBox, drawn with currentColor).
export const MODE_ICONS: Record<ModulationMode, string> = {
    modulate: "M12 4v9M7.5 8.5h9M7.5 19h9",       // ±
    add: "M12 6v12M6 12h12",                       // + the signal is added to the slider (a pitch)
    linear: "M3 12c2.5-7 6.5-7 9 0s6.5 7 9 0",     // ~ linear frequency modulation
    multiply: "M7 7l10 10M17 7L7 17",              // × the slider multiplied by the signal ([mod:mul])
    scale: "M7 7l10 10M17 7L7 17",                 // ×
    drive: "M4 12h14M13 7l5 5-5 5",                // → the signal drives the widget
};

// Modulation port geometry (px) and depth change per pixel of vertical drag (with Shift: fine).
const MODULATION_PORT_SIZE = 22;
const DEPTH_PER_PIXEL = 0.01;
const FINE_DEPTH_PER_PIXEL = 0.001;

// What the view needs from the scene to modulate widgets.
export interface ModulationHandler {
    allowedModes(module: ModuleId, widget: string): ModulationMode[];
    modulate(from: PortRef, module: ModuleId, widget: string, mode: ModulationMode): Promise<boolean>;
    // depth of a "modulate" modulation (undefined until its DSP exists), and its live change
    getDepth(module: ModuleId, modulation: string): number | undefined;
    setDepth(module: ModuleId, modulation: string, depth: number): void;
}

interface DepthDrag {
    module: ModuleId;
    modulation: string;
    port: HTMLElement;
    range: number;              // the depth goes from −range to range
    lastY: number;
    depth: number;
}

const SVG_NS = "http://www.w3.org/2000/svg";

type Dir = "in" | "out";

type DropTarget =
    | { kind: "port"; element: HTMLElement; module: ModuleId; port: number }
    | { kind: "bus"; element: HTMLElement; module: ModuleId }
    | { kind: "widget"; element: HTMLElement; module: ModuleId; widget: string };

const TARGET_CLASSES: Record<DropTarget["kind"], string | undefined> = {
    port: "port-target", bus: "bus-target", widget: "widget-target",
};

interface CableDrag {
    module: ModuleClass;
    dir: Dir;
    port: number;
    element: HTMLElement;
    path: SVGPathElement;
    cord: string;               // its cord (view/Cords.ts)
    target?: DropTarget;
    startX: number;
    startY: number;
    moved: boolean;             // false: a click on the port (its menu, for an output)
    taken?: Connection;         // the cable whose plug was taken: `module`, `dir`, `port` are its end that stays
}

interface ModuleDrag {
    clicked: ModuleClass;
    startX: number;
    startY: number;
    items: Array<{ module: ModuleClass; left: number; top: number }>;
    moved: boolean;
    rects: Rect[];              // the dragged modules where the drag started (stage coordinates)
    others: Rect[];             // the modules that stay, and the racks: their edges are the alignment guides
    ids: ModuleId[];            // the Faust modules among them, from left to right: those that go in a rack
    target: { rack: string; slot: number } | null;      // where they would go
}

interface RackDrag {
    pointer: number;
    stage: HTMLElement;         // has the pointer once it moves: before, a click or a double click is that of the title bar
    rack: string;
    startX: number;
    startY: number;
    from: Rect;                 // its frame where the drag started
    others: Rect[];
    moved: boolean;
}

// Alignment guides (Alignment.ts): magnetism threshold and length beyond the modules, in screen pixels.
const ALIGN_THRESHOLD = 4;
const ALIGN_EXTEND = 8;

interface BandDrag {
    startX: number;
    startY: number;
    element: HTMLDivElement;
    base: Set<ModuleId>;        // selection kept (Shift), the rectangle adds to it
}

// Elements of a module that keep their own pointer behaviour (controls, buttons, editor).
const IN_HAND = -7;                     // the pointer of a cable taken from a menu, without a button pressed
const MAC = typeof navigator != "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
// Cmd on a Mac (where Ctrl and a click are a right click), Ctrl elsewhere
const modKey = (e: { metaKey: boolean; ctrlKey: boolean }) => MAC ? e.metaKey : e.ctrlKey;
const LIFT_MARGIN = 12;                 // px of a module kept under the pointer that takes it out of its rack
const ORBIT_PORT_TOP = 13;              // from the title to the first port of a modulation, beside the keys of the Orbit
const INTERACTIVE = "input, textarea, select, button, a, .close, .minus, .max, .edit, .update, .duplicate, .orbit-toggle, .display-grip, .orbit-frame, .value-editable";

export class PatchView {
    private fCables = new Map<ConnectionId, SVGPathElement>();
    private fDepthDrags = new Map<number, DepthDrag>();
    private fContainers = new Map<HTMLElement, ModuleId>();
    private fCableDrags = new Map<number, CableDrag>();
    private fModuleDrags = new Map<number, ModuleDrag>();
    private fResizeObserver?: ResizeObserver;

    constructor(private fPatch: Patch, private fSvg: SVGSVGElement, private fLookup: (id: ModuleId) => ModuleClass | undefined,
        private fModulation?: ModulationHandler) {
        fPatch.subscribe((event) => this.onPatchEvent(event));
        if (typeof ResizeObserver != "undefined") {
            this.fResizeObserver = new ResizeObserver((entries) => {
                entries.forEach((entry) => {
                    const id = this.fContainers.get(entry.target as HTMLElement);
                    if (id !== undefined) this.redrawModule(id);
                });
            });
        }
    }

    // Shows a module of the patch: ports, cables, pointer handlers. Called once the module is in the patch.
    /******************** SELECTION ********************/

    private fSelection = new Set<ModuleId>();
    private fBand?: { pointer: number; drag: BandDrag };
    // a click on an output port, without a drag (Scene: its menu, to the speakers)
    onOutputClick?: (module: ModuleId, port: number, clientX: number, clientY: number) => void;
    // the magnifier of the modules when the stage is zoomed out (view/Magnifier.ts)
    readonly magnifier = new Magnifier({
        zoom: () => this.zoom,
        containerAt: (x, y) => {
            for (const element of document.elementsFromPoint(x, y)) {
                for (let e: Element | null = element; e; e = e.parentElement) {
                    if (this.fContainers.has(e as HTMLElement)) return e as HTMLElement;
                }
            }
            return null;
        },
        // what is on top there: not a control under a jack, or under a menu
        controlAt: (x, y) => {
            const part = document.elementFromPoint(x, y)?.closest(CONTROLS);
            const container = part?.closest<HTMLElement>(".moduleFaust");
            if (!part || !container || !this.fContainers.has(container)) return null;
            return { container, control: part.closest(".control-group") ?? part };
        },
        state: () => this.fModuleDrags.size > 0 || this.fRackDrag || this.fDepthDrags.size > 0 || this.fBand ? "frozen" : this.fCableDrags.size > 0 ? "cable" : "free",
        redraw: (container) => {
            const id = this.fContainers.get(container);
            if (id !== undefined) this.redrawModule(id);
        },
    });

    // Moves the view by (dx, dy) screen pixels (Scene.setView); `keep`: a magnified module stays so (it is moved).
    pan?: (dx: number, dy: number, keep: boolean) => void;
    // near an edge, a drag scrolls the stage (view/AutoScroll.ts); its last pointer event, to follow the scroll
    private fLastDrag?: PointerEvent;
    private readonly fAutoScroll = new AutoScroll({
        bounds: () => ({ left: 0, top: TOP, right: window.innerWidth, bottom: window.innerHeight }),
        scroll: (dx, dy) => this.autoScroll(dx, dy),
    });

    private autoScroll(dx: number, dy: number): void {
        const e = this.fLastDrag;
        if (!this.pan || !e) return;
        this.pan(dx, dy, this.fModuleDrags.size > 0);
        // what was pressed moves with the stage, what is dragged stays under the pointer
        this.fModuleDrags.forEach((drag) => { drag.startX += dx; drag.startY += dy; });
        if (this.fRackDrag) {
            this.fRackDrag.startX += dx;
            this.fRackDrag.startY += dy;
            if (this.fRackDrag.pointer == e.pointerId) this.moveRack(e);
        }
        if (this.fBand) {
            this.fBand.drag.startX += dx;
            this.fBand.drag.startY += dy;
            if (this.fBand.pointer == e.pointerId) this.moveBand(e);
        }
        if (this.fModuleDrags.has(e.pointerId) || this.fCableDrags.has(e.pointerId)) this.onPointerMove(e);
    }

    private beginAutoScroll(e: PointerEvent): void {
        this.fLastDrag = e;
        this.fAutoScroll.begin(e.clientX, e.clientY);
    }

    private trackAutoScroll(e: PointerEvent): void {
        this.fLastDrag = e;
        this.fAutoScroll.track(e.clientX, e.clientY);
    }

    private endAutoScroll(): void {
        if (this.fModuleDrags.size > 0 || this.fCableDrags.size > 0 || this.fBand || this.fRackDrag) return;
        this.fAutoScroll.end();
        this.fLastDrag = undefined;
    }

    getSelection(): ModuleId[] {
        return Array.from(this.fSelection);
    }

    // The module whose container holds this element.
    moduleOf(element: Element | null): ModuleId | undefined {
        for (let e = element; e; e = e.parentElement) {
            const id = this.fContainers.get(e as HTMLElement);
            if (id !== undefined) return id;
        }
        return undefined;
    }

    select(ids: Iterable<ModuleId>): void {
        const next = new Set(ids);
        this.fContainers.forEach((id, container) => container.classList.toggle("selected", next.has(id)));
        this.fSelection = next;
        this.fRackView?.select(null);
    }

    /******************** RACKS ********************/

    private fRacks?: Racks;
    private fRackView?: RackView;
    private fRackDrag?: RackDrag;

    attachRacks(racks: Racks, view: RackView): void {
        this.fRacks = racks;
        this.fRackView = view;
    }

    // The rack selected, instead of modules.
    get selectedRack(): string | null {
        return this.fRackView?.selected ?? null;
    }

    selectRack(id: string): void {
        this.select([]);
        this.fRackView?.select(id);
    }

    // The rack under a point of the window.
    rackAt(clientX: number, clientY: number): string | null {
        const p = this.toCanvas(clientX, clientY);
        return this.fRackView?.hit(p.x, p.y) ?? null;
    }

    private rackFrames(except?: string): Rect[] {
        return (this.fRackView?.frames() ?? []).filter((f) => f.id != except).map((f) => ({ left: f.x, top: f.y, right: f.x + f.width, bottom: f.y + f.height }));
    }

    // The frame of a rack pressed: it is selected, and moved.
    private pressRack(e: PointerEvent, stage: HTMLElement): boolean {
        const rack = this.rackAt(e.clientX, e.clientY);
        const f = rack ? this.fRackView!.frame(rack) : undefined;
        if (!rack || !f) return false;
        this.selectRack(rack);
        const others = this.rackFrames(rack);
        this.fContainers.forEach((id, container) => {
            if (container.isConnected && !this.fRackView!.isRacked(id)) others.push(this.stageRect(container));
        });
        this.fRackDrag = {
            pointer: e.pointerId, stage, rack, startX: e.clientX, startY: e.clientY, others, moved: false,
            from: { left: f.x, top: f.y, right: f.x + f.width, bottom: f.y + f.height },
        };
        this.beginAutoScroll(e);
        return true;
    }

    private moveRack(e: PointerEvent): void {
        const drag = this.fRackDrag!;
        const rawX = (e.clientX - drag.startX) / this.zoom, rawY = (e.clientY - drag.startY) / this.zoom;
        if (!drag.moved) {
            if (Math.abs(rawX) + Math.abs(rawY) <= 2 / this.zoom) return;
            drag.moved = true;
            drag.stage.setPointerCapture(e.pointerId);
        }
        const { dx, dy, guides } = align([drag.from], drag.others, rawX, rawY, { threshold: ALIGN_THRESHOLD / this.zoom, snap: !e.altKey, epsilon: 0.5 / this.zoom, extend: ALIGN_EXTEND / this.zoom });
        this.showGuides(guides);
        this.fRacks!.move(drag.rack, drag.from.left + dx, drag.from.top + dy);
    }

    // The empty stage: a click clears the selection, a drag draws a selection rectangle.
    attachStage(stage: HTMLElement): void {
        for (const type of ["keydown", "keyup"] as const) document.addEventListener(type, (e) => {
            if (this.fHovered && (e.key == "Meta" || e.key == "Control")) this.showReached(this.fHovered, modKey(e));
        });
        stage.addEventListener("pointerdown", (e) => {
            if (e.pointerType == "mouse" && e.button != 0) return;
            const target = e.target as HTMLElement;
            if (target.closest(".moduleFaust, .port, .cable, #menuContainer, #dialogue, .modulation-port")) return;
            if (this.pressRack(e, stage)) return;
            const additive = e.shiftKey || e.ctrlKey || e.metaKey;
            const band = document.createElement("div");
            band.className = "selection-band";
            document.body.appendChild(band);
            this.fBand = { pointer: e.pointerId, drag: { startX: e.clientX, startY: e.clientY, element: band, base: additive ? new Set(this.fSelection) : new Set() } };
            this.select(this.fBand.drag.base);
            stage.setPointerCapture(e.pointerId);
            this.beginAutoScroll(e);
            this.moveBand(e);
        });
        stage.addEventListener("pointermove", (e) => {
            if (this.fRackDrag?.pointer == e.pointerId) {
                this.moveRack(e);
                if (this.fRackDrag.moved) this.trackAutoScroll(e);
                return;
            }
            // a frame can be taken: it does not have the pointer itself
            if (e.buttons == 0) stage.classList.toggle("on-rack", !(e.target as Element).closest(".moduleFaust, .cable, .rack-bar, #menuContainer, #dialogue, .stage-scrollbar") && this.rackAt(e.clientX, e.clientY) !== null);
            if (e.buttons == 0) this.showReached((e.target as Element).closest<HTMLElement>(".port"), modKey(e));
            if (this.fBand?.pointer != e.pointerId) return;
            this.moveBand(e);
            this.trackAutoScroll(e);
        });
        const end = (e: PointerEvent) => {
            if (this.fRackDrag?.pointer == e.pointerId) {
                this.fRackDrag = undefined;
                this.showGuides([]);
                this.endAutoScroll();
                return;
            }
            if (this.fBand?.pointer != e.pointerId) return;
            this.fBand.drag.element.remove();
            this.fBand = undefined;
            this.endAutoScroll();
        };
        stage.addEventListener("pointerup", end);
        stage.addEventListener("pointercancel", end);
    }

    private moveBand(e: PointerEvent): void {
        const drag = this.fBand!.drag;
        const left = Math.min(drag.startX, e.clientX), top = Math.min(drag.startY, e.clientY);
        const right = Math.max(drag.startX, e.clientX), bottom = Math.max(drag.startY, e.clientY);
        Object.assign(drag.element.style, { left: left + "px", top: top + "px", width: (right - left) + "px", height: (bottom - top) + "px" });
        const inside = new Set(drag.base);
        this.fContainers.forEach((id, container) => {
            const r = container.getBoundingClientRect();
            if (r.left < right && r.right > left && r.top < bottom && r.bottom > top) inside.add(id);
        });
        this.select(inside);
    }

    addModule(module: ModuleClass): void {
        const container = module.moduleView.getModuleContainer();
        this.fContainers.set(container, module.moduleId);
        this.renderPorts(module);
        container.addEventListener("pointerdown", (e) => this.onPointerDown(e, module));
        container.addEventListener("pointermove", (e) => this.onPointerMove(e));
        container.addEventListener("pointerup", (e) => this.onPointerUp(e, true));
        container.addEventListener("pointercancel", (e) => this.onPointerUp(e, false));
        this.fResizeObserver?.observe(container);
        this.markWidgets(module.moduleId);
        this.renderModulationPorts(module.moduleId);
        this.redrawModule(module.moduleId);
    }

    // Redraws the modulation ports (depth rings) and the cables of a module (undo/redo).
    refreshModule(id: ModuleId): void {
        if (!this.fLookup(id)) return;
        this.markWidgets(id);
        this.renderModulationPorts(id);
        this.redrawModule(id);
    }

    redrawModule(id: ModuleId): void {
        this.placeModulationPorts(id);
        this.fPatch.getConnections()
            .filter((c) => c.from.module == id || c.to.module == id)
            .forEach((c) => this.redrawCable(c));
    }

    redrawAll(): void {
        this.fPatch.getConnections().forEach((c) => this.redrawCable(c));
    }

    getCable(id: ConnectionId): SVGPathElement | undefined {
        return this.fCables.get(id);
    }

    /******************** PATCH EVENTS ********************/

    private onPatchEvent(event: PatchEvent): void {
        switch (event.type) {
            case "connectionAdded":
                this.addCable(event.connection);
                this.updateFeedbackStyle();
                break;
            case "connectionRemoved":
                this.fCables.get(event.connection.id)?.remove();
                this.fCables.delete(event.connection.id);
                this.fCords.remove(event.connection.id);
                document.querySelectorAll(`.front-cable[data-cable="${CSS.escape(event.connection.id)}"]`).forEach((copy) => copy.remove());
                this.updateFeedbackStyle();
                break;
            case "arityChanged":
            case "modulationsChanged": {
                const module = this.fLookup(event.module.id);
                if (module && this.isShown(module)) {
                    this.renderPorts(module);
                    this.markWidgets(event.module.id);
                    this.renderModulationPorts(event.module.id);
                    this.redrawModule(event.module.id);
                    this.markPlugs();
                }
                break;
            }
            case "moduleRemoved":
                this.fSelection.delete(event.module.id);
                this.fContainers.forEach((id, container) => {
                    if (id == event.module.id) {
                        this.fResizeObserver?.unobserve(container);
                        this.fContainers.delete(container);
                    }
                });
                break;
        }
    }

    private isShown(module: ModuleClass): boolean {
        return this.fContainers.get(module.moduleView.getModuleContainer()) == module.moduleId;
    }

    private renderPorts(module: ModuleClass): void {
        const state = this.fPatch.getModule(module.moduleId);
        if (state) {
            module.moduleView.setPorts(module.moduleId, state.numInputs, state.numOutputs, state.channels, mayHaveChannels(state));
        }
    }

    /******************** CABLES ********************/

    private addCable(connection: Connection): void {
        const path = document.createElementNS(SVG_NS, "path") as SVGPathElement;
        const modulation = this.fPatch.modulationAt(connection.to.module, connection.to.port);
        path.setAttribute("class", modulation ? `cable modulation modulation-${modulation.spec.mode}` : "cable");
        path.dataset.connection = connection.id;
        path.addEventListener("click", (e) => {
            e.stopPropagation();
            if (this.fPatch.getConnection(connection.id)) {
                this.fPatch.disconnect(connection.id);
            }
        });
        // pointed at on the stage, it is lit over the modules too
        ["pointerenter", "pointerleave"].forEach((type) => path.addEventListener(type, () =>
            document.querySelectorAll(`.front-cable[data-cable="${CSS.escape(connection.id)}"]`).forEach((copy) => copy.classList.toggle("pointed", type == "pointerenter"))));
        this.fSvg.appendChild(path);
        this.fCables.set(connection.id, path);
        this.redrawCable(connection);
    }

    private redrawCable(connection: Connection): void {
        const path = this.fCables.get(connection.id);
        const from = this.fLookup(connection.from.module)?.moduleView.getPort("out", connection.from.port);
        if (!path || !from) return;
        const modulation = this.fPatch.getModule(connection.to.module) && this.fPatch.modulationAt(connection.to.module, connection.to.port);
        if (modulation) {
            // ends on the modulation port, next to the widget
            const port = this.modulationPort(connection.to.module, modulation.id);
            if (port) this.drawCable(connection, path, from, port);
            return;
        }
        const to = this.fLookup(connection.to.module)?.moduleView.getPort("in", connection.to.port);
        if (to) {
            this.drawCable(connection, path, from, to);
        }
    }

    // The cables hang between their ports, and swing when one moves (view/Cords.ts).
    private readonly fCords = new Cords();
    private fPlugged: Point | null = null;      // where the belly of the cable just plugged was, in the hand

    // A cable is drawn over all the modules, by a copy that lets the pointer through to their controls ; the path under
    // the modules is the one that is clicked, on the stage.
    private drawCable(connection: Connection, path: SVGPathElement, from: HTMLElement, to: HTMLElement): void {
        const front = this.layer("svgFront");
        let copy = front.querySelector<SVGPathElement>(`[data-cable="${CSS.escape(connection.id)}"]`);
        if (!copy) {
            copy = document.createElementNS(SVG_NS, "path") as SVGPathElement;
            copy.setAttribute("class", "front-cable" + (path.classList.contains("modulation") ? " front-cable-modulation" : ""));
            copy.dataset.cable = connection.id;
            front.appendChild(copy);
        }
        const drawn = copy;
        this.fCords.set(connection.id, this.center(from), this.center(to), (d) => {
            path.setAttribute("d", d);
            drawn.setAttribute("d", d);
        }, this.fPlugged);
    }

    private widgetElement(module: ModuleId, widget: string): HTMLElement | null {
        const container = this.fLookup(module)?.moduleView.getModuleContainer();
        return container ? container.querySelector(`[data-widget="${CSS.escape(widget)}"]`) : null;
    }

    // Marks the modulated widgets of a module (class "modulated" and the type of modulation).
    private markWidgets(id: ModuleId): void {
        const container = this.fLookup(id)?.moduleView.getModuleContainer();
        const state = this.fPatch.getModule(id);
        if (!container || !state) return;
        container.querySelectorAll("[data-widget]").forEach((element) =>
            element.classList.remove("modulated", "modulated-modulate", "modulated-add", "modulated-linear", "modulated-multiply", "modulated-scale", "modulated-drive"));
        for (const modulation of state.modulations) {
            this.widgetElement(id, modulation.widget)?.classList.add("modulated", "modulated-" + modulation.spec.mode);
        }
    }

    /******************** MODULATION PORTS ********************/

    private modulationPort(module: ModuleId, modulation: string): HTMLElement | null {
        const container = this.fLookup(module)?.moduleView.getModuleContainer();
        return container ? container.querySelector(`.modulation-port[data-modulation="${CSS.escape(modulation)}"]`) : null;
    }

    // One port per modulation, with the icon of its type and the ring of its depth.
    private renderModulationPorts(id: ModuleId): void {
        const container = this.fLookup(id)?.moduleView.getModuleContainer();
        const state = this.fPatch.getModule(id);
        if (!container || !state) return;
        container.querySelectorAll(".modulation-port").forEach((port) => port.remove());
        container.classList.toggle("has-modulations", state.modulations.length > 0);
        state.modulations.forEach((modulation, i) => {
            const mode = modulation.spec.mode;
            const port = document.createElement("div");
            // has-depth: its depth (±, +, ~) is set by a vertical drag on the port
            port.className = `port port-input modulation-port modulation-${mode}` + (hasDepth(mode) ? " has-depth" : "");
            port.draggable = false;
            port.dataset.module = id;
            port.dataset.dir = "in";
            port.dataset.port = String(state.numInputs + i);
            port.dataset.modulation = modulation.id;
            port.style.width = port.style.height = MODULATION_PORT_SIZE + "px";
            const size = MODULATION_PORT_SIZE;
            const r = size / 2 - 1.5;
            port.innerHTML = `<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">`
                + `<circle class="depth-track" cx="${size / 2}" cy="${size / 2}" r="${r}"/>`
                + `<circle class="depth-arc" cx="${size / 2}" cy="${size / 2}" r="${r}"/>`
                + `<g transform="translate(${size * 0.22} ${size * 0.22}) scale(${(size * 0.56) / 24})"><path class="mode-icon" d="${MODE_ICONS[mode]}"/></g>`
                + `</svg>`;
            if (hasDepth(mode)) {
                port.addEventListener("dblclick", (e) => {
                    e.stopPropagation();
                    this.fModulation?.setDepth(id, modulation.id, defaultDepth(mode));
                    this.showDepth(port, id, modulation.id);
                });
            }
            container.appendChild(port);
            this.showDepth(port, id, modulation.id);
        });
        this.colourModulations(id);
        this.placeModulationPorts(id);
    }

    // The light of a modulated widget and the depth of its port have the hue of the cable (css/Modular.css).
    private colourModulations(id: ModuleId): void {
        const state = this.fPatch.getModule(id);
        if (!state || state.modulations.length == 0) return;
        const cables = this.fPatch.connectionsTo(id);
        state.modulations.forEach((modulation, i) => {
            const sources = cables.filter((c) => c.to.port == state.numInputs + i).map((c) => c.from);
            this.fLookup(id)?.showSources(modulation.widget, sources.map((from) => `${from.module}:${from.port}`).sort().join(" "));
            const hue = hueOf(sources.map((from) => this.signalOf(from)));
            for (const element of [this.modulationPort(id, modulation.id), this.widgetElement(id, modulation.widget)]) {
                if (!element) continue;
                if (hue) element.dataset.light = hue; else delete element.dataset.light;
            }
        });
    }

    // Each port astride the left edge of its widget, or of the title bar when the widget is hidden: module
    // minimized, code being edited, another tab.
    private placeModulationPorts(id: ModuleId): void {
        const view = this.fLookup(id)?.moduleView;
        const state = this.fPatch.getModule(id);
        if (!view || !state) return;
        const box = view.getModuleContainer().getBoundingClientRect();
        // screen pixels per pixel of the module: the zoom of the stage, times the magnifier
        const scale = view.getModuleContainer().offsetWidth > 0 ? box.width / view.getModuleContainer().offsetWidth : this.zoom;
        // the places are counted from inside the border, if there is one
        const border = view.getModuleContainer().clientLeft;
        const edge = -MODULATION_PORT_SIZE / 2 - border;
        // the Orbit interface: no widget to stand by; the ports in a column under the title, in their order, on the axis
        // of the audio jacks
        if (view.getModuleContainer().classList.contains("orbit-mode")) {
            const title = view.fTitle.getBoundingClientRect();
            state.modulations.forEach((modulation, i) => {
                const port = this.modulationPort(id, modulation.id);
                if (!port) return;
                port.style.left = (ModuleView.PORT_SIDE + edge) + "px";
                port.style.top = ((title.bottom - box.top) / scale + ORBIT_PORT_TOP + i * (MODULATION_PORT_SIZE + 6)) + "px";
            });
            return;
        }
        for (const modulation of state.modulations) {
            const port = this.modulationPort(id, modulation.id);
            if (!port) continue;
            const widget = this.widgetElement(id, modulation.widget);
            const rect = widget?.getBoundingClientRect();
            const shown = rect && rect.width > 0 && rect.height > 0;
            if (shown) {
                // astride the left edge of what its widget was given, at the height of its axis: it covers no control
                // (view/InterfaceLayout.ts); in a column, this edge is that of the module
                port.style.left = ((rect!.left - box.left) / scale + edge) + "px";
                port.style.top = ((rect!.top - box.top) / scale + parseFloat(widget!.dataset.axis ?? "0") + edge) + "px";
                continue;
            }
            const anchor = view.fTitle.getBoundingClientRect();
            port.style.left = edge + "px";
            port.style.top = ((anchor.top + anchor.height / 2 - box.top) / scale - MODULATION_PORT_SIZE / 2) + "px";
        }
    }

    // Depth ring (and tooltip) of a modulation port.
    private showDepth(port: HTMLElement, id: ModuleId, modulationId: string): void {
        const modulation = this.fPatch.getModule(id)?.modulations.find((m) => m.id == modulationId);
        const arc = port.querySelector(".depth-arc") as SVGCircleElement | null;
        if (!modulation || !arc) return;
        const labels: Record<ModulationMode, string> = {
            modulate: Utilitary.messageResource.modulationModulate,
            add: Utilitary.messageResource.modulationAdd,
            linear: Utilitary.messageResource.modulationLinear,
            multiply: Utilitary.messageResource.modulationMultiply,
            scale: Utilitary.messageResource.modulationScale,
            drive: Utilitary.messageResource.modulationDrive,
        };
        const title = `${MODE_SYMBOLS[modulation.spec.mode]} ${labels[modulation.spec.mode]}`;
        if (!hasDepth(modulation.spec.mode)) {
            port.title = title;
            return;
        }
        const depth = this.fModulation?.getDepth(id, modulationId);
        const size = MODULATION_PORT_SIZE;
        const circumference = 2 * Math.PI * (size / 2 - 1.5);
        const amount = depth === undefined ? 1 : Math.min(1, Math.abs(depth) / depthRange(modulation.spec.mode));
        arc.setAttribute("stroke-dasharray", `${amount * circumference} ${circumference}`);
        // from the top, clockwise for a positive depth, counterclockwise for a negative one
        arc.setAttribute("transform", (depth ?? 1) < 0
            ? `translate(${size} 0) scale(-1 1) rotate(-90 ${size / 2} ${size / 2})`
            : `rotate(-90 ${size / 2} ${size / 2})`);
        port.classList.toggle("negative", (depth ?? 1) < 0);
        port.dataset.depth = depth === undefined ? "" : depth.toFixed(3);
        port.title = `${title} : ${modulation.spec.mode == "linear" ? Utilitary.messageResource.modulationDeviation : Utilitary.messageResource.modulationDepth} ${depth === undefined ? "" : depth.toFixed(3)}\n${Utilitary.messageResource.modulationPortHint}`;
    }

    private updateFeedbackStyle(): void {
        const feedback = this.fPatch.analyze().feedback;
        this.fCables.forEach((path, id) => {
            path.classList.toggle("feedback", feedback.has(id));
            this.layer("svgFront").querySelector(`[data-cable="${CSS.escape(id)}"]`)?.classList.toggle("feedback", feedback.has(id));
        });
        this.colourCables();
        this.markPlugs();
    }

    // The colour of a cable is that of the signal of its source (model/Signals.ts, css/Modular.css): a change may colour
    // others, further on.
    colourCables(): void {
        for (const connection of this.fPatch.getConnections()) {
            const signal = this.signalOf(connection.from);
            [this.fCables.get(connection.id), this.layer("svgFront").querySelector<SVGPathElement>(`[data-cable="${CSS.escape(connection.id)}"]`)]
                .forEach((path) => { if (path) path.dataset.signal = signal; });
        }
        this.fPatch.getModules().forEach((module) => this.colourModulations(module.id));
    }

    signalOf(output: PortRef): Signal {
        return signalOf(output, (id) => {
            const state = this.fPatch.getModule(id), view = this.fLookup(id)?.moduleView;
            if (!state || !view) return null;
            const cables = this.fPatch.connectionsTo(id);
            return {
                signals: view.signals, outlets: view.outlets,
                inputs: Array.from({ length: state.numInputs }, (_, port) => cables.find((c) => c.to.port == port)?.from ?? null),
            };
        });
    }

    // The ports with a cable: a plug in the jack (css/Modular.css), of the colour of its cable, the last one plugged.
    private markPlugs(): void {
        const plugged = new Map<HTMLElement, Signal>();
        for (const { from, to } of this.fPatch.getConnections()) {
            const signal = this.signalOf(from);
            const ends = [this.fLookup(from.module)?.moduleView.getPort("out", from.port), this.fLookup(to.module)?.moduleView.getPort("in", to.port)];
            ends.forEach((port) => { if (port) plugged.set(port, signal); });
        }
        document.querySelectorAll<HTMLElement>(".port.plugged").forEach((port) => { if (!plugged.has(port)) port.classList.remove("plugged"); });
        plugged.forEach((signal, port) => {
            port.classList.add("plugged");
            port.dataset.signal = signal;
        });
    }

    // Center of an element in the coordinates of the SVG canvas.
    private center(element: Element): Point {
        const rect = element.getBoundingClientRect();
        return this.toCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }

    // The stage is scaled by the zoom (Scene.setView): its rectangles are on screen, its coordinates not.
    zoom = 1;

    // The rectangle of a module on the stage (its box, without the ports astride its edges). A magnified
    // module (view/Magnifier.ts) at its size on the stage, where it is aligned: its box is measured without
    // the magnifier, and without the transition, so that it does not move on the screen.
    private stageRect(container: HTMLElement): Rect {
        const transform = container.style.transform;
        let box: DOMRect;
        if (transform) {
            const transition = container.style.transition;
            container.style.transition = "none";
            container.style.transform = "none";
            box = container.getBoundingClientRect();
            container.style.transform = transform;
            void container.offsetWidth;        // the magnifier applied again, without the transition
            container.style.transition = transition;
        } else {
            box = container.getBoundingClientRect();
        }
        const a = this.toCanvas(box.left, box.top), b = this.toCanvas(box.right, box.bottom);
        return { left: a.x, top: a.y, right: b.x, bottom: b.y };
    }

    // The alignment guides of a module drag: thin lines in the cable layer.
    private fGuides?: SVGGElement;

    private showGuides(guides: Guide[]): void {
        if (guides.length == 0 && !this.fGuides?.firstChild) return;
        if (!this.fGuides) {
            this.fGuides = document.createElementNS(SVG_NS, "g") as SVGGElement;
            this.fGuides.setAttribute("class", "alignment-guides");
        }
        if (this.fGuides.parentNode !== this.fSvg) this.fSvg.appendChild(this.fGuides);
        this.fGuides.replaceChildren(...guides.map((g) => {
            const line = document.createElementNS(SVG_NS, "line");
            line.setAttribute("class", "alignment-guide" + (g.center ? " center" : ""));
            const [x1, y1, x2, y2] = g.axis == "x" ? [g.at, g.from, g.at, g.to] : [g.from, g.at, g.to, g.at];
            line.setAttribute("x1", String(x1));
            line.setAttribute("y1", String(y1));
            line.setAttribute("x2", String(x2));
            line.setAttribute("y2", String(y2));
            return line;
        }));
    }

    private toCanvas(clientX: number, clientY: number): Point {
        const svgRect = this.fSvg.getBoundingClientRect();
        return { x: (clientX - svgRect.left) / this.zoom, y: (clientY - svgRect.top) / this.zoom };
    }

    /******************** POINTER INTERACTIONS ********************/

    private onPointerDown(e: PointerEvent, module: ModuleClass): void {
        if (e.pointerType == "mouse" && e.button != 0) return;
        const target = e.target as HTMLElement;
        const port = target.closest(".port") as HTMLElement | null;
        const taken = port && port.dataset.module == module.moduleId ? this.reached(port, modKey(e)) : null;
        if (port && taken) {
            this.takeCable(e, taken, port.dataset.dir as Dir, port);
        } else if (port && port.dataset.module == module.moduleId && port.classList.contains("has-depth")) {
            this.startDepthDrag(e, module, port);
        } else if (port && port.dataset.module == module.moduleId) {
            this.startCableDrag(e, module, port);
        } else if (!target.closest(INTERACTIVE)) {
            this.startModuleDrag(e, module);
        }
    }

    // Vertical drag on a port with a depth: from −1 to 1 (−10 to 10 for "linear"; up increases), live.
    private startDepthDrag(e: PointerEvent, module: ModuleClass, port: HTMLElement): void {
        e.stopPropagation();
        e.preventDefault();
        const modulation = port.dataset.modulation!;
        const depth = this.fModulation?.getDepth(module.moduleId, modulation);
        if (depth === undefined) return;        // module being recompiled
        port.setPointerCapture(e.pointerId);
        port.classList.add("adjusting");
        const mode = this.fPatch.getModule(module.moduleId)?.modulations.find((m) => m.id == modulation)?.spec.mode ?? "modulate";
        this.showReach(module.moduleId, modulation, true);
        this.fDepthDrags.set(e.pointerId, { module: module.moduleId, modulation, port, range: depthRange(mode), lastY: e.clientY, depth });
    }

    // The range the signal of a modulation can reach, on its widget, while its depth is set.
    private showReach(id: ModuleId, modulationId: string, on: boolean): void {
        const modulation = this.fPatch.getModule(id)?.modulations.find((m) => m.id == modulationId);
        if (modulation) this.fLookup(id)?.showReach(modulation.widget, modulation.spec, on ? this.fModulation?.getDepth(id, modulationId) ?? null : null);
    }

    private onPointerMove(e: PointerEvent): void {
        const depthDrag = this.fDepthDrags.get(e.pointerId);
        if (depthDrag) {
            // by steps from the previous position, so that pressing or releasing Shift does not jump
            // the same drag covers the range of the mode (−1..1, or −10..10 for a linear modulation)
            const range = depthDrag.range;
            const rate = (e.shiftKey ? FINE_DEPTH_PER_PIXEL : DEPTH_PER_PIXEL) * range;
            depthDrag.depth = Math.max(-range, Math.min(range, depthDrag.depth + (depthDrag.lastY - e.clientY) * rate));
            depthDrag.lastY = e.clientY;
            this.fModulation?.setDepth(depthDrag.module, depthDrag.modulation, Math.round(depthDrag.depth * 1000) / 1000);
            this.showDepth(depthDrag.port, depthDrag.module, depthDrag.modulation);
            this.showReach(depthDrag.module, depthDrag.modulation, true);
            return;
        }
        const moduleDrag = this.fModuleDrags.get(e.pointerId);
        if (moduleDrag) {
            const rawX = (e.clientX - moduleDrag.startX) / this.zoom, rawY = (e.clientY - moduleDrag.startY) / this.zoom;
            if (!moduleDrag.moved && Math.abs(rawX) + Math.abs(rawY) > 2 / this.zoom) this.liftModules(moduleDrag);
            // over a rack: a rank there, no alignment
            moduleDrag.target = moduleDrag.moved ? this.rackTarget(moduleDrag, e) : null;
            this.fRackView?.mark(moduleDrag.target);
            // pulled onto the edges of the other modules (not with Alt), the coincidences shown
            const { dx, dy, guides } = moduleDrag.moved && !moduleDrag.target
                ? align(moduleDrag.rects, moduleDrag.others, rawX, rawY, { threshold: ALIGN_THRESHOLD / this.zoom, snap: !e.altKey, epsilon: 0.5 / this.zoom, extend: ALIGN_EXTEND / this.zoom })
                : { dx: rawX, dy: rawY, guides: [] };
            this.showGuides(guides);
            if (moduleDrag.moved) this.trackAutoScroll(e);
            for (const item of moduleDrag.items) {
                const view = item.module.moduleView;
                view.x = item.left + dx;
                view.y = item.top + dy;
                view.getModuleContainer().style.left = view.x + "px";
                view.getModuleContainer().style.top = view.y + "px";
                this.redrawModule(item.module.moduleId);
            }
        }
        const cableDrag = this.fCableDrags.get(e.pointerId);
        if (cableDrag) {
            this.moveCable(cableDrag, e);
            this.trackAutoScroll(e);
        }
    }

    private onPointerUp(e: PointerEvent, commit: boolean): void {
        const depthDrag = this.fDepthDrags.get(e.pointerId);
        if (depthDrag) {
            this.fDepthDrags.delete(e.pointerId);
            depthDrag.port.classList.remove("adjusting");
            this.showReach(depthDrag.module, depthDrag.modulation, false);
            return;
        }
        const moduleDrag = this.fModuleDrags.get(e.pointerId);
        if (moduleDrag) {
            this.fModuleDrags.delete(e.pointerId);
            this.showGuides([]);
            if (moduleDrag.moved) this.dropModules(moduleDrag, commit);
            if (moduleDrag.moved) {
                for (const item of moduleDrag.items) {
                    if (this.fRackView?.isRacked(item.module.moduleId)) continue;       // its place is that of its rank
                    const view = item.module.moduleView;
                    if (this.fPatch.getModule(item.module.moduleId)) {
                        this.fPatch.updateModule(item.module.moduleId, { x: view.x, y: view.y });
                    }
                }
            } else {
                this.select([moduleDrag.clicked.moduleId]);     // a click selects this module only
            }
        }
        const cableDrag = this.fCableDrags.get(e.pointerId);
        if (cableDrag) {
            this.fCableDrags.delete(e.pointerId);
            const { module, port, taken } = cableDrag;
            if (commit && !cableDrag.moved) {
                // a click on an output: its menu (the speakers)
                const output = taken ? taken.from : { module: module.moduleId, port };
                if ((taken ? cableDrag.dir == "in" : cableDrag.dir == "out") && this.onOutputClick) {
                    queueMicrotask(() => this.onOutputClick?.(output.module, output.port, e.clientX, e.clientY));
                }
            } else if (commit) {
                this.dropCable(cableDrag, e);
            }
            this.endCable(cableDrag);
        }
        this.endAutoScroll();
    }

    // The drag starts: the modules leave their racks at their own height, the point pressed still under the pointer (it
    // may have been below that height).
    private liftModules(drag: ModuleDrag): void {
        drag.moved = true;
        // over all the modules, in a rack or not
        drag.items.forEach((item) => item.module.moduleView.getModuleContainer().classList.add("lifted"));
        const view = this.fRackView;
        if (!view || !drag.items.some((item) => view.isRacked(item.module.moduleId))) return;
        const container = drag.clicked.moduleView.getModuleContainer();
        const grabbed = this.toCanvas(0, drag.startY).y - (parseFloat(container.style.top) || 0);
        view.lift(drag.items.map((item) => item.module.moduleId));
        const below = Math.max(0, grabbed - (container.offsetHeight - LIFT_MARGIN));
        drag.items.forEach((item) => { item.top += below; });
        // their edges, for the alignment out of the rack
        drag.rects = drag.items.map(({ module, left, top }) => {
            const c = module.moduleView.getModuleContainer();
            return { left, top, right: left + c.offsetWidth, bottom: top + c.offsetHeight };
        });
    }

    private rackTarget(drag: ModuleDrag, e: PointerEvent): ModuleDrag["target"] {
        const rack = drag.ids.length > 0 ? this.rackAt(e.clientX, e.clientY) : null;
        return rack ? { rack, slot: this.fRackView!.slot(rack, this.toCanvas(e.clientX, e.clientY).x) } : null;
    }

    // Dropped: at a rank of a rack, or out of the racks; a drag cancelled leaves the racks as they were.
    private dropModules(drag: ModuleDrag, commit: boolean): void {
        drag.items.forEach((item) => item.module.moduleView.getModuleContainer().classList.remove("lifted"));
        if (commit && this.fRacks) {
            if (drag.target) this.fRacks.insert(drag.target.rack, drag.target.slot, drag.ids);
            else this.fRacks.remove(drag.ids);
        }
        this.fRackView?.drop();
    }

    private startModuleDrag(e: PointerEvent, module: ModuleClass): void {
        // a magnified module is moved magnified, as a widget is used: it keeps its size while the pointer
        // is on it (the magnifier does not change during a drag), and is aligned at its size on the stage
        const id = module.moduleId;
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
            // adds the module to the selection or removes it
            const next = new Set(this.fSelection);
            if (next.has(id)) next.delete(id); else next.add(id);
            this.select(next);
            return;
        }
        if (!this.fSelection.has(id)) this.select([id]);
        const container = module.moduleView.getModuleContainer();
        container.setPointerCapture(e.pointerId);
        const items = Array.from(this.fSelection)
            .map((sid) => this.fLookup(sid))
            .filter((m): m is ModuleClass => m !== undefined)
            .map((m) => ({ module: m, left: parseFloat(m.moduleView.getModuleContainer().style.left) || 0, top: parseFloat(m.moduleView.getModuleContainer().style.top) || 0 }));
        // the rectangles of the modules, on the stage: the dragged ones, and the others
        const moving = new Set(items.map((item) => item.module.moduleView.getModuleContainer()));
        const rects: Rect[] = [], others: Rect[] = [];
        this.fContainers.forEach((id, container) => {
            if (!container.isConnected) return;
            if (moving.has(container)) rects.push(this.stageRect(container));
            else if (!this.fRackView?.isRacked(id)) others.push(this.stageRect(container));
        });
        others.push(...this.rackFrames());
        const ids = items.slice().sort((a, b) => a.left - b.left).map((item) => item.module.moduleId);
        this.fModuleDrags.set(e.pointerId, { clicked: module, startX: e.clientX, startY: e.clientY, items, moved: false, rects, others, ids, target: null });
        this.beginAutoScroll(e);
    }

    // A drawing over the modules: svgFront, the cables, and svgOver, the one that is being drawn.
    private layer(id: "svgFront" | "svgOver"): SVGSVGElement {
        const stage = this.fSvg.parentElement!;
        let layer = stage.querySelector<SVGSVGElement>(`:scope > #${id}`);
        if (!layer) {
            layer = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
            layer.id = id;
            stage.appendChild(layer);
        }
        return layer;
    }

    /******************** A CABLE PLUGGED ELSEWHERE ********************/

    // The cables of a port, in the order they were plugged.
    cablesOf(module: ModuleId, dir: Dir, port: number): Connection[] {
        return this.fPatch.getConnections().filter((c) => { const end = dir == "out" ? c.from : c.to; return end.module == module && end.port == port; });
    }

    // The cable a drag from a port takes: the last one plugged; none when the drag adds one, or sets a depth.
    private reached(port: HTMLElement, mod: boolean): Connection | null {
        const dir = port.dataset.dir as Dir;
        if (port.classList.contains("has-depth") ? !mod : (dir == "in") == mod) return null;
        return this.cablesOf(port.dataset.module!, dir, Number(port.dataset.port)).pop() ?? null;
    }

    private fHovered: HTMLElement | null = null;

    // The cable that would come is thicker, while the pointer is on its port.
    private showReached(port: HTMLElement | null, mod: boolean): void {
        this.fHovered = port;
        if (port) this.showHint(port);
        const cable = port && this.fCableDrags.size == 0 ? this.reached(port, mod) : null;
        document.querySelectorAll<HTMLElement>(".front-cable.reach").forEach((c) => { if (c.dataset.cable != cable?.id) c.classList.remove("reach"); });
        if (cable) this.layer("svgFront").querySelector(`[data-cable="${CSS.escape(cable.id)}"]`)?.classList.add("reach");
    }

    // The tooltip of a port that has cables tells the two drags, under its name. On the port of a modulation with a depth,
    // the plain drag sets the depth, and its tooltip says so already.
    private showHint(port: HTMLElement): void {
        const t = Utilitary.messageResource, dir = port.dataset.dir as Dir;
        const withKey = (gesture: string) => t.cableHintKey.replace("{key}", MAC ? "Cmd" : "Ctrl").replace("{gesture}", gesture);
        let hint = "";
        if (this.cablesOf(port.dataset.module!, dir, Number(port.dataset.port)).length > 0) {
            if (port.classList.contains("has-depth")) hint = "\n" + withKey(t.cableHintTake);
            else if (dir == "out") hint = `\n${t.cableHintAdd}\n${withKey(t.cableHintTake)}`;
            else hint = `\n${t.cableHintTake}\n${withKey(t.cableHintAdd)}`;
        }
        const shown = port.dataset.hint ?? "";
        const name = shown && port.title.endsWith(shown) ? port.title.slice(0, -shown.length) : port.title;
        if (port.title != name + hint) port.title = name + hint;
        port.dataset.hint = hint;
    }

    // Takes the plug of a cable that is at `end`; the other one stays. `grabbed`: the port the drag starts from.
    private takeCable(e: PointerEvent, taken: Connection, end: Dir, grabbed?: HTMLElement): void {
        const fixed = end == "in" ? taken.from : taken.to, dir: Dir = end == "in" ? "out" : "in";
        const module = this.fLookup(fixed.module);
        const modulation = dir == "in" ? this.fPatch.modulationAt(fixed.module, fixed.port) : undefined;
        const element = modulation ? this.modulationPort(fixed.module, modulation.id) : module?.moduleView.getPort(dir, fixed.port);
        if (!module || !element) return;
        this.showReached(null, false);
        this.startCableDrag(e, module, element, taken, grabbed);
    }

    // The same without a button pressed, from a menu: the cable follows the pointer until a press, that drops it, or
    // Escape, that puts it back.
    takeInHand(taken: Connection, end: Dir, clientX: number, clientY: number): void {
        const at = new PointerEvent("pointermove", { pointerId: IN_HAND, clientX, clientY });
        this.takeCable(at, taken, end);
        const drag = this.fCableDrags.get(IN_HAND);
        if (!drag) return;
        const finish = (e: PointerEvent | null) => {
            document.removeEventListener("pointermove", move, true);
            document.removeEventListener("pointerdown", press, true);
            document.removeEventListener("keydown", key, true);
            this.fCableDrags.delete(IN_HAND);
            if (e) this.dropCable(drag, e);
            this.endCable(drag);
        };
        const move = (e: PointerEvent) => this.moveCable(drag, e);
        const press = (e: PointerEvent) => {
            e.preventDefault();
            e.stopPropagation();
            finish(e.button == 0 ? e : null);
        };
        const key = (e: KeyboardEvent) => { if (e.key == "Escape") { e.stopPropagation(); finish(null); } };
        document.addEventListener("pointermove", move, true);
        document.addEventListener("pointerdown", press, true);
        document.addEventListener("keydown", key, true);
    }

    private hold(cable: Connection, held: boolean): void {
        this.fCables.get(cable.id)?.classList.toggle("held", held);
        this.layer("svgFront").querySelector(`[data-cable="${CSS.escape(cable.id)}"]`)?.classList.toggle("held", held);
    }

    private dropCable(drag: CableDrag, e: PointerEvent): void {
        this.setTarget(drag, this.findTarget(drag, e));
        this.fPlugged = this.fCords.belly(drag.cord);
        if (drag.taken) this.replug(drag, drag.taken, e); else this.connect(drag);
        this.fPlugged = null;
    }

    private endCable(drag: CableDrag): void {
        this.setTarget(drag, undefined);
        this.fCords.remove(drag.cord);
        drag.path.remove();
        if (drag.taken) this.hold(drag.taken, false);
    }

    // The plug that was taken goes to another port: the new cable first, so that a modulation whose source changes stays.
    // To another control: unplugged first, so that its module is compiled with the new modulation only. On the empty
    // stage it is unplugged; anywhere else it goes back.
    private replug(drag: CableDrag, taken: Connection, e: PointerEvent): void {
        if (!this.fPatch.getConnection(taken.id)) return;            // removed meanwhile
        const was = drag.dir == "out" ? taken.to : taken.from;
        let target = drag.target;
        if (target?.kind == "bus") {
            // on a module: its port, if it has only one
            const { module } = target, state = this.fPatch.getModule(module)!;
            const element = (drag.dir == "out" ? state.numInputs : state.numOutputs) == 1 ? this.fLookup(module)?.moduleView.getPort(drag.dir == "out" ? "in" : "out", 0) : undefined;
            if (!element) return;
            this.setTarget(drag, target = { kind: "port", element, module, port: 0 });
        }
        if (!target) {
            const under = document.elementFromPoint(e.clientX, e.clientY);
            if (under?.closest("#stage, #Normal") && !under.closest(".moduleFaust, #menuContainer, .stage-scrollbar")) this.fPatch.disconnect(taken.id);
            return;
        }
        if (target.kind == "port" ? target.module == was.module && target.port == was.port
            : target.module == was.module && this.fPatch.modulationAt(was.module, was.port)?.widget == target.widget) return;
        if (target.kind == "widget") this.fPatch.disconnect(taken.id);
        this.connect(drag);
        if (this.fPatch.getConnection(taken.id)) this.fPatch.disconnect(taken.id);
    }

    private startCableDrag(e: PointerEvent, module: ModuleClass, port: HTMLElement, taken?: Connection, grabbed = port): void {
        e.stopPropagation();
        if (e.pointerId != IN_HAND) grabbed.setPointerCapture(e.pointerId);
        const path = document.createElementNS(SVG_NS, "path") as SVGPathElement;
        path.setAttribute("class", "cable dragging");
        if (taken || port.dataset.dir == "out") path.dataset.signal = this.signalOf(taken?.from ?? { module: module.moduleId, port: Number(port.dataset.port) });
        this.layer("svgOver").appendChild(path);
        const drag: CableDrag = { module, dir: port.dataset.dir as Dir, port: Number(port.dataset.port), element: port, path, cord: `hand ${e.pointerId}`, startX: e.clientX, startY: e.clientY, moved: false, taken };
        this.fCableDrags.set(e.pointerId, drag);
        if (e.pointerId == IN_HAND) drag.moved = true; else this.beginAutoScroll(e);
        this.moveCable(drag, e);
    }

    private moveCable(drag: CableDrag, e: PointerEvent): void {
        drag.moved ||= Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4;
        // a click on a port takes nothing
        drag.path.style.visibility = drag.taken && !drag.moved ? "hidden" : "";
        if (drag.taken && drag.moved) this.hold(drag.taken, true);
        const start = this.center(drag.element);
        const pointer = this.toCanvas(e.clientX, e.clientY);
        this.fCords.set(drag.cord, start, pointer, (d) => drag.path.setAttribute("d", d));
        const target = this.findTarget(drag, e);
        this.setTarget(drag, target);
    }

    // What is under the pointer: a port of the other direction, or the body of another module
    // that has ports of the other direction.
    private findTarget(drag: CableDrag, e: PointerEvent): DropTarget | undefined {
        const element = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
        if (!element) return undefined;
        const port = element.closest(".port") as HTMLElement | null;
        if (port) {
            return port.dataset.dir != drag.dir
                ? { kind: "port", element: port, module: port.dataset.module!, port: Number(port.dataset.port) }
                : undefined;
        }
        if (drag.dir == "out") {
            // a point of an Orbit interface: its widget
            const orbit = element.closest(".orbit-host") as HTMLElement | null;
            const orbitOwner = orbit?.closest(".moduleFaust") as HTMLElement | null;
            const orbitModule = orbitOwner ? this.fContainers.get(orbitOwner) : undefined;
            if (orbit && orbitModule !== undefined) {
                const address = (this.fLookup(orbitModule) as any)?.orbit?.widgetAt(e.clientX, e.clientY) as string | null;
                if (address && (this.fModulation?.allowedModes(orbitModule, address).length ?? 0) > 0) {
                    return { kind: "widget", element: orbit, module: orbitModule, widget: address };
                }
            }
            const widget = element.closest("[data-widget]") as HTMLElement | null;
            const owner = widget?.closest(".moduleFaust") as HTMLElement | null;
            const module = owner ? this.fContainers.get(owner) : undefined;
            if (widget && module !== undefined && (this.fModulation?.allowedModes(module, widget.dataset.widget!).length ?? 0) > 0) {
                return { kind: "widget", element: widget, module, widget: widget.dataset.widget! };
            }
        }
        const container = element.closest(".moduleFaust") as HTMLElement | null;
        const id = container ? this.fContainers.get(container) : undefined;
        const state = id !== undefined ? this.fPatch.getModule(id) : undefined;
        if (container && state && id != drag.module.moduleId && (drag.dir == "out" ? state.numInputs : state.numOutputs) > 0) {
            return { kind: "bus", element: container, module: id! };
        }
        return undefined;
    }

    private setTarget(drag: CableDrag, target: DropTarget | undefined): void {
        const before = drag.target && TARGET_CLASSES[drag.target.kind];
        if (drag.target && before && drag.target.element !== target?.element) {
            drag.target.element.classList.remove(before);
        }
        const after = target && TARGET_CLASSES[target.kind];
        if (target && after) {
            target.element.classList.add(after);
        }
        drag.target = target;
    }

    private connect(drag: CableDrag): void {
        const target = drag.target;
        if (!target) return;
        const self = drag.module.moduleId;
        if (target.kind == "widget") {
            // the mode of the widget's kind (Modulation.allowedModes): no choice to make
            const [mode] = this.fModulation?.allowedModes(target.module, target.widget) ?? [];
            if (mode) this.fModulation?.modulate({ module: self, port: drag.port }, target.module, target.widget, mode);
            return;
        }
        try {
            if (target.kind == "port") {
                const here = { module: self, port: drag.port };
                const there = { module: target.module, port: target.port };
                if (drag.dir == "out") {
                    this.fPatch.connect(here, there);
                } else {
                    this.fPatch.connect(there, here);
                }
            } else if (drag.dir == "out") {
                this.fPatch.connectBus(self, target.module);
            } else {
                this.fPatch.connectBus(target.module, self);
            }
        } catch (error) {
            // already connected: nothing to do
            if (!(error instanceof PatchError)) throw error;
        }
    }
}
