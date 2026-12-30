// The commands of the assistant in the application (src/remote, Documentation/REMOTE-SPEC.md).
import { readFileSync } from "fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let url: string;

const contract = JSON.parse(readFileSync(path.resolve(__dirname, "../../public/mcp/tools.json"), "utf8"));
const spec = readFileSync(path.resolve(__dirname, "../../Documentation/REMOTE-SPEC.md"), "utf8");
const BASS = JSON.parse(/```json\n(\{ "label"[\s\S]*?)```/.exec(spec)![1]);

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    url = server.resolvedUrls!.local[0];
    browser = await chromium.launch({ args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
}, 60_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

async function open(): Promise<{ page: Page; errors: string[] }> {
    const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, locale: "en-US" });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustmodular?.documents?.current && (globalThis as any).faustmodular.app.menu.library.remoteModules().length > 0, null, { timeout: 60_000 });
    await page.evaluate(() => (globalThis as any).faustmodular.scene.history.flush());
    return { page, errors };
}

// A command: its result, checked against what the contract promises, or its error.
async function run(page: Page, name: string, args: any = {}): Promise<any> {
    const answer = await page.evaluate(async ([name, args]) => {
        try {
            return { result: await (globalThis as any).faustmodular.commands.run(name, args) };
        } catch (e: any) {
            return { error: { code: e.code, message: e.message, ...e.details } };
        }
    }, [name, args] as const);
    if ("result" in answer) {
        const tool = contract.tools.find((t: any) => t.name == name);
        for (const key of tool.outputSchema.required) expect(Object.keys(answer.result as any)).toContain(key);
        return answer.result;
    }
    return answer;
}

const state = (page: Page) => page.evaluate(async () => { const s = (globalThis as any).faustmodular.scene; await s.history.flush(); return s.captureSnapshot() as Promise<string>; });
const steps = (page: Page) => page.evaluate(() => (globalThis as any).faustmodular.scene.history.fStates.length as number);
const messages = (page: Page) => page.evaluate(() => document.querySelectorAll("#dialogue .messageContainer").length);

describe("the contract", () => {
    it("describes the commands there are", async () => {
        const { page } = await open();
        const commands = await page.evaluate(() => (globalThis as any).faustmodular.commands.constructor.described());
        expect(Object.fromEntries(contract.tools.map((t: any) => [t.name, Object.keys(t.inputSchema.properties)]))).toEqual(commands);
        expect((await run(page, "get_scene", { full: true })).error).toMatchObject({ code: "invalid", arguments: [] });
        expect(await page.evaluate(async () => (await (await fetch("mcp/tools.json")).json()).application)).toBe("faustmodular");
        await page.close();
    });
});

