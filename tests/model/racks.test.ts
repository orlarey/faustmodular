// The racks of a scene (src/model/Racks.ts, Documentation/RACK-SPEC.md), and their storage: patch files, documents.
import { describe, expect, it } from "vitest";
import { adoptRacks, RACK, rackLayout, Racks, readdressPresets, Size, slotAt, slotX } from "../../src/model/Racks";
import { Patch } from "../../src/model/Patch";
import { parsePatchV2, PatchFileV2, serializePatch } from "../../src/model/PatchFormat";
import { documentFromPatch, normalizePatch, parseDocument, patchFromDocument } from "../../src/documents/DocumentFormat";

const sizes: Record<string, Size> = { a: { width: 100, height: 200 }, b: { width: 236, height: 865 }, c: { width: 50, height: 480 } };
const sizeOf = (id: string) => sizes[id];

describe("the layout of a rack", () => {
    it("gives the least height, or that of the tallest module", () => {
        expect(rackLayout({ id: "r", name: "r", x: 0, y: 0, modules: ["a", "c"] }, sizeOf).height).toBe(480);
        expect(rackLayout({ id: "r", name: "r", x: 0, y: 0, modules: ["a", "b", "c"] }, sizeOf).height).toBe(865);
        expect(rackLayout({ id: "r", name: "r", x: 0, y: 0, modules: [] }, sizeOf).height).toBe(480);
    });
    it("places the modules side by side, without holes, then the free place", () => {
        const l = rackLayout({ id: "r", name: "r", x: 1000, y: 50, modules: ["a", "b", "c"] }, sizeOf);
        const x0 = 1000 + RACK.post;
        expect(l.places.map((p) => [p.id, p.x, p.y])).toEqual([["a", x0, 50 + RACK.bar], ["b", x0 + 100, 50 + RACK.bar], ["c", x0 + 336, 50 + RACK.bar]]);
        expect(l.free).toEqual({ x: x0 + 386, width: RACK.free });
        expect(l.frame).toEqual({ x: 1000, y: 50, width: 386 + RACK.free + 2 * RACK.post, height: RACK.bar + 865 + RACK.rail });
        expect(rackLayout({ id: "r", name: "r", x: 0, y: 0, modules: [] }, sizeOf).frame.width).toBe(RACK.empty + 2 * RACK.post);
    });
    it("finds the slot of a point", () => {
        const l = rackLayout({ id: "r", name: "r", x: -RACK.post, y: 0, modules: ["a", "b"] }, sizeOf);
        expect([-10, 49, 51, 217, 219, 2000].map((x) => slotAt(l, x))).toEqual([0, 0, 1, 1, 2, 2]);
        expect([0, 1, 2].map((s) => slotX(l, s))).toEqual([0, 100, 336]);
        // "a" being moved: its place kept, not counted
        const moving = new Set(["a"]);
        expect([51, 217, 219].map((x) => slotAt(l, x, moving))).toEqual([0, 0, 1]);
        expect([0, 1].map((s) => slotX(l, s, moving))).toEqual([0, 336]);
    });
});

describe("the racks", () => {
    it("hold a module once, whatever is done", () => {
        const racks = new Racks();
        let changes = 0;
        racks.subscribe(() => { changes++; });
        const r1 = racks.create(0, 0, ["1", "2", "3"]), r2 = racks.create(0, 600);
        expect(r1.id).not.toBe(r2.id);
        racks.insert(r2.id, 0, ["2"]);
        expect(racks.list().map((r) => r.modules)).toEqual([["1", "3"], ["2"]]);
        // moved in its rack: the rank is counted without it
        racks.insert(r1.id, 1, ["1"]);
        expect(racks.get(r1.id)!.modules).toEqual(["3", "1"]);
        racks.insert(r1.id, 99, ["2", "4", "2"]);
        expect(racks.list().map((r) => r.modules)).toEqual([["3", "1", "2", "4"], []]);
        racks.remove(["1"]);
        expect(racks.rackOf("1")).toBeUndefined();
        expect(racks.rackOf("4")!.id).toBe(r1.id);
        const before = changes;
        racks.remove(["1"]);                        // nothing changes, nothing is told
        racks.move(r1.id, 0, 0);
        racks.replace(racks.list());
        racks.dissolve("unknown");
        expect(changes).toBe(before);
        racks.dissolve(r1.id);
        expect(racks.list().map((r) => r.id)).toEqual([r2.id]);
        expect(racks.create(0, 0).id).not.toBe(r2.id);
    });
    it("have names, unique, and presets", () => {
        const racks = new Racks();
        const a = racks.create(0, 0, ["1"]), b = racks.create(0, 0);
        expect([a.name, b.name]).toEqual(["Rack 1", "Rack 2"]);
        racks.rename(a.id, "  Bass ");
        racks.rename(b.id, "Bass");
        expect(racks.list().map((r) => r.name)).toEqual(["Bass", "Bass 2"]);
        expect(racks.create(0, 0, [], { name: "Bass 2" }).name).toBe("Bass 3");
        expect(racks.create(0, 0).name).toBe("Rack 1");
        racks.rename(a.id, " ");
        expect(racks.get(a.id)!.name).toBe("Bass");
        const presets = [{ name: "P", values: { "1": { "/a": 1 }, "9": { "/b": 2 } } }];
        racks.setPresets(a.id, presets, "P");
        presets[0].values["1"]["/a"] = 7;
        expect(racks.get(a.id)).toMatchObject({ preset: "P", presets: [{ name: "P", values: { "1": { "/a": 1 } } }] });
        // out of the rack, a module keeps its settings in the presets; out of the scene, it does not
        racks.remove(["1"]);
        expect(racks.get(a.id)!.presets![0].values["1"]).toEqual({ "/a": 1 });
        racks.forget("1");
        expect(racks.get(a.id)!.presets![0].values).toEqual({ "9": { "/b": 2 } });
        // stopped, and started again
        racks.insert(a.id, 0, ["1", "2"]);
        racks.turn(a.id, false);
        expect(racks.get(a.id)!.on).toBe(false);
        expect([...racks.stopped()]).toEqual([["1", a.id], ["2", a.id]]);
        expect(racks.create(0, 0, [], racks.get(a.id)!).on).toBe(false);
        racks.turn(a.id, true);
        expect("on" in racks.get(a.id)!).toBe(false);
        expect(racks.stopped().size).toBe(0);
        racks.setPresets(a.id, [], undefined);
        expect("presets" in racks.get(a.id)! || "preset" in racks.get(a.id)!).toBe(false);
    });
    it("presets follow the ids and the addresses of the modules", () => {
        const file = [{ id: "r1", name: "R", x: 0, y: 0, modules: ["a"], presets: [{ name: "P", values: { a: { "/VCO/f": 1 }, ghost: { "/x": 2 } } }], preset: "P" }];
        const [r] = adoptRacks(file, (id) => (id == "a" ? "7" : undefined), []);
        expect(r.presets).toEqual([{ name: "P", values: { "7": { "/VCO/f": 1 } } }]);
        expect(readdressPresets([r], "7", (a) => a.replace("VCO", "VCO-2"))[0].presets![0].values).toEqual({ "7": { "/VCO-2/f": 1 } });
    });
    it("cannot be changed from outside", () => {
        const racks = new Racks();
        racks.create(0, 0, ["1"]);
        racks.list()[0].modules.push("2");
        expect(racks.list()[0].modules).toEqual(["1"]);
    });
    it("read from a file: unknown modules, modules in two racks and repeated ids are left out, and told", () => {
        const warnings: string[] = [];
        const adopted = adoptRacks([
            { id: "r1", name: "r1", x: 1, y: 2, modules: ["a", "ghost", "b"] }, { id: "r2", name: "r2", x: 3, y: 4, modules: ["b", "c"] }, { id: "r2", name: "r2", x: 0, y: 0, modules: [] },
        ], (id) => ({ a: "7", b: "8", c: "9" } as Record<string, string>)[id], warnings);
        expect(adopted).toEqual([{ id: "r1", name: "r1", x: 1, y: 2, modules: ["7", "8"] }, { id: "r2", name: "r2", x: 3, y: 4, modules: ["9"] }]);
        expect(warnings.length).toBe(3);
    });
});

