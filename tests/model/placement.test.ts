// The placement of the controls of a module (src/model/Placement.ts).
import { describe, expect, it } from "vitest";
import { compareWithQt, qtConstants, readPrograms } from "../helpers/placement";
import { runMeasure } from "../../src/model/CompactBars";
import { ControlMeasure, MODULE_CONSTANTS, placement, PlacementConstants, PlacementElement } from "../../src/model/Placement";

// Other files can be compared, made by taille.cpp: PLACEMENT_QT="a.json b.json" npx vitest run tests/model/placement.test.ts
const files = process.env.PLACEMENT_QT?.split(" ") ?? ["tests/fixtures/placement/qt.json", "tests/fixtures/placement/qt-compact.json"];

describe("the placement, compared with the Qt applications of Faust", () => {
    for (const file of files) {
        it(`gives the sizes and the places of ${file}`, () => {
            const { modules, elements, places, runs, differences } = compareWithQt(readPrograms(file));
            console.log(`${file}: ${modules} modules, ${elements} elements, ${places} places, ${runs} runs, ${differences.length} differences`);
            expect(differences.slice(0, 10)).toEqual([]);
            expect(modules).toBeGreaterThan(50);
            expect(places).toBeGreaterThan(500);
        });
    }

    // the comparison sees a wrong constant, whichever it is
    const programs = readPrograms(files[0]);
    const k = qtConstants(programs);
    const wrong: [string, Partial<PlacementConstants>][] = [
        ["side", { side: k.side + 1 }], ["nameLine", { nameLine: k.nameLine + 1 }], ["valueLine", { valueLine: k.valueLine + 1 }],
        ["gap", { gap: k.gap + 1 }], ["column", { column: k.column + 1 }], ["maxHeight", { maxHeight: k.maxHeight + 3 }],
        ["page", { page: k.page + 1 }], ["titleMargin", { titleMargin: k.titleMargin + 1 }], ["tabsLeft", { tabsLeft: k.tabsLeft + 1 }],
        ["plateTop, level 1", { plateTop: [k.plateTop[0] + 1, k.plateTop[1]] }], ["plateTop, deeper", { plateTop: [k.plateTop[0], k.plateTop[1] + 1] }],
        ["plateBottom, level 1", { plateBottom: [k.plateBottom[0] + 1, k.plateBottom[1]] }],
        ["plateBottom, deeper", { plateBottom: [k.plateBottom[0], k.plateBottom[1] + 1] }],
        ["asideHeight", { asideHeight: k.asideHeight + 1 }], ["asideBody", { asideBody: k.asideBody + 3 }],
    ];
    it.each(wrong)("sees an error on %s", (_, error) => {
        expect(compareWithQt(programs, { ...k, ...error }).differences.length).toBeGreaterThan(0);
    });

    // and an error in a run of compact bargraphs
    const inRun: [string, (run: any, group: any) => void][] = [
        ["the width of a name", (run) => { run.bars[0].name += 400; }], ["the width of a value", (run) => { run.bars[0].value += 400; }],
        ["a scale", (run) => { run.bars[0].scale = !run.bars[0].scale; }], ["the place of a bargraph", (run) => { run.bars[0].at[1] += 2; }],
        ["the place of a value", (run) => { run.bars[0].valueAt[1] += 2; }], ["the bargraphs that are together", (_, group) => { group.program += "."; }],
    ];
    it.runIf(files.length > 1).each(inRun)("sees an error on %s", (_, spoil) => {
        const compact = readPrograms(files[1]);
        const find = (group: any): [any, any] | undefined => {
            for (const e of group.elements ?? []) {
                const found = e.bars?.length > 1 && !e.vertical && e.at && group.type != "tabs" ? [e, group] as [any, any] : find(e);
                if (found) return found;
            }
        };
        const module = compact.modules.find((m) => find(m.tree))!;
        spoil(...find(module.tree)!);
        expect(compareWithQt({ ...compact, modules: [module] }).differences.length).toBeGreaterThan(0);
    });
});

const knob = (id: string, name = 40): PlacementElement => ({
    kind: "control", id, measure: { name, body: { width: 44, height: 44 }, axis: 22, centred: true, value: 30, valuePlace: "below", extensible: "no" },
});
const slider = (id: string, name = 40): PlacementElement => ({
    kind: "control", id, measure: { name, body: { width: 130, height: 16 }, axis: 8, centred: true, value: 30, valuePlace: "nameLine", extensible: "width" },
});
const fader = (id: string): PlacementElement => ({
    kind: "control", id, measure: { name: 30, body: { width: 24, height: 120 }, axis: 60, centred: false, value: 30, valuePlace: "below", extensible: "height" },
});
const row = (id: string, title: number, ...elements: PlacementElement[]): PlacementElement => ({ kind: "row", id, title, elements });
const column = (id: string, title: number, ...elements: PlacementElement[]): PlacementElement => ({ kind: "column", id, title, elements });

