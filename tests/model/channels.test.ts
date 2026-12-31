// The channels of a module (Documentation/CHANNELS-SPEC.md): the patch, the files, the documents.
import { describe, expect, it } from "vitest";
import { canHaveChannels, channelCode, channelNames, effectiveCode, mayHaveChannels } from "../../src/model/Channels";
import { ModulationSpec, modulatedCode } from "../../src/model/Modulation";
import { Patch, PatchEvent } from "../../src/model/Patch";
import { normalizePatch, documentFromPatch, parseDocument, patchFromDocument } from "../../src/documents/DocumentFormat";
import { parsePatchV2, serializePatch } from "../../src/model/PatchFormat";

const SPEC: ModulationSpec = { target: "Gain", mode: "modulate", min: 0, max: 1, exponential: false };

describe("the program of a module", () => {
    it("is its code for one channel, to the byte", () => {
        expect(channelCode("process = _;", 1)).toBe("process = _;");
        expect(effectiveCode("process = _;", 1, 1, [])).toBe("process = _;");
        expect(effectiveCode("process = _;", 1, 1, [SPEC])).toBe(modulatedCode("process = _;", 1, [SPEC], 0));
    });

    it("may have several channels with one input and one output, and nothing else", () => {
        expect(canHaveChannels("process = _;", 1, 1)).toBe(true);
        for (const [i, o] of [[0, 1], [1, 0], [2, 2], [1, 2]]) expect(canHaveChannels("process = _;", i, o)).toBe(false);
        for (const key of ["display \"scope\"", "microphone \"1\"", "speakers \"1\""]) expect(canHaveChannels(`environment{\ndeclare ${key};\nprocess = _;}`, 1, 1)).toBe(false);
        expect(canHaveChannels('process = _ <: attach(_, (1, _ : graph("g", 64, 0, 1)));', 1, 1)).toBe(false);
        expect(canHaveChannels("/* no graph (none) */ process = _; // graph(", 1, 1)).toBe(true);
        expect(canHaveChannels("// it does not declare display\nprocess = _;", 1, 1)).toBe(true);
        expect(mayHaveChannels({ code: "process = _;", numInputs: 3, numOutputs: 3, channels: 3 })).toBe(true);
        expect(mayHaveChannels({ code: "process = _, _;", numInputs: 2, numOutputs: 2, channels: 1 })).toBe(false);
    });

    it("names its ports after the name it declares, or not at all", () => {
        expect(channelNames(["audio"], 1)).toEqual(["audio"]);
        expect(channelNames(["audio"], 3)).toEqual(["audio 1", "audio 2", "audio 3"]);
        expect(channelNames([], 2)).toEqual(["", ""]);
    });
});

function scene(channels: number): Patch {
    const patch = new Patch();
    patch.addModule({ id: "1", name: "Source", code: "process = 1, 2;", numInputs: 0, numOutputs: 2 });
    patch.addModule({ id: "2", name: "Echo", code: "process = _;", numInputs: channels, numOutputs: channels, channels, modulations: [{ widget: "/Echo/Gain", spec: SPEC }] });
    patch.connect({ module: "1", port: 0 }, { module: "2", port: 0 });
    patch.connect({ module: "1", port: 1 }, { module: "2", port: channels });
    return patch;
}
const cables = (patch: Patch) => patch.getConnections().map((c) => `${c.from.module}:${c.from.port}>${c.to.module}:${c.to.port}`).sort();

describe("the patch", () => {
    it("adds a channel without a cable; the modulation keeps its own", () => {
        const patch = scene(1), events: PatchEvent[] = [];
        patch.subscribe((e) => events.push(e));
        expect(patch.setArity("2", 2, 2, 2)).toEqual([]);
        expect(patch.getModule("2")).toMatchObject({ channels: 2, numInputs: 2, numOutputs: 2 });
        expect(cables(patch)).toEqual(["1:0>2:0", "1:1>2:2"]);
        expect(patch.modulationAt("2", 2)!.widget).toBe("/Echo/Gain");
        // the number of channels is known when the ports are drawn
        expect(events.filter((e) => e.type == "arityChanged")).toHaveLength(1);
        expect(patch.setArity("2", 2, 2)).toEqual([]);
        expect(patch.getModule("2")!.channels).toBe(2);
    });

    it("removes the last channel with its cables, not the others", () => {
        const patch = scene(2);
        patch.connect({ module: "1", port: 1 }, { module: "2", port: 1 });
        patch.connect({ module: "2", port: 1 }, { module: "2", port: 0 });
        expect(patch.setArity("2", 1, 1, 1)).toHaveLength(2);
        expect(cables(patch)).toEqual(["1:0>2:0", "1:1>2:1"]);
        expect(patch.modulationAt("2", 1)!.widget).toBe("/Echo/Gain");
    });
});

describe("the files", () => {
    const written = (channels: number) => JSON.parse(JSON.stringify(serializePatch(scene(channels), "S", false, [])));

    it("have the version 7, and the channels, only if a module has several", () => {
        expect([written(1).version, "channels" in written(1).modules[1]]).toEqual([6, false]);
        expect([written(2).version, written(2).modules[1].channels, "channels" in written(2).modules[0]]).toEqual([7, 2, false]);
        const read = parsePatchV2(written(2)).patch;
        expect(read.getModules().map((m) => m.channels)).toEqual([1, 2]);
        expect(cables(read)).toEqual(cables(scene(2)));
        expect([normalizePatch(written(2)).version, normalizePatch(written(2)).modules[1].channels, normalizePatch(written(1)).version]).toEqual([7, 2, 6]);
    });

    it("refuse a number of channels that is not that of the ports", () => {
        for (const channels of [0, 1.5, 9, "2", 3]) {
            const file = written(2);
            file.modules[1].channels = channels;
            expect(() => parsePatchV2(file)).toThrow(/modules\[1\]\.channels/);
        }
    });

    it("so do the documents: version 8 with channels, 7 as before without", async () => {
        const environment = { libfaust: "", libraries: null };
        const plain = await documentFromPatch(written(1), "S", environment);
        expect([plain.document.version, "channels" in plain.document.instances[1]]).toEqual([7, false]);
        const { document, codes } = await documentFromPatch(written(2), "S", environment);
        expect([document.version, document.instances[1].channels]).toEqual([8, 2]);
        const read = parseDocument(JSON.parse(JSON.stringify(document)));
        expect(read).toEqual(document);
        const back = patchFromDocument(read, (h) => codes.get(h));
        expect([back.version, back.modules[1].channels]).toEqual([7, 2]);
        const wrong = JSON.parse(JSON.stringify(document));
        wrong.instances[1].channels = 3;
        expect(() => parseDocument(wrong)).toThrow(/instances\[1\]\.channels/);
    });
});