describe("edit_scene", () => {
    it("builds the bass of the specification in one step of the history, undone and done again exactly", async () => {
        const { page, errors } = await open();
        const before = await state(page), count = await steps(page);
        const result = await run(page, "edit_scene", BASS);
        expect(result).toMatchObject({ ids: { $clock: "1", $seq: "2", $osc: "3", $env: "4", $amp: "5" }, racks: { Basse: "r1" }, warnings: [] });
        expect(await steps(page)).toBe(count + 1);
        const scene = await run(page, "get_scene");
        expect(scene.modules.map((m: any) => m.name).sort()).toEqual(["ADSR", "Clock", "Output", "Sequencer", "VCA", "VCO"]);
        expect(scene.cables.map((c: any) => `${c.from} > ${c.to} ${c.signal}`).sort()).toEqual(["2.gate > 4.0 gate", "3.saw > 5.audio audio", "5.audio > output.left audio", "5.audio > output.right audio"]);
        expect(scene.modulations.map((m: any) => `${m.from} > ${m.to} ${m.control} ${m.mode} ${m.depth}`)).toEqual(["1.clock > 2 /Sequencer/Sequencer/Clock drive undefined", "2.pitch > 3 /VCO/VCO/Pitch add 1", "4.envelope > 5 /VCA/VCA/Gain modulate 0.5"]);
        expect(scene.racks).toMatchObject([{ id: "r1", name: "Basse", modules: ["1", "2", "3", "4", "5"], on: true }]);
        // the rack touches nothing
        const rack = await page.evaluate(() => (globalThis as any).faustmodular.scene.rackView.frame("r1")), output = scene.modules.find((m: any) => m.id == "output");
        expect(rack.x + rack.width <= output.x || output.x + output.width <= rack.x || rack.y + rack.height <= output.y || output.y + output.height <= rack.y).toBe(true);
        const after = await state(page);
        await page.evaluate(() => (globalThis as any).faustmodular.scene.undo());
        expect(await state(page)).toBe(before);
        await page.evaluate(() => (globalThis as any).faustmodular.scene.redo());
        expect(await state(page)).toBe(after);
        expect([await messages(page), errors]).toEqual([0, []]);
        await page.close();
    });

    it("changes nothing when an operation is wrong: the scene, the audio, the history", async () => {
        const { page, errors } = await open();
        await run(page, "edit_scene", BASS);
        const before = await state(page), count = await steps(page);
        const nodes = () => page.evaluate(() => { const s = (globalThis as any).faustmodular.scene; const w = window as any; const now = s.getModules().map((m: any) => m.moduleFaust.getDSP()); const same = !w.nodes || now.every((n: any, i: number) => n === w.nodes[i]); w.nodes = now; return [now.length, same]; });
        await nodes();
        for (const wrong of [{ op: "connect", from: "3.saw", to: "5.nothing" }, { op: "add", code: "process = nothing;", name: "Bad" }, { op: "add", library: "modular/Nothing" }, { op: "set", module: "3", values: { Octave: 9 } }]) {
            const { error } = await run(page, "edit_scene", { label: "wrong", operations: [{ op: "add", library: "modular/LFO" }, { op: "remove", modules: ["1"] }, wrong] });
            expect([wrong.op, error.code]).toEqual([wrong.op, { connect: "unknown_port", set: "out_of_range" }[wrong.op as string] ?? (wrong.library ? "not_found" : "compile_error")]);
        }
        expect(await state(page)).toBe(before);
        expect(await steps(page)).toBe(count);
        expect(await nodes()).toEqual([6, true]);
        expect([await messages(page), errors]).toEqual([0, []]);
        await page.close();
    });

    it("goes back to where it was when a module cannot be created while the scene changes", async () => {
        const { page, errors } = await open();
        await run(page, "edit_scene", BASS);
        const before = await state(page), count = await steps(page);
        // the second module created fails, as one whose audio node is refused
        await page.evaluate(() => { const s = (globalThis as any).faustmodular.scene, create = s.createModule.bind(s); let n = 0; s.createModule = (d: any, keep: boolean) => ++n == 2 ? Promise.resolve(null) : create(d, keep); });
        const { error } = await run(page, "edit_scene", { label: "broken", operations: [{ op: "add", as: "$l", library: "modular/LFO" }, { op: "add", library: "modular/VCF" }, { op: "remove", modules: ["4"] }, { op: "connect", from: "$l.0", to: "5.0" }, { op: "set", module: "3", values: { Octave: 1 } }] });
        expect(error.code).toBe("failed");
        expect([await state(page), await steps(page), await messages(page), errors]).toEqual([before, count, 0, []]);
        await page.close();
    });

    it("makes one step when the compilations take longer than the delay of the history, and leaves the user's change its own", { timeout: 30_000 }, async () => {
        const { page } = await open();
        await run(page, "edit_scene", { label: "vca", operations: [{ op: "add", library: "modular/VCA", at: { x: 100, y: 100 } }] });
        const count = await steps(page);
        const gain = () => page.evaluate(() => { const s = (globalThis as any).faustmodular.scene, m = s.getModuleById("1"); return m.moduleControles.find((c: any) => c.itemParam.label == "Gain").value; });
        await page.evaluate(() => {
            const app = (globalThis as any).faustmodular, s = app.scene, compile = s.compileFaust;
            s.compileFaust = async (c: any) => { await new Promise((r) => setTimeout(r, 700)); return compile(c); };
            // the user moves a setting just before the call, and another one while it is prepared
            s.restoreParams(s.getModuleById("1"), { "/VCA/VCA/Gain": 0.25 });
            s.markModified();
            setTimeout(() => { s.restoreParams(s.getModuleById("1"), { "/VCA/VCA/Gain": 0.75 }); s.markModified(); }, 900);
        });
        await run(page, "edit_scene", { label: "slow", operations: [{ op: "add", as: "$l", library: "modular/LFO" }, { op: "add", as: "$s", library: "modular/Slew" }, { op: "modulate", from: "$l.0", to: "1", control: "Gain" }] });
        await page.waitForTimeout(600);
        expect(await steps(page)).toBe(count + 3);          // 0.25, 0.75, the edit
        expect(await gain()).toBe("0.75");
        await page.evaluate(() => (globalThis as any).faustmodular.scene.undo());
        expect([(await run(page, "get_scene")).modules.length, await gain()]).toEqual([2, "0.75"]);
        await page.evaluate(() => (globalThis as any).faustmodular.scene.undo());
        expect(await gain()).toBe("0.25");
        await page.close();
    });

    it("is prepared again when the user changes the scene meanwhile, and refused if it no longer has a meaning", async () => {
        const { page } = await open();
        await run(page, "edit_scene", { label: "vca", operations: [{ op: "add", library: "modular/VCA" }] });
        await page.evaluate(() => {
            const s = (globalThis as any).faustmodular.scene, compile = s.compileFaust;
            s.compileFaust = async (c: any) => { await new Promise((r) => setTimeout(r, 400)); return compile(c); };
            setTimeout(() => s.deleteModules(["1"]), 200);
        });
        const { error } = await run(page, "edit_scene", { label: "late", operations: [{ op: "add", as: "$l", library: "modular/LFO" }, { op: "connect", from: "$l.0", to: "1.0" }] });
        expect(error.code).toBe("unknown_module");
        expect((await run(page, "get_scene")).modules.map((m: any) => m.id)).toEqual(["output"]);
        await page.close();
    });

    it("changes the code of all the instances, keeps the sound of the others, and tells what is lost", async () => {
        const { page, errors } = await open();
        await run(page, "edit_scene", { label: "two", operations: [{ op: "add", as: "$a", library: "modular/VCA", at: { x: 0, y: 100 } }, { op: "add", as: "$b", library: "modular/VCA", at: { x: 300, y: 100 } }, { op: "add", as: "$l", library: "modular/LFO", at: { x: 600, y: 100 } },
            { op: "set", module: "$b", values: { Gain: 0.4 } }, { op: "connect", from: "$l.0", to: "$b.0" }, { op: "connect", from: "$b.0", to: "output.0" }] });
        const node = await page.evaluateHandle(() => (globalThis as any).faustmodular.scene.getModuleById("3").moduleFaust.getDSP());
        const result = await run(page, "edit_scene", { label: "source", operations: [{ op: "code", module: "1", code: 'process = 0.5 * hslider("[0]Gain", 0, 0, 1, 0.01) * vgroup("VCA", 1);' }] });
        expect(result.changed).toEqual(["1", "2"]);
        expect(result.warnings).toEqual(["module 2: 1 cable(s) removed, their port is no longer there"]);
        const scene = await run(page, "get_scene");
        expect(scene.modules.filter((m: any) => m.name == "VCA").map((m: any) => m.inputs.length).concat(scene.cables.length)).toEqual([0, 0, 1]);
        expect(await node.evaluate((n: any) => n === (globalThis as any).faustmodular.scene.getModuleById("3").moduleFaust.getDSP())).toBe(true);
        expect([await messages(page), errors]).toEqual([0, []]);
        // My modules is left alone: once the scene is saved, with a module added by its code, and opened again
        await run(page, "edit_scene", { label: "own", operations: [{ op: "add", name: "Own", code: "process = 0.125;" }] });
        const mine = () => page.evaluate(async () => { const d = (globalThis as any).faustmodular.documents; await d.flush(); return d.store.listModules().map((m: any) => m.name); });
        expect(await mine()).toEqual([]);
        await page.reload();
        await page.waitForFunction(() => (globalThis as any).faustmodular?.documents?.current && (globalThis as any).faustmodular.scene.getModules().some((m: any) => m.moduleFaust.getName() == "Own"), null, { timeout: 60_000 });
        expect(await mine()).toEqual([]);
        await page.close();
    });

    it("puts the new modules where nothing is, in the order of the call", async () => {
        const { page } = await open();
        for (let k = 0; k < 4; k++) await run(page, "edit_scene", { label: "more", operations: [{ op: "add", library: "modular/VCO" }, { op: "add", library: "modular/VCA" }, { op: "add", library: "modular/Sequencer" }] });
        const boxes = (await run(page, "get_scene")).modules;
        const over = boxes.flatMap((a: any, i: number) => boxes.slice(i + 1).filter((b: any) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).map((b: any) => [a.id, b.id]));
        expect([boxes.length, over]).toEqual([13, []]);
        for (const [a, b] of [["1", "2"], ["2", "3"], ["10", "11"]].map((p) => p.map((id) => boxes.find((m: any) => m.id == id)))) expect([a.y, a.x < b.x]).toEqual([b.y, true]);
        await page.close();
    });
});

