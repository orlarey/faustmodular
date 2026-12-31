// Faust export: compiled with libfaust and compared with the expected semantics.
import { describe, expect, it } from "vitest";
import { exportFaust, unexportedModules } from "../../src/export/FaustExporter";
import { capColors } from "../../src/model/ModuleColors";
import { wrapModuleCode } from "../../src/model/ModuleCode";
import { Patch } from "../../src/model/Patch";
import { compileJson, renderConstant, widgetAddresses } from "../helpers/faust";

// A patch with a module that gives the channels of the microphone, and one that sends its inputs to the speakers.
function makePatch(io = { inputs: 2, outputs: 2 }): Patch {
    const patch = new Patch();
    const bus = (n: number) => `par(i, ${n}, _)`;
    if (io.inputs > 0) patch.addModule({ id: "input", name: "In", code: `declare microphone "${io.inputs}"; process = ${bus(io.inputs)};`, numInputs: 0, numOutputs: io.inputs });
    patch.addModule({ id: "output", name: "Out", code: `declare speakers "${io.outputs}"; process = ${bus(io.outputs)};`, numInputs: io.outputs, numOutputs: 0 });
    return patch;
}

function add(patch: Patch, id: string, code: string, numInputs: number, numOutputs: number, name = id): void {
    patch.addModule({ id, name, code: `process = ${code};`, numInputs, numOutputs });
}

const port = (module: string, p: number) => ({ module, port: p });

async function run(patch: Patch, inputs: number[] = [], length = 4, forceStereo = false) {
    const result = exportFaust(patch, { name: "Test", forceStereo });
    const out = await renderConstant("export", result.code, inputs, length);
    return { ...result, out: out.map((channel) => channel.map((x) => +x.toFixed(5))) };
}

