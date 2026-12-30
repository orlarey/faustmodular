// The circuits written in Documentation/widget-modulation/MODULATION.md are those of src/model/Modulation.ts, to the layout.
import { readFileSync } from "fs";
import path from "path";
import { expect, it } from "vitest";
import { bareCircuit, circuit, modulatedCode, ModulationMode, ModulationSpec } from "../../src/model/Modulation";

const plain = (code: string) => code.replace(/\s+/g, "");
const text = readFileSync(path.resolve(__dirname, "../../Documentation/widget-modulation/MODULATION.md"), "utf8");
const blocks = [...text.matchAll(/```faust\n([\s\S]*?)```/g)].map((m) => plain(m[1]));
const spec = (target: string, mode: ModulationMode, min: number, max: number, exponential = false): ModulationSpec => ({ target, mode, min, max, exponential });

const LEVEL = spec("Level", "modulate", 0, 1), GATE = spec("Gate", "drive", 0, 1), GAIN = spec("Gain", "multiply", 0, 1);
const ALL = [LEVEL, spec("Cutoff", "modulate", 20, 20000, true), spec("Pitch", "add", -1, 1), spec("Freq", "linear", 20, 20000, true), GAIN, GATE, spec("Level", "scale", 0, 1)];

it.each(ALL.map((s) => [`${s.mode} ${s.target}`, s] as const))("the reference gives the circuit of %s", (_, s) => {
    expect(blocks).toContain(plain(bareCircuit(s)));
});

it("the reference gives the bargraphs, and a whole program", () => {
    // the circuit is "(" calculation, report ")"
    expect(blocks).toContain(plain(circuit(LEVEL)).slice(1 + plain(bareCircuit(LEVEL)).length, -1));
    expect(blocks).toContain(plain(circuit(GATE)));
    expect(blocks).toContain(plain(modulatedCode('process = _ * hslider("Gain[mod:mul]", 1, 0, 1, 0.01);', 1, [GAIN])));
});
