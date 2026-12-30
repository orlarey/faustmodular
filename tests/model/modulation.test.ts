// Effective code of modules with widget modulations, compiled and run with libfaust.
import { describe, expect, it } from "vitest";
import * as fw from "@grame/faustwasm/dist/esm/index.js";
import {
    allowedModes, defaultDepthAt, depthWidget, designatesGroup, isDepthAddress, isModulable, supportedModes, listWidgets, ModulationError, ModulationMode, modulatedCode, modulationSpec, WidgetDescription, widgetTarget,
} from "../../src/model/Modulation";
import { FAUST_COMPILE_OPTIONS } from "../../src/FaustOptions";
import { compileJson, getCompiler } from "../helpers/faust";

// Values through the smoothed depth (si.smoo) settle within ~1e-5 in float32: relative tolerance 1e-4.
const close = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-4 * Math.max(1, Math.abs(expected)));

// A module as the playground stores it: its code wrapped in a group named after the module.
const wrap = (name: string, body: string) => `process = vgroup("${name}", environment{\nimport("stdfaust.lib");\n${body}\n}.process);`;

// Two audio inputs: (x1 * gain, x2 * 10); a frequency, a gate, homonym and unlabelled-group widgets.
const MODULE = wrap("M", `process = (*(gain), *(10)) : (_, attach(_, other : hbargraph("seen", 0, 1))) with {
    gain = hslider("gain", 0.5, 0, 1, 0.01);
    other = hgroup("A", hslider("level", 0.5, 0, 1, 0.01)) + hgroup("B", hslider("level", 0.5, 0, 1, 0.01))
          + hslider("freq[unit:Hz]", 440, 20, 20000, 1) + button("gate")
          + hslider("h:[1]/Hand", 0.5, 0, 1, 0.01)
          + hgroup("C", hslider("h:[1]/Twin", 0, 0, 1, 1)) + hgroup("D", hslider("h:[1]/Twin", 0, 0, 1, 1));
};`);

async function widgetsOf(code: string): Promise<WidgetDescription[]> {
    return listWidgets((await compileJson("m", code)).ui);
}

// Compiles `code`, sets parameters (by label), renders constant inputs; returns the last sample of each output.
async function run(code: string, inputs: number[], params: Record<string, number> = {}): Promise<{ inputs: number; out: number[]; widgets: WidgetDescription[] }> {
    const generator = new fw.FaustMonoDspGenerator();
    await generator.compile(await getCompiler(), "m", code, FAUST_COMPILE_OPTIONS);
    const json = JSON.parse(generator.factory!.json);
    const widgets = listWidgets(json.ui);
    const processor = (await generator.createOfflineProcessor(48000, 1024))!;
    for (const [label, v] of Object.entries(params)) {
        processor.setParamValue(widgets.find((w) => w.label == label)!.address, v);
    }
    const length = 48000;     // 1 s: lets si.smoo settle
    const out = processor.render(inputs.map((v) => new Float32Array(length).fill(v)), length);
    return { inputs: json.inputs, out: out.map((channel) => channel[length - 1]), widgets };
}

async function modulated(base: string, numInputs: number, targets: Array<[string, ModulationMode]>): Promise<string> {
    const widgets = await widgetsOf(base);
    return modulatedCode(base, numInputs, targets.map(([label, mode]) => modulationSpec(widgets.find((w) => w.label == label || w.address.endsWith(label))!, widgets, mode)));
}

