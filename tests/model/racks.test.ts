// The racks of a scene (src/model/Racks.ts, Documentation/RACK-SPEC.md), and their storage: patch files, documents.
import { describe, expect, it } from "vitest";
import { adoptRacks, RACK, rackLayout, Racks, Size, slotAt, slotX } from "../../src/model/Racks";
import { Patch } from "../../src/model/Patch";
import { parsePatchV2, PatchFileV2, serializePatch } from "../../src/model/PatchFormat";
import { documentFromPatch, normalizePatch, parseDocument, patchFromDocument } from "../../src/documents/DocumentFormat";

const sizes: Record<string, Size> = { a: { width: 100, height: 200 }, b: { width: 236, height: 865 }, c: { width: 50, height: 480 } };
const sizeOf = (id: string) => sizes[id];

describe("the layout of a rack", () => {
    it("gives the least height, or that of the tallest module", () => {
        expect(rackLayout({ id: "r", x: 0, y: 0, modules: ["a", "c"] }, sizeOf).height).toBe(480);
        expect(rackLayout({ id: "r", x: 0, y: 0, modules: ["a", "b", "c"] }, sizeOf).height).toBe(865);
        expect(rackLayout({ id: "r", x: 0, y: 0, modules: [] }, sizeOf).height).toBe(480);
    });
    it("places the modules side by side, without holes, then the free place", () => {
        const l = rackLayout({ id: "r", x: 1000, y: 50, modules: ["a", "b", "c"] }, sizeOf);
        const x0 = 1000 + RACK.post;
        expect(l.places.map((p) => [p.id, p.x, p.y])).toEqual([["a", x0, 50 + RACK.rail], ["b", x0 + 100, 50 + RACK.rail], ["c", x0 + 336, 50 + RACK.rail]]);
        expect(l.free).toEqual({ x: x0 + 386, width: RACK.free });
        expect(l.frame).toEqual({ x: 1000, y: 50, width: 386 + RACK.free + 2 * RACK.post, height: 865 + 2 * RACK.rail });
        expect(rackLayout({ id: "r", x: 0, y: 0, modules: [] }, sizeOf).frame.width).toBe(RACK.empty + 2 * RACK.post);
    });
    it("finds the slot of a point", () => {
        const l = rackLayout({ id: "r", x: -RACK.post, y: 0, modules: ["a", "b"] }, sizeOf);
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
    it("cannot be changed from outside", () => {
        const racks = new Racks();
        racks.create(0, 0, ["1"]);
        racks.list()[0].modules.push("2");
        expect(racks.list()[0].modules).toEqual(["1"]);
    });
    it("read from a file: unknown modules, modules in two racks and repeated ids are left out, and told", () => {
        const warnings: string[] = [];
        const adopted = adoptRacks([
            { id: "r1", x: 1, y: 2, modules: ["a", "ghost", "b"] }, { id: "r2", x: 3, y: 4, modules: ["b", "c"] }, { id: "r2", x: 0, y: 0, modules: [] },
        ], (id) => ({ a: "7", b: "8", c: "9" } as Record<string, string>)[id], warnings);
        expect(adopted).toEqual([{ id: "r1", x: 1, y: 2, modules: ["7", "8"] }, { id: "r2", x: 3, y: 4, modules: ["9"] }]);
        expect(warnings.length).toBe(3);
    });
});

describe("the storage of the racks", () => {
    const file = (racks: any): PatchFileV2 => {
        const patch = new Patch();
        for (const id of ["1", "2"]) patch.addModule({ id, name: "M" + id, code: "process = _;", numInputs: 1, numOutputs: 1 });
        return JSON.parse(JSON.stringify(serializePatch(patch, "S", false, [], racks)));
    };
    const RACKS = [{ id: "r1", x: 60, y: 110, modules: ["2", "1"] }, { id: "r4", x: 0, y: 900, modules: [] }];

    it("a patch file: version 5 with racks, as before without", () => {
        expect(file([]).version).toBe(4);
        expect("racks" in file([])).toBe(false);
        expect(file(RACKS).version).toBe(5);
        expect(parsePatchV2(file(RACKS)).racks).toEqual(RACKS);
        expect(parsePatchV2(normalizePatch(file(RACKS))).racks).toEqual(RACKS);
        expect(parsePatchV2(file([])).racks).toEqual([]);
        expect(() => parsePatchV2({ ...file([]), racks: [{ id: "r1", x: "0", y: 0, modules: [] }] })).toThrow(/racks\[0\]\.x/);
        expect(() => parsePatchV2({ ...file([]), version: 6 })).toThrow(/version/);
    });
    it("a document: version 6 with racks, as before without, and back", async () => {
        const environment = { libfaust: "", libraries: null };
        const plain = await documentFromPatch(file([]), "S", environment);
        expect(plain.document.version).toBe(5);
        expect("racks" in plain.document).toBe(false);
        const { document, codes } = await documentFromPatch(file(RACKS), "S", environment);
        expect(document.version).toBe(6);
        const read = parseDocument(JSON.parse(JSON.stringify(document)));
        expect(read).toEqual(document);
        expect(patchFromDocument(read, (h) => codes.get(h)).racks).toEqual(RACKS);
        expect(patchFromDocument(read, (h) => codes.get(h)).version).toBe(5);
        expect(() => parseDocument({ ...document, racks: 3 })).toThrow(/racks/);
    });
});