describe("a hidden tab", () => {
    // what a browser does to a tab in the background: no frame is drawn, the timers wait a second
    it("answers all the commands", { timeout: 60_000 }, async () => {
        const { page } = await open();
        await page.evaluate(() => {
            const w = window as any, later = w.setTimeout.bind(w);
            w.requestAnimationFrame = () => 0;
            w.setTimeout = (f: any, ms: number, ...a: any[]) => later(f, Math.max(1000, ms ?? 0), ...a);
            Object.defineProperty(document, "hidden", { get: () => true });
            Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
            document.dispatchEvent(new Event("visibilitychange"));
        });
        const count = await steps(page), before = await state(page);
        await run(page, "edit_scene", BASS);
        const { outputs } = await run(page, "measure", { outputs: ["1.clock", "5.audio"], seconds: 1.2 });
        expect(outputs[0].rises.count).toBeGreaterThanOrEqual(2);
        expect(outputs[1].peak).toBeGreaterThan(0.1);
        for (const [name, args] of [["get_scene", {}], ["get_module", { module: "2" }], ["search_library", { query: "echo" }], ["get_library_module", { path: "modular/VCF" }], ["check_code", { code: "process = _;" }], ["press", { module: "2", control: "Reset" }], ["show", { modules: ["3"] }]] as const) {
            expect([name, (await run(page, name, args)).error]).toEqual([name, undefined]);
        }
        expect(await steps(page)).toBe(count + 1);
        await run(page, "undo_edit");
        expect(await state(page)).toBe(before);
        await page.close();
    });
});