describe("widget descriptions and Faust targets", () => {
    it("lists the widgets with their source labels, paths, ranges and metadata", async () => {
        const widgets = await widgetsOf(MODULE);
        const freq = widgets.find((w) => w.label == "freq")!;
        expect(freq).toMatchObject({ path: ["M", "freq"], type: "hslider", min: 20, max: 20000, meta: { unit: "Hz" } });
        expect(widgets.find((w) => w.label == "Hand")!.path).toEqual(["M", "0x00", "Hand"]);
    });

    it("designates a widget by its label, or by the shortest unambiguous path suffix", async () => {
        const widgets = await widgetsOf(MODULE);
        const address = (suffix: string) => widgets.find((w) => w.address.endsWith(suffix))!.address;
        expect(widgetTarget(widgets, address("/gain"))).toBe("gain");
        expect(widgetTarget(widgets, address("/A/level"))).toBe("A/level");
        expect(widgetTarget(widgets, address("/B/level"))).toBe("B/level");
        expect(widgetTarget(widgets, address("/Hand"))).toBe("Hand");          // unique: no need of its unnamed group
        // homonyms told apart only by groups above an unnamed group: not designated (conservative)
        expect(() => widgetTarget(widgets, address("/D/0x00/Twin"))).toThrow(ModulationError);
    });

    it("does not designate a widget by a suffix that also designates a group: Faust would modulate the whole group", async () => {
        // a group and a widget with the same label X; Y in the group must not be modulated
        const code = wrap("M", 'process = vgroup("X", hslider("X", 1, 0, 10, 0.01) + hslider("Y", 2, 0, 10, 0.01) * 10);');
        const widgets = await widgetsOf(code);
        const x = widgets.find((w) => w.label == "X")!;
        expect(designatesGroup(widgets, "X")).toBe(true);
        expect(designatesGroup(widgets, "X/X")).toBe(false);
        expect(widgetTarget(widgets, x.address)).toBe("X/X");
        expect(widgetTarget(widgets, widgets.find((w) => w.label == "Y")!.address)).toBe("Y");
        // m = 1, depth 1: X at its maximum (10), Y at its value (2)
        const modulatedX = modulatedCode(code, 0, [modulationSpec(x, widgets, "modulate")]);
        close((await run(modulatedX, [1], { "depth X_X": 1 })).out[0], 10 + 2 * 10);
        // the group of the module (wrapModuleCode) counts too: a widget labelled as its module
        const named = wrap("X", 'process = hslider("X", 1, 0, 10, 0.01) + hslider("Y", 2, 0, 10, 0.01) * 10;');
        const namedWidgets = await widgetsOf(named);
        const namedX = namedWidgets.find((w) => w.label == "X")!;
        expect(widgetTarget(namedWidgets, namedX.address)).toBe("X/X");
        close((await run(modulatedCode(named, 0, [modulationSpec(namedX, namedWidgets, "modulate")]), [1], { "depth X_X": 1 })).out[0], 10 + 2 * 10);
        // the addresses of the widgets do not change
        expect((await run(modulatedX, [0])).widgets.filter((w) => !w.meta.modulation && !w.meta.driven).map((w) => w.address).sort()).toEqual(widgets.map((w) => w.address).sort());
    });

    it("offers one mode per kind of widget (modulate for sliders, drive for buttons), still accepts the others", async () => {
        const widgets = await widgetsOf(MODULE);
        const byLabel = (label: string) => widgets.find((w) => w.label == label)!;
        expect(allowedModes(byLabel("gate"))).toEqual(["drive"]);
        expect(allowedModes(byLabel("gain"))).toEqual(["modulate"]);
        // patches saved before 2.8.0 may have "scale" or "drive" on sliders
        expect(supportedModes(byLabel("gain"))).toEqual(["modulate", "scale", "drive"]);
        expect(modulationSpec(byLabel("gain"), widgets, "scale").mode).toBe("scale");
        expect(modulationSpec(byLabel("freq"), widgets, "modulate").exponential).toBe(true);
        expect(modulationSpec(byLabel("gain"), widgets, "modulate").exponential).toBe(false);
        expect(() => modulationSpec(byLabel("gate"), widgets, "scale")).toThrow(ModulationError);
    });

    it("offers ~ (linear) for the sliders declaring [mod:lin], + for [mod:add]", async () => {
        const widgets = await widgetsOf(wrap("Osc", `process = hslider("freq[unit:Hz][scale:log][mod:lin]", 440, 20, 20000, 0.01) + hslider("p[mod:add]", 0, -1, 1, 0.001) + hslider("f[unit:Hz]", 440, 20, 20000, 1);`));
        const byLabel = (label: string) => widgets.find((w) => w.label == label)!;
        expect(allowedModes(byLabel("freq"))).toEqual(["linear"]);
        expect(supportedModes(byLabel("freq"))).toEqual(["linear", "modulate", "scale", "drive"]);
        expect(allowedModes(byLabel("p"))).toEqual(["add"]);
        expect(allowedModes(byLabel("f"))).toEqual(["modulate"]);          // a frequency without [mod:lin]: exponential
        expect(() => modulationSpec(byLabel("f"), widgets, "linear")).toThrow(ModulationError);
        expect(isDepthAddress("/Osc/deviation_freq")).toBe(true);
        expect(defaultDepthAt("/Osc/deviation_freq")).toBe(1);
    });

    it("offers × (multiply) for the sliders declaring [mod:mul], before + and ±", async () => {
        const widgets = await widgetsOf(wrap("VCA", `process = *(hslider("gain[mod:mul]", 1, 0, 1, 0.01)) + hslider("g2[mod:MUL][unit:pitch]", 0, -1, 1, 0.001);`));
        const byLabel = (label: string) => widgets.find((w) => w.label == label)!;
        expect(allowedModes(byLabel("gain"))).toEqual(["multiply"]);
        expect(supportedModes(byLabel("gain"))).toEqual(["multiply", "modulate", "scale", "drive"]);
        expect(allowedModes(byLabel("g2"))).toEqual(["multiply"]);            // [mod:mul] before [unit:pitch], its value whatever its case
        expect(defaultDepthAt("/VCA/amount_gain")).toBe(1);
    });

    it("offers + for the pitch sliders ([unit:pitch]), only for them", async () => {
        const widgets = await widgetsOf(wrap("VCO", `process = hslider("pitch[unit:pitch]", 0, -1, 1, 0.001) + hslider("gain", 0.5, 0, 1, 0.01);`));
        const byLabel = (label: string) => widgets.find((w) => w.label == label)!;
        expect(allowedModes(byLabel("pitch"))).toEqual(["add"]);
        expect(supportedModes(byLabel("pitch"))).toEqual(["add", "modulate", "scale", "drive"]);
        expect(() => modulationSpec(byLabel("gain"), widgets, "add")).toThrow(ModulationError);
        // the amount of a + modulation is remembered like a depth, its default being 1
        expect(isDepthAddress("/VCO/amount_pitch")).toBe(true);
        expect(defaultDepthAt("/VCO/amount_pitch")).toBe(1);
        expect(defaultDepthAt("/VCO/depth_gain")).toBe(0.5);
    });
});

