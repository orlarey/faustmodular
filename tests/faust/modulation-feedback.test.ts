// The value a modulation gives a setting, reported by hidden bargraphs beside the signal (src/model/Modulation.ts).
import { describe, expect, it } from "vitest";
import { circuit, modulatedCode, ModulationMode, ModulationSpec } from "../../src/model/Modulation";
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
                if (s.mode == "drive") continue;
                expect(all.value({ driven: "X", extent: "low" })!, where).toBeLessThanOrEqual(out[out.length - 1]);
                expect(all.value({ driven: "X", extent: "high" })!, where).toBeGreaterThanOrEqual(out[out.length - 1]);
            }
        }
    });

    it("has the extremes of a fast signal, at a multiple of the rate of the interface too", async () => {
        const s = spec("modulate"), effective = modulatedCode(code(0.4), 0, [s]);
        // reported at the end of blocks of 128 samples, 375 per second: 375 Hz always gives the same value there
        for (const f of [100, 375, 3000]) {
            const r = await render(effective, sine(f), 38400);
            expect(r.value({ driven: "X", extent: "low" })!, `${f} Hz`).toBeGreaterThanOrEqual(0.2 - 1e-6);
            expect(r.value({ driven: "X", extent: "low" })!, `${f} Hz`).toBeLessThan(0.2 + 0.1);
            expect(r.value({ driven: "X", extent: "high" })!, `${f} Hz`).toBeGreaterThan(0.7 - 0.1);
        }
    });

    it("comes back in about 150 ms, and after a signal that was not a number", async () => {
        const s = spec("modulate"), effective = modulatedCode(code(0.4), 0, [s]);
        const pulse = (samples: number) => render(effective, (_, i) => i < 9600 ? 1 : 0, 9600 + samples);
        // the value goes from 0.7 to 0.4 at once
        expect((await pulse(128)).value({ driven: "X", extent: "high" })!).toBeGreaterThan(0.65);
        expect((await pulse(7200)).value({ driven: "X", extent: "high" })!).toBeLessThan(0.4 + 0.05 * 0.3 + 1e-3);
        const wrong = await render(effective, (_, i) => i < 1000 ? NaN : 1, 12000);
        for (const extent of ["low", "high"]) expect(wrong.value({ driven: "X", extent })!).toBeCloseTo(0.7, 1);
    });

    it("does not collide with the settings of the module", async () => {
        const two = 'import("stdfaust.lib");\nprocess = hslider("X",0,0,1,0.1) + hslider("low X",0,0,1,0.1) + hslider("driven",0,0,1,0.1);';
        const r = await render(modulatedCode(two, 0, ["X", "low X"].map((target) => ({ ...spec("modulate"), target }))), () => 1, 128);
        expect(r.widgets.filter((w) => "driven" in w.meta).length).toBe(6);
        expect(circuit(spec("drive"))).not.toContain("extent");
    });
});
