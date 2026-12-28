// The nature of the signals, that colours the cables (src/model/Signals.ts).
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { declaredSignals, signalOf, signalOfName, SignalSource } from "../../src/model/Signals";

describe("the nature of a signal", () => {
    it("is told by the name of the output", () => {
        const named = (s: string | null, ...names: string[]) => names.forEach((n) => expect(signalOfName(n), n).toBe(s));
        named("pitch", "pitch", "Pitch", "V/oct", "1V/oct", "pitch 2");
        named("gate", "gate", "Trigger", "reset", "not A", "A>B", "gate 1");
        named("clock", "clock", "Clock 2", "/8");
        named("control", "envelope", "LFO", "velocity", "aftertouch", "env2");
        named("audio", "audio", "left", "saw", "low mid");
        named(null, "out", "mix", "1", "4", "", "max");
    });
    const modules: Record<string, SignalSource> = {
        seq: { signals: [], outlets: ["pitch", "gate"], inputs: [] },
        offset: { signals: [], outlets: ["out"], inputs: [{ module: "seq", port: 0 }] },
        mixer: { signals: [], outlets: [], inputs: [null, { module: "offset", port: 0 }, { module: "vco", port: 0 }] },
        vco: { signals: [], outlets: ["saw"], inputs: [] },
        plain: { signals: [], outlets: [], inputs: [] },
        random: { signals: declaredSignals("control"), outlets: ["1", "2"], inputs: [{ module: "vco", port: 0 }] },
        two: { signals: declaredSignals("gate; what; pitch"), outlets: ["envelope", "envelope", "envelope"], inputs: [] },
        a: { signals: [], outlets: [], inputs: [{ module: "b", port: 0 }] },
        b: { signals: [], outlets: [], inputs: [{ module: "a", port: 0 }] },
    };
    const of = (module: string, port = 0) => signalOf({ module, port }, (id) => modules[id] ?? null);
    it("goes through what does not change it, from the first input plugged; is a sound otherwise, in a cycle too", () => {
        expect([of("seq"), of("seq", 1), of("offset"), of("mixer"), of("plain"), of("a"), of("input")]).toEqual(["pitch", "gate", "pitch", "pitch", "audio", "audio", "audio"]);
    });
    it("is first what the module declares, one for all its outputs or one each", () => {
        expect([of("random"), of("random", 1), of("two"), of("two", 1), of("two", 2)]).toEqual(["control", "control", "gate", "control", "pitch"]);
    });
    it("is known for every output of the modulation sources of the library", () => {
        const root = path.resolve(__dirname, "../../public/faust-modules");
        const declared = (code: string, key: string) => new RegExp(`^declare ${key} "([^"]*)"`, "m").exec(code)?.[1];
        const told = (file: string) => {
            const code = readFileSync(path.join(root, file), "utf8");
            const outlets = (declared(code, "outlets") ?? "").split(";").map((n) => n.trim()).filter(Boolean);
            return outlets.length == 0 ? [null] : outlets.map((_, port) => signalOf({ module: "m", port }, () => ({ signals: declaredSignals(declared(code, "signals")), outlets, inputs: [] })));
        };
        for (const f of readdirSync(path.join(root, "modulation")).filter((f) => f.endsWith(".dsp"))) {
            expect(told(`modulation/${f}`).every((s) => s && s != "audio"), f).toBe(true);
        }
        expect([told("modulation/Clock.dsp"), told("modular/Divider.dsp")]).toEqual([["clock"], Array(4).fill("clock")]);
        expect(told("modular/SyncClock.dsp")).toEqual(["clock", "gate", "gate"]);
        expect([told("modular/Sequencer.dsp"), told("modular/MidiCV.dsp"), told("modular/RandomValues.dsp"), told("modular/SampleHold.dsp"), told("modular/VCO.dsp")]).toEqual(
            [["pitch", "gate"], ["pitch", "gate", "control", "control", "control"], Array(4).fill("control"), ["control"], Array(4).fill("audio")]);
    });
});