describe("undo_edit", () => {
    it("undoes the edits of the assistant one by one, never a change of the user", async () => {
        const { page } = await open();
        const start = await state(page);
        await run(page, "edit_scene", { label: "one", operations: [{ op: "add", library: "modular/VCA" }] });
        await run(page, "edit_scene", { label: "two", operations: [{ op: "add", library: "modular/LFO" }] });
        await page.evaluate(() => { const s = (globalThis as any).faustmodular.scene; s.restoreParams(s.getModuleById("1"), { "/VCA/VCA/Gain": 0.5 }); s.markModified(); });
        expect((await run(page, "undo_edit")).error.message).toContain('"two"');
        await page.evaluate(() => (globalThis as any).faustmodular.scene.undo());
        expect((await run(page, "undo_edit")).undone).toBe("two");
        expect((await run(page, "undo_edit")).undone).toBe("one");
        expect(await state(page)).toBe(start);
        expect((await run(page, "undo_edit")).error.code).toBe("failed");
        await page.close();
    });
});

describe("reading", () => {
    it("gives the settings of a module, their values and their modulations", async () => {
        const { page } = await open();
        await run(page, "edit_scene", BASS);
        const vco = await run(page, "get_module", { module: "3" });
        expect(vco.controls.map((c: any) => c.label)).toEqual(["Pitch", "Octave", "Tune", "FM", "Width"]);
        expect(vco.controls[0]).toMatchObject({ address: "/VCO/VCO/Pitch", unit: "pitch", min: -1, max: 1, value: 0, modulation: { mode: "add", depth: 1, from: ["2.pitch"] } });
        expect(vco.controls[1].value).toBe(-2);
        expect(vco.code).toBe(readFileSync(path.resolve(__dirname, "../../public/faust-modules/modular/VCO.dsp"), "utf8"));
        expect((await run(page, "get_module", { module: "5" })).controls[1]).toMatchObject({ label: "Response", choices: { linear: 0, exponential: 1 } });
        expect((await run(page, "get_module", { module: "99" })).error).toMatchObject({ code: "unknown_module" });
        await page.close();
    });

    it("searches the library, and reads its modules", async () => {
        const { page } = await open();
        expect((await run(page, "search_library", { query: "vco" })).modules[0]).toMatchObject({ path: "modular/VCO", outputs: ["sine", "triangle", "saw", "square"] });
        const all = await run(page, "search_library");
        expect(all.count).toBeGreaterThan(200);
        expect((await run(page, "search_library", { family: "nothing" })).error.families).toEqual(all.families);
        const vcf = await run(page, "get_library_module", { path: "modular/VCF" });
        expect(vcf.controls.length).toBeGreaterThan(1);
        expect((await run(page, "get_library_module", { path: "modular/VCOO" })).error).toMatchObject({ code: "not_found", near: [] });
        expect((await run(page, "get_library_module", { path: "VCO" })).error.near).toContain("modular/VCO");
        // a module of the scene, named by the library
        await run(page, "edit_scene", { label: "mine", operations: [{ op: "add", name: "Mine", code: "process = _;" }] });
        await run(page, "edit_scene", { label: "again", operations: [{ op: "add", library: "scene:Mine" }] });
        expect((await run(page, "get_module", { module: "1" })).instances).toEqual(["1", "2"]);
        await page.close();
    });

    it("compiles a code without adding it, and gives the line of an error", async () => {
        const { page } = await open();
        expect(await run(page, "check_code", { code: 'process = _ * hslider("g", 0.5, 0, 1, 0.1), 0;' })).toMatchObject({ inputs: ["0"], outputs: ["0", "1"], controls: [{ label: "g", init: 0.5 }] });
        const { error } = await run(page, "check_code", { code: "a = 1;\nprocess = nothing;" });
        expect(error).toMatchObject({ code: "compile_error" });
        expect(error.error).toContain("line 2");
        expect([(await run(page, "get_scene")).modules.length, await messages(page)]).toEqual([1, 0]);
        await page.close();
    });

    it("gives the selection, and shows modules", async () => {
        const { page } = await open();
        await run(page, "edit_scene", { label: "far", operations: [{ op: "add", library: "modular/VCA", at: { x: 5000, y: 5000 } }] });
        await run(page, "show", { modules: ["1"] });
        expect((await run(page, "get_scene")).selection).toEqual({ modules: ["1"], rack: null });
        const box = await page.evaluate(() => { const r = (globalThis as any).faustmodular.scene.getModuleById("1").moduleView.getModuleContainer().getBoundingClientRect(); return [r.left >= 0, r.top >= 45, r.right <= innerWidth, r.bottom <= innerHeight]; });
        expect(box).toEqual([true, true, true, true]);
        const view = () => page.evaluate(() => JSON.stringify((globalThis as any).faustmodular.scene.view)), before = await view();
        await run(page, "show", { modules: ["1"] });
        expect(await view()).toBe(before);
        await page.close();
    });
});

