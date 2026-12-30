// The bargraphs with [format:compact] (model/CompactBars.ts): the runs, the shared scales, the places.
import { describe, expect, it } from "vitest";
import { BarMeasure, isCompact, placeRun, runMeasure, runs, sameScale, scalesOf, shortValue } from "../../src/model/CompactBars";

const bar = (type: string, label: string, min = -70, max = 0, ...meta: Array<Record<string, string>>) =>
    ({ type, label, min, max, meta: [{ format: "compact" }, { unit: "dB" }, ...meta] });
const plain = { type: "hbargraph", label: "plain" };
const measure = (name: number, value: number, scale: boolean, numbers = 0): BarMeasure => ({ name, value, scale, numbers });

describe("compact bargraphs", () => {
    it("are the bargraphs with [format:compact], but not the lights and the numbers", () => {
        expect(isCompact(bar("hbargraph", "a"))).toBe(true);
        expect(isCompact(bar("vbargraph", "a"))).toBe(true);
        expect(isCompact(plain)).toBe(false);
        expect(isCompact(bar("hslider", "a"))).toBe(false);
        expect(isCompact({ ...plain, meta: [{ format: "wide" }] })).toBe(false);
        expect(isCompact(bar("hbargraph", "a", 0, 1, { style: "led" }))).toBe(false);
        expect(isCompact(bar("hbargraph", "a", 0, 1, { style: "numerical" }))).toBe(false);
    });

    it("are in runs: horizontal ones in a column, vertical ones in a row", () => {
        const h = (l: string) => bar("hbargraph", l), v = (l: string) => bar("vbargraph", l);
        const names = (items: any[], group: "row" | "column") => runs(items, group, (i) => isCompact(i) ? i : null).map((r) => r.map((i: any) => i.label).join(""));
        const slider = { type: "hslider", label: "s" };
        expect(names([h("1"), h("2"), slider, h("3"), h("4")], "column")).toEqual(["12", "s", "34"]);
        expect(names([h("1"), h("2")], "row")).toEqual(["1", "2"]);
        expect(names([v("1"), v("2")], "row")).toEqual(["12"]);
        expect(names([v("1"), v("2")], "column")).toEqual(["1", "2"]);
        expect(names([h("1"), v("2"), h("3")], "column")).toEqual(["1", "2", "3"]);
        expect(names([h("1"), plain, h("3")], "column")).toEqual(["1", "plain", "3"]);
    });

    it("draw a scale once when the next one has the same", () => {
        const a = bar("hbargraph", "a"), hz = { ...bar("hbargraph", "f", 0, 2000), meta: [{ unit: "Hz" }] };
        expect(sameScale(a, bar("hbargraph", "b"))).toBe(true);
        expect(sameScale(a, bar("hbargraph", "b", -60))).toBe(false);
        expect(sameScale(a, bar("hbargraph", "b", -70, 0, { scale: "log" }))).toBe(false);
        expect(sameScale(a, { ...a, meta: [] })).toBe(false);
        expect(scalesOf([a, a, a, a])).toEqual([false, false, false, true]);
        expect(scalesOf([a, a, hz, a])).toEqual([false, true, true, true]);
        expect(scalesOf([a])).toEqual([true]);
    });

    it("take a line each, in three columns", () => {
        const run = [measure(20, 50, false), measure(30, 40, true), measure(0, 45, true)];
        const m = runMeasure(run, false);
        expect(m).toMatchObject({ name: 0, valuePlace: "none", axis: 7, extensible: "width", body: { width: 36 + 220 + 56, height: 18 + 36 + 32 } });
        const places = placeRun(run, false, { x: 10, y: 100, width: m.body.width + 80, height: m.body.height });
        expect(places.map((p) => [p.bar.x, p.bar.y, p.bar.width, p.bar.height])).toEqual([[46, 100, 300, 14], [46, 118, 300, 32], [46, 154, 300, 32]]);
        expect(places.map((p) => p.name?.x)).toEqual([10, 10, undefined]);
        expect(places.map((p) => p.value.x + p.value.width)).toEqual([402, 402, 402]);
        expect(places[2].bar.y + places[2].bar.height).toBe(100 + m.body.height);
    });

    it("keep no room for names when none has one", () => {
        expect(runMeasure([measure(0, 50, true)], false).body).toEqual({ width: 276, height: 32 });
    });

    it("take a cell each, side by side, the numbers inside the run", () => {
        const run = [measure(8, 31, false, 28), measure(8, 31, false, 28), measure(8, 31, true, 28)];
        const m = runMeasure(run, true);
        expect(m).toMatchObject({ valuePlace: "below", extensible: "height", body: { width: 3 * 38 + 16, height: 170 } });
        const places = placeRun(run, true, { x: 0, y: 19, width: m.body.width, height: 300 });
        expect(places.map((p) => p.bar)).toEqual([12, 50, 88].map((x) => ({ x, y: 19, width: 14, height: 300 })));
        expect(places[2].bar.x + 14 + 28).toBe(m.body.width);
        expect(new Set(places.map((p) => p.name!.y))).toEqual(new Set([0]));
        expect(new Set(places.map((p) => p.value.y))).toEqual(new Set([321]));
        for (const p of places) expect(p.value.x + p.value.width / 2).toBe(p.bar.x + 7);
    });

    it("write a short value on a vertical one", () => {
        expect([-70, -9.876, 0.5, 99.96, 440, -99.94, 9.996].map(shortValue)).toEqual(["-70.0", "-9.88", "0.50", "100", "440", "-99.9", "10.0"]);
    });
});
