// The utility modules of the modular library (public/faust-modules/modular, Documentation/MODULAR-LIBRARY.md,
// "Les utilitaires"), written after the functions of VCV Fundamental: rendered offline with the compiler and
// options of the application, the buttons driven by widget modulation as in the application.
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import * as fw from "@grame/faustwasm/dist/esm/index.js";
import { FAUST_COMPILE_OPTIONS } from "../../src/FaustOptions";
import { allowedModes, designatesGroup, isModulable, listWidgets, modulatedCode, modulationSpec, ModulationSpec, WidgetDescription, widgetTarget } from "../../src/model/Modulation";
import { wrapModuleCode } from "../../src/model/ModuleCode";
import { compileJson, getCompiler } from "../helpers/faust";

const dir = path.resolve(__dirname, "../../public/faust-modules/modular");
const SR = 48000;
type Signal = (t: number) => number;

async function compiled(code: string) {
    const generator = new fw.FaustMonoDspGenerator();
    await generator.compile(await getCompiler(), "m", code, FAUST_COMPILE_OPTIONS);
    const json = JSON.parse(generator.factory!.json);
    return { generator, json, widgets: listWidgets(json.ui) };
}

function widgetOf(widgets: WidgetDescription[], file: string, label: string): WidgetDescription {
    const widget = widgets.find((w) => w.label.startsWith(label));
    if (!widget) throw new Error(`${file}: no widget ${label}`);
    return widget;
}

// Renders a module for `samples` samples: inputs as functions of the sample index, parameters by label, and
// signals dropped on widgets (the buttons are driven: the signal replaces the button).
async function render(file: string, samples: number, inputs: Signal[] = [], params: Record<string, number> = {}, modulations: Record<string, Signal> = {}): Promise<Float32Array[]> {
    const code = fs.readFileSync(path.join(dir, file), "utf8");
    const base = await compiled(code);
    const specs: ModulationSpec[] = [];
    const signals: Signal[] = [];
    for (const [label, signal] of Object.entries(modulations)) {
        const widget = widgetOf(base.widgets, file, label);
        specs.push(modulationSpec(widget, base.widgets, allowedModes(widget)[0]));
        signals.push(signal);
    }
    const { generator, json, widgets } = specs.length ? await compiled(modulatedCode(code, base.json.inputs, specs)) : base;
    const processor = (await generator.createOfflineProcessor(SR, 512))!;
    for (const [label, value] of Object.entries(params)) processor.setParamValue(widgetOf(widgets, file, label).address, value);
    const all = [...Array.from({ length: base.json.inputs }, (_, i) => inputs[i] ?? (() => 0)), ...signals];
    expect(all).toHaveLength(json.inputs);
    return processor.render(all.map((f) => Float32Array.from({ length: samples }, (_, t) => f(t))), samples);
}

// Gates of `width` samples every `period` samples, the first at `from`.
const pulses = (period: number, width: number, from = 0): Signal => (t) => (t >= from && (t - from) % period < width ? 1 : 0);
// The samples where a 0/1 signal rises.
const rises = (x: Float32Array) => Array.from(x.keys()).filter((t) => x[t] > 0.5 && (t == 0 || x[t - 1] <= 0.5));
// The samples where a 0/1 signal is high, as [start, end) runs.
function runs(x: Float32Array): Array<[number, number]> {
    const result: Array<[number, number]> = [];
    for (let t = 0; t < x.length; t++) {
        if (x[t] > 0.5 && (t == 0 || x[t - 1] <= 0.5)) result.push([t, t]);
        if (x[t] > 0.5) result[result.length - 1][1] = t + 1;
    }
    return result;
}

