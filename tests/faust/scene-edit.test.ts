// The edits of the assistant (src/remote/SceneEdit.ts): from a state of the scene and a list of operations, the state wanted;
// the modules are those of the library, compiled.
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { compileJson } from "../helpers/faust";
import { newScene } from "../../src/model/AudioModules";
import { EditPlan, freePlace, Known, Missing, moduleInfo, planEdit } from "../../src/remote/SceneEdit";
import { RemoteError } from "../../src/remote/RemoteError";
import type { SceneSnapshot } from "../../src/Scenes/SceneClass";

const LIBRARY = path.resolve(__dirname, "../../public/faust-modules");
const known = new Known();

function empty(): SceneSnapshot {
    const file = newScene("test", { x: 1000, y: 90 });
    return {
        modules: file.modules.map((m) => ({ id: m.id, name: m.name, code: m.code, x: m.x, y: m.y, numInputs: m.inputs, params: {}, modulations: [] })),
        connections: [], resources: file.resources, racks: [],
    };
}

async function edit(scene: SceneSnapshot, operations: unknown, limit = 120): Promise<EditPlan> {
    const firstId = 1 + Math.max(0, ...scene.modules.map((m) => Number(m.id) || 0));
    for (; ;) {
        try {
            return planEdit(scene, operations, known, { firstId, center: { x: 500, y: 400 }, limit });
        } catch (e) {
            if (!(e instanceof Missing)) throw e;
            const need = e.need;
            if (need.kind == "library") known.library.set(need.path, { name: need.path.split("/").pop()!, code: readFileSync(path.join(LIBRARY, need.path + ".dsp"), "utf8") });
            else known.infos.set(Known.key(need.name, need.code), moduleInfo(need.code, await compileJson("FaustDSP", need.code)));
        }
    }
}

async function refusal(scene: SceneSnapshot, operations: unknown, limit?: number): Promise<RemoteError> {
    const before = JSON.stringify(scene);
    const error = await edit(scene, operations, limit).then(() => { throw new Error("accepted"); }, (e) => e);
    expect(error).toBeInstanceOf(RemoteError);
    expect(JSON.stringify(scene)).toBe(before);
    return error;
}

const spec = readFileSync(path.resolve(__dirname, "../../Documentation/REMOTE-SPEC.md"), "utf8");
const BASS = JSON.parse(/```json\n(\{ "label"[\s\S]*?)```/.exec(spec)![1]).operations;

const pair = [
    { op: "add", as: "$lfo", library: "modular/LFO", at: { x: 0, y: 0 } },
    { op: "add", as: "$vca", library: "modular/VCA", at: { x: 300, y: 0 } },
];

