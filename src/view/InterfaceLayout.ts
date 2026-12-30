/*				INTERFACELAYOUT.TS
    Places the settings of a module in the page, by the rules of model/Placement.ts.

    The elements of the interface (ModuleClass.createFaustInterface) are nested as the groups of the code, for
    what is shown together (the pages of the tabs) and for the styles; none of them has a place of its own. This
    class measures the texts and the controls, once their styles are known, asks for the places, and gives
    each part an absolute one, in the container of the settings.

    A drag of a knob, a modulation or another tab change nothing in it. update() is called again when the fonts
    are loaded, when a display changes its size, or when the widgets shown are not the same (Scope).
*/

import { meters } from "./Meter";
import { ModuleView } from "../Modules/ModuleView";
import { BarMeasure, placeRun, runMeasure, runs, scalesOf } from "../model/CompactBars";
import { ControlMeasure, MODULE_CONSTANTS, placement, PlacementElement, Rect } from "../model/Placement";
import { UIItem } from "../model/UILayout";

// longest: the widest text of its value; compact: a bargraph with [format:compact]
type ControlItem = { kind: "control"; element: HTMLElement; vertical: boolean; longest: string; compact?: UIItem };
// The compact bargraphs that follow each other: one control for the placement (model/CompactBars.ts)
interface Run { kind: "run"; items: ControlItem[]; bars: BarMeasure[] }

// What is laid out: the elements of the page, in the groups of the code.
export type LayoutItem =
    | ControlItem
    | { kind: "row" | "column"; section: HTMLElement; heading: HTMLElement | null; items: LayoutItem[] }
    | { kind: "tabs"; section: HTMLElement; bar: HTMLElement; pages: LayoutItem[] };

const HIDDEN = [".ui-hidden", ".display-off", ".modulation-depth"].join(",");
// The sizes of the controls of the Modular look (css/Modular.css)
const SIZES = {
    knob: { width: 60, height: 60 }, slider: { width: 170, height: 38 }, fader: { width: 44, height: 170 },
    button: { width: 36, height: 36 }, key: { width: 32, height: 32 },
};

// The parts of a control.
interface Parts {
    name: HTMLElement | null;
    value: HTMLElement | null;
    body: HTMLElement;
    kind: "knob" | "slider" | "fader" | "bar" | "button" | "key" | "field" | "radios" | "display";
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
    if (has("control-checkbox")) return { name, value: null, body: get(".led")!, kind: "key" };
    if (has("control-button")) return { name, value: null, body: get("input")!, kind: "button" };
    if (has("control-knob")) return { name, value, body: get("svg.knob")!, kind: "knob" };
    if (has("control-entry")) return { name, value: null, body: get(".entry-box")!, kind: "field" };
    if (has("control-menu")) return { name, value: null, body: get("select")!, kind: "field" };
    if (has("control-radio")) return { name, value: null, body: get(".choice-radios")!, kind: "radios" };
    if (has("display-bar")) return { name, value, body: get(".bar-track")!, kind: "bar" };
    return { name, value, body: get(".fader")!, kind: vertical ? "fader" : "slider" };
}

