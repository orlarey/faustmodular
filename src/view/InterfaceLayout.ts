/*				INTERFACELAYOUT.TS
    Places the settings of a module in the page, by the rules of model/Placement.ts.

    The elements of the interface (ModuleClass.createFaustInterface) are nested as the groups of the code, for
    what is shown together (the pages of the tabs) and for the styles; none of them has a place of its own. This
    class measures the texts and the controls, once their styles are known, asks for the places, and gives
    each part an absolute one, in the container of the settings.

    A drag of a knob, a modulation or another tab change nothing in it. update() is called again when the fonts
    are loaded, when a display changes its size, or when the widgets shown are not the same (Scope).
*/

import { ControlMeasure, MODULE_CONSTANTS, placement, PlacementElement, Rect } from "../model/Placement";

// What is laid out: the elements of the page, in the groups of the code.
export type LayoutItem =
    | { kind: "control"; element: HTMLElement; vertical: boolean; longest: string }   // longest: the widest text of its value
    | { kind: "row" | "column"; section: HTMLElement; heading: HTMLElement | null; items: LayoutItem[] }
    | { kind: "tabs"; section: HTMLElement; bar: HTMLElement; pages: LayoutItem[] };

const HIDDEN = [".ui-hidden", ".display-off", ".modulation-depth"].join(",");
const TOP = 12;                                 // the space under the title bar
const FADER = { width: 24, height: 120 }, SLIDER = { width: 130, height: 16 };

// The parts of a control.
interface Parts {
    name: HTMLElement | null;
    value: HTMLElement | null;
    body: HTMLElement;
    kind: "knob" | "slider" | "fader" | "bar" | "pill" | "field" | "radios" | "display";
}

function partsOf(element: HTMLElement, vertical: boolean): Parts {
    const get = (selector: string) => element.querySelector<HTMLElement>(selector);
    const has = (name: string) => element.classList.contains(name);
    // a control without a name has the one that Faust makes for it
    const label = get(".label"), value = get(".value");
    const unnamed = label !== null && /^(0x[0-9a-f]+)?$/i.test(label.textContent ?? "");
    if (label && unnamed) label.style.display = "none";
    const name = unnamed ? null : label;
    if (has("display-frame")) return { name: null, value: null, body: element, kind: "display" };
    if (has("control-button")) return { name: null, value: null, body: (get(".pill") ?? get("input"))!, kind: "pill" };
    if (has("control-knob")) return { name, value, body: get("svg.knob")!, kind: "knob" };
    if (has("control-entry")) return { name, value: null, body: get(".entry-box")!, kind: "field" };
    if (has("control-menu")) return { name, value: null, body: get("select")!, kind: "field" };
    if (has("control-radio")) return { name, value: null, body: get(".choice-radios")!, kind: "radios" };
    if (has("display-bar")) return { name, value, body: get(".bar-track")!, kind: "bar" };
    return { name, value, body: get("input[type=range]")!, kind: vertical ? "fader" : "slider" };
}

const px = (v: number) => `${Math.round(v * 100) / 100}px`;

export class InterfaceLayout {
    private fPlates = new Map<HTMLElement, HTMLElement>();
    private fObserved = "";

    // title: the bar above the settings, whose width is the least one of the module
    constructor(private readonly container: HTMLElement, private readonly title: HTMLElement, private readonly items: LayoutItem[]) {
        container.classList.add("placed");
        this.controls(items, (item) => item.element.classList.toggle("control-vertical", item.vertical));
    }

    update(): void {
        const { container } = this;
        if (!container.isConnected) return;
        // the values at their widest, all the parts at their own size
        const values = new Map<HTMLElement, string>();
        this.controls(this.items, (item) => {
            const { value } = partsOf(item.element, item.vertical);
            if (!value || value.querySelector("input")) return;
            values.set(value, value.textContent ?? "");
            value.textContent = item.longest;
        });
        container.classList.add("measuring");
        const least = this.title.offsetWidth;
        const ids = new Map<string, LayoutItem>();
        const root: PlacementElement = { kind: "column", id: "", title: 0, elements: this.elements(this.items, "", ids) };
        container.classList.remove("measuring");
        values.forEach((text, value) => { value.textContent = text; });
        if (least == 0) return;                 // not shown (the Orbit interface): placed when it is
        const wanted = placement(root, MODULE_CONSTANTS);
        const width = Math.max(least, wanted.size.width);
        const places = placement(root, MODULE_CONSTANTS, { width, height: 0 });
        container.style.width = px(width);
        container.style.height = px(TOP + places.size.height);

        for (const [id, item] of ids) {
            if (item.kind == "control") {
                const place = places.controls.get(id)!;
                this.placeControl(item, place, item.element);
            } else if (item.kind == "tabs") {
                const place = places.tabs.get(id)!;
                this.putDown(item.bar, place.bar);
                this.putDown(this.plate(item.section, place.level), place.plate);
            } else {
                const place = places.groups.get(id);
                if (item.heading && place?.title) this.putDown(item.heading, place.title);
                if (item.heading && place?.plate) this.putDown(this.plate(item.section, place.level), place.plate);
            }
        }
    }