describe("an edit", () => {
    it("builds the bass of the specification", async () => {
        const { target, ids, racks, unplaced, warnings } = await edit(empty(), BASS);
        expect(ids).toEqual({ $clock: "1", $seq: "2", $osc: "3", $env: "4", $amp: "5" });
        expect(racks).toEqual({ Basse: "r1" });
        expect(target.connections).toEqual(["1:0>2:0", "2:0>3:0", "2:1>4:0", "3:2>5:0", "4:0>5:1", "5:0>output:0", "5:0>output:1"]);
        expect(target.modules.find((m) => m.id == "3")!.params).toEqual({ "/VCO/VCO/Octave": -2 });
        expect(target.modules.find((m) => m.id == "3")!.modulations.map((m) => m.spec.mode)).toEqual(["add"]);
        expect(target.racks![0].modules).toEqual(["1", "2", "3", "4", "5"]);
        expect(unplaced).toEqual([{ rack: "r1" }]);
        expect(warnings).toEqual([]);
        expect(target.resources!.map((r) => r.name)).toEqual(["ADSR", "Clock", "Output", "Sequencer", "VCA", "VCO"]);
    });

    it("leaves the scene as it was when an operation is wrong, and tells which one", async () => {
        const e = await refusal(empty(), [...BASS, { op: "connect", from: "$osc.nothing", to: "output.0" }]);
        expect(e.code).toBe("unknown_port");
        expect(e.details).toEqual({ ports: ["sine", "triangle", "saw", "square"], operation: BASS.length });
    });

    it("numbers the ports of the modulations again when one is removed, or when the inputs of a module change", async () => {
        const first = (await edit(empty(), [...pair,
            { op: "modulate", from: "$lfo.0", to: "$vca", control: "Gain" }, { op: "modulate", from: "$lfo.0", to: "$vca", control: "Response" }, { op: "connect", from: "$vca.0", to: "output.0" }])).target;
        expect(first.connections).toEqual(["1:0>2:1", "1:0>2:2", "2:0>output:0"]);
        const without = (await edit(first, [{ op: "unmodulate", to: "2", control: "Gain" }])).target;
        expect(without.connections).toEqual(["1:0>2:1", "2:0>output:0"]);
        expect(without.modules.find((m) => m.id == "2")!.modulations.map((m) => m.widget)).toEqual(["/VCA/VCA/Response"]);
        const code = 'import("stdfaust.lib"); process = vgroup("VCA", (_, _ :> _) * hslider("[0]Gain", 0, 0, 1, 0.01));';
        const { target, changed, warnings } = await edit(first, [{ op: "code", module: "2", code }]);
        expect(target.connections).toEqual(["1:0>2:2", "2:0>output:0"]);        // Gain, after two audio inputs; Response is no longer there
        expect(changed).toEqual(["2"]);
        expect(warnings).toEqual(["module 2: the modulation of /VCA/VCA/Response is removed"]);
    });

    it("sets the depth of a modulation, new or not", async () => {
        const first = (await edit(empty(), [...pair, { op: "modulate", from: "$lfo.0", to: "$vca", control: "Gain", depth: 0.25 }])).target;
        const depth = (s: SceneSnapshot) => Object.entries(s.modules.find((m) => m.id == "2")!.params).filter(([a]) => /depth/.test(a)).map(([, v]) => v);
        expect(depth(first)).toEqual([0.25]);
        const again = await edit(first, [{ op: "modulate", from: "1.0", to: "2", control: "Gain", depth: -1 }]);
        expect(depth(again.target)).toEqual([-1]);
        expect(again.target.connections).toEqual(["1:0>2:1"]);
        expect(again.warnings).toEqual(["operation 0: this cable was there already"]);
        expect((await refusal(first, [{ op: "modulate", from: "1.0", to: "2", control: "Gain", depth: 3 }])).code).toBe("out_of_range");
    });

    it("removes a modulation with its last cable, and only then", async () => {
        const scene = (await edit(empty(), [...pair, { op: "add", as: "$b", copy: "$lfo" },
            { op: "modulate", from: "$lfo.0", to: "$vca", control: "Gain" }, { op: "modulate", from: "$b.0", to: "$vca", control: "Gain" }])).target;
        const one = (await edit(scene, [{ op: "remove", modules: ["1"] }])).target;
        expect(one.modules.find((m) => m.id == "2")!.modulations.length).toBe(1);
        const none = (await edit(one, [{ op: "unmodulate", to: "2", control: "Gain", from: "3.0" }])).target;
        expect(none.modules.find((m) => m.id == "2")!.modulations).toEqual([]);
        expect(none.connections).toEqual([]);
    });

    it("shares a resource between the modules of one code, and changes them together", async () => {
        const scene = (await edit(empty(), [{ op: "add", library: "modular/VCA" }, { op: "add", library: "modular/VCA" }, { op: "add", name: "VCA", code: "process = _;" }])).target;
        expect(scene.modules.map((m) => m.name)).toEqual(["VCA", "VCA", "VCA-2", "Output"]);
        const { target, changed } = await edit(scene, [{ op: "code", module: "1", code: "process = _ * 0.5;" }]);
        expect(changed).toEqual(["1", "2"]);
        expect(target.resources!.find((r) => r.name == "VCA")!.code).toBe("process = _ * 0.5;");
        expect(target.modules[2].code).toBe(scene.modules[2].code);
    });

    it("copies a module with its settings, without its cables", async () => {
        const { target } = await edit(empty(), [...pair, { op: "set", module: "$vca", values: { Gain: 0.5 } }, { op: "connect", from: "$lfo.0", to: "$vca.0" }, { op: "add", as: "$c", copy: "$vca" }]);
        const [, vca, copy] = target.modules;
        expect(copy).toMatchObject({ id: "3", name: "VCA", params: vca.params, modulations: [] });
        expect(target.connections).toEqual(["1:0>2:0"]);
    });

    it("puts modules in racks and out of them, stops a rack, removes it with its modules", async () => {
        const scene = (await edit(empty(), [...pair, { op: "rack", name: "A", modules: ["$vca", "$lfo"] }, { op: "power", rack: "A", on: false }])).target;
        expect(scene.racks).toEqual([{ id: "r1", name: "A", x: 0, y: 0, modules: ["2", "1"], on: false }]);
        expect(scene.modules.filter((m) => m.id != "output").map((m) => [m.x, m.y])).toEqual([[0, 0], [0, 0]]);
        expect((await refusal(scene, [{ op: "move", module: "1", at: { x: 1, y: 1 } }])).code).toBe("failed");
        const out = await edit(scene, [{ op: "unrack", modules: ["1"] }]);
        expect(out.target.racks![0].modules).toEqual(["2"]);
        expect(out.unplaced).toEqual([{ modules: ["1"] }]);
        const gone = (await edit(scene, [{ op: "remove", racks: ["A"] }])).target;
        expect([gone.racks, gone.modules.map((m) => m.id)]).toEqual([[], ["output"]]);
        const renamed = await edit(scene, [{ op: "add", as: "$x", library: "modular/VCA" }, { op: "rack", name: "A", modules: ["$x"] }, { op: "power", rack: "A", on: true }]);
        expect(renamed.target.racks!.map((r) => [r.name, r.on !== false])).toEqual([["A", false], ["A 2", true]]);     // the one of this call
    });

    it("gives each refusal its code and what corrects it", async () => {
        const scene = (await edit(empty(), pair)).target;
        const cases: Array<[any, string, object]> = [
            [{ op: "explode" }, "invalid", {}],
            [{ op: "add" }, "invalid", {}],
            [{ op: "constructor" }, "invalid", {}],
            [{ op: "move", module: "1", x: 10, y: 10 }, "invalid", { arguments: ["op", "module", "at"] }],
            [{ op: "add", as: "osc", library: "modular/VCO" }, "invalid", {}],
            [{ op: "add", code: "process = _;", name: 'a"b' }, "invalid", {}],
            [{ op: "remove", modules: ["9"] }, "unknown_module", { modules: [{ id: "1", name: "LFO" }, { id: "2", name: "VCA" }, { id: "output", name: "Output" }] }],
            [{ op: "remove", modules: ["constructor"] }, "unknown_module", {}],
            [{ op: "remove", modules: ["$constructor"] }, "unknown_module", {}],
            [{ op: "connect", from: "1.7", to: "2.0" }, "unknown_port", {}],
            [{ op: "connect", from: "1.0", to: "2.1" }, "unknown_port", { ports: ["audio"] }],
            [{ op: "connect", from: "1", to: "2.0" }, "invalid", {}],
            [{ op: "disconnect", from: "1.0", to: "2.0" }, "not_connected", { cables: [] }],
            [{ op: "modulate", from: "1.0", to: "2", control: "Pitch" }, "unknown_control", { controls: ["Gain", "Response"] }],
            [{ op: "modulate", from: "1.0", to: "2", control: "Gain", mode: "linear" }, "invalid", {}],
            [{ op: "unmodulate", to: "2", control: "Gain" }, "not_connected", {}],
            [{ op: "set", module: "2", values: { Gain: 1.5 } }, "out_of_range", { min: 0, max: 1 }],
            [{ op: "set", module: "2", values: { Gain: "1" } }, "invalid", {}],
            [{ op: "set", module: "2", values: {} }, "invalid", {}],
            [{ op: "power", rack: "none", on: true }, "unknown_rack", { racks: [] }],
            [{ op: "move", module: "1" }, "invalid", {}],
            [{ op: "move", module: "1", at: { x: 1 } }, "invalid", {}],
        ];
        for (const [operation, code, details] of cases) {
            const e = await refusal(scene, [operation]);
            expect([JSON.stringify(operation), e.code]).toEqual([JSON.stringify(operation), code]);
            expect(e.details).toMatchObject({ ...details, operation: 0 });
        }
        expect((await refusal(scene, [])).code).toBe("invalid");
        expect((await refusal(scene, Array.from({ length: 201 }, () => ({ op: "remove", modules: ["1"] })))).code).toBe("invalid");
        expect((await refusal(scene, [{ op: "add", library: "modular/VCA" }], 3)).code).toBe("limit");
        const twice = 'process = hgroup("a", hslider("x", 0, 0, 1, 0.1)), hgroup("b", hslider("x", 0, 0, 1, 0.1));';
        expect(await refusal(scene, [{ op: "add", as: "$t", code: twice, name: "T" }, { op: "set", module: "$t", values: { x: 1 } }]))
            .toMatchObject({ code: "ambiguous_control", details: { controls: ["/T/a/x", "/T/b/x"], operation: 1 } });
    });

    it("keeps the settings still there, within their new bounds, when a code changes", async () => {
        const first = (await edit(empty(), [{ op: "add", as: "$m", name: "M", code: 'process = hslider("a", 0, 0, 10, 1) + hslider("b", 0, 0, 1, 0.1);' }, { op: "set", module: "$m", values: { a: 9, b: 0.5 } }])).target;
        const { target } = await edit(first, [{ op: "code", module: "1", code: 'process = hslider("a", 0, 0, 5, 1);' }]);
        expect(target.modules[0].params).toEqual({ "/M/a": 5 });
    });

    it("keeps the reserved inputs out of the ports (the shared clock, the speakers)", async () => {
        const { target } = await edit(empty(), [{ op: "add", as: "$c", library: "modular/SyncClock" }, { op: "add", as: "$l", library: "modular/LFO" }, { op: "modulate", from: "$l.0", to: "output", control: "Level" }, { op: "connect", from: "$l.0", to: "output.right" }]);
        expect(target.modules[0].numInputs).toBe(0);
        expect(target.connections).toEqual(["2:0>output:1", "2:0>output:2"]);
    });
});