// The space on both sides of the settings. The ports of the modulations of a column are on its edge: on the vertical axis
// of the audio jacks
const SIDE = ModuleView.PORT_SIDE;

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
        const ids = new Map<string, LayoutItem | Run>();
        const root: PlacementElement = { kind: "column", id: "", title: 0, elements: this.elements(this.items, "column", "", ids) };
        container.classList.remove("measuring");
        values.forEach((text, value) => { value.textContent = text; });
        if (least == 0) return;                 // not shown (the Orbit interface): placed when it is
        const wanted = placement(root, MODULE_CONSTANTS);
        const width = Math.max(least, wanted.size.width + 2 * SIDE);
        const places = placement(root, MODULE_CONSTANTS, { width: width - 2 * SIDE, height: 0 });
        container.style.width = px(width);
        container.style.height = px(places.size.height);

        for (const [id, item] of ids) {
            if (item.kind == "control") {
                const place = places.controls.get(id)!;
                this.placeControl(item, place, item.element);
            } else if (item.kind == "run") {
                this.placeRun(item, places.controls.get(id)!);
            } else if (item.kind == "tabs") {
                const place = places.tabs.get(id)!;
                this.putIn(item.bar, place.bar);
                this.putIn(this.plate(item.section, place.level), place.plate);
            } else {
                const place = places.groups.get(id);
                if (item.heading && place?.title) this.putIn(item.heading, place.title);
                if (item.heading && place?.plate) this.putIn(this.plate(item.section, place.level), place.plate);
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

    private elements(items: LayoutItem[], group: "row" | "column" | "tabs", path: string, ids: Map<string, LayoutItem | Run>): PlacementElement[] {
        const shown = items.filter((item) => item.kind != "control" || !item.element.matches(HIDDEN));
        const compact = (item: LayoutItem) => item.kind == "control" ? item.compact ?? null : null;
        const together = group == "tabs" ? shown.map((item) => [item]) : runs(shown, group, compact);
        return together.map((same, i): PlacementElement => {
            const id = `${path}/${i}`, item = same[0];
            if (compact(item)) {
                // the name of a page is on its tab
                const run = this.run(same as ControlItem[], group != "tabs");
                ids.set(id, run);
                return { kind: "control", id, measure: runMeasure(run.bars, run.items[0].vertical) };
            }
            if (item.kind == "control") {
                ids.set(id, item);
                return { kind: "control", id, measure: this.measure(item) };
            }
            ids.set(id, item);
            if (item.kind == "tabs") {
                const bar = { width: item.bar.offsetWidth, height: item.bar.offsetHeight };
                return { kind: "tabs", id, bar, pages: this.elements(item.pages, "tabs", id, ids) };
            }
            const title = item.heading ? item.heading.offsetWidth : 0;
            return { kind: item.kind, id, title, elements: this.elements(item.items, item.kind, id, ids) };
        });
    }

    private run(items: ControlItem[], named: boolean): Run {
        const scales = scalesOf(items.map((item) => item.compact!));
        const bars = items.map((item, i) => {
            const { name, value } = partsOf(item.element, item.vertical);
            return {
                name: name && named ? name.offsetWidth + 1 : 0, value: value!.offsetWidth + 1, scale: scales[i],
                numbers: item.vertical ? meters.get(item.element)!.numbers() : 0,
            };
        });
        return { kind: "run", items, bars };
    }

    private placeRun(run: Run, place: { body: Rect }): void {
        const vertical = run.items[0].vertical;
        placeRun(run.bars, vertical, place.body).forEach((bar, i) => {
            const { element } = run.items[i];
            const { name, value, body } = partsOf(element, vertical);
            const parts = [bar.bar, bar.value, ...(bar.name ? [bar.name] : [])];
            const x = Math.min(...parts.map((r) => r.x)), y = Math.min(...parts.map((r) => r.y));
            this.putIn(element, {
                x, y, width: Math.max(...parts.map((r) => r.x + r.width)) - x, height: Math.max(...parts.map((r) => r.y + r.height)) - y,
            });
            const inside = (e: HTMLElement, r: Rect) => this.put(e, { ...r, x: r.x - x, y: r.y - y });
            if (name) name.style.visibility = bar.name ? "" : "hidden";
            if (name && bar.name) inside(name, bar.name);
            inside(value!, bar.value);
            inside(body, bar.bar);
            const meter = meters.get(element)!;
            meter.scaled = run.bars[i].scale;
            meter.layout(bar.bar.width, bar.bar.height);
        });
    }

    private measure(item: LayoutItem & { kind: "control" }): ControlMeasure {
        const { name, value, body, kind } = partsOf(item.element, item.vertical);
        const meter = kind == "bar" ? meters.get(item.element)!.size() : null;
        const size = meter ?? (kind in SIZES ? SIZES[kind as keyof typeof SIZES] : { width: body.offsetWidth + (kind == "display" ? 0 : 1), height: body.offsetHeight });   // rounded: never cut
        const tall = item.vertical && (kind == "fader" || kind == "bar");
        const wide = !item.vertical && (kind == "slider" || kind == "bar");
        const text = name ? name.offsetWidth + 1 : 0;
        return {
            name: text,
            // a list of check boxes has their names on the right
            aside: kind == "key" ? 2 * MODULE_CONSTANTS.side + 34 + text : undefined,
            body: { width: size.width, height: size.height }, axis: meter ? meter.axis : size.height / 2,
            centred: !tall && !(kind == "radios" && item.vertical),
            value: value ? value.offsetWidth + 1 : 0,
            valuePlace: !value ? "none" : wide ? "nameLine" : "below",
            extensible: tall ? "height" : wide ? "width" : "no",
        };
    }

    private placeControl(item: LayoutItem & { kind: "control" }, place: { rect: Rect; name: Rect | null; body: Rect; value: Rect | null; port: { y: number } }, element: HTMLElement): void {
        const { name, value, body, kind } = partsOf(element, item.vertical);
        if (kind == "display") {
            this.putIn(element, place.body);
            return;
        }
        this.putIn(element, place.rect);
        element.dataset.axis = px(place.port.y - place.rect.y);         // the height of its modulation port (PatchView)
        const inside = (e: HTMLElement | SVGElement, r: Rect) => this.put(e, { ...r, x: r.x - place.rect.x, y: r.y - place.rect.y });
        if (name) {
            name.style.visibility = place.name ? "" : "hidden";         // that of a page is on its tab
            if (place.name) inside(name, place.name);
        }
        if (value && place.value) inside(value, place.value);
        inside(body, place.body);
        const { width, height } = place.body;
        if (kind == "bar") meters.get(element)?.layout(width, height);
        // the slider itself, not seen, over its drawing: the places of its thumb are those of the cap
        const range = element.querySelector<HTMLElement>("input[type=range]");
        if (range && kind == "slider") inside(range, { ...place.body, x: place.body.x + 4, width: width - 8 });
        if (range && kind == "fader") inside(range, { ...place.body, y: place.body.y + 4, height: height - 8 });
    }

    private putIn(e: HTMLElement, r: Rect): void {
        this.put(e, { ...r, x: r.x + SIDE });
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
