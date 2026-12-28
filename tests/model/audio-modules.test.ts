// The audio inputs and outputs of a scene as Faust modules (src/model/AudioModules.ts): what a code declares, the scene of a new
// document, the conversion of the files that have a fixed input and a fixed output.
import { describe, expect, it } from "vitest";
import { INPUT_CODE, microphoneInputs, newScene, OUTPUT_CODE, reservedInputs, speakerOutputs, v1AudioModules, withAudioModules } from "../../src/model/AudioModules";
import { normalizePatch } from "../../src/documents/DocumentFormat";
import { unwrapModuleCode, wrapModuleCode } from "../../src/model/ModuleCode";
import { parsePatchV2 } from "../../src/model/PatchFormat";
import { compileJson, renderConstant, widgetAddresses } from "../helpers/faust";

const PLACES = { input: { x: 20, y: 90 }, output: { x: 900, y: 90 } };
const FIXED = { code: "", params: {}, acc: [] };
const osc = { id: "1", kind: "faust", name: "Osc", code: wrapModuleCode("Osc", "process = 0.5;"), x: 100, y: 50, inputs: 1, outputs: 1, params: {}, acc: [] };
const old = (connections: string[], more: any = {}): any => ({
    format: "faustplayground-patch", version: 4, sceneName: "Old", resources: [],
    modules: [{ id: "output", kind: "output", name: "output", x: 1300, y: 400, inputs: 8, outputs: 0, ...FIXED }, { id: "input", kind: "input", name: "input", x: 10, y: 400, inputs: 0, outputs: 8, ...FIXED }, osc],
    connections: connections.map((c) => { const [from, to] = c.split(">").map((e) => { const [module, port] = e.split(":"); return { module, port: Number(port) }; }); return { from, to }; }),
    ...more,
});
const cables = (file: any) => file.connections.map((c: any) => `${c.from.module}:${c.from.port}>${c.to.module}:${c.to.port}`);
const convert = (file: any) => {
    const converted = withAudioModules(file, PLACES);
    return { converted, ...parsePatchV2(normalizePatch(converted)) };
};

describe("the channels a code declares", () => {
    it("are read at the start of a line, or after the group of the module; bounded; not in a comment", () => {
        expect([microphoneInputs(INPUT_CODE), speakerOutputs(INPUT_CODE)]).toEqual([8, 0]);
        expect([microphoneInputs(OUTPUT_CODE), speakerOutputs(wrapModuleCode("Out", OUTPUT_CODE))]).toEqual([0, 8]);
        expect(speakerOutputs('process = vgroup("A",environment{declare speakers "2"; process = _,_;}.process);')).toBe(2);
        expect(speakerOutputs('// declare speakers "2";\nprocess = _;')).toBe(0);
        expect(speakerOutputs('declare speakers "99";')).toBe(32);
        expect(reservedInputs('declare sync "beat; run";\ndeclare microphone "2";')).toBe(4);
    });
});

describe("Input and Output", () => {
    it("Output is transparent at 100 %, its gain is the square of its level; Mute; the pair of channels", async () => {
        const code = wrapModuleCode("Output", OUTPUT_CODE);
        expect(widgetAddresses(await compileJson("o", code))).toEqual(expect.arrayContaining(["/Output/Output/Level", "/Output/Output/Mute", "/Output/Output/Channels"]));
        const render = async (edit: (c: string) => string) => (await renderConstant("o", edit(code), [0.3, -0.7], 2)).map((c) => +c[1].toFixed(6));
        expect(await render((c) => c)).toEqual([0.3, -0.7, 0, 0, 0, 0, 0, 0]);
        expect(await render((c) => c.replace(", 100, 0, 100, 0.1)", ", 50, 0, 100, 0.1)"))).toEqual([0.075, -0.175, 0, 0, 0, 0, 0, 0]);
        expect(await render((c) => c.replace("}]\", 0, 0, 3, 1)", "}]\", 2, 0, 3, 1)"))).toEqual([0, 0, 0, 0, 0.3, -0.7, 0, 0]);
    });
    it("Input gives its pair of channels", async () => {
        const code = wrapModuleCode("Input", INPUT_CODE);
        const mic = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
        expect((await renderConstant("i", code, mic, 1)).map((c) => +c[0].toFixed(6))).toEqual([0.1, 0.2]);
        expect((await renderConstant("i", code.replace("}]\", 0, 0, 3, 1)", "}]\", 3, 0, 3, 1)"), mic, 1)).map((c) => +c[0].toFixed(6))).toEqual([0.7, 0.8]);
    });
});

