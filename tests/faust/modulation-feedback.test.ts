// The value a modulation gives a setting, reported by a hidden bargraph beside the signal (src/model/Modulation.ts).
import { describe, expect, it } from "vitest";
import { modulatedCode, ModulationMode, ModulationSpec } from "../../src/model/Modulation";
import { bare, RATE, render, same } from "../helpers/feedback";

const MODES: ModulationMode[] = ["modulate", "add", "linear", "multiply", "scale", "drive"];
// the output of the module is the value it uses
const code = (init: number, min = 0, max = 1) => `import("stdfaust.lib");\nprocess = hslider("X", ${init}, ${min}, ${max}, 0.001);`;
const spec = (mode: ModulationMode, min = 0, max = 1, exponential = false): ModulationSpec => ({ target: "X", mode, min, max, exponential });
const sine = (f: number) => (_: number, i: number) => Math.sin(2 * Math.PI * f * i / RATE);

describe("the value reported by a modulation", () => {
    it("is the one the module uses, for each mode, the sound the same with the bargraphs and without", async () => {
        const specs = [...MODES.map((m) => spec(m)), spec("modulate", 20, 20000, true), spec("linear", -5, 3)];
        for (const s of specs) {
            const effective = modulatedCode(code(s.min + 0.4 * (s.max - s.min), s.min, s.max), 0, [s]);
            for (const input of [() => 0.3, () => 0, sine(3), sine(440)]) {
                const all = await render(effective, input, 6144), out = all.sound[0], where = `${s.mode} ${s.min} ${s.max}`;
                expect(same(all.sound, (await render(bare(effective, [s]), input, 6144)).sound), where).toBe(true);
                expect(all.value({ driven: "X" }), where).toBe(out[out.length - 1]);
            }
        }
    });

    it("comes back after a signal that was not a number", async () => {
        const wrong = await render(modulatedCode(code(0.4), 0, [spec("modulate")]), (_, i) => i < 1000 ? NaN : 1, 12000);
        expect(wrong.value({ driven: "X" })!).toBeCloseTo(0.7, 4);
    });

    it("does not collide with the settings of the module", async () => {
        const two = 'import("stdfaust.lib");\nprocess = hslider("X",0,0,1,0.1) + hslider("Y",0,0,1,0.1) + hslider("driven",0,0,1,0.1);';
        const r = await render(modulatedCode(two, 0, ["X", "Y"].map((target) => ({ ...spec("modulate"), target }))), () => 1, 128);
        expect(r.widgets.filter((w) => "driven" in w.meta).length).toBe(2);
    });
});
