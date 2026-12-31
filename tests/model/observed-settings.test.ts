// The settings read by the application itself stay in the interface, in the current modules and in the past versions
// that the documents keep (tests/fixtures/past).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { withObservedSettings } from "../../src/model/ObservedSettings";
import { wrapModuleCode } from "../../src/model/ModuleCode";
import { listWidgets } from "../../src/model/Modulation";
import { compileJson } from "../helpers/faust";

const root = path.resolve(__dirname, "../..");
const now = (file: string) => fs.readFileSync(path.join(root, "public/faust-modules", file), "utf8");
// the versions published by these commits: the history is not there where the tests run on a server
const past = (commit: string, file: string) => fs.readFileSync(path.join(root, "tests/fixtures/past", `${path.basename(file, ".dsp")}-${commit}.dsp`), "utf8");
const labels = async (code: string) => listWidgets((await compileJson("m", code)).ui).map((w) => w.label);

const WAVEFORM = ["Time", "Trigger", "Slope", "Threshold"];
const SCOPE = ["View", "Time", "Trigger", "Slope", "Threshold", "Scale", "Width", "Height"];
const MIDI = ["Channel", "Priority", "Legato"];

describe("settings read by the application", () => {
    it("are in the interface of the current modules, whose code is compiled as it is", async () => {
        for (const [file, settings] of [["display/Scope.dsp", WAVEFORM], ["modular/MidiCV.dsp", MIDI]] as const) {
            const code = wrapModuleCode("M", now(file));
            expect(withObservedSettings(code)).toBe(code);
            expect(await labels(code)).toEqual(expect.arrayContaining([...settings]));
        }
    });

    it("are kept in the past versions of the documents, without a new line", async () => {
        for (const [commit, file, settings] of [
            ["2e75c25", "display/Scope.dsp", ["Time"]], ["a665a24", "display/Scope.dsp", SCOPE], ["5fbd831", "display/Scope.dsp", SCOPE],
            ["a7206fa", "modular/MidiCV.dsp", MIDI],
        ] as const) {
            const code = wrapModuleCode("M", past(commit, file)), completed = withObservedSettings(code);
            for (const s of settings) expect(await labels(code)).not.toContain(s);
            expect(await labels(completed)).toEqual(expect.arrayContaining([...settings]));
            expect(completed.split("\n").length).toBe(code.split("\n").length);
        }
    });

    it("leaves any other code as it is", () => {
        const code = wrapModuleCode("Echo", 'process = attach(_, hslider("x", 0, 0, 1, 0.1));');
        expect(withObservedSettings(code)).toBe(code);
    });
});