describe("the placement of the settings of a module of faustmodular", () => {
    it("puts the ports of a column on the edge of the module", () => {
        const { controls, size } = placement(column("m", 0, slider("a"), slider("b"), knob("c")));
        expect([...controls.values()].map((c) => c.port.x)).toEqual([0, 0, 0]);
        expect(size).toEqual({ width: 160, height: 35 + 10 + 35 + 10 + 83 });
    });

    it("does not move sideways the controls of a row that are grouped, and keeps them on the same lines", () => {
        const names = ["a", "b", "c", "d", "e"];
        const [a, b, c, d, e] = names.map((n, i) => knob(n, 30 + 15 * i));
        const flat = placement(row("m", 0, a, b, c, d, e));
        const grouped = placement(row("m", 0, row("g", 40, a, b), c, row("h", 50, d, row("i", 20, e))));
        expect(grouped.size.width).toBe(flat.size.width);
        for (const n of names) {
            expect(grouped.controls.get(n)!.body.x).toBeCloseTo(flat.controls.get(n)!.body.x, 6);
            expect(grouped.controls.get(n)!.body.y).toBe(grouped.controls.get("a")!.body.y);
        }
    });

    it("never covers a body with the port of a modulation, in the programs drawn at random", () => {
        let compared = 0;
        for (const module of files.flatMap((f) => readPrograms(f).modules)) {
            const pages = new Map<string, string>();
            let count = 0;
            const element = (e: any, page: string): PlacementElement => {
                const id = String(count++);
                const inside = (pageOf: (i: number) => string) => e.elements.map((c: any, i: number) => element(c, pageOf(i)));
                if (e.type == "tabs") return { kind: "tabs", id, bar: { width: e.bar[0], height: e.bar[1] }, pages: inside((i) => `${page}${id}.${i}/`) };
                if (e.type) return { kind: e.type, id, title: e.title, elements: inside(() => page) };
                pages.set(id, page);
                if (e.bars) return { kind: "control", id, measure: runMeasure(e.bars, e.vertical) };
                const { name, axis, centred, value, valuePlace, extensible } = e;
                return { kind: "control", id, measure: { name, axis, centred, value, valuePlace, extensible, body: { width: e.body[0], height: e.body[1] } } };
            };
            const { controls } = placement(element(module.tree, ""));
            for (const [i, { port }] of controls) for (const [j, { body }] of controls) {
                // seen together: the page of one is around the other
                if (!pages.get(i)!.startsWith(pages.get(j)!) && !pages.get(j)!.startsWith(pages.get(i)!)) continue;
                const dx = Math.max(body.x - port.x, 0, port.x - body.x - body.width);
                const dy = Math.max(body.y - port.y, 0, port.y - body.y - body.height);
                compared++;
                expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(MODULE_CONSTANTS.side - 1e-6);
            }
        }
        expect(compared).toBeGreaterThan(1000);
    });

    it("gives the height of its neighbour to a column of vertical sliders, and shares it", () => {
        const tall = column("k", 0, ...["1", "2", "3", "4", "5"].map((n) => knob(n)));
        const { controls, size } = placement(row("m", 0, tall, column("s", 0, fader("a"), fader("b"))));
        const a = controls.get("a")!, b = controls.get("b")!;
        expect(size.height).toBe(5 * 83 + 4 * 10);
        expect(a.rect.height).toBeCloseTo((size.height - 10) / 2, 6);
        expect(b.rect.height).toBeCloseTo(a.rect.height, 6);
        expect(b.value!.y + b.value!.height).toBeCloseTo(size.height, 6);
    });

    it("leaves out the groups without a control, and places the controls of every page", () => {
        expect(placement(row("m", 0, column("empty", 30))).size).toEqual({ width: 0, height: 0 });
        const { controls, groups, tabs } = placement({ kind: "tabs", id: "t", bar: { width: 100, height: 23 }, pages: [knob("a"), column("p", 40, knob("b"), knob("c"))] });
        expect([...controls.keys()]).toEqual(["a", "b", "c"]);
        expect(controls.get("a")!.name).toBeNull();          // it is on the tab
        expect(groups.get("p")!.plate).toBeNull();
        expect(tabs.get("t")!.plate.y).toBe(23);
    });
});
