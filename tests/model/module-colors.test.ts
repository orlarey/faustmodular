// The colours of the modules (src/model/ModuleColors.ts): the palette, its contrasts, and which colour a cap has.
import { describe, expect, it } from "vitest";
import { capColors, capVariables, contrast, declaredColors, declaredInCode, HUES, moduleVariables, PALETTE, PANEL_GREYS, panelVariables, pointerColor, toLab, withoutColors } from "../../src/model/ModuleColors";
import { parseView } from "../../src/model/PatchFormat";
import { compileJson } from "../helpers/faust";

// the table of the specification: cap, panel, names, values
const TABLE = {
    red: ["#c1121f", "#fee1de", "#3c1613", "#7c3530"], orange: ["#d9660a", "#fce3d7", "#3a1905", "#793b13"],
    yellow: ["#e5b100", "#f2e8d1", "#302100", "#664900"], green: ["#1f7a3f", "#dbf0de", "#072b13", "#195d30"],
    turquoise: ["#0c7c86", "#d1f0f3", "#002b31", "#005d68"], blue: ["#1254a8", "#dceaff", "#0f2340", "#284e84"],
    violet: ["#6a3fb0", "#ebe5fc", "#271c3c", "#55417e"], pink: ["#d6336c", "#fde1e6", "#3a151f", "#7a3447"],
};

describe("the palette", () => {
    it("gives the shades of the specification", () => {
        expect(HUES).toEqual(Object.keys(TABLE));
        for (const hue of HUES) {
            const v = panelVariables(hue);
            expect([PALETTE[hue], v["--mod-0"], v["--mod-ink"], v["--mod-quiet"]], hue).toEqual(TABLE[hue]);
        }
    });

    it("keeps the lightness of the greys", () => {
        for (const hue of HUES) for (const [name, grey] of Object.entries({ ...PANEL_GREYS.material, ...PANEL_GREYS.ink })) {
            // a shade out of the sRGB gamut is brought back in it
            expect(Math.abs(toLab(panelVariables(hue)[name])[0] - toLab(grey)[0]), `${hue} ${name}`).toBeLessThan(0.02);
        }
    });

    it("can be read: the names, the values down to the fourth level of groups, the mark of the caps", () => {
        for (const hue of HUES) {
            const v = panelVariables(hue);
            expect(contrast(v["--mod-ink"], v["--mod-0"]), hue).toBeGreaterThan(12.5);
            expect(contrast(v["--mod-quiet"], v["--mod-0"]), hue).toBeGreaterThan(6.2);
            expect(contrast(v["--mod-quiet"], v["--mod-3"]), hue).toBeGreaterThan(4.5);
            expect(contrast(pointerColor(hue), PALETTE[hue]), hue).toBeGreaterThan(3);
        }
        expect(HUES.filter((h) => pointerColor(h) != "#ffffff")).toEqual(["yellow"]);
    });

    it("changes nothing for a grey panel with black caps, and only the body of a coloured cap", () => {
        expect(moduleVariables("gray", "black")).toEqual({});
        const svg = (v: Record<string, string>, n: string) => decodeURIComponent(v[n]);
        const black = capVariables("black", "gray"), red = capVariables("red", "gray"), onBlue = capVariables("black", "blue");
        for (const n of ["--knob", "--knob-lit", "--cap-h", "--cap-v"]) {
            const bare = (s: string) => s.replace(/stop-color="[^"]*"/g, "");
            expect(svg(red, n)).not.toBe(svg(black, n));
            expect(bare(svg(red, n))).toBe(bare(svg(black, n)));
            // the slots and the outlines stay dark on a coloured panel, its prints excepted
            expect(svg(onBlue, n).split(panelVariables("blue")["--mod-ink"]).join("#222328")).toBe(svg(black, n));
        }
    });
});

describe("the colours of a program", () => {
    it("are read in its description and in its code; an unknown name is without effect", () => {
        expect(declaredColors([{ name: "x" }, { panel: " Blue" }, { knobs: "RED" }])).toEqual({ panel: "blue", knobs: "red" });
        expect(declaredColors([{ panel: "black" }, { knobs: "gray" }])).toEqual({});
        const code = 'declare panel "green";declare knobs "pink"; // declare knobs "red";\n/* declare panel "red"; */ process = _;';
        expect(declaredInCode(code)).toEqual({ panel: "green", knobs: "pink" });
        expect(declaredInCode(withoutColors(code))).toEqual({});
        expect(withoutColors('declare name "a"; process = _;')).toBe('declare name "a"; process = _;');
    });

    it("the nearest indication gives the colour of a cap", async () => {
        const json: any = await compileJson("caps", `declare panel "blue"; declare knobs "nothing";
            process = hgroup("M", hslider("plain", 0.5, 0, 1, 0.1), hslider("own[color:red]", 0.5, 0, 1, 0.1), checkbox("key[color:red]"),
                vgroup("A[color:blue]", hslider("a", 0.5, 0, 1, 0.1), hslider("a2[color:Black]", 0.5, 0, 1, 0.1), hslider("a3[color:mauve]", 0.5, 0, 1, 0.1), button("push"),
                    vgroup("B", hslider("b", 0.5, 0, 1, 0.1)), vgroup("C[color:green]", hslider("c", 0.5, 0, 1, 0.1), vgroup("D", nentry("d[style:knob]", 0, 0, 1, 1))))) :> _;`);
        const colors = Object.fromEntries([...capColors(json.ui)].map(([a, c]) => [a.split("/").pop(), c]));
        expect(colors).toEqual({ own: "red", a: "blue", a2: "black", a3: "blue", b: "blue", c: "green", d: "green" });
        expect(declaredColors(json.meta)).toEqual({ panel: "blue" });
    });

    it("the choice of the user is read in a file, without the names that are not in the palette", () => {
        expect(parseView({ colors: { panel: "gray", knobs: "red" } }, "v")).toEqual({ colors: { panel: "gray", knobs: "red" } });
        expect(parseView({ colors: { panel: "mauve", knobs: 3 } }, "v")).toEqual({});
        expect(() => parseView({ colors: "red" }, "v")).toThrow();
    });
});