describe("effective code", () => {
    it("keeps the audio ports first and puts the modulation ports after them", async () => {
        // inputs: x1 = 3, x2 = 4, m = 2 → (3 · 0.5 · 2, 40)
        const code = await modulated(MODULE, 2, [["gain", "scale"]]);
        const r = await run(code, [3, 4, 2]);
        expect(r.inputs).toBe(3);
        expect(r.out[0]).toBeCloseTo(3, 5);
        expect(r.out[1]).toBeCloseTo(40, 5);
    });

    it("± moduler: the slider is the rest position, +1 reaches the maximum and −1 the minimum", async () => {
        // u = D·m bounded to [−1, 1]: w + u·(max − w) if u ≥ 0, w + u·(w − min) if u < 0
        const code = await modulated(MODULE, 2, [["gain", "modulate"]]);
        close((await run(code, [1, 0, 0])).out[0], 0.5);                   // m = 0: the slider value
        close((await run(code, [1, 0, 1])).out[0], 0.75);                  // the default depth 0.5: half the way
        const full = { "depth gain": 1 };
        close((await run(code, [1, 0, 1], full)).out[0], 1);               // depth 1, m = 1: the maximum
        close((await run(code, [1, 0, -1], full)).out[0], 0);              // m = −1: the minimum
        // a slider off centre (0.8): the way up (0.2) and the way down (0.8) are scaled apart
        close((await run(code, [1, 0, 0.5], { gain: 0.8, ...full })).out[0], 0.9);
        close((await run(code, [1, 0, -0.5], { gain: 0.8, ...full })).out[0], 0.4);
        // the depth sets the excursion, live; a negative depth inverts it
        close((await run(code, [1, 0, 1], { gain: 0.8, "depth gain": 0.5 })).out[0], 0.9);
        close((await run(code, [1, 0, 1], { gain: 0.8, "depth gain": -0.25 })).out[0], 0.6);
        close((await run(code, [1, 0, 3], { gain: 0.8 })).out[0], 1);      // beyond ±1 (3 · 0.5): bounded
        // the depth slider is marked, and cannot itself be modulated
        const depth = (await run(code, [1, 0, 0])).widgets.find((w) => w.label == "depth gain")!;
        expect(depth.meta).toMatchObject({ modulation: "gain" });
        expect(isModulable(depth)).toBe(false);
    });

    it("± moduler a frequency: the same in octaves, w·(max/w)^u or w·(w/min)^u", async () => {
        const osc = wrap("Osc", `process = hslider("freq[unit:Hz]", 440, 20, 20000, 1);`);
        const code = await modulated(osc, 0, [["freq", "modulate"]]);
        // In float32 the smoothed depth (si.smoo) settles ~1e-5 short of 1, an error that the exponent
        // multiplies by ln(max/w) ≈ 3.8: relative tolerance 3e-4 (0.5 cent).
        const near = (actual: number, expected: number) => expect(Math.abs(actual / expected - 1)).toBeLessThan(3e-4);
        near((await run(code, [0], { "depth freq": 1 })).out[0], 440);
        near((await run(code, [0.5], { "depth freq": 1 })).out[0], 440 * Math.sqrt(20000 / 440));     // half the octaves up to the maximum
        near((await run(code, [-0.25], { "depth freq": 1 })).out[0], 440 * (440 / 20) ** -0.25);
        near((await run(code, [1], { "depth freq": 1 })).out[0], 20000);
        near((await run(code, [-1], { "depth freq": 1 })).out[0], 20);
    });

    it("+ additionner: w + A·m, the slider a transposition, whatever its position (amount 1 by default)", async () => {
        const vco = wrap("VCO", `process = hslider("pitch[unit:pitch]", 0, -1, 1, 0.001);`);
        const code = await modulated(vco, 0, [["pitch", "add"]]);
        close((await run(code, [0.3])).out[0], 0.3);
        close((await run(code, [0.3], { pitch: 0.2 })).out[0], 0.5);
        close((await run(code, [-0.25], { pitch: 0.6 })).out[0], 0.35);
        close((await run(code, [0.3], { pitch: 0.2, "amount pitch": 0.5 })).out[0], 0.35);
        close((await run(code, [0.3], { pitch: 0.2, "amount pitch": -1 })).out[0], -0.1);
        close((await run(code, [0.9], { pitch: 0.5 })).out[0], 1);          // kept in the slider's range
        const amount = (await run(code, [0])).widgets.find((w) => w.label == "amount pitch")!;
        expect(amount.meta).toMatchObject({ modulation: "pitch" });
        expect(isModulable(amount)).toBe(false);
    });

    it("~ linear: w·(1 + D·m), D from −10 to 10 (1 by default), through zero down to −max", async () => {
        const osc = wrap("Osc", `process = hslider("freq[unit:Hz][scale:log][mod:lin]", 440, 20, 20000, 0.01);`);
        const code = await modulated(osc, 0, [["freq", "linear"]]);
        close((await run(code, [0])).out[0], 440);
        close((await run(code, [0.5])).out[0], 660);
        close((await run(code, [-0.5])).out[0], 220);
        close((await run(code, [0.5], { "deviation freq": 4 })).out[0], 1320);
        close((await run(code, [-0.5], { "deviation freq": 4 })).out[0], -440);       // below the minimum of the slider
        close((await run(code, [1], { "deviation freq": 10, freq: 5000 })).out[0], 20000);
        close((await run(code, [-1], { "deviation freq": 10, freq: 5000 })).out[0], -20000);
        const deviation = (await run(code, [0])).widgets.find((w) => w.label == "deviation freq")!;
        expect([deviation.min, deviation.max]).toEqual([-10, 10]);
        expect(isModulable(deviation)).toBe(false);
    });

    it("× multiplier: w·(1 − D + D·m), the slider the maximum gain (amount 1 by default), bounded", async () => {
        const vca = wrap("VCA", `process = *(hslider("gain[mod:mul]", 1, 0, 1, 0.01));`);
        const code = await modulated(vca, 1, [["gain", "multiply"]]);
        // inputs: the audio (1), then the modulation (an envelope)
        close((await run(code, [1, 0.5])).out[0], 0.5);                               // w = 1: the envelope
        close((await run(code, [1, 0.5], { gain: 0.4 })).out[0], 0.2);                // w·m
        close((await run(code, [1, 0], { gain: 0.4 })).out[0], 0);                    // closed when the envelope is
        close((await run(code, [1, 0], { gain: 0.4, "amount gain": 0.5 })).out[0], 0.2);   // down to (1 − D)·w
        close((await run(code, [1, 1], { gain: 0.4, "amount gain": 0.5 })).out[0], 0.4);
        close((await run(code, [1, 0.3], { gain: 0.4, "amount gain": 0 })).out[0], 0.4);   // D = 0: the slider alone
        close((await run(code, [1, 3], { gain: 0.8 })).out[0], 1);                    // kept in the slider's range
        close((await run(code, [1, -1], { gain: 0.8 })).out[0], 0);
        const amount = (await run(code, [0, 0])).widgets.find((w) => w.label == "amount gain")!;
        expect([amount.min, amount.max, amount.meta.modulation]).toEqual([-1, 1, "gain"]);
        expect(isModulable(amount)).toBe(false);
    });

    it("× doser: w·m; ⇐ piloter: clip(m), the widget staying in the interface", async () => {
        expect((await run(await modulated(MODULE, 2, [["gain", "scale"]]), [1, 0, 0.3])).out[0]).toBeCloseTo(0.15, 5);
        const drive = await modulated(MODULE, 2, [["gain", "drive"]]);
        expect((await run(drive, [1, 0, 0.3])).out[0]).toBeCloseTo(0.3, 5);
        expect((await run(drive, [1, 0, -2])).out[0]).toBeCloseTo(0, 5);
        expect((await run(drive, [1, 0, 0])).widgets.some((w) => w.label == "gain")).toBe(true);
    });

    it("drives a gate with a signal", async () => {
        const synth = wrap("Synth", `process = button("gate");`);
        const code = await modulated(synth, 0, [["gate", "drive"]]);
        expect((await run(code, [1])).out[0]).toBe(1);
        expect((await run(code, [0])).out[0]).toBe(0);
    });

    it("combines several modulations, one port each, in their order", async () => {
        // ports: x1, x2, m1 (± on A/level), m2 (× on gain); output 0 = x1 · gain · m2
        const code = await modulated(MODULE, 2, [["/A/level", "modulate"], ["gain", "scale"]]);
        const r = await run(code, [2, 1, 0.4, 0.5]);
        expect(r.inputs).toBe(4);
        expect(r.out[0]).toBeCloseTo(2 * 0.5 * 0.5, 5);
        expect(r.widgets.filter((w) => w.meta.modulation).map((w) => w.label)).toEqual(["depth A_level"]);
    });

    it("matches labels written with spaces before their metadata (library modules)", async () => {
        // as in SOscillator: "Frequency [unit:Hz] [acc:0 1 -10 0 10]"
        const osc = wrap("Oscillator", `process = hslider("Frequency [unit:Hz] [acc:0 1 -10 0 10]", 300, 70, 2400, 0.01);`);
        const code = await modulated(osc, 0, [["/Frequency", "drive"]]);
        close((await run(code, [500])).out[0], 500);
    });

    it("names the depth of a modulation after its widget: unchanged when another modulation is removed", async () => {
        const widgets = await widgetsOf(MODULE);
        const spec = (suffix: string) => modulationSpec(widgets.find((w) => w.address.endsWith(suffix))!, widgets, "modulate");
        const depths = async (specs: ReturnType<typeof spec>[]) =>
            listWidgets((await compileJson("m", modulatedCode(MODULE, 2, specs))).ui).filter((w) => w.meta.modulation).map((w) => w.address).sort();
        const both = await depths([spec("/gain"), spec("/B/level")]);
        expect(both).toEqual(["/M/B/depth_B_level", "/M/depth_gain"]);
        expect(await depths([spec("/B/level")])).toEqual(["/M/B/depth_B_level"]);
        const compiled = listWidgets((await compileJson("m", modulatedCode(MODULE, 2, [spec("/gain")]))).ui);
        expect(depthWidget(compiled, spec("/gain"))!.address).toBe("/M/depth_gain");
    });

    it("leaves a module without modulation unchanged", () => {
        expect(modulatedCode(MODULE, 2, [])).toBe(MODULE);
    });
});
