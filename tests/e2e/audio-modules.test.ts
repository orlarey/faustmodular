// The audio inputs and outputs as modules (Documentation/RACK-SPEC.md, "Les entrées et les sorties audio"): the Outputs add up,
// in racks or not, their level can be modulated and kept by a preset; an older file sounds as it did; the command "to the speakers"
// takes the Output of the rack, the nearest one, or a new one; a pair of channels the sound card does not have is shown.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, BrowserContext, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let url: string;

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    url = server.resolvedUrls!.local[0];
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
}, 60_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

async function open(): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
    const context = await browser.newContext({ viewport: { width: 1500, height: 900 }, locale: "en-US" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
    await page.evaluate(async () => {
        const w = window as any, s = (globalThis as any).faustPlayground.scene, ctx = s.soundCard.speakers.context as AudioContext;
        await ctx.resume();
        const code = `registerProcessor("mean", class extends AudioWorkletProcessor {
            constructor() { super(); this.clear(); this.port.onmessage = () => { this.port.postMessage(this.sum.map((x) => x / Math.max(1, this.n))); this.clear(); }; }
            clear() { this.sum = [0, 0, 0, 0]; this.n = 0; }
            process(inputs) { for (let c = 0; c < 4; c++) for (const v of inputs[0][c] ?? []) this.sum[c] += v; this.n += 128; return true; }
        });`;
        await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "application/javascript" })));
        const tap = new AudioWorkletNode(ctx, "mean");
        s.soundCard.speakers.connect(tap);
        const read = () => new Promise<number[]>((r) => { tap.port.onmessage = (e) => r(e.data.map((x: number) => +x.toFixed(4))); tap.port.postMessage(0); });
        const wait = (t: number) => new Promise((r) => setTimeout(r, t));
        // the mean of the channels 1 to 4 sent to the sound card, once settled
        w.level = async () => { await wait(300); await read(); await wait(250); return read(); };
        w.add = async (name: string, code: string, x: number, y = 100) => (await s.addModuleFromCode(name, code, { x, y })).moduleId;
        w.library = async (name: string) => (await fetch(`/faust-modules/modular/${name}.dsp`)).text();
        w.plug = (a: string, i: number, b: string, j: number) => { s.patch.connect({ module: a, port: i }, { module: b, port: j }); };
        w.set = (id: string, label: string, value: number) => s.restoreParams(s.getModuleById(id), { [s.widgetsOf(s.getModuleById(id)).find((x: any) => x.label == label).address]: value });
    });
    return { context, page, errors };
}