describe("utility modules", () => {
    it("Slew: a linear glide at a constant rate, or an exponential approach", async () => {
        const step: Signal = (t) => (t < 24000 ? 1 : 0);
        const [lin] = await render("Slew.dsp", 48000, [step], { Rise: 0.1, Fall: 0.2, Shape: 0 });
        expect(lin[2399]).toBeCloseTo(0.5, 3);                   // a unit in 0.1 s: half of it in 50 ms
        expect(lin[6000]).toBeCloseTo(1, 6);
        expect(lin[24000 + 4799]).toBeCloseTo(0.5, 3);           // falling: a unit in 0.2 s
        const [exp] = await render("Slew.dsp", 48000, [step], { Rise: 0.1, Fall: 0.1, Shape: 1 });
        expect(exp[4799]).toBeCloseTo(1 - Math.exp(-1), 3);      // a time constant: 1 - 1/e
    });

    it("Logic: and, or, xor of two gates, and not A", async () => {
        const a = pulses(4800, 2400), b = pulses(9600, 4800);
        const [and, or, xor, notA] = await render("Logic.dsp", 19200, [a, b]);
        for (let t = 0; t < 19200; t += 100) {
            const x = a(t), y = b(t);
            expect([and[t], or[t], xor[t], notA[t]], `sample ${t}`).toEqual([x & y, x | y, x ^ y, 1 - x]);
        }
    });

    it("Compare: max, min, and the gates A>B and A<B", async () => {
        const a: Signal = (t) => Math.sin((2 * Math.PI * t) / 4800), b: Signal = () => 0.2;
        const [mx, mn, above, below] = await render("Compare.dsp", 4800, [a, b]);
        for (let t = 0; t < 4800; t += 37) {
            expect(mx[t]).toBeCloseTo(Math.max(a(t), 0.2), 5);
            expect(mn[t]).toBeCloseTo(Math.min(a(t), 0.2), 5);
            expect(above[t]).toBe(Math.fround(a(t)) > Math.fround(0.2) ? 1 : 0);
            expect(below[t]).toBe(Math.fround(a(t)) < Math.fround(0.2) ? 1 : 0);
        }
    });

    it("Gates: delays and lengthens a gate, with triggers on its edges", async () => {
        const input = pulses(1e9, 480, 4800);                    // 10 ms at 0.1 s
        const [gate, rise, fall] = await render("Gates.dsp", 24000, [input], { Delay: 0.05, Length: 0.2 });
        expect(runs(gate)).toEqual([[7200, 16800]]);             // delayed by 50 ms, 200 ms long
        expect(runs(rise)).toEqual([[7200, 7248]]);              // 1 ms
        expect(runs(fall)).toEqual([[16800, 16848]]);
        const [follow] = await render("Gates.dsp", 24000, [input], { Delay: 0.05, Length: 0 });
        expect(runs(follow)).toEqual([[7200, 7680]]);            // the length of the input
    });

    it("Switch 1 to 4: the input goes to the next output at each clock, Steps wraps", async () => {
        const clock = pulses(4800, 480, 2400);
        const outs = await render("Switch1to4.dsp", 26400, [() => 1], {}, { Clock: clock });
        const active = (t: number) => outs.findIndex((o) => o[t] == 1);
        expect([1200, 4000, 8800, 13600, 18400, 23200].map(active)).toEqual([0, 1, 2, 3, 0, 1]);
        expect(outs.every((o) => o[4000] + 0 <= 1)).toBe(true);
        const two = await render("Switch1to4.dsp", 26400, [() => 1], { Steps: 2 }, { Clock: clock });
        expect([1200, 4000, 8800, 13600].map((t) => two.findIndex((o) => o[t] == 1))).toEqual([0, 1, 0, 1]);
    });

    it("Switch 4 to 1: passes the next input at each clock", async () => {
        const [out] = await render("Switch4to1.dsp", 26400, [() => 0.1, () => 0.2, () => 0.3, () => 0.4], {}, { Clock: pulses(4800, 480, 2400) });
        expect([1200, 4000, 8800, 13600, 18400].map((t) => out[t])).toEqual([0.1, 0.2, 0.3, 0.4, 0.1].map(Math.fround));
    });

    it("Fade: a linear or an equal power crossfade", async () => {
        const [half] = await render("Fade.dsp", 64, [() => 1, () => 0], { Crossfade: 0.5, Law: 0 });
        expect(half[10]).toBeCloseTo(0.5, 6);
        const [quarter] = await render("Fade.dsp", 64, [() => 1, () => 0], { Crossfade: 0.25, Law: 0 });
        expect(quarter[10]).toBeCloseTo(0.75, 6);
        const [power] = await render("Fade.dsp", 64, [() => 1, () => 0], { Crossfade: 0.5, Law: 1 });
        expect(power[10]).toBeCloseTo(Math.SQRT1_2, 6);
    });

    it("Push: a gate while held, a trigger at each press, and Latch", async () => {
        const [gate, trigger] = await render("Push.dsp", 4800, [], { Press: 1 });
        expect(runs(gate)).toEqual([[0, 4800]]);
        expect(runs(trigger)).toEqual([[0, 48]]);
        const [latched] = await render("Push.dsp", 24000, [], { Latch: 1 }, { Press: pulses(9600, 480, 2400) });
        expect(runs(latched)).toEqual([[2400, 12000], [21600, 24000]]);  // on at the first press, off at the second
    });

    it("Random Values: four values held until Randomize, in the chosen range", async () => {
        const held = await render("RandomValues.dsp", 9600, [], { Range: 0 });
        const first = held.map((o) => o[100]);
        held.forEach((o, i) => expect(o.every((v) => v == first[i])).toBe(true));
        expect(new Set(first).size).toBe(4);
        expect(first.every((v) => v >= -1 && v <= 1)).toBe(true);
        const unipolar = await render("RandomValues.dsp", 9600, [], { Range: 1 });
        expect(unipolar.every((o) => o[100] >= 0 && o[100] <= 1)).toBe(true);
        const drawn = await render("RandomValues.dsp", 9600, [], {}, { Randomize: pulses(1e9, 48, 4800) });
        expect(drawn.every((o) => o[4900] != o[100])).toBe(true);
    });

    it("Divider: every second, third, fourth and eighth gate, with its length", async () => {
        const clock = pulses(4800, 480, 240);                     // ten gates in 0.5 s
        const outs = await render("Divider.dsp", 48000, [clock]);
        expect(outs.map((o) => rises(o).length)).toEqual([5, 4, 3, 2]);
        expect(runs(outs[1])).toEqual([0, 3, 6, 9].map((k) => [240 + k * 4800, 240 + k * 4800 + 480]));
    });

    it("AD: attack, decay, the curve, and a trigger at the end", async () => {
        const [env, end] = await render("AD.dsp", 24000, [], { Trigger: 1, Attack: 0.1, Decay: 0.2, Curve: 1 });
        expect(env[2400]).toBeCloseTo(0.5, 4);
        expect(env[4800]).toBeCloseTo(1, 4);
        expect(env[9600]).toBeCloseTo(0.5, 4);
        expect(env[15000]).toBe(0);
        expect(runs(end)).toEqual([[14400, 14448]]);
        const [curved] = await render("AD.dsp", 4800, [], { Trigger: 1, Attack: 0.1, Decay: 0.2, Curve: 2 });
        expect(curved[2400]).toBeCloseTo(0.25, 4);
    });
});

