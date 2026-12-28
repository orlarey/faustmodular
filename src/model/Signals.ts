/*				SIGNALS.TS
    The nature of the signal of a cable, that gives it its colour: a sound, a pitch, a gate (a trigger), a clock or
    a control (an envelope, an LFO, a velocity). It is that of its source, wherever it goes:

    1. what the module declares: declare signals "pitch; gate";   (in the order of its outputs; one alone is that of all)
    2. the name of the output: declare outlets "envelope";
    3. for a module that has audio inputs, the nature of what comes in the first one plugged: an offset, a slew or a mixer
       changes a signal, not its nature;
    4. a sound.

    The colours are those of the book Patch & Tweak: yellow for a sound, blue for a control, red for a gate, green for
    a clock, grey for a pitch (css/Modular.css). The book dashes the clocks: here, dashes tell a cable that closes a cycle.
*/

import type { ModuleId, PortRef } from "./Patch";

export type Signal = "audio" | "pitch" | "gate" | "clock" | "control";
const SIGNALS: Signal[] = ["audio", "pitch", "gate", "clock", "control"];

const NAMES: Array<[Signal, RegExp]> = [
    ["pitch", /^(pitch|note|notes|1?\s?v\/?oct(ave)?)$/],
    ["gate", /^(gates?|trig(ger)?s?|reset|run|start|stop|end|rise|fall|pulses?|and|x?or|not a|a[<>]b)$/],
    ["clock", /^(clocks?|clk|sync|beats?|bars?|\/\d+)$/],
    ["control", /^(env(elope)?s?|lfos?|velocity|vel|mod(ulation)?|aftertouch|pressure|bend|cv|control|random|level|rms|ramp)$/],
    ["audio", /^(audio|sound|left|right|l|r|mid|side|low|high|low mid|high mid|wet|dry|sine|triangle|saw(tooth)?|square|white|pink|red|violet|blue|noise)$/],
];

// The nature a name tells, null if it tells none ("out", "mix", "1").
export function signalOfName(name: string): Signal | null {
    const plain = name.trim().toLowerCase().replace(/(?<=[a-z])[\s_-]*\d+$/, "");     // "gate 2"
    return NAMES.find(([, names]) => names.test(plain))?.[0] ?? null;
}

// The signals a module declares, one per output it lists; anything else is not told.
export function declaredSignals(text: string | undefined): Array<Signal | null> {
    return (text ?? "").split(";").map((s) => s.trim().toLowerCase()).filter(Boolean).map((s) => SIGNALS.includes(s as Signal) ? s as Signal : null);
}

export interface SignalSource {
    signals: Array<Signal | null>;      // declared
    outlets: string[];
    inputs: Array<PortRef | null>;      // of the audio inputs, in their order: the first cable of each
}

export function signalOf(output: PortRef, sourceOf: (id: ModuleId) => SignalSource | null, seen: Set<ModuleId> = new Set()): Signal {
    const source = sourceOf(output.module);
    if (!source || seen.has(output.module)) return "audio";       // the physical input, a cycle
    const declared = source.signals.length == 1 ? source.signals[0] : source.signals[output.port];
    const known = declared ?? signalOfName(source.outlets[output.port] ?? "");
    if (known) return known;
    const from = source.inputs.find((i) => i !== null);
    return from ? signalOf(from, sourceOf, new Set([...seen, output.module])) : "audio";
}