describe("Faust export", () => {
    it("exports an empty patch as silence on every output", async () => {
        const r = await run(makePatch({ inputs: 2, outputs: 3 }));
        expect([r.inputs, r.outputs]).toEqual([0, 3]);
        expect(r.out).toEqual([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    });

    it("routes port to port, sums fan-in and leaves unconnected inputs silent", async () => {
        const patch = makePatch({ inputs: 2, outputs: 3 });
        add(patch, "A", "1, 2, 3", 0, 3);
        add(patch, "B", "_, _ <: -, +", 2, 2);           // (x - y, x + y)
        patch.connect(port("A", 1), port("B", 0));
        patch.connect(port("A", 0), port("B", 1));
        patch.connect(port("B", 0), port("output", 0));   // 2 - 1 = 1
        patch.connect(port("A", 2), port("output", 0));   // fan-in: 1 + 3 = 4
        patch.connect(port("B", 1), port("output", 2));   // 3
        const r = await run(patch, [], 2);
        expect(r.out).toEqual([[4, 4], [0, 0], [3, 3]]);
    });

    it("exports the channels of a module, with a modulation of all of them", async () => {
        const patch = makePatch({ inputs: 0, outputs: 2 });
        add(patch, "A", "1, 2, 0.5", 0, 3);
        const spec = { target: "g", mode: "add" as const, min: 0, max: 10, exponential: false };
        patch.addModule({ id: "fx", name: "fx", code: 'process = *(hslider("g", 3, 0, 10, 0.1));', numInputs: 2, numOutputs: 2, channels: 2 });
        for (const k of [0, 1]) {
            patch.connect(port("A", k), port("fx", k));
            patch.connect(port("fx", k), port("output", k));
        }
        const plain = await run(patch, [], 2);
        expect(plain.out).toEqual([[3, 3], [6, 6]]);
        expect(widgetAddresses(await compileJson("export", plain.code)).filter((a) => a.endsWith("/g"))).toHaveLength(1);
        patch.addModulation("fx", "/fx/g", spec);
        patch.connect(port("A", 2), port("fx", 2));
        const { out } = await run(patch, [], 2);
        expect(out[0][0]).not.toBe(3);
        expect(out[1][0]).toBeCloseTo(2 * out[0][0], 4);
    });

    it("tells the nature of the signals of the modulations, for the lights of the interface of the program", async () => {
        const patch = makePatch({ inputs: 0, outputs: 2 });
        add(patch, "A", "1, 2", 0, 2);
        const spec = (target: string) => ({ target, mode: "modulate" as const, min: 0, max: 1, exponential: false });
        for (const id of ["one", "two"]) {
            patch.addModule({ id, name: "fx", code: 'process = hslider("X", 0.5, 0, 1, 0.1) + hslider("Y", 0.5, 0, 1, 0.1);', numInputs: 0, numOutputs: 1 });
            patch.addModulation(id, "/fx/X", spec("X"));
            patch.addModulation(id, "/fx/Y", spec("Y"));
            patch.connect(port(id, 0), port("output", 0));
            patch.connect(port("A", 0), port(id, 0));
        }
        patch.connect(port("A", 1), port("one", 1));
        patch.connect(port("A", 0), port("one", 1));
        const signals = async (options: object) => {
            const found: string[] = [];
            const walk = (items: any[]) => items.forEach((item) => {
                const meta = Object.assign({}, ...(item.meta ?? []));
                if (meta.driven) found.push(`${meta.driven} ${meta.signal}`);
                walk(item.items ?? []);
            });
            walk((await compileJson("export", exportFaust(patch, { name: "Test", ...options }).code)).ui as any);
            return found.sort();
        };
        expect(await signals({ signalOf: (from: { port: number }) => from.port == 0 ? "control" : "gate" })).toEqual(["X control", "X control", "Y mixed", "Y undefined"]);
        expect(await signals({})).toEqual(["X undefined", "X undefined", "Y undefined", "Y undefined"]);
    });

    it("leaves out the modules of a stopped rack, and those that lead only to them: what they feed gets 0", async () => {
        const patch = makePatch({ inputs: 0, outputs: 2 });
        add(patch, "far", "1", 0, 1);
        add(patch, "held", "+(2)", 1, 1);
        add(patch, "free", "+(10)", 1, 1);
        patch.connect(port("far", 0), port("held", 0));
        patch.connect(port("held", 0), port("free", 0));
        patch.connect(port("held", 0), port("output", 0));
        patch.connect(port("free", 0), port("output", 1));
        const stopped = new Set(["held"]);
        const code = exportFaust(patch, { name: "Test", stopped }).code;
        expect((await renderConstant("export", code, [], 2)).map((c) => [...c])).toEqual([[0, 0], [10, 10]]);
        expect(unexportedModules(patch, stopped).map((m) => m.id)).toEqual(["far", "held"]);
        expect(unexportedModules(patch)).toEqual([]);
    });

    it("feeds the modules that read the microphone, keeping the numbers of its channels", async () => {
        const patch = makePatch({ inputs: 2, outputs: 2 });
        add(patch, "fx", "*(10)", 1, 1);
        patch.connect(port("input", 1), port("fx", 0));
        patch.connect(port("fx", 0), port("output", 1));
        patch.connect(port("input", 1), port("output", 0));
        const r = await run(patch, [3, 5], 2);
        expect([r.inputs, r.outputs]).toEqual([2, 2]);
        expect(r.out).toEqual([[5, 5], [50, 50]]);
    });

    it("delays feedback connections by one sample", async () => {
        const patch = makePatch({ inputs: 1, outputs: 1 });
        add(patch, "acc", "*(0.5)", 1, 1);
        patch.connect(port("input", 0), port("acc", 0));
        patch.connect(port("acc", 0), port("acc", 0));    // y = 0.5 (x + y')
        patch.connect(port("acc", 0), port("output", 0));
        const r = await run(patch, [1], 4);
        expect(r.out).toEqual([[0.5, 0.75, 0.875, 0.9375]]);
    });

    it("computes a module feeding several destinations once (one set of controls)", async () => {
        const patch = makePatch({ inputs: 0, outputs: 2 });
        add(patch, "g", 'hslider("gain", 0.5, 0, 1, 0.01)', 0, 1, "Gain");
        patch.connect(port("g", 0), port("output", 0));
        patch.connect(port("g", 0), port("output", 1));
        const json = await compileJson("e", exportFaust(patch, { name: "Test" }).code);
        expect(widgetAddresses(json)).toEqual(["/Test/gain"]);
    });

    it("gives distinct controls to distinct instances of the same module", async () => {
        const patch = makePatch({ inputs: 0, outputs: 2 });
        add(patch, "g1", 'hslider("gain", 0.5, 0, 1, 0.01)', 0, 1, "Gain");
        add(patch, "g2", 'hslider("gain", 0.5, 0, 1, 0.01)', 0, 1, "Gain");
        patch.connect(port("g1", 0), port("output", 0));
        patch.connect(port("g2", 0), port("output", 1));
        const json = await compileJson("e", exportFaust(patch, { name: "Test" }).code);
        expect(widgetAddresses(json)).toEqual(["/Test/Gain_1/gain", "/Test/Gain_2/gain"]);
    });

    it("leaves out the modules that do not reach the output", async () => {
        const patch = makePatch({ inputs: 0, outputs: 2 });
        add(patch, "used", "0.25", 0, 1);
        add(patch, "lost", 'hslider("lost", 0.5, 0, 1, 0.01)', 0, 1);
        add(patch, "end", "*(2)", 1, 1);
        patch.connect(port("used", 0), port("output", 0));
        patch.connect(port("lost", 0), port("end", 0));
        expect(unexportedModules(patch).map((m) => m.id)).toEqual(["lost", "end"]);
        const result = exportFaust(patch, { name: "Test" });
        expect(result.code).not.toContain("hslider(\"lost\"");
        expect((await run(patch, [], 1)).out).toEqual([[0.25], [0]]);
    });

    it("has the channels of the sound card when they are given: the others of a module are silent", async () => {
        const patch = makePatch({ inputs: 4, outputs: 4 });
        [0, 1, 2, 3].forEach((i) => patch.connect(port("input", i), port("output", (i + 2) % 4)));
        const result = exportFaust(patch, { name: "Test", channels: { inputs: 3, outputs: 2 } });
        expect([result.inputs, result.outputs]).toEqual([3, 2]);
        expect((await renderConstant("export", result.code, [1, 2, 3], 1)).map((c) => c[0])).toEqual([3, 0]);
    });

    it("adds up the modules that send to the speakers; one with outputs of its own, a modulation, the timeline", async () => {
        const patch = makePatch({ inputs: 2, outputs: 2 });
        // three inputs that are not ports: beat, run (0 in an exported program), then the microphone; two outputs that are not
        add(patch, "both", '1', 0, 0);
        patch.updateModule("both", { code: 'declare sync "beat; run";\ndeclare microphone "1";\ndeclare speakers "2";\nprocess(x, b, r, m) = x * hslider("g", 1, 0, 4, 0.1), b + r + m, x + 10;' });
        patch.setArity("both", 1, 1);
        add(patch, "c", "2, 3", 0, 2);
        patch.addModulation("both", "/both/g", { target: "g", mode: "scale", min: 0, max: 4, exponential: false });
        patch.connect(port("c", 0), port("both", 0));
        patch.connect(port("c", 1), port("both", 1));
        patch.connect(port("both", 0), port("output", 1));
        const r = await run(patch, [100, 0], 1);
        expect([r.inputs, r.outputs]).toEqual([1, 2]);
        expect(r.out).toEqual([[100], [2 * 3 + 12]]);
    });

    it("adapts the channels to stereo with the bus rule when asked", async () => {
        const patch = makePatch({ inputs: 1, outputs: 4 });
        add(patch, "A", "_ <: _, *(2), *(3), *(4)", 1, 4);
        patch.connect(port("input", 0), port("A", 0));
        [0, 1, 2, 3].forEach((i) => patch.connect(port("A", i), port("output", i)));
        // stereo inputs 1 and 2 are summed into the mono input; outputs 1+3 and 2+4 are mixed
        const r = await run(patch, [1, 2], 1, true);
        expect([r.inputs, r.outputs]).toEqual([2, 2]);
        expect(r.out).toEqual([[3 + 9], [6 + 12]]);
    });

    it("matches a sample-by-sample simulation of the patch on random patches with cycles", async () => {
        // Memoryless modules: the only state comes from the feedback connections.
        const pool: Array<{ code: string; inputs: number; outputs: number; f: (x: number[]) => number[] }> = [
            { code: "0.3", inputs: 0, outputs: 1, f: () => [0.3] },
            { code: "-0.2, 0.1", inputs: 0, outputs: 2, f: () => [-0.2, 0.1] },
            { code: "*(0.5)", inputs: 1, outputs: 1, f: ([x]) => [0.5 * x] },
            { code: "_, _ <: +, - : *(0.5), *(0.25)", inputs: 2, outputs: 2, f: ([x, y]) => [0.5 * (x + y), 0.25 * (x - y)] },
            { code: "_ <: *(0.4), *(-0.3), _", inputs: 1, outputs: 3, f: ([x]) => [0.4 * x, -0.3 * x, x] },
            { code: "+, _ : + : *(0.3)", inputs: 3, outputs: 1, f: ([x, y, z]) => [0.3 * (x + y + z)] },
        ];
        let seed = 2026;
        const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
        const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
        const LENGTH = 6;

        for (let trial = 0; trial < 40; trial++) {
            const patch = makePatch({ inputs: 2, outputs: 2 });
            const kinds = new Map<string, typeof pool[number]>();
            const count = 1 + Math.floor(random() * 6);
            for (let i = 0; i < count; i++) {
                const kind = pick(pool);
                kinds.set(`m${i}`, kind);
                add(patch, `m${i}`, kind.code, kind.inputs, kind.outputs);
            }
            const modules = patch.getModules();
            for (let e = 0; e < 3 * count; e++) {
                const from = pick(modules.filter((m) => m.numOutputs > 0));
                const to = pick(modules.filter((m) => m.numInputs > 0));
                const a = port(from.id, Math.floor(random() * from.numOutputs));
                const b = port(to.id, Math.floor(random() * to.numInputs));
                if (!patch.findConnection(a, b)) patch.connect(a, b);
            }
            const inputs = [0.7, -0.4];

            // Reference: per sample, modules in topological order; feedback connections read
            // the value of their source at the previous sample.
            const { feedback, order } = patch.analyze();
            const expected: number[][] = [[], []];
            let previous = new Map<string, number>();
            for (let t = 0; t < LENGTH; t++) {
                const current = new Map<string, number>();
                inputs.forEach((v, i) => current.set(`input:${i}`, v));
                const inputOf = (id: string, p: number) => patch.connectionsTo(id).filter((c) => c.to.port == p).reduce((sum, c) =>
                    sum + ((feedback.has(c.id) ? previous : current).get(`${c.from.module}:${c.from.port}`) ?? 0), 0);
                for (const id of order) {
                    const kind = kinds.get(id);
                    if (!kind) continue;
                    const outs = kind.f(Array.from({ length: kind.inputs }, (_, p) => inputOf(id, p)));
                    outs.forEach((v, p) => current.set(`${id}:${p}`, v));
                }
                expected[0].push(inputOf("output", 0));
                expected[1].push(inputOf("output", 1));
                previous = current;
            }

            const result = exportFaust(patch, { name: "Random" });
            const used = Array.from({ length: result.inputs }, (_, i) => inputs[i]);
            const out = await renderConstant("random", result.code, used, LENGTH);
            out.forEach((channel, c) => channel.forEach((x, t) =>
                expect(x, `trial ${trial}, output ${c}, sample ${t}\n${result.code}`).toBeCloseTo(expected[c][t], 4)));
        }
    }, 120_000);

    it("puts the colour of the caps of a module on its group, and leaves the panel grey", async () => {
        const patch = makePatch({ inputs: 0, outputs: 1 });
        const code = (name: string, head = "") => wrapModuleCode(name, `${head} process = hslider("g[color:pink]", 0.5, 0, 1, 0.1) + hslider("h", 0.5, 0, 1, 0.1);`);
        const put = (id: string, name: string, c: string, view?: any) => {
            patch.addModule({ id, name, code: c, numInputs: 0, numOutputs: 1, view });
            patch.connect(port(id, 0), port("output", 0));
        };
        put("a", "Declared", code("Declared", 'declare panel "blue"; declare knobs "red";'));
        put("b", "Chosen", code("Chosen", 'declare knobs "red";'), { colors: { knobs: "green", panel: "pink" } });
        put("c", "Plain", code("Plain"));
        put("d", "Twin", code("Twin"), { colors: { knobs: "violet" } });
        put("e", "Twin", code("Twin"));
        put("f", "Bare", 'process = hslider("h", 0.5, 0, 1, 0.1);', { colors: { knobs: "blue" } });
        patch.addModulation("a", "/Declared/h", { target: "h", mode: "add", min: 0, max: 1, exponential: false });
        patch.connect(port("c", 0), port("a", 0));
        const json: any = await compileJson("export", exportFaust(patch, { name: "Test" }).code);
        const seen: Record<string, string> = {};
        const colors = capColors(json.ui);
        const walk = (items: any[]) => items.forEach((w) => w.items ? walk(w.items) : /\/[gh]$/.test(w.address) && (seen[w.address.replace("/Test/", "")] = colors.get(w.address) ?? "black"));
        walk(json.ui);
        // the twins are numbered in the order of the computation: the first one is e
        expect(seen).toEqual({
            "Declared/g": "pink", "Declared/h": "red", "Chosen/g": "pink", "Chosen/h": "green", "Plain/g": "pink", "Plain/h": "black",
            "Twin_1/Twin/g": "pink", "Twin_1/Twin/h": "black", "Twin_2/Twin/g": "pink", "Twin_2/Twin/h": "violet", "Bare/h": "blue",
        });
        expect(json.meta.filter((m: any) => m.panel || m.knobs)).toEqual([]);
    });
});