describe("a file with a fixed input and a fixed output", () => {
    it("gets an Output at the same place, with the same cables; no Input without a cable", () => {
        const { converted, patch } = convert(old(["1:0>output:0", "1:0>output:1"]));
        expect(converted.version).toBe(6);
        expect(patch.getModules().map((m) => [m.id, m.name, m.x, m.y, m.numInputs, m.numOutputs])).toEqual([["1", "Osc", 100, 50, 1, 1], ["output", "Output", 1300, 400, 2, 0]]);
        expect(unwrapModuleCode(patch.getModule("output")!.code)).toEqual({ name: "Output", code: OUTPUT_CODE });
        expect(cables(converted)).toEqual(["1:0>output:0", "1:0>output:1"]);
        expect(converted.resources!.find((r) => r.name == "Output")!.provenance).toEqual({ kind: "builtin", path: "faust-modules/modular/Output.dsp" });
    });
    it("gets an Input if a cable leaves the input, a direct cable from it to the output included", () => {
        const { converted, patch } = convert(old(["input:0>1:0", "input:1>output:0"]));
        expect(patch.getModules().map((m) => m.id)).toEqual(["1", "output", "input"]);
        expect(cables(converted)).toEqual(["input:0>1:0", "input:1>output:0"]);
    });
    it("gets one Output for each pair of channels used, one under the other, with its pair chosen", () => {
        const { converted, patch } = convert(old(["1:0>output:3", "1:0>output:6", "input:4>1:0", "1:0>output:9"]));
        const pair = (id: string) => Object.values(patch.getModule(id)!.params)[0];
        const outputs = patch.getModules().filter((m) => m.name == "Output");
        expect(outputs.map((m) => [m.id, m.y, pair(m.id)])).toEqual([["output", 400, undefined], ["output-2", 880, 1], ["output-4", 1360, 3]]);
        expect(patch.getModules().filter((m) => m.name == "Input").map((m) => [m.id, m.y, pair(m.id)])).toEqual([["input", 400, 2]]);
        expect(cables(converted)).toEqual(["1:0>output-2:1", "1:0>output-4:0", "input:0>1:0"]);       // the 10th channel has no Output
    });
    it("gives the Output another name if a module of the scene has it; the default place if the file has none", () => {
        const file = old([], {});
        file.modules[0].x = file.modules[0].y = 0;
        file.modules.push({ ...osc, id: "2", name: "Output" });
        const { patch } = convert(file);
        expect(patch.getModules().map((m) => [m.id, m.name])).toEqual([["1", "Osc"], ["2", "Output"], ["output", "Output-2"]]);
        expect([patch.getModule("output")!.x, patch.getModule("output")!.y]).toEqual([900, 90]);
    });
    it("leaves the files of the current version as they are", () => {
        const scene = newScene("New", { x: 5, y: 6 });
        expect(withAudioModules(scene, PLACES)).toBe(scene);
        expect(parsePatchV2(normalizePatch(scene)).patch.getModules().map((m) => [m.id, m.name, m.x, m.y])).toEqual([["output", "Output", 5, 6]]);
    });
    it("version 1: an Output, and an Input if a link leaves it", () => {
        expect(v1AudioModules([{ from: "1" }], [], PLACES).map((m) => [m.id, m.name])).toEqual([["output", "Output"]]);
        expect(v1AudioModules([{ from: "input" }], ["Input"], PLACES).map((m) => [m.id, m.name])).toEqual([["output", "Output"], ["input", "Input-2"]]);
    });
});
