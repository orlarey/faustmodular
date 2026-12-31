/*				MODULECOLORS.TS
    The colours of a module: that of its panel and that of its caps (its knobs, and the caps of its sliders), chosen in one
    palette of eight names (Documentation/MODULE-COLORS-SPEC.md).

        declare panel "blue";                   the panel, "gray" by default
        declare knobs "red";                    the caps, "black" by default
        vgroup("Filter[color:green]", ...)      the caps of a group, or of one slider: the nearest one wins

    The panel has the colour of a material: each of its shades keeps the lightness (L of OKLab) of the grey it replaces,
    and takes the hue of the palette, a little more of it when it is darker. The prints on it are inks of the same hue.
    What is dark because it is not lit (the slot of a slider, the hole of a jack), the displays and the lights do not change.

    No access to the page here: what is given is the CSS variables (css/Modular.css) and the drawings of the caps.
*/

import capH from "../../css/modular/cap-h.svg?raw";
import capV from "../../css/modular/cap-v.svg?raw";
import knob from "../../css/modular/knob.svg?raw";
import knobLit from "../../css/modular/knob-lit.svg?raw";
import type { ModuleColorSettings } from "./Patch";
import { metaValue, UIItem } from "./UILayout";

export const PALETTE = {
    red: "#c1121f", orange: "#d9660a", yellow: "#e5b100", green: "#1f7a3f",
    turquoise: "#0c7c86", blue: "#1254a8", violet: "#6a3fb0", pink: "#d6336c",
} as const;

export type Hue = keyof typeof PALETTE;
export type PanelColor = "gray" | Hue;
export type KnobsColor = "black" | Hue;

export const HUES = Object.keys(PALETTE) as Hue[];
export const PANEL_COLORS: PanelColor[] = ["gray", ...HUES];
export const KNOBS_COLORS: KnobsColor[] = ["black", ...HUES];

// The colour of this name, undefined if there is none: the indication is then without effect.
function named<T extends string>(value: unknown, names: readonly T[]): T | undefined {
    const name = typeof value == "string" ? value.trim().toLowerCase() : "";
    return names.find((n) => n == name);
}
export const panelColor = (value: unknown): PanelColor | undefined => named(value, PANEL_COLORS);
export const knobsColor = (value: unknown): KnobsColor | undefined => named(value, KNOBS_COLORS);

/******************** THE COLOURS A PROGRAM GIVES ********************/

// From the metadata of its JSON description.
export function declaredColors(meta: Array<Record<string, string>>): ModuleColorSettings {
    const panel = panelColor(metaValue({ meta }, "panel")), knobs = knobsColor(metaValue({ meta }, "knobs"));
    return { ...(panel ? { panel } : {}), ...(knobs ? { knobs } : {}) };
}