    // Updates when what is shown is not the same (called at each frame by the displays: cheap).
    check(state: string): void {
        if (state == this.fObserved) return;
        this.fObserved = state;
        this.update();
    }

    private controls(items: LayoutItem[], f: (item: LayoutItem & { kind: "control" }) => void): void {
        for (const item of items) {
            if (item.kind == "control") f(item);
            else this.controls(item.kind == "tabs" ? item.pages : item.items, f);
        }
    }

    private elements(items: LayoutItem[], path: string, ids: Map<string, LayoutItem>): PlacementElement[] {
        return items.flatMap((item, i): PlacementElement[] => {
            const id = `${path}/${i}`;
            if (item.kind == "control") {
                if (item.element.matches(HIDDEN)) return [];
                ids.set(id, item);
                return [{ kind: "control", id, measure: this.measure(item) }];
            }
            ids.set(id, item);
            if (item.kind == "tabs") {
                const bar = { width: item.bar.offsetWidth, height: item.bar.offsetHeight };
                return [{ kind: "tabs", id, bar, pages: this.elements(item.pages, id, ids) }];
            }
            const title = item.heading ? item.heading.offsetWidth : 0;
            return [{ kind: item.kind, id, title, elements: this.elements(item.items, id, ids) }];
        });
    }

    private measure(item: LayoutItem & { kind: "control" }): ControlMeasure {
        const { name, value, body, kind } = partsOf(item.element, item.vertical);
        const size = kind == "knob" ? { width: 44, height: 44 }
            : kind == "slider" ? SLIDER
            : kind == "bar" ? (item.vertical ? FADER : { width: SLIDER.width, height: 10 })
            : kind == "fader" ? FADER
            : { width: body.offsetWidth + (kind == "display" ? 0 : 1), height: body.offsetHeight };   // rounded: never cut
        const tall = item.vertical && (kind == "fader" || kind == "bar");
        const wide = !item.vertical && (kind == "slider" || kind == "bar");
        return {
            name: name ? name.offsetWidth + 1 : 0,
            body: size, axis: size.height / 2,
            centred: !tall && !(kind == "radios" && item.vertical),
            value: value ? value.offsetWidth + 1 : 0,
            valuePlace: !value ? "none" : wide ? "nameLine" : "below",
            extensible: tall ? "height" : wide ? "width" : "no",
        };
    }

    private placeControl(item: LayoutItem & { kind: "control" }, place: { rect: Rect; name: Rect | null; body: Rect; value: Rect | null; port: { y: number } }, element: HTMLElement): void {
        const { name, value, body, kind } = partsOf(element, item.vertical);
        if (kind == "display") {
            this.putDown(element, place.body);
            return;
        }
        this.putDown(element, place.rect);
        element.dataset.axis = px(place.port.y - place.rect.y);         // the height of its modulation port (PatchView)
        const inside = (e: HTMLElement | SVGElement, r: Rect) => this.put(e, { ...r, x: r.x - place.rect.x, y: r.y - place.rect.y });
        if (name) {
            name.style.visibility = place.name ? "" : "hidden";         // that of a page is on its tab
            if (place.name) inside(name, place.name);
        }
        if (value && place.value) inside(value, place.value);
        // the track of a slider is thinner than its thumb
        const r = place.body;
        if (kind == "slider") inside(body, { x: r.x, y: r.y + r.height / 2 - 1.5, width: r.width, height: 3 });
        else if (kind == "fader") inside(body, { x: r.x + r.width / 2 - 1.5, y: r.y, width: 3, height: r.height });
        else if (kind == "bar" && item.vertical) inside(body, { x: r.x + r.width / 2 - 5, y: r.y, width: 10, height: r.height });
        else inside(body, r);
    }

    // under the title bar
    private putDown(e: HTMLElement, r: Rect): void {
        this.put(e, { ...r, y: r.y + TOP });
    }

    private put(e: HTMLElement | SVGElement, r: Rect): void {
        e.style.left = px(r.x);
        e.style.top = px(r.y);
        e.style.width = px(r.width);
        e.style.height = px(r.height);
    }

    // The tinted area of a group with a title, or of tabs.
    private plate(section: HTMLElement, level: number): HTMLElement {
        let plate = this.fPlates.get(section);
        if (!plate) {
            plate = document.createElement("div");
            section.prepend(plate);
            this.fPlates.set(section, plate);
        }
        plate.className = `ui-plate ui-plate-${Math.min(level, 4)}`;
        return plate;
    }
}
