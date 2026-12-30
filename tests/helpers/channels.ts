// The modules of the library that may have several channels, each with 2, 3 and 8 of them: every channel gives what the module
// of one channel gives for the same sound, its bargraphs too, and the settings are the same.
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { expect } from "vitest";
import * as fw from "@grame/faustwasm/dist/esm/index.js";
import { canHaveChannels, effectiveCode } from "../../src/model/Channels";
import { wrapModuleCode } from "../../src/model/ModuleCode";
import { isModulable, listWidgets, modulationSpec, ModulationSpec } from "../../src/model/Modulation";
import { getCompiler, TEST_OPTIONS } from "./faust";

const ROOT = path.resolve(__dirname, "../../public/faust-modules");
const RATE = 48000, LENGTH = 4096;

interface Bar { path: string; index: number; value: number }
interface Result { inputs: number; outputs: number; ui: any[]; settings: string[]; bars: Bar[]; sound: Float32Array[] }

const signal = (c: number) => Float32Array.from({ length: LENGTH }, (_, i) => (0.02 + 0.11 * c) * Math.sin(2 * Math.PI * (150 + 390 * c) * i / RATE) + 0.05 * c);

async function run(code: string, inputs: Float32Array[]): Promise<Result> {
    const generator = new fw.FaustMonoDspGenerator();
    if (!await generator.compile(await getCompiler(), "FaustDSP", code, TEST_OPTIONS)) throw new Error("compilation failed");
    const json = JSON.parse((generator as any).factory.json), processor: any = await generator.createOfflineProcessor(RATE, 128);
    const sound = processor.render(inputs.slice(0, json.inputs), LENGTH).map((s: Float32Array) => s.slice());
    const dsp = processor.fDSPCode ?? processor, settings: string[] = [], bars: Bar[] = [];
    const walk = (items: any[], labels: string[]) => items.forEach((w) => {
        if (w.items) walk(w.items, [...labels, w.label]);
        else if (/bargraph/.test(w.type)) bars.push({ path: [...labels, w.label].join("/"), index: w.index, value: dsp.fInstance.api.getParamValue(dsp.fDSP, w.index) });
        else settings.push(w.address);
    });
    walk(json.ui, []);
    return { inputs: json.inputs, outputs: json.outputs, ui: json.ui, settings: settings.sort(), bars, sound };
}

// The bargraphs without a name, that the compiler numbers one by one: in the order of the memory, those of the first channel
// come first.
const unnamed = (bars: Bar[]) => bars.filter((b) => /\/[hv]bargraph\d+$/.test(b.path)).sort((a, b) => a.index - b.index);

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(b));

// Checks one module out of `parts`; gives how many modules and bargraphs were compared.
export async function checkChannels(part: number, parts: number): Promise<{ modules: number; bars: number; modulated: number }> {
    const count = { modules: 0, bars: 0, modulated: 0 };
    const files = readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory())
        .flatMap((d) => readdirSync(path.join(ROOT, d.name)).filter((f) => f.endsWith(".dsp")).map((f) => path.join(d.name, f))).sort();
    for (const file of files.filter((_, i) => i % parts == part)) {
        const user = readFileSync(path.join(ROOT, file), "utf8"), name = path.basename(file, ".dsp"), code = wrapModuleCode(name, user);
        const factory = await (await getCompiler()).createMonoDSPFactory("FaustDSP", code, TEST_OPTIONS);
        const { inputs, outputs, ui } = JSON.parse(factory!.json);
        if (!canHaveChannels(code, inputs, outputs)) continue;
        count.modules++;
        const widgets = listWidgets(ui), knob = widgets.find((w) => isModulable(w) && w.type == "hslider");
        const specs: ModulationSpec[][] = [[]];
        if (knob) specs.push([modulationSpec(knob, widgets, "modulate")]);
        for (const [k, spec] of specs.entries()) {
            const modulation = spec.map(() => new Float32Array(LENGTH).fill(0.1));
            const alone: Result[] = [];
            for (let c = 0; c < 8; c++) alone.push(await run(effectiveCode(code, 1, 1, spec), [signal(c), ...modulation]));
            // the modulated ones with two channels only: the circuit does not depend on their number
            for (const n of k == 0 ? [2, 3, 8] : [2]) {
                const where = `${file}, ${n} channels${k ? ", modulated" : ""}`;
                const all = await run(effectiveCode(code, n, n, spec), [...Array.from({ length: n }, (_, c) => signal(c)), ...modulation]);
                expect([all.inputs, all.outputs], where).toEqual([n + spec.length, n]);
                expect(all.settings, where).toEqual(alone[0].settings);
                if (k) count.modulated++;
                for (let c = 0; c < n; c++) {
                    const wrong = all.sound[c].findIndex((x, i) => !near(x, alone[c].sound[0][i]) && !(Number.isNaN(x) && Number.isNaN(alone[c].sound[0][i])));
                    expect(wrong, `${where}: output ${c + 1}`).toBe(-1);
                    for (const bar of alone[c].bars) {
                        // the channel of a bargraph is its number in the group the compiler makes; one that does not depend on the sound is shared
                        const rank = unnamed(alone[c].bars).indexOf(bar), row = unnamed(alone[c].bars).length;
                        const own = rank >= 0 ? unnamed(all.bars)[c * row + rank]
                            : all.bars.find((b) => b.path == `${bar.path}/${c + 1}`) ?? all.bars.find((b) => b.path == bar.path);
                        expect(own && near(own.value, bar.value), `${where}: ${bar.path} ${c + 1}: ${own?.value} for ${bar.value}`).toBe(true);
                        count.bars++;
                    }
                }
            }
        }
    }
    return count;
}
