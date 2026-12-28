// The scene of the first visit (src/documents/Starter.ts): a SineVCO to both inputs of the Output of a new scene, not with ?starter=0 nor when faustcode opens faustmodular.
import { describe, expect, it } from "vitest";
import { STARTER_CODE, starterPatch, starterWanted } from "../../src/documents/Starter";
import { newScene } from "../../src/model/AudioModules";

describe("starter scene", () => {
    it("connects a SineVCO to the left and right outputs", () => {
        const patch = starterPatch(newScene("Untitled", { x: 1200, y: 90 }), { x: 500, y: 300 });
        const sine = patch.modules.find((m) => m.id != "output")!;
        expect(sine).toMatchObject({ name: "SineVCO", x: 500, y: 300, inputs: 0, outputs: 1 });
        expect(sine.code).toContain(STARTER_CODE.trim().split("\n")[0]);
        expect(patch.connections).toEqual([
            { from: { module: sine.id, port: 0 }, to: { module: "output", port: 0 } },
            { from: { module: sine.id, port: 0 }, to: { module: "output", port: 1 } },
        ]);
        expect(patch.modules.map((m) => [m.id, m.name, m.x])).toEqual([["output", "Output", 1200], [sine.id, "SineVCO", 500]]);
    });

    it("is wanted at the first visit, not with ?starter=0 nor from faustcode", () => {
        expect(starterWanted("")).toBe(true);
        expect(starterWanted("?starter=0")).toBe(false);
        expect(starterWanted("?link=faustcode&faustcode=x")).toBe(false);
    });
});