describe("the storage of the racks", () => {
    const file = (racks: any): PatchFileV2 => {
        const patch = new Patch();
        for (const id of ["1", "2"]) patch.addModule({ id, name: "M" + id, code: "process = _;", numInputs: 1, numOutputs: 1 });
        return JSON.parse(JSON.stringify(serializePatch(patch, "S", false, [], racks)));
    };
    const RACKS = [{ id: "r1", name: "Bass", x: 60, y: 110, modules: ["2", "1"], presets: [{ name: "Loud", values: { "1": { "/M1/g": 0.5 } } }], preset: "Loud" }, { id: "r4", name: "r4", x: 0, y: 900, modules: [] }];

    it("a patch file: version 6, the table of the racks only if there are some", () => {
        expect(file([]).version).toBe(6);
        expect("racks" in file([])).toBe(false);
        expect(file(RACKS).version).toBe(6);
        expect(parsePatchV2({ ...file(RACKS), version: 5 }).racks).toEqual(RACKS);                  // 3.72.0 to 3.74.0
        expect(parsePatchV2(file(RACKS)).racks).toEqual(RACKS);
        expect(parsePatchV2(normalizePatch(file(RACKS))).racks).toEqual(RACKS);
        expect(parsePatchV2(file([])).racks).toEqual([]);
        expect(parsePatchV2(file([{ id: "r9", x: 1, y: 2, modules: [] }])).racks).toEqual([{ id: "r9", name: "Rack 1", x: 1, y: 2, modules: [] }]);    // 3.72.0
        expect(() => parsePatchV2(file([{ ...RACKS[0], presets: [{ name: "P", values: { "1": { g: "x" } } }] }]))).toThrow(/presets\[0\]\.values/);
        const stopped = [{ ...RACKS[0], on: false }];
        expect(parsePatchV2(file(stopped)).racks).toEqual(stopped);
        expect(parsePatchV2(file([{ ...RACKS[0], on: true }])).racks).toEqual([RACKS[0]]);
        expect(() => parsePatchV2(file([{ ...RACKS[0], on: "no" }]))).toThrow(/racks\[0\]\.on/);
        expect(() => parsePatchV2({ ...file([]), racks: [{ id: "r1", name: "r1", x: "0", y: 0, modules: [] }] })).toThrow(/racks\[0\]\.x/);
        expect(() => parsePatchV2({ ...file([]), version: 8 })).toThrow(/version/);
    });
    it("a document: version 7, the table of the racks only if there are some, and back", async () => {
        const environment = { libfaust: "", libraries: null };
        const plain = await documentFromPatch(file([]), "S", environment);
        expect(plain.document.version).toBe(7);
        expect("racks" in plain.document).toBe(false);
        const { document, codes } = await documentFromPatch(file(RACKS), "S", environment);
        expect(document.version).toBe(7);
        const read = parseDocument(JSON.parse(JSON.stringify(document)));
        expect(read).toEqual(document);
        expect(patchFromDocument(read, (h) => codes.get(h)).racks).toEqual(RACKS);
        expect(patchFromDocument(read, (h) => codes.get(h)).version).toBe(6);
        expect(() => parseDocument({ ...document, racks: 3 })).toThrow(/racks/);
    });
});