// Power spectral density at f (Hann-windowed periodograms of 4096 samples, averaged, five bins around f), in dB.
function psd(x: Float32Array, f: number, from = 4800): number {
    const N = 4096, k0 = Math.round((f * N) / SR);
    let power = 0, count = 0;
    for (let start = from; start + N <= x.length; start += N) {
        for (let k = k0 - 2; k <= k0 + 2; k++) {
            let re = 0, im = 0;
            for (let i = 0; i < N; i++) {
                const v = x[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
                re += v * Math.cos((2 * Math.PI * k * i) / N);
                im -= v * Math.sin((2 * Math.PI * k * i) / N);
            }
            power += re * re + im * im;
            count++;
        }
    }
    return 10 * Math.log10(power / count);
}

// Slope of the power spectrum in dB per octave, least squares over octaves from 125 Hz to 4 kHz.
function slope(x: Float32Array): number {
    const octaves = [0, 1, 2, 3, 4, 5], db = octaves.map((o) => psd(x, 125 * 2 ** o));
    const mo = 2.5, md = db.reduce((a, v) => a + v, 0) / db.length;
    return octaves.reduce((a, o, i) => a + (o - mo) * (db[i] - md), 0) / octaves.reduce((a, o) => a + (o - mo) ** 2, 0);
}

const rms = (x: Float32Array, from = 4800) => Math.sqrt(x.slice(from).reduce((a, v) => a + v * v, 0) / (x.length - from));

describe("utility modules, second series", () => {
    it("Noise Colors: white, pink, red, violet and blue, by the slope of their spectrum", async () => {
        const outs = await render("NoiseColors.dsp", 48000 * 4, [], { Level: 1 });
        // 0, -3, -6, +6, +3 dB per octave
        [0, -3.01, -6.02, 6.02, 3.01].forEach((expected, i) => expect(Math.abs(slope(outs[i]) - expected), `output ${i}`).toBeLessThan(0.6));
        // white as in Noise (uniform in [-1, 1]); the others with the RMS of the pink
        expect(rms(outs[0])).toBeCloseTo(1 / Math.sqrt(3), 2);
        outs.slice(1).forEach((o, i) => expect(Math.abs(rms(o) / 0.2 - 1), `output ${i + 1}`).toBeLessThan(0.05));
        outs.forEach((o) => expect(o.reduce((a, v) => Math.max(a, Math.abs(v)), 0)).toBeLessThanOrEqual(1));
    }, 120_000);

    it("Shift Register: four successive values of the input, the most recent on 1", async () => {
        const clock = pulses(4800, 480, 240);                     // rising edges at 240, 5040, 9840...
        const ramp: Signal = (t) => t / 48000;
        const outs = await render("ShiftRegister.dsp", 4800 * 5 + 1000, [ramp], {}, { Clock: clock });
        const edges = [0, 1, 2, 3, 4].map((k) => 240 + k * 4800);
        const at = edges[4] + 100;                                 // after the fifth clock
        expect(outs.map((o) => o[at])).toEqual([4, 3, 2, 1].map((k) => Math.fround(edges[k] / 48000)));
        // before the first clock, all at 0; after the first, only 1 is set
        expect(outs.map((o) => o[100])).toEqual([0, 0, 0, 0]);
        expect(outs.map((o) => o[edges[0] + 100])).toEqual([Math.fround(edges[0] / 48000), 0, 0, 0]);
    });

    it("Mid Side: encodes left and right, decodes mid and side, and the width", async () => {
        const [l, r] = [(t: number) => Math.sin(t / 30), (t: number) => 0.5 * Math.cos(t / 17)];
        const t = 2000;
        const [m, s] = await render("MidSide.dsp", t + 1, [l, r]);
        expect(m[t]).toBeCloseTo((l(t) + r(t)) / 2, 6);
        expect(s[t]).toBeCloseTo((l(t) - r(t)) / 2, 6);
        // decoding what was encoded gives left and right back (width 1)
        const mid: Signal = (u) => (l(u) + r(u)) / 2, side: Signal = (u) => (l(u) - r(u)) / 2;
        const [, , left, right] = await render("MidSide.dsp", t + 1, [() => 0, () => 0, mid, side]);
        expect(left[t]).toBeCloseTo(l(t), 6);
        expect(right[t]).toBeCloseTo(r(t), 6);
        // width 0: mono, the mid on both sides; width 2: the side doubled
        const [, , mono] = await render("MidSide.dsp", 24000, [() => 0, () => 0, () => 0.3, () => 0.2], { Width: 0 });
        expect(mono[23999]).toBeCloseTo(0.3, 4);
        const [, , , wide] = await render("MidSide.dsp", 24000, [() => 0, () => 0, () => 0.3, () => 0.2], { Width: 2 });
        expect(wide[23999]).toBeCloseTo(0.3 - 2 * 0.2, 4);
    });

    it("Range: clips, folds or wraps between Min and Max", async () => {
        const values = [-0.9, -0.5, 0, 0.3, 0.5, 0.7, 1.2, 1.9];
        const run = async (mode: number, min = -0.5, max = 0.5) =>
            Array.from((await render("Range.dsp", values.length, [(t) => values[t]], { Min: min, Max: max, Mode: mode }))[0]);
        const close = (actual: number[], expected: number[]) => actual.forEach((v, i) => expect(v, `value ${values[i]}`).toBeCloseTo(expected[i], 5));
        close(await run(0), [-0.5, -0.5, 0, 0.3, 0.5, 0.5, 0.5, 0.5]);
        // fold: reflected at the bounds (period 2)
        close(await run(1), [-0.1, -0.5, 0, 0.3, 0.5, 0.3, -0.2, -0.1]);
        // wrap: back to the other bound (period 1)
        close(await run(2), [0.1, -0.5, 0, 0.3, -0.5, -0.3, 0.2, -0.1]);
        // Min above Max: exchanged
        close(await run(0, 0.5, -0.5), [-0.5, -0.5, 0, 0.3, 0.5, 0.5, 0.5, 0.5]);
        // Min = Max: the bound
        close(await run(1, 0.2, 0.2), values.map(() => 0.2));
    });

    it("SampleHold, track mode: follows the input while the Trigger is high, holds it while it is low", async () => {
        const ramp: Signal = (t) => t / 48000;
        const [held] = await render("SampleHold.dsp", 9600, [ramp], { Mode: 1 }, { Trigger: pulses(4800, 2400, 1000) });
        expect(held[500]).toBe(0);                                             // low from the start: holds 0
        expect(held[2000]).toBeCloseTo(2000 / 48000, 6);                      // high from 1000 to 3400: follows
        expect(held[4000]).toBeCloseTo(3399 / 48000, 6);                      // low: holds the last value
        expect(held[6000]).toBeCloseTo(6000 / 48000, 6);                      // high again from 5800
        // sample mode, unchanged: the value at the rising edge
        const [sampled] = await render("SampleHold.dsp", 9600, [ramp], {}, { Trigger: pulses(4800, 2400, 1000) });
        expect(sampled[2000]).toBeCloseTo(1000 / 48000, 6);
    });
});

// Faust's widget modulation ["X" -> e] also reaches every widget of a group labelled X. A widget may have the
// label of a group of its module (Offset): the application then designates it by a longer path suffix
// (Modulation.widgetTarget), so that modulating it does not modulate its neighbours.
describe("widget and group labels", () => {
    it("Offset: modulating the Offset slider leaves Gain and Transpose as they are", async () => {
        const at = (x: Float32Array) => x[x.length - 1];
        // in = 0.3, Gain 0.5, Transpose 12 st (0.1); m = 0.5 with the depth 1 brings Offset from 0 to 0.5
        const params = { Gain: 0.5, Transpose: 12, depth: 1 };
        const [out] = await render("Offset.dsp", 48000, [() => 0.3], params, { Offset: () => 0.5 });
        expect(at(out)).toBeCloseTo(0.3 * 0.5 + 0.5 + 0.1, 4);
        // without signal, the values of the sliders
        const [rest] = await render("Offset.dsp", 48000, [() => 0.3], params, { Offset: () => 0 });
        expect(at(rest)).toBeCloseTo(0.3 * 0.5 + 0.1, 4);
    });

    it("no modulable widget of the library is designated by a target that also designates a group", async () => {
        const root = path.resolve(__dirname, "../../public/faust-modules");
        const index: Record<string, string[]> = JSON.parse(fs.readFileSync(path.join(root, "index.json"), "utf8"));
        const wrong: string[] = [];
        for (const file of Object.values(index).flat()) {
            const name = path.basename(file, ".dsp");
            const code = wrapModuleCode(name, fs.readFileSync(path.join(root, "..", file), "utf8"));
            const widgets = listWidgets((await compileJson(name, code)).ui);
            for (const widget of widgets.filter(isModulable)) {
                let target: string;
                try { target = widgetTarget(widgets, widget.address); } catch (e) { continue; }   // groups without label
                if (designatesGroup(widgets, target)) wrong.push(`${file}: ${widget.address} as ${target}`);
            }
        }
        expect(wrong).toEqual([]);
    }, 300_000);
});
