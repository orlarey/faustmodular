// The light of a modulated setting (src/model/ModulationLight.ts): rules L1 to L3 of Documentation/MODULATION-FEEDBACK-SPEC.md.
import { describe, expect, it } from "vitest";
import { hueOf, ModulationExtent, reachOf } from "../../src/model/ModulationLight";
import type { ModulationMode, ModulationSpec } from "../../src/model/Modulation";
import { fractionOf, sliderRange } from "../../src/model/SliderScale";

const unit = sliderRange({ min: 0, max: 1, step: 0.01 }), hz = sliderRange({ min: 20, max: 20000, step: 1, meta: [{ scale: "log" }] });
const close = (a: { from: number; to: number } | null, from: number, to: number) => { expect(a!.from).toBeCloseTo(from, 9); expect(a!.to).toBeCloseTo(to, 9); };

// A setting under a signal: the value at the end of each block (375 per second), reported every 6 blocks with its extremes.
class Played {
    readonly extent: ModulationExtent;
    time = 1000;
    private fBlock = 0;
    constructor(private fSignal: (t: number) => number, range = unit) { this.extent = new ModulationExtent(range); }
    set signal(signal: (t: number) => number) { this.fSignal = signal; }
    // the lowest and the highest ends of the arc seen in this time (s), and the narrowest and the widest arc
    play(seconds: number): { low: number[]; high: number[]; width: number[] } {
        const seen = { low: [Infinity, -Infinity], high: [Infinity, -Infinity], width: [Infinity, -Infinity] };
        const see = (r: number[], x: number) => { r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); };
        for (let i = 0; i < seconds * 62.5; i++) {
            const values = Array.from({ length: 6 }, () => this.fSignal(++this.fBlock / 375));
            this.time += 16;
            this.extent.report(values[5], { min: Math.min(...values), max: Math.max(...values) }, this.time);
            const light = this.extent.light(0.5)!;
            see(seen.low, light.low); see(seen.high, light.high); see(seen.width, light.high - light.low);
        }
        return seen;
    }
}
const lfo = (f: number, depth = 0.3, centre = 0.5) => (t: number) => centre + depth * Math.sin(2 * Math.PI * f * t);
// a noise always the same
const noise = (t: number) => { const x = Math.sin(t * 91234.567) * 43758.5453; return 2 * (x - Math.floor(x)) - 1; };

describe("the light", () => {
    it("goes from the setting to a still value, on both sides; the point is at the value", () => {
        const at = (value: number, set: number, range = unit) => { const p = new Played(() => value, range); p.play(1); return p.extent.light(set); };
        expect(at(0.7, 0.4)).toEqual({ from: 0.4, to: 0.7, low: 0.7, high: 0.7, at: 0.7, point: 1 });
        expect(at(0.1, 0.4)).toMatchObject({ from: 0.1, to: 0.4, at: 0.1 });
        expect(at(3, 0.4)).toMatchObject({ from: 0.4, to: 1, at: 1 });
        // the scale of the setting
        expect(at(2000, 1 / 3, hz)!.to).toBeCloseTo(2 / 3, 9);
        expect(fractionOf(hz, 200)).toBeCloseTo(1 / 3, 9);
        expect(fractionOf(hz, -440)).toBe(0);
        expect(fractionOf(sliderRange({ min: 1, max: 1, step: 1 }), 1)).toBe(0);
    });
    it("ignores what is not a number, and is off without a report", () => {
        const extent = new ModulationExtent(unit);
        expect(extent.light(0.4)).toBeNull();
        extent.report(NaN, undefined, 0);
        expect(extent.light(0.4)).toBeNull();
        extent.report(0.5, undefined, 16);
        extent.report(Infinity, { min: 0, max: 1 }, 32);
        expect(extent.light(0.4)).toMatchObject({ from: 0.4, to: 0.5, at: 0.5 });
        extent.clear();
        expect(extent.light(0.4)).toBeNull();
    });
    it("fades its point when the value goes too fast to be followed", () => {
        const point = (f: number) => { const p = new Played(lfo(f)); p.play(1 / f + 1); return p.extent.light(0.5)!.point; };
        expect(point(0.2)).toBeGreaterThan(0.8);
        expect(point(440)).toBe(0);
    });
});

describe("the arc of a modulation", () => {
    it("goes from the trough to the peak and stays there, for a signal slow or fast", () => {
        for (const f of [0.05, 0.1, 0.3, 1, 5, 20, 440, 3001]) {
            const p = new Played(lfo(f));
            p.play(Math.max(4, 2 / f));
            const { low, high } = p.play(Math.max(4, 2 / f));
            expect(low[0], `${f} Hz`).toBeGreaterThan(0.2 - 1e-9); expect(low[1], `${f} Hz`).toBeLessThan(0.2 + 0.006);
            expect(high[1], `${f} Hz`).toBeLessThan(0.8 + 1e-9); expect(high[0], `${f} Hz`).toBeGreaterThan(0.8 - 0.006);
        }
    });
    it("holds under the tremors of a slow signal, and between the notes of an envelope", () => {
        const slow = new Played((t) => lfo(0.1)(t) + 0.015 * Math.sin(2 * Math.PI * 7 * t) + 0.003 * noise(t));
        slow.play(20);
        expect(slow.play(20).width[0]).toBeGreaterThan(0.58);
        // a note every 8 s
        const notes = new Played((t) => 0.2 + 0.6 * Math.exp(-(t % 8) / 0.3));
        notes.play(9);
        expect(notes.play(24).width[0]).toBeGreaterThan(0.57);
    });
    it("shows at once what goes beyond", () => {
        const p = new Played(lfo(1, 0.1));
        p.play(4);
        p.signal = () => 0.95;
        expect(p.play(0.016).high[1]).toBeCloseTo(0.95, 9);
    });
    it("narrows when the signal does, after its next turns", () => {
        const p = new Played(lfo(0.5));
        p.play(8);
        p.signal = lfo(0.5, 0.1);
        p.play(8);
        const { width } = p.play(4);
        expect(width[1]).toBeLessThan(0.201); expect(width[0]).toBeGreaterThan(0.195);
    });
    it("starts again from the value when something is set, the depth being smoothed", () => {
        const p = new Played(lfo(0.1));
        p.play(20);
        p.extent.touch(p.time);
        const settling = p.play(0.3);
        expect(settling.width[1]).toBeLessThan(0.03);
        expect(p.play(12).width[1]).toBeGreaterThan(0.59);
        // a sound keeps its arc while it is set
        const sound = new Played(lfo(440));
        sound.play(1);
        sound.extent.touch(sound.time);
        expect(sound.play(0.3).width[0]).toBeGreaterThan(0.5);
    });
    it("closes after 12 s without a movement, not before", () => {
        const p = new Played(lfo(1));
        p.play(4);
        p.signal = () => 0.6;
        expect(p.play(11.5).width[0]).toBeGreaterThan(0.59);
        p.play(1);
        expect(p.play(1).width).toEqual([0, 0]);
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