describe("Output", () => {
    it("adds up with the others, on its pair of channels; its level is modulated, and kept by a preset; in a rack, exported with it", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const dc = await w.add("DC", "process = 0.4, 0.2;", 60);
            w.plug(dc, 0, "output", 0); w.plug(dc, 1, "output", 1);
            out.one = await w.level();
            const [second] = await s.duplicateModules(["output"]);
            out.two = await w.level();
            w.set(second, "Channels", 1);
            out.pairs = await w.level();
            out.used = s.usedChannels();
            // in a rack: nothing changes; its level in a preset
            const rack = s.racks.create(40, 60, [dc, "output"]).id;
            out.racked = await w.level();
            s.newPreset(rack);
            w.set("output", "Level", 50);
            out.half = await w.level();
            await s.applyPreset(rack, "Preset 1");
            out.preset = await w.level();
            // the level multiplied by a signal
            const half = await w.add("Half", "process = 0.5;", 900, 600);
            const level = s.widgetsOf(s.getModuleById("output")).find((x: any) => x.label == "Level").address;
            out.modes = s.allowedModesOf("output", level);
            await s.modulate({ module: half, port: 0 }, "output", level, "multiply");
            out.modulated = await w.level();
            // its file, without the modulation that comes from outside, opened in the scene: a rack that sounds by itself
            const file = await s.rackFile(rack);
            await s.emptyScene();
            out.silent = await w.level();
            await s.openRack(file.text);
            out.opened = await w.level();
            out.modules = s.patch.getModules().map((m: any) => m.name);
            return out;
        });
        expect(r.one).toEqual([0.4, 0.2, 0, 0]);
        expect(r.two).toEqual([0.8, 0.4, 0, 0]);
        expect(r.pairs).toEqual([0.4, 0.2, 0.4, 0.2]);
        expect(r.used).toBe(2);                 // the device of the test has two channels
        expect(r.racked).toEqual(r.pairs);
        expect(r.half).toEqual([0.1, 0.05, 0.4, 0.2]);
        expect(r.preset).toEqual(r.pairs);
        expect(r.modes).toEqual(["multiply"]);
        expect(r.modulated).toEqual([0.1, 0.05, 0.4, 0.2]);
        expect(r.silent).toEqual([0, 0, 0, 0]);
        expect(r.opened).toEqual([0.4, 0.2, 0, 0]);
        expect(r.modules.sort()).toEqual(["DC", "Output", "Output"]);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("sounds as the fixed output of an older file, the channels 3 and 4 included; undone and redone", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, fixed = { code: "", params: {}, acc: [] };
            const file = {
                format: "faustplayground-patch", version: 4, sceneName: "Old", resources: [],
                modules: [
                    { id: "input", kind: "input", name: "input", x: 10, y: 400, inputs: 0, outputs: 2, ...fixed },
                    { id: "output", kind: "output", name: "output", x: 1100, y: 120, inputs: 4, outputs: 0, ...fixed },
                    { id: "1", kind: "faust", name: "DC", x: 100, y: 100, inputs: 0, outputs: 3, params: {}, acc: [], code: 'process = vgroup("DC",environment{\nprocess = 0.1, 0.2, 0.3;\n}.process);' },
                ],
                connections: [[0, 0], [1, 1], [2, 1], [2, 3]].map(([a, b]) => ({ from: { module: "1", port: a }, to: { module: "output", port: b } })),
            };
            await s.recallScene(JSON.stringify(file));
            const list = () => s.patch.getModules().map((m: any) => `${m.name} ${m.x},${m.y}`).sort();
            const out: any = { level: await w.level(), modules: list(), version: s.describePatch().version };
            await s.deleteModules(["output"]);
            await s.history.flush();
            out.deleted = await w.level();
            await s.undo();
            out.undone = await w.level();
            return out;
        });
        expect(r.level).toEqual([0.1, 0.5, 0, 0.3]);
        expect(r.modules).toEqual(["DC 100,100", "Output 1100,120", "Output 1100,600"]);
        expect(r.version).toBe(6);
        expect(r.deleted).toEqual([0, 0, 0, 0.3]);
        expect(r.undone).toEqual(r.level);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("opens a document of an older version of the browser's storage, with its racks", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, { scene: s, documents } = (globalThis as any).faustPlayground;
            const dc = await w.add("DC", "process = 0.1, 0.2;", 60);
            await s.deleteModules(["output"]);
            s.racks.create(40, 60, [dc]);
            await s.history.flush();
            await documents.save();
            const id = documents.current.id, { committed } = await documents.store.read(id);
            const old = { ...committed, version: 6, io: { input: { x: 10, y: 400 }, output: { x: 1000, y: 300 } }, connections: [`${dc}:0>output:0`, `${dc}:1>output:1`] };
            await documents.create();
            await documents.store.commit(id, old);
            const opened = await documents.open(id);
            const m = s.patch.getModule("output");
            const dirty = documents.dirty, level = await w.level();
            return { opened, dirty, level, output: [m.name, m.x, m.y], racks: s.racks.list().length, version: (await documents.store.read(id)).committed.version, provenance: s.getResources().find((x: any) => x.name == "Output").provenance };
        });
        expect(r).toMatchObject({ opened: true, dirty: false, level: [0.1, 0.2, 0, 0], output: ["Output", 1000, 300], racks: 1 });
        expect(r.provenance).toEqual({ kind: "builtin", path: "faust-modules/modular/Output.dsp" });
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("the command to the speakers takes the Output of the rack, or the nearest one that is loose, or a new one", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const to = (id: string) => s.speakerConnections(id).map((c: any) => `${c.to.module}:${c.to.port}`).sort();
            const [racked] = await s.duplicateModules(["output"], false);
            const near = (await s.duplicateModules(["output"], false))[0];
            s.moveModule(s.getModuleById(near), 60, 420);
            const a = await w.add("A", "process = 0.1;", 60), b = await w.add("B", "process = 0.1, 0.2;", 60, 200);
            s.racks.create(600, 60, [a, racked]);
            await s.toSpeakers([a, b]);
            out.a = to(a).map((c: string) => c.replace(racked, "racked"));
            out.b = to(b).map((c: string) => c.replace(near, "near"));
            // no Output any more: a new one, on the right, in the same step
            s.unplugModules([a, b]);
            await s.deleteModules([racked, near, "output"]);
            await s.step(() => s.toggleSpeakers(b, 1, [0]));
            const [made] = s.speakerConnections(b);
            out.made = [made.to.port, s.patch.getModule(made.to.module).name, s.patch.getModule(made.to.module).x > s.patch.getModule(b).x];
            const count = s.patch.getModules().length;
            await s.undo();
            out.undone = [count - s.patch.getModules().length, s.patch.getConnections().length];
            return out;
        });
        expect(r.a).toEqual(["racked:0", "racked:1"]);
        expect(r.b).toEqual(["near:0", "near:1"]);
        expect(r.made).toEqual([0, "Output", true]);
        expect(r.undone).toEqual([1, 0]);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("shows a pair of channels the sound card does not have; any module may send to the speakers", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const c = s.getModuleById("output").moduleView.fModuleContainer as HTMLElement;
            out.disabled = Array.from(c.querySelectorAll("option")).map((o) => o.disabled);
            w.set("output", "Channels", 1);
            out.shown = [c.classList.contains("channels-absent"), c.title];
            w.set("output", "Channels", 0);
            out.back = [c.classList.contains("channels-absent"), c.title];
            const own = await w.add("Mine", 'declare speakers "2";\nprocess(x) = x * 0.5, x, x * 0.1;', 60);
            out.ports = [s.patch.getModule(own).numInputs, s.patch.getModule(own).numOutputs, s.getModuleById(own).moduleView.fModuleContainer.querySelectorAll(".port-output").length];
            const dc = await w.add("DC", "process = 0.8;", 60, 400);
            w.plug(dc, 0, own, 0);
            out.level = await w.level();
            // its code edited, without the speakers: silent, its outputs are ports
            await s.editModuleCode(s.getModuleById(own), "process(x) = x * 0.5, x, x * 0.1;");
            out.edited = [s.patch.getModule(own).numOutputs, await w.level()];
            return out;
        });
        expect(r.disabled).toEqual([false, true, true, true]);
        expect(r.shown).toEqual([true, "The sound card does not have these channels: the module is silent"]);
        expect(r.back).toEqual([false, ""]);
        expect(r.ports).toEqual([1, 1, 1]);
        expect(r.level).toEqual([0.8, 0.08, 0, 0]);
        expect(r.edited).toEqual([3, [0, 0, 0, 0]]);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);
});