describe("a free place", () => {
    const overlap = (a: any, b: any) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    it("is the center when nothing is there", () => {
        expect(freePlace({ width: 100, height: 50 }, { x: 500, y: 400 }, [])).toEqual({ x: 450, y: 375 });
    });
    it("never covers anything, whatever is on the stage", () => {
        let seed = 1;
        const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
        for (let k = 0; k < 2000; k++) {
            const others = Array.from({ length: random(12) }, () => ({ x: random(1500), y: random(900), width: 50 + random(600), height: 50 + random(500) }));
            const size = { width: 50 + random(800), height: 50 + random(500) }, at = freePlace(size, { x: 700, y: 450 }, others);
            expect(others.some((b) => overlap({ ...at, ...size }, b))).toBe(false);
        }
    });
});

describe("the channels", () => {
    const fx = { op: "add", as: "$fx", name: "Fx", code: 'declare inlets "in"; process = *(hslider("g", 0.5, 0, 1, 0.1));', at: { x: 0, y: 0 } };
    const src = { op: "add", as: "$src", name: "Src", code: "process = 1, 2, 3;", at: { x: 0, y: 300 } };

    it("are given with their ports, whose cables may be in the same call; a modulation comes after them", async () => {
        const { target } = await edit(empty(), [fx, src, { op: "modulate", from: "$src.2", to: "$fx", control: "g" }, { op: "set_channels", module: "$fx", channels: 2 },
            { op: "connect", from: "$src.1", to: "$fx.in 2" }, { op: "connect", from: "$fx.1", to: "output.1" }, { op: "add", copy: "$fx", at: { x: 0, y: 600 } }]);
        expect(target.modules.find((m) => m.id == "1")).toMatchObject({ channels: 2, numInputs: 2 });
        expect(target.modules.find((m) => m.id == "3")).toMatchObject({ channels: 2, numInputs: 2 });
        expect(target.connections).toEqual(["1:1>output:1", "2:1>1:1", "2:2>1:2"]);
        const one = await edit(target, [{ op: "set_channels", module: "1", channels: 1 }]);
        expect(one.target.connections).toEqual(["2:2>1:1"]);
        expect("channels" in one.target.modules.find((m) => m.id == "1")!).toBe(false);
    });

    it("stay when the code changes, unless it can no longer have them", async () => {
        const { target } = await edit(empty(), [fx, src, { op: "set_channels", module: "$fx", channels: 3 }, { op: "connect", from: "$src.2", to: "$fx.2" }]);
        const kept = await edit(target, [{ op: "code", module: "1", code: "process = abs;" }]);
        expect([kept.target.modules.find((m) => m.id == "1")!.channels, kept.target.connections, kept.warnings]).toEqual([3, ["2:2>1:2"], []]);
        const lost = await edit(target, [{ op: "code", module: "1", code: "process = _, _;" }]);
        expect([lost.target.modules.find((m) => m.id == "1")!.numInputs, lost.target.connections, lost.warnings.length]).toEqual([2, [], 2]);
    });

    it("are refused beyond 8, or to a module that cannot have them", async () => {
        for (const channels of [0, 9, 1.5, "2"]) expect((await refusal(empty(), [fx, { op: "set_channels", module: "$fx", channels }])).code).toBe("invalid");
        expect((await refusal(empty(), [src, { op: "set_channels", module: "$src", channels: 2 }])).code).toBe("failed");
        expect((await refusal(empty(), [fx, { op: "connect", from: "$fx.1", to: "output.0" }])).code).toBe("unknown_port");
    });
});

describe("the contract", () => {
    it("describes the arguments of the operations", async () => {
        const { inputSchema } = JSON.parse(readFileSync(path.resolve(__dirname, "../../public/mcp/tools.json"), "utf8")).tools.find((t: any) => t.name == "edit_scene");
        const { properties } = inputSchema.properties.operations.items, seen = new Set(["op"]);
        for (const op of properties.op.enum) {
            const e = await refusal(empty(), [{ op, nothing: 1 }]);
            for (const name of e.details.arguments as string[]) {
                seen.add(name);
                // each argument says which operations use it ("at" for three of them)
                if (name != "op") expect([op, name, new RegExp(`(^|[ .])${op}[,:]`).test(properties[name].description)]).toEqual([op, name, true]);
            }
        }
        expect([...seen].sort()).toEqual(Object.keys(properties).sort());
    });
});