const DECLARATION = /(?<![\w"])declare\s+(panel|knobs)\s+"([^"]*)"\s*;/g;

// From its code, before it is compiled.
export function declaredInCode(code: string): ModuleColorSettings {
    const text = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
    return declaredColors([...text.matchAll(DECLARATION)].map((m) => ({ [m[1]]: m[2] })));
}

// The code without them: a program made of several modules has not the panel of one of them.
export const withoutColors = (code: string) => code.replace(DECLARATION, "");

// The colours of the caps that have their own, by the address of their widget: the metadata of the widget, or that of the
// nearest group around it.
export function capColors(ui: UIItem[]): Map<string, KnobsColor> {
    const colors = new Map<string, KnobsColor>();
    const walk = (items: UIItem[], around: KnobsColor | undefined) => {
        for (const item of items) {
            const color = knobsColor(metaValue(item, "color")) ?? around;
            if (item.items) walk(item.items, color);
            else if (color && item.address !== undefined && ["hslider", "vslider", "nentry"].includes(item.type)) colors.set(item.address, color);
        }
    };
    walk(ui, undefined);
    return colors;
}

/******************** THE SHADES (OKLab) ********************/

type Triple = [number, number, number];

const linear = (c: number) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const gamma = (c: number) => c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Triple;

export function toLab(hex: string): Triple {
    const [r, g, b] = channels(hex).map(linear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function toHex([L, a, b]: Triple): string {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return "#" + [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
        .map((c) => Math.round(255 * gamma(Math.min(1, Math.max(0, c)))).toString(16).padStart(2, "0")).join("");
}

// The contrast of two colours (WCAG): 1 to 21.
export function contrast(a: string, b: string): number {
    const [x, y] = [a, b].map((c) => { const [r, g, b] = channels(c).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }).sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}

// The shade of a hue that replaces a grey: its lightness, with this chroma.
function shade(hue: Hue, L: number, chroma: number): string {
    const [, a, b] = toLab(PALETTE[hue]), angle = Math.atan2(b, a);
    return toHex([L, chroma * Math.cos(angle), chroma * Math.sin(angle)]);
}
const material = (hue: Hue, grey: string) => { const [L] = toLab(grey); return shade(hue, L, Math.min(0.095, 0.032 + 0.32 * Math.max(0, 0.932 - L))); };
const ink = (hue: Hue, grey: string) => { const [L] = toLab(grey); return shade(hue, L, L < 0.3 ? 0.06 : 0.1); };
const side = (hue: Hue, grey: string) => shade(hue, toLab(grey)[0] - 0.03, 0.055);      // the lower side, in the shadow
// the greys of the black cap go around the colour of the palette
const cap = (hue: Hue, grey: string) => { const [L, a, b] = toLab(PALETTE[hue]); return toHex([L + (toLab(grey)[0] - 0.32) * 0.95, a, b]); };

// The greys of the panel, by the CSS variables of css/Modular.css that hold them.
export const PANEL_GREYS = {
    material: { "--mod-0": "#e9e9e7", "--mod-1": "#dddddb", "--mod-2": "#d2d2d0", "--mod-3": "#c8c8c6", "--mod-4": "#bebebc", "--mod-edge": "#969696" },
    ink: { "--mod-ink": "#222328", "--mod-quiet": "#4c4e56" },
    side: { "--mod-side-1": "#bdbdbb", "--mod-side-2": "#a6a6a4", "--mod-side-3": "#8f8f8d", "--mod-side-4": "#787876", "--mod-side-5": "#5e5e5c" },
} as const;

// The variables of a panel; none for the grey one, whose shades are those of the style sheet.
export function panelVariables(panel: PanelColor): Record<string, string> {
    if (panel == "gray") return {};
    const made = (greys: Record<string, string>, of: (hue: Hue, grey: string) => string) => Object.entries(greys).map(([name, grey]) => [name, of(panel, grey)]);
    return Object.fromEntries([...made(PANEL_GREYS.material, material), ...made(PANEL_GREYS.ink, ink), ...made(PANEL_GREYS.side, side)]);
}

// The mark of a cap: white, or black where white would not be seen enough.
export const pointerColor = (knobs: KnobsColor) => knobs == "black" || contrast("#ffffff", PALETTE[knobs]) >= 3 ? "#ffffff" : "#17171a";

const DRAWINGS = { "--knob": knob, "--knob-lit": knobLit, "--cap-h": capH, "--cap-v": capV };
const drawn = new Map<string, Record<string, string>>();

// The variables of the caps, on this panel (the scale around a knob is printed on it): the drawings of the black ones, with
// other shades for their body. Their outline, their grooves and their shadow do not change.
export function capVariables(knobs: KnobsColor, panel: PanelColor): Record<string, string> {
    const key = `${knobs} ${panel}`;
    let made = drawn.get(key);
    if (!made) {
        const pointer = pointerColor(knobs), print = panel == "gray" ? PANEL_GREYS.ink["--mod-ink"] : ink(panel, PANEL_GREYS.ink["--mod-ink"]);
        made = { "--pointer": pointer, "--mark-rim": knobs == "black" ? "transparent" : "rgba(0, 0, 0, 0.6)" };
        for (const [name, svg] of Object.entries(DRAWINGS)) {
            const colored = svg.trim().split(`stroke="${PANEL_GREYS.ink["--mod-ink"]}"`).join(`stroke="${print}"`).replace('stroke="#fff"', `stroke="${pointer}"`)
                .replace(/stop-color="(#[0-9a-f]{6})"/g, (all, grey) => knobs == "black" ? all : `stop-color="${cap(knobs, grey)}"`);
            made[name] = `url("data:image/svg+xml,${encodeURIComponent(colored)}")`;
        }
        drawn.set(key, made);
    }
    return made;
}

// The variables of a module; none for a grey panel with black caps.
export function moduleVariables(panel: PanelColor, knobs: KnobsColor): Record<string, string> {
    return panel == "gray" && knobs == "black" ? {} : { ...panelVariables(panel), ...capVariables(knobs, panel) };
}

// Every variable there may be, to be removed.
export const COLOR_VARIABLES = [...Object.values(PANEL_GREYS).flatMap((greys) => Object.keys(greys)), "--pointer", "--mark-rim", ...Object.keys(DRAWINGS)];
