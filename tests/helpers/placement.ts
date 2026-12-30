// The programs drawn at random by placement/taille.cpp (faust-migration), with the sizes read in a Qt application
// of Faust and the places of its widgets, compared with src/model/Placement.ts.
import { readFileSync } from "node:fs";
import type { UIItem } from "../../src/model/UILayout";
import { BarMeasure, placeRun, runMeasure, runs } from "../../src/model/CompactBars";
import { ControlMeasure, MODULE_CONSTANTS, placement, PlacementConstants, PlacementElement, Rect } from "../../src/model/Placement";

type Box = [number, number, number, number];

interface QtNode {
    hint: [number, number];
    at?: Box;                       // absent in the pages that are not shown
    // a group or tabs
    type?: "row" | "column" | "tabs";
    title?: number;
    bar?: [number, number];
    elements?: QtNode[];
    // a control
    name: number;
    body: [number, number];
    axis: number;
    centred: boolean;
    value: number;
    valuePlace: ControlMeasure["valuePlace"];
    extensible: ControlMeasure["extensible"];
    aside?: number;
    bodyAt?: Box;
    nameAt?: Box;
    valueAt?: Box;
    axisAt?: number;                // of a button or a check box, painted by one widget
    // a run of compact bargraphs, and in a group the compact bargraphs of the program: h, v, or . for another element
    vertical?: boolean;
    bars?: (BarMeasure & { at?: Box; nameAt?: Box; valueAt?: Box })[];
    program?: string;
}

export interface QtPrograms {
    qt: string;
    valueLine: number;
    modules: { content: [number, number]; room: [number, number]; tree: QtNode }[];
}

export const readPrograms = (file: string): QtPrograms => JSON.parse(readFileSync(file, "utf8"));

// The constants of the Modular style of Qt. The line of the values depends on the font.
export const qtConstants = (programs: QtPrograms): PlacementConstants => ({ ...MODULE_CONSTANTS, side: 7, valueLine: programs.valueLine });

// Differences allowed: Qt rounds a place to the pixel, then the one of what is inside.
const SIDEWAYS = 2, UPRIGHT = 1.01;

export interface Comparison { modules: number; elements: number; places: number; runs: number; differences: string[] }

export function compareWithQt(programs: QtPrograms, k: PlacementConstants = qtConstants(programs)): Comparison {
    const result: Comparison = { modules: 0, elements: 0, places: 0, runs: 0, differences: [] };
    programs.modules.forEach((module, index) => {
        const nodes = new Map<string, QtNode>();
        const element = (n: QtNode, id: string): PlacementElement => {
            nodes.set(id, n);
            const elements = () => n.elements!.map((c, i) => element(c, `${id}.${i}`));
            if (n.type == "tabs") return { kind: "tabs", id, bar: { width: n.bar![0], height: n.bar![1] }, pages: elements() };
            if (n.type) return { kind: n.type, id, title: n.title!, elements: elements() };
            if (n.bars) return { kind: "control", id, measure: runMeasure(n.bars, n.vertical!) };
            const { name, axis, centred, value, valuePlace, extensible, aside } = n;
            return { kind: "control", id, measure: { name, axis, centred, value, valuePlace, extensible, aside, body: { width: n.body[0], height: n.body[1] } } };
        };
        const placed = placement(element(module.tree, "m"), k, { width: module.room[0], height: module.room[1] });
        result.modules++;
        const check = (id: string, what: string, ours: number, qt: number, tolerance: number) => {
            if (!(Math.abs(ours - qt) <= tolerance + 1e-6)) result.differences.push(`module ${index}, ${id}, ${what}: ${ours}, ${qt} in Qt`);
        };
        check("m", "width of the settings", placed.size.width, module.content[0], 0);
        check("m", "height of the settings", placed.size.height, module.content[1], 0);
        for (const [id, n] of nodes) {
            // the bargraphs that are together are those of the program that follow each other
            if (n.program !== undefined && n.type != "tabs") {
                const bar = (c: string) => c == "." ? null : { type: `${c}bargraph` } as UIItem;
                const together = runs([...n.program], n.type!, bar).map((r) => r.length);
                const qt = n.elements!.map((c) => c.bars?.length ?? 1);
                if (String(together) != String(qt)) result.differences.push(`module ${index}, ${id}, runs: ${together}, ${qt} in Qt`);
            }
            if (id == "m") continue;
            result.elements++;
            const size = placed.preferred.get(id);
            check(id, "preferred width", size?.width ?? NaN, n.hint[0], 0);
            check(id, "preferred height", size?.height ?? NaN, n.hint[1], 0);
            if (!n.at) continue;
            const same = (what: string, r: Rect | null | undefined, qt: Box) => {
                result.places++;
                check(id, `left of ${what}`, r?.x ?? NaN, qt[0], SIDEWAYS);
                check(id, `right of ${what}`, r ? r.x + r.width : NaN, qt[0] + qt[2], SIDEWAYS);
                check(id, `top of ${what}`, r?.y ?? NaN, qt[1], UPRIGHT);
                check(id, `bottom of ${what}`, r ? r.y + r.height : NaN, qt[1] + qt[3], UPRIGHT);
            };
            if (n.type) {
                same("the group", (placed.groups.get(id) ?? placed.tabs.get(id))?.rect, n.at);
                continue;
            }
            const c = placed.controls.get(id)!;
            if (n.bars) {
                result.runs++;
                placeRun(n.bars, n.vertical!, c.body).forEach((place, i) => {
                    const bar = n.bars![i];
                    // a vertical bargraph of Qt has the place of the numbers on both sides
                    const [x, y, width, height] = bar.at!;
                    same(`bargraph ${i}`, place.bar, n.vertical ? [x + width / 2 - 7, y, 14, height] : [x, y, width, height]);
                    const text = (what: string, r: Rect | null, qt: Box) => {
                        if (!r) return;
                        const end = n.vertical ? 0.5 : 0;
                        check(id, `side of ${what} ${i}`, r.x + end * r.width, qt[0] + end * qt[2], SIDEWAYS);
                        check(id, `top of ${what} ${i}`, r.y, qt[1], UPRIGHT);
                        result.places++;
                    };
                    text("name", place.name, bar.nameAt!);
                    text("value", place.value, bar.valueAt!);
                });
                continue;
            }
            // Qt gives the box of a text more than the width of the text: its middle, or the end it is written from
            const text = (what: string, r: Rect | null, qt: Box | undefined, end: number) => {
                check(id, `presence of ${what}`, Number(r !== null), Number(qt !== undefined), 0);
                if (!r || !qt) return;
                result.places++;
                const at = n.extensible == "width" ? end : 0.5;
                check(id, `side of ${what}`, r.x + at * r.width, qt[0] + at * qt[2], SIDEWAYS);
                check(id, `top of ${what}`, r.y, qt[1], UPRIGHT);
            };
            if (n.bodyAt) {
                same("the body", c.body, n.bodyAt);
                text("the name", c.name, n.nameAt, 0);
                text("the value", c.value, n.valueAt, 1);
            } else {
                result.places++;
                // the box of a check box with its name on the right starts 19 px before the middle of its body
                const aside = n.aside !== undefined && n.at[3] == k.asideHeight;
                check(id, "middle of the body", c.body.x + c.body.width / 2, n.at[0] + (aside ? 19 : n.at[2] / 2), SIDEWAYS);
                check(id, "axis of the body", c.port.y, n.axisAt!, UPRIGHT);
            }
        }
    });
    return result;
}
