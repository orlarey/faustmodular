// The value a modulation reports: rendering a module with the bargraphs of its modulations, and without them.
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { expect } from "vitest";
import * as fw from "@grame/faustwasm/dist/esm/index.js";
import { canHaveChannels, effectiveCode } from "../../src/model/Channels";
import { wrapModuleCode } from "../../src/model/ModuleCode";
import { allowedModes, bareCircuit, circuit, depthKey, isModulable, listWidgets, modulatedCode, modulationSpec, ModulationSpec, WidgetDescription } from "../../src/model/Modulation";
import { compileJson, getCompiler, TEST_OPTIONS } from "./faust";

const ROOT = path.resolve(__dirname, "../../public/faust-modules");
export const RATE = 48000;

export interface Rendered { sound: Float32Array[]; widgets: WidgetDescription[]; value(meta: Record<string, string>): number | undefined }

export async function render(code: string, input: (channel: number, sample: number) => number, length: number, options = TEST_OPTIONS): Promise<Rendered> {
    const generator = new fw.FaustMonoDspGenerator();
    if (!await generator.compile(await getCompiler(), "FaustDSP", code, options)) throw new Error("compilation failed");
    const json = JSON.parse((generator as any).factory.json), processor: any = await generator.createOfflineProcessor(RATE, 128);
    const inputs = Array.from({ length: json.inputs }, (_, c) => Float32Array.from({ length }, (_, i) => input(c, i)));
    const sound = processor.render(inputs, length).map((s: Float32Array) => s.slice());
    const dsp = processor.fDSPCode ?? processor, bars: Array<{ meta: Record<string, string>; index: number }> = [];
    const walk = (items: any[]) => items.forEach((w) => w.items ? walk(w.items) : /bargraph/.test(w.type) && bars.push({ meta: Object.assign({}, ...(w.meta ?? [])), index: w.index }));
    walk(json.ui);
    return {
        sound, widgets: listWidgets(json.ui),
        value: (meta) => {
            const bar = bars.find((b) => b.meta.driven == meta.driven);
            return bar && dsp.fInstance.api.getParamValue(dsp.fDSP, bar.index);
        },
    };
}

// The same code without the bargraphs.
export const bare = (code: string, specs: ModulationSpec[]) => specs.reduce((text, spec) => {
    expect(text).toContain(circuit(spec));
    return text.replace(circuit(spec), () => bareCircuit(spec));
}, code);

export const same = (a: Float32Array[], b: Float32Array[]) => a.length == b.length && a.every((s, c) => s.every((x, i) => Object.is(x, b[c][i])));

// All the settings of a module of the library modulated together, one module out of `parts`: the sound is the same with
// the bargraphs and without, and each setting has its own.
export async function checkFeedback(part: number, parts: number): Promise<{ programs: number; settings: number; unreachable: number; rounded: number }> {
    const count = { programs: 0, settings: 0, unreachable: 0, rounded: 0 };
    const files = readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory())
        .flatMap((d) => readdirSync(path.join(ROOT, d.name)).filter((f) => f.endsWith(".dsp")).map((f) => path.join(d.name, f))).sort();
    const different: string[] = [];
    for (const file of files.filter((_, i) => i % parts == part)) {
        const name = path.basename(file, ".dsp"), code = wrapModuleCode(name, readFileSync(path.join(ROOT, file), "utf8"));
        const json = await compileJson("FaustDSP", code), widgets = listWidgets(json.ui);
        // Faust reads the "/" of a name as a path, and does not know the names the compiler gives (0x00): a modulation
        // finds no such widget, and has no effect
        const unreachable = (w: WidgetDescription) => w.label.includes("/") || /^0x[0-9a-f]+$/.test(w.label);
        const modulable = widgets.filter((w) => isModulable(w) && !unreachable(w));
        count.unreachable += widgets.filter((w) => isModulable(w) && unreachable(w)).length;
        const specs = modulable.map((w) => modulationSpec(w, widgets, allowedModes(w)[0]));
        if (specs.length == 0) continue;
        for (const channels of canHaveChannels(code, json.inputs, json.outputs) ? [1, 2] : [0]) {
            const effective = channels ? effectiveCode(code, channels, channels, specs) : modulatedCode(code, json.inputs, specs);
            const input = (c: number, i: number) => 0.4 * Math.sin(0.01 * (c + 1) * i);
            const [with_, without] = [await render(effective, input, 1024), await render(bare(effective, specs), input, 1024)];
            // the compiler may add in another order: a rounding, that is not there in double precision
            if (!same(with_.sound, without.sound)) {
                const double = `${TEST_OPTIONS} -double`;
                const [a, b] = [await render(effective, input, 1024, double), await render(bare(effective, specs), input, 1024, double)];
                const gap = Math.max(...a.sound.map((s, c) => s.reduce((m, x, i) => Math.max(m, Math.abs(x - b.sound[c][i])), 0)));
                const peak = Math.max(...b.sound.map((s) => s.reduce((m, x) => Math.max(m, Math.abs(x)), 0)));
                if (gap <= 1e-7 * peak) count.rounded++; else different.push(`${file}, ${channels}: ${gap}, for a peak of ${peak}`);
            }
            for (const spec of specs) {
                expect(with_.widgets.filter((w) => w.meta.driven == depthKey(spec)).length, `${file}, ${channels}: ${spec.target}`).toBe(1);
                count.settings++;
            }
            count.programs++;
        }
    }
    expect(different).toEqual([]);
    return count;
}
