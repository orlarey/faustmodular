/*				MODULATIONLIGHT.TS
    The light of a modulated slider or knob: what the signal does of the setting. The hand sets a value; the module
    uses another one, that a modulation moves around it and that its circuit reports (model/Modulation.ts), with its
    recent extremes. See Documentation/MODULATION-FEEDBACK-SPEC.md.

    The places are fractions of the course of the setting, from 0 to 1, on its scale (logarithmic or not):
    - the light goes from the setting to the farthest place reached, on each side;
    - a clearer point is at the last value; it fades when the value goes too fast to be followed.
*/

import type { ModulationSpec } from "./Modulation";
import type { Signal } from "./Signals";
import { fractionOf, SliderRange } from "./SliderScale";

export interface Light {
    from: number;
    to: number;
    low: number;        // the extremes of the value, without the setting
    high: number;
    at: number;         // the point
    point: number;      // its opacity
}

// What a circuit reports: the value used, and its extremes, that come back to it when it moves away.
export interface Reading { value: number; low: number; high: number }

// The width covered, as a fraction of the course, from which the point is not seen any more.
export const BLUR = 0.25;

// `readings`: the last ones, the most recent at the end. The values are sampled at the end of a block, between two
// peaks of a fast signal: the extremes of a few of them keep its light still. Null if none can be shown.
export function lightOf(range: SliderRange, set: number, readings: Reading[]): Light | null {
    const known = readings.filter((r) => Number.isFinite(r.value) && Number.isFinite(r.low) && Number.isFinite(r.high));
    const last = known[known.length - 1];
    if (!last) return null;
    const place = (value: number) => fractionOf(range, value);
    const low = Math.min(...known.map((r) => place(Math.min(r.low, r.value))));
    const high = Math.max(...known.map((r) => place(Math.max(r.high, r.value))));
    // the point follows the last reading only
    const width = place(Math.max(last.high, last.value)) - place(Math.min(last.low, last.value));
    return { from: Math.min(set, low), to: Math.max(set, high), low, high, at: place(last.value), point: Math.max(0, 1 - width / BLUR) };
}

// The places a signal between −1 and 1 (0 and 1 for a gain) can reach with this depth, around the setting. Null for a
// modulation without depth.
export function reachOf(spec: ModulationSpec, range: SliderRange, set: number, depth: number): { from: number; to: number } | null {
    const span = (a: number, b: number) => ({ from: fractionOf(range, Math.min(a, b)), to: fractionOf(range, Math.max(a, b)) });
    const d = Math.abs(depth);
    switch (spec.mode) {
        case "modulate": {
            const u = Math.min(1, d);
            return spec.exponential && spec.min > 0
                ? span(set * Math.pow(spec.min / set, u), set * Math.pow(spec.max / set, u))
                : span(set - u * (set - spec.min), set + u * (spec.max - set));
        }
        case "add": return span(set - d, set + d);
        case "linear": return span(set * (1 - d), set * (1 + d));
        case "multiply": return span(set * (1 - depth), set);
        default: return null;
    }
}

export type Hue = Signal | "mixed";

// The hue of a modulation, that of its cables (css/Modular.css); null without a cable.
export function hueOf(signals: Signal[]): Hue | null {
    if (signals.length == 0) return null;
    return signals.every((s) => s == signals[0]) ? signals[0] : "mixed";
}
