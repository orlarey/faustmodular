/*				COMPACTBARS.TS
    The bargraphs with [format:compact], by the rules of « Le format compact des bargraphes »
    (LE-FORMAT-COMPACT.md, in faust-migration), those of the Qt applications of Faust.

    The compact bargraphs that follow each other in a group are a run: horizontal ones in a column, vertical
    ones in a row; elsewhere each one is a run. A run is one control for the placement (model/Placement.ts):

    - horizontal: a line each, the name, the bargraph and the value, in three columns;
    - vertical: a cell each, side by side; the names, the bargraphs and the values are on three lines, those of
      the other controls of the row.

    In a run, a bargraph whose scale is that of the next one does not draw it. Pure functions, without the page.
*/

import type { ControlMeasure, Rect } from "./Placement";
import { metaValue, UIItem } from "./UILayout";

const BAR = 14;                                 // width of a bargraph
const SPACE = 6;                                // beside the names and the values
const LINE = 18, SCALE = 18;                    // from a line to the next one; what a scale adds under a bargraph
const WIDTH = 220, HEIGHT = 170;                // preferred length of a bargraph
const NAME_LINE = 17, VALUE_LINE = 18;

type Bargraph = UIItem & { min?: number; max?: number };

export function isCompact(item: UIItem): boolean {
    const style = metaValue(item, "style")?.trim().toLowerCase();
    return (item.type == "hbargraph" || item.type == "vbargraph") && metaValue(item, "format")?.trim().toLowerCase() == "compact"
        && style != "led" && style != "numerical";
}

// The same marks at the same places: the bounds, the unit and the scale are equal.
export function sameScale(a: Bargraph, b: Bargraph): boolean {
    const text = (item: UIItem, key: string) => (metaValue(item, key) ?? "").trim().toLowerCase();
    return a.min === b.min && a.max === b.max && text(a, "unit") == text(b, "unit") && text(a, "scale") == text(b, "scale");
}

// Which bargraphs of a run draw their scale.
export function scalesOf(run: Bargraph[]): boolean[] {
    return run.map((b, i) => i == run.length - 1 || !sameScale(b, run[i + 1]));
}

// The elements of a group in order, the runs together. bar: the compact bargraph of an element, null for another one.
export function runs<T>(elements: T[], group: "row" | "column", bar: (e: T) => UIItem | null): T[][] {
    const kind = group == "row" ? "vbargraph" : "hbargraph";
    const found: T[][] = [];
    let open = false;                           // the last one is a run that can go on
    for (const e of elements) {
        const joins = bar(e)?.type == kind;
        if (joins && open) found[found.length - 1].push(e);
        else found.push([e]);
        open = joins;
    }
    return found;
}

// The value of a vertical one: three significant digits, without its unit.
export function shortValue(v: number): string {
    const size = Math.abs(v);
    return v.toFixed(size >= 99.95 ? 0 : size >= 9.995 ? 1 : 2);
}

// A bargraph of a run: the widths of its texts (0 without a name), whether it draws its scale, and what a vertical
// one takes on the right of its bar for the numbers.
export interface BarMeasure { name: number; value: number; scale: boolean; numbers: number }
export interface BarPlace { name: Rect | null; bar: Rect; value: Rect }

const largest = (values: number[]) => Math.max(0, ...values);

function columns(bars: BarMeasure[]) {
    const names = largest(bars.map((b) => b.name));
    return { left: names > 0 ? names + SPACE : 0, right: largest(bars.map((b) => b.value)) + SPACE };
}

// The cells of a vertical run: the left of each, and their common width.
function cells(bars: BarMeasure[]): { lefts: number[]; cell: number; width: number } {
    const cell = 2 * Math.ceil((Math.max(BAR, ...bars.map((b) => Math.max(b.name, b.value))) + SPACE) / 2);
    const lefts: number[] = [];
    let x = 0;
    for (const b of bars) {
        lefts.push(x);
        x += cell + (b.scale ? Math.max(0, BAR / 2 + b.numbers - cell / 2) : 0);
    }
    return { lefts, cell, width: x };
}

// What the placement sees of a run.
export function runMeasure(bars: BarMeasure[], vertical: boolean): ControlMeasure {
    if (vertical) {
        const { width } = cells(bars);
        return {
            name: bars.some((b) => b.name > 0) ? width : 0, body: { width, height: HEIGHT }, axis: HEIGHT / 2, centred: false,
            value: width, valuePlace: "below", extensible: "height",
        };
    }
    const { left, right } = columns(bars);
    const height = bars.reduce((h, b, i) => h + (i < bars.length - 1 ? LINE + (b.scale ? SCALE : 0) : BAR + SCALE), 0);
    return { name: 0, body: { width: left + WIDTH + right, height }, axis: BAR / 2, centred: true, value: 0, valuePlace: "none", extensible: "width" };
}

// The place of each part, in the body given to the run.
export function placeRun(bars: BarMeasure[], vertical: boolean, body: Rect): BarPlace[] {
    if (vertical) {
        const { lefts, cell } = cells(bars);
        return bars.map((b, i) => {
            const x = body.x + lefts[i], middle = x + cell / 2;
            const centred = (width: number, y: number, height: number) => ({ x: middle - width / 2, y, width, height });
            // the numbers are drawn beside the bar, out of its rectangle
            return {
                name: b.name > 0 ? centred(b.name, body.y - 2 - NAME_LINE, NAME_LINE) : null,
                bar: centred(BAR, body.y, body.height),
                value: centred(b.value, body.y + body.height + 2, VALUE_LINE),
            };
        });
    }
    const { left, right } = columns(bars);
    let y = body.y;
    return bars.map((b) => {
        const line = (x: number, width: number) => ({ x, y: y + (BAR - NAME_LINE) / 2, width, height: NAME_LINE });
        const place = {
            name: b.name > 0 ? line(body.x, b.name) : null,
            bar: { x: body.x + left, y, width: body.width - left - right, height: BAR + (b.scale ? SCALE : 0) },
            value: line(body.x + body.width - b.value, b.value),
        };
        y += LINE + (b.scale ? SCALE : 0);
        return place;
    });
}
