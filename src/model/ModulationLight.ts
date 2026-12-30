/*				MODULATIONLIGHT.TS
    The light of a modulated slider or knob: what the signal does of the setting. The hand sets a value; the module
    uses another one, that a modulation moves around it and that its circuit reports (model/Modulation.ts). See Documentation/MODULATION-FEEDBACK-SPEC.md.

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

// The width covered in 50 ms, as a fraction of the course, from which the point is not seen any more.
export const BLUR = 0.25;

// A turn counts when the value has come back by this part of the arc, or of the course if the arc is narrow.
const TURN = 0.1, FLOOR = 0.001;
const WINDOW_MS = 3000, CELLS = 8;      // the arc covers all that was reached in the last 3 s
const STILL_MS = 12000;                 // without a movement for this time, the turns are forgotten
const SETTLE_MS = 300;                  // a depth moves in this time to where it was set
// The reports, about 60 per second: those of the point (50 ms), and those shown while the setting is moved.
const POINT = 3, KEPT = 4;

interface Span { low: number; high: number }
const NOWHERE: Span = { low: Infinity, high: -Infinity };

// How far a modulation moves a setting: the arc from the last trough of its value to its last peak. The value of a signal
// goes up, turns, goes down, turns: the turns are its extremes, whatever its period. A sound, too fast to be followed,
// covers its arc in a few reports.
//
// The values are places on the course; `min` and `max`, the extremes of the value since the last report.
export class ModulationExtent {
    private fRecent: Array<Span & { at: number }> = [];
    private fWindow: Array<Span & { since: number }> = [];
    private fPeak = -Infinity;          // the last turns
    private fTrough = Infinity;
    private fWay: Span | null = null;   // what was reached since the last turn...
    private fUp: boolean | null = null; // ... and the way of it (null: not known yet)
    private fStill: Span & { since: number } | null = null;     // a time without a movement
    private fArc: Span = NOWHERE;
    private fTouched = -Infinity;

    constructor(private fRange: SliderRange) { }

    // Something was set by hand (the setting, the depth, a cable): what the signal does now is another movement.
    touch(time: number): void {
        this.fTouched = time;
    }

    clear(): void {
        this.fRecent = [];
        this.restart();
    }

    private restart(): void {
        this.fWindow = [];
        this.fStill = null;
        this.forget();
        this.fArc = NOWHERE;
    }

    private forget(): void {
        this.fPeak = -Infinity;
        this.fTrough = Infinity;
        this.fWay = this.fUp = null;
    }

    // A report, at a time in ms. A value that is not a number is ignored.
    report(value: number, span: { min: number; max: number } | undefined, time: number): void {
        if (!Number.isFinite(value)) return;
        const at = fractionOf(this.fRange, value);
        const low = Math.min(at, fractionOf(this.fRange, span?.min ?? value)), high = Math.max(at, fractionOf(this.fRange, span?.max ?? value));
        this.fRecent.push({ at, low, high });
        if (this.fRecent.length > KEPT) this.fRecent.shift();
        if (time - this.fTouched < SETTLE_MS) {
            this.restart();
            this.fRecent.forEach((r) => this.follow(r, time));
        } else {
            this.follow({ at, low, high }, time);
        }
    }

    private follow({ at, low, high }: Span & { at: number }, time: number): void {
        const cell = this.fWindow[this.fWindow.length - 1];
        if (cell && time - cell.since < WINDOW_MS / CELLS) {
            cell.low = Math.min(cell.low, low);
            cell.high = Math.max(cell.high, high);
        } else {
            this.fWindow.push({ low, high, since: time });
            while (time - this.fWindow[0].since > WINDOW_MS + WINDOW_MS / CELLS) this.fWindow.shift();
        }
        const step = Math.max(FLOOR, TURN * Math.max(0, this.fArc.high - this.fArc.low));
        // the order of the two extremes is not known: that of the shortest way to the value
        for (const x of at - low < high - at ? [high, low, at] : [low, high, at]) this.turn(x, step);
        if (this.isStill(low, high, step, time)) {
            this.forget();
            this.turn(at, step);
        }
        const reached = { low: Math.min(...this.fWindow.map((c) => c.low), this.fTrough), high: Math.max(...this.fWindow.map((c) => c.high), this.fPeak) };
        // beyond the last turn at once, before the next one
        if (this.fUp !== false) reached.high = Math.max(reached.high, this.fWay!.high);
        if (this.fUp !== true) reached.low = Math.min(reached.low, this.fWay!.low);
        this.fArc = reached;
    }

    private turn(x: number, step: number): void {
        const way = this.fWay ??= { low: x, high: x };
        way.low = Math.min(way.low, x);
        way.high = Math.max(way.high, x);
        if (this.fUp !== false && way.high - x > step) {
            // the first way down starts at the first value, that is not a turn
            if (this.fUp) this.fPeak = way.high;
            this.fUp = false;
            way.low = x;
        } else if (this.fUp !== true && x - way.low > step) {
            if (this.fUp === false) this.fTrough = way.low;
            this.fUp = true;
            way.high = x;
        }
    }

    private isStill(low: number, high: number, step: number, time: number): boolean {
        const still = this.fStill ??= { low, high, since: time };
        still.low = Math.min(still.low, low);
        still.high = Math.max(still.high, high);
        const moved = still.high - still.low > step;
        if (!moved && time - still.since < STILL_MS) return false;
        this.fStill = { low, high, since: time };
        return !moved;
    }

    // The light, for a setting at this place. Null without a report.
    light(set: number): Light | null {
        const last = this.fRecent[this.fRecent.length - 1];
        if (!last) return null;
        const { low, high } = this.fArc, recent = this.fRecent.slice(-POINT);
        const width = Math.max(...recent.map((r) => r.high)) - Math.min(...recent.map((r) => r.low));
        return { from: Math.min(set, low), to: Math.max(set, high), low, high, at: last.at, point: Math.max(0, 1 - width / BLUR) };
    }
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