describe("measure and press", () => {
    it("gives the instants of the rising edges, to the sample", async () => {
        const { page } = await open();
        // a gate high 100 samples every 1000, and the same 300 samples later; the second divided by 2
        await run(page, "edit_scene", { label: "clocks", operations: [
            { op: "add", as: "$c", name: "Pulses", code: 'c = (+(1) ~ _) - 1 : int; process = (c % 1000) < 100, ((c + 700) % 1000) < 100, 0.25;' },
            { op: "add", as: "$d", library: "modular/Divider" }, { op: "connect", from: "$c.0", to: "$d.0" }] });
        const { sampleRate, frames, outputs } = await run(page, "measure", { outputs: ["1.0", "1.1", "1.2", "2./2"], seconds: 0.5 });
        expect(frames).toBe(Math.round(sampleRate / 2));
        const [a, b, constant, half] = outputs, gaps = (s: number[]) => [...new Set(s.slice(1).map((x, i) => x - s[i]))];
        expect([gaps(a.rises.samples), gaps(b.rises.samples), gaps(half.rises.samples)]).toEqual([[1000], [1000], [2000]]);
        expect((b.rises.samples[0] - a.rises.samples[0] + 10_000) % 1000).toBe(300);
        expect(half.rises.samples.every((s: number) => a.rises.samples.includes(s))).toBe(true);        // the same samples, two modules further
        expect(a.rises.count).toBe(Math.floor((frames - a.rises.samples[0] - 1) / 1000) + 1);
        expect(constant).toMatchObject({ peak: 0.25, rms: 0.25, min: 0.25, max: 0.25, mean: 0.25, rises: { count: 0, samples: [] } });
        expect(a.mean).toBeGreaterThan(0.09);
        expect(a.mean).toBeLessThan(0.11);
        await page.close();
    });

    it("presses a button, refuses what is not one", async () => {
        const { page } = await open();
        await run(page, "edit_scene", { label: "button", operations: [{ op: "add", name: "B", code: 'process = button("Go"), hslider("x", 0, 0, 1, 0.1);' }] });
        const measured = run(page, "measure", { outputs: ["1.0"], seconds: 1 });
        await page.waitForTimeout(200);
        // the commands wait for one another: pressed by hand meanwhile
        await page.evaluate(async () => { const c = (globalThis as any).faustmodular.commands; await c.press({ module: "1", control: "Go" }); });
        expect((await measured).outputs[0]).toMatchObject({ max: 1, min: 0, rises: { count: 1 } });
        expect((await run(page, "press", { module: "1", control: "x" })).error).toMatchObject({ code: "unknown_control", controls: ["Go"] });
        expect((await run(page, "measure", { outputs: ["1.5"] })).error.code).toBe("unknown_port");
        expect((await run(page, "measure", { outputs: ["1.0"], seconds: 60 })).error.code).toBe("out_of_range");
        expect((await run(page, "nothing")).error.code).toBe("not_found");
        await page.close();
    });

    it("tells that a module is stopped, or that the audio does not run", async () => {
        const { page } = await open();
        await run(page, "edit_scene", { label: "stopped", operations: [{ op: "add", as: "$n", name: "One", code: "process = 1;" }, { op: "rack", name: "R", modules: ["$n"] }, { op: "power", rack: "R", on: false }] });
        expect((await run(page, "measure", { outputs: ["1.0"], seconds: 0.2 })).outputs[0]).toMatchObject({ stopped: true, peak: 0 });
        await page.evaluate(() => (globalThis as any).faustmodular.commands.host.context.suspend());
        expect((await run(page, "measure", { outputs: ["1.0"] })).error.message).toContain("click");
        await page.close();
    });
});
