// The light of a modulated setting (src/model/ModulationLight.ts): rules L1 to L3 of Documentation/MODULATION-FEEDBACK-SPEC.md.
import { describe, expect, it } from "vitest";
import { hueOf, lightOf, reachOf, Reading } from "../../src/model/ModulationLight";
import type { ModulationMode, ModulationSpec } from "../../src/model/Modulation";
import { fractionOf, sliderRange } from "../../src/model/SliderScale";

const unit = sliderRange({ min: 0, max: 1, step: 0.01 }), hz = sliderRange({ min: 20, max: 20000, step: 1, meta: [{ scale: "log" }] });
const still = (value: number): Reading => ({ value, low: value, high: value });
const close = (a: { from: number; to: number } | null, from: number, to: number) => { expect(a!.from).toBeCloseTo(from, 9); expect(a!.to).toBeCloseTo(to, 9); };

describe("the light", () => {
    it("goes from the setting to the value, on both sides; the point is at the value", () => {
        expect(lightOf(unit, 0.4, [still(0.7)])).toEqual({ from: 0.4, to: 0.7, low: 0.7, high: 0.7, at: 0.7, point: 1 });
        expect(lightOf(unit, 0.4, [still(0.1)])).toMatchObject({ from: 0.1, to: 0.4, at: 0.1 });
    });
    it("covers what a fast value reaches, without a point", () => {
        expect(lightOf(unit, 0.4, [{ value: 0.55, low: 0.15, high: 0.7 }])).toMatchObject({ from: 0.15, to: 0.7, point: 0 });
        expect(lightOf(unit, 0.4, [{ value: 0.5, low: 0.375, high: 0.5 }])!.point).toBeCloseTo(0.5, 9);
    });
    it("keeps the extremes of the last readings, the point following the last one only", () => {
        const light = lightOf(unit, 0.4, [still(0.9), still(0.5), still(0.45)])!;
        expect(light).toMatchObject({ from: 0.4, to: 0.9, at: 0.45, point: 1 });
    });
    it("stays on the course, ignores what is not a number, and is off without a reading", () => {
        expect(lightOf(unit, 0.4, [{ value: 3, low: -2, high: 3 }])).toMatchObject({ from: 0, to: 1, at: 1 });
        expect(lightOf(unit, 0.4, [still(0.5), still(NaN), still(Infinity)])).toMatchObject({ to: 0.5, at: 0.5 });
        expect(lightOf(unit, 0.4, [])).toBeNull();
        expect(lightOf(unit, 0.4, [still(NaN)])).toBeNull();
    });
    it("follows the scale of the setting", () => {
        expect(fractionOf(hz, 200)).toBeCloseTo(1 / 3, 9);
        expect(lightOf(hz, 1 / 3, [still(2000)])!.to).toBeCloseTo(2 / 3, 9);
        expect(fractionOf(hz, -440)).toBe(0);
        expect(fractionOf(sliderRange({ min: 1, max: 1, step: 1 }), 1)).toBe(0);
    });
});

describe("the range a signal can reach", () => {
    const spec = (mode: ModulationMode, min = 0, max = 1, exponential = false): ModulationSpec => ({ target: "x", mode, min, max, exponential });
    it("is that of the circuit, for each mode", () => {
        close(reachOf(spec("modulate"), unit, 0.4, 0.5), 0.2, 0.7);
        close(reachOf(spec("modulate"), unit, 0.4, -0.5), 0.2, 0.7);
        close(reachOf(spec("modulate", 20, 20000, true), hz, 200, 0.5), 1 / 6, 2 / 3);
        close(reachOf(spec("add"), unit, 0.4, 0.1), 0.3, 0.5);
        close(reachOf(spec("add"), unit, 0.4, 1), 0, 1);
        close(reachOf(spec("linear"), unit, 0.4, 0.5), 0.2, 0.6);
        close(reachOf(spec("multiply"), unit, 0.8, 0.25), 0.6, 0.8);
        close(reachOf(spec("multiply"), unit, 0.4, -1), 0.4, 0.8);
        expect(reachOf(spec("drive"), unit, 0.4, 1)).toBeNull();
    });
});

it("the hue is that of the cables, amber if they differ, none without a cable", () => {
    expect(hueOf(["control"])).toBe("control");
    expect(hueOf(["audio", "audio"])).toBe("audio");
    expect(hueOf(["audio", "control"])).toBe("mixed");
    expect(hueOf([])).toBeNull();
});
