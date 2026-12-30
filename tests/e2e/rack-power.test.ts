// A rack stopped and started again (Documentation/RACK-SPEC.md, "Arrêter un rack"; audio/AudioGraph.ts): the fade at its
// border, the state kept, what is changed meanwhile, the modules that come and go, the scene saved with it.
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
    browser = await chromium.launch({ args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
}, 60_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

// The scene, with a recorder of the four first channels sent to the speakers: record(ms) gives their samples.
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
        const code = `registerProcessor("tape", class extends AudioWorkletProcessor {
            constructor() { super(); this.on = false; this.port.onmessage = (e) => { if (e.data) { this.tape = [[], [], [], []]; this.on = true; } else { this.on = false; this.port.postMessage(this.tape); } }; }
            process(inputs) { if (this.on) for (let c = 0; c < 4; c++) for (let i = 0; i < 128; i++) this.tape[c].push(inputs[0][c]?.[i] ?? 0); return true; }
        });`;
        await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "application/javascript" })));
        const tape = new AudioWorkletNode(ctx, "tape");
        s.soundCard.speakers.connect(tape);
        const wait = (t: number) => new Promise((r) => setTimeout(r, t));
        w.wait = wait;
        w.start = () => tape.port.postMessage(true);
        w.stop = () => new Promise<number[][]>((r) => { tape.port.onmessage = (e) => r(e.data); tape.port.postMessage(false); });
        w.record = async (ms: number, action?: () => void) => { w.start(); if (action) { await wait(100); action(); } await wait(ms); return w.stop(); };
        // the last sample of the channels, once settled
        w.level = async () => { await wait(700); return (await w.record(80)).map((c: number[]) => +(c[c.length - 1] ?? NaN).toFixed(4)); };
        w.add = async (name: string, code: string, x: number, y = 100) => (await s.addModuleFromCode(name, code, { x, y })).moduleId;
        w.library = async (name: string) => (await fetch(`/faust-modules/modular/${name}.dsp`)).text();
        w.plug = (a: string, i: number, b: string, j: number) => { s.patch.connect({ module: a, port: i }, { module: b, port: j }); };
        w.set = (id: string, label: string, value: number) => s.restoreParams(s.getModuleById(id), { [s.widgetsOf(s.getModuleById(id)).find((x: any) => x.label == label).address]: value });
        w.step = (c: number[]) => { let m = 0; for (let i = 1; i < c.length; i++) m = Math.max(m, Math.abs(c[i] - c[i - 1])); return m; };
    });
    return { context, page, errors };
}

const COUNTER = "process = 1 : (+ ~ _) : *(0.0000001);";            // the samples computed

describe("a rack stopped", () => {
    it("fades without a jump down to 0, freezes its modules, and goes on where it was", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const dc = await w.add("DC", "process = 0.4;", 60), gain = await w.add("Gain", "process = *(0.5);", 200);
            w.plug(dc, 0, gain, 0); w.plug(gain, 0, "output", 0);
            const rack = s.racks.create(40, 60, [dc, gain, "output"]).id;
            out.playing = await w.level();
            const [down] = await w.record(900, () => s.racks.turn(rack, false));
            out.down = { first: down[0], last: down[down.length - 1], step: w.step(down), time: (down.findIndex((x: number) => x == 0) - down.findIndex((x: number) => x < down[0])) / s.soundCard.speakers.context.sampleRate };
            out.zero = down.slice(-2000).every((x: number) => x === 0);
            const [up] = await w.record(900, () => s.racks.turn(rack, true));
            out.up = { first: up[0], last: up[up.length - 1], step: w.step(up) };
            // twice during the fade
            const [twice] = await w.record(1000, () => { s.racks.turn(rack, false); setTimeout(() => s.racks.turn(rack, true), 250); });
            out.twice = { step: w.step(twice), low: Math.min(...twice), last: twice[twice.length - 1] };
            const [thrice] = await w.record(1300, () => { s.racks.turn(rack, false); setTimeout(() => s.racks.turn(rack, true), 200); setTimeout(() => s.racks.turn(rack, false), 300); });
            out.thrice = { step: w.step(thrice), last: thrice[thrice.length - 1] };
            return out;
        });
        expect(r.playing[0]).toBeCloseTo(0.2, 3);
        expect(r.down.first).toBeCloseTo(0.2, 3);
        expect(r.down.last).toBe(0);
        expect(r.zero).toBe(true);
        expect(r.down.time).toBeGreaterThan(0.45);
        expect(r.down.time).toBeLessThan(0.56);
        for (const x of [r.down, r.up, r.twice, r.thrice]) expect(x.step).toBeLessThan(0.004);        // no jump: 2 % of the level
        expect(r.up.first).toBe(0);
        expect(r.up.last).toBeCloseTo(0.2, 3);
        expect(r.twice.low).toBeGreaterThan(0.05);
        expect(r.twice.last).toBeCloseTo(0.2, 3);
        expect(r.thrice.last).toBe(0);
        expect(errors).toEqual([]);
        await context.close();
    }, 90_000);

    // Each time, the events of the fade are replaced while the audio thread computes it: a block between the two must not jump.
    it("turns back in the middle of a fade without a click, forty times", async () => {
        const { context, page } = await open();
        const step = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene;
            const dc = await w.add("DC", "process = 0.2;", 60);
            w.plug(dc, 0, "output", 0);
            const rack = s.racks.create(40, 60, [dc, "output"]).id;
            await w.level();
            const [tape] = await w.record(6500, async () => { for (let k = 0; k < 40; k++) { s.racks.turn(rack, k % 2 == 1); await w.wait(150); } });
            return w.step(tape);
        });
        expect(step).toBeLessThan(0.004);
        await context.close();
    }, 90_000);

    it("does not compute its modules; those out of it get 0 and go on; what is changed meanwhile is heard afterwards", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async (COUNTER) => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const inside = await w.add("Inside", COUNTER, 60), gain = await w.add("Gain", 'process = *(hslider("Level", 1, 0, 1, 0.01));', 200);
            const outside = await w.add("Outside", "process = _, (1 : (+ ~ _) : *(0.0000001));", 700);
            const out2 = await w.library("Output");
            const second = await w.add("Second", out2.replace(/declare name "[^"]*"/, 'declare name "Second"'), 900);
            w.set(second, "Channels", 1);
            w.plug(inside, 0, gain, 0); w.plug(gain, 0, "output", 0);          // to the Output, out of the rack
            w.plug(inside, 0, outside, 0); w.plug(outside, 0, "output", 1); w.plug(outside, 1, second, 0);
            const rack = s.racks.create(40, 60, [inside, gain]).id;
            const rate = s.soundCard.speakers.context.sampleRate;
            await w.wait(300);
            const before = await w.record(100);
            s.racks.turn(rack, false);
            await w.wait(800);
            const during = await w.record(200);
            const last = (c: number[]) => c[c.length - 1];
            out.zero = during[0].every((x: number) => x === 0) && during[1].every((x: number) => x === 0);
            out.outside = (last(during[2]) - during[2][0]) * 1e7 / during[2].length;
            w.set(gain, "Level", 0.5);
            await w.wait(1500);
            s.racks.turn(rack, true);
            await w.wait(800);
            const after = await w.record(100);
            // seconds computed between the two records: the fade, then 800 ms, not the 2.5 s of the stop
            out.elapsed = (last(after[1]) - last(before[1])) * 1e7 / rate;
            out.wall = (last(after[2]) - last(before[2])) * 1e7 / rate;
            out.level = last(after[0]) / last(after[1]);
            return out;
        }, COUNTER);
        expect(r.zero).toBe(true);
        expect(r.outside).toBeCloseTo(1, 1);
        expect(r.elapsed).toBeGreaterThan(1.2);
        expect(r.elapsed).toBeLessThan(1.9);
        expect(r.wall).toBeGreaterThan(r.elapsed + 1.5);
        expect(r.level).toBeCloseTo(0.5, 2);
        expect(errors).toEqual([]);
        await context.close();
    }, 90_000);

    it("stops a module put in it, starts one taken out of it; its code changed, it stays silent; taken apart, it runs", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const a = await w.add("A", "process = 0.1;", 60), b = await w.add("B", "process = 0.2;", 200);
            w.plug(a, 0, "output", 0); w.plug(b, 0, "output", 1);
            const rack = s.racks.create(40, 60, [a]).id;
            s.racks.turn(rack, false);
            out.a = await w.level();
            s.racks.insert(rack, 1, [b]);
            out.both = await w.level();
            // a new cable, a new code
            w.plug(a, 0, "output", 1);
            const m = s.getModuleById(a);
            const { factory } = await s.compileModuleCode(m, "A", "process = 0.3;");
            await m.replaceDSP(factory, { name: "A", code: "process = 0.3;" });
            out.changed = await w.level();
            s.racks.remove([a]);
            out.taken = await w.level();
            const [copy] = await s.duplicateModules([b]);
            w.plug(copy, 0, "output", 0);
            out.copy = [(await w.level())[0], s.racks.rackOf(copy)?.id == rack];
            s.racks.dissolve(rack);
            out.dissolved = await w.level();
            return out;
        });
        expect(r.a.slice(0, 2)).toEqual([0, 0.2]);
        expect(r.both.slice(0, 2)).toEqual([0, 0]);
        expect(r.changed.slice(0, 2)).toEqual([0, 0]);
        expect(r.taken.slice(0, 2)).toEqual([0.3, 0.3]);
        expect(r.copy).toEqual([0.3, true]);
        expect(r.dissolved.slice(0, 2)).toEqual([0.5, 0.5]);
        expect(errors).toEqual([]);
        await context.close();
    }, 90_000);

    it("keeps a feedback, and an envelope that modulates a module out of it: at rest", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const mix = await w.add("Mix", "process = _ * 0.5 + 0.1;", 60), pass = await w.add("Pass", "process = _;", 300);
            const mod = await w.add("Mod", "process = 0.5;", 500), level = await w.add("Level", 'process = 0.4 * hslider("Gain", 0.25, 0, 1, 0.01);', 700);
            w.plug(mix, 0, pass, 0); w.plug(pass, 0, mix, 0); w.plug(pass, 0, "output", 0); w.plug(level, 0, "output", 1);
            await s.modulate({ module: mod, port: 0 }, level, s.widgetsOf(s.getModuleById(level))[0].address, "modulate");
            out.playing = await w.level();
            const rack = s.racks.create(40, 60, [mix, mod]).id;
            s.racks.turn(rack, false);
            out.stopped = await w.level();
            s.racks.turn(rack, true);
            out.again = await w.level();
            return out;
        });
        expect(r.playing[0]).toBeCloseTo(0.2, 3);
        expect(r.playing[1]).toBeGreaterThan(0.11);
        expect(r.stopped.slice(0, 2)).toEqual([0, 0.1]);
        expect(r.again).toEqual(r.playing);
        expect(errors).toEqual([]);
        await context.close();
    }, 90_000);

    it("comes back in time on the shared clock, and a preset recalled meanwhile is applied", async () => {
        const { context, page, errors } = await open();
        await page.waitForFunction(() => (globalThis as any).faustPlayground.scene.sync);
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const clock = await w.library("SyncClock");
            const free = await w.add("Free", clock, 60), held = await w.add("Held", clock, 400);
            const vca = await w.add("Gain", 'process = *(hslider("Level", 1, 0, 1, 0.01));', 700);
            const rack = s.racks.create(380, 60, [held, vca]).id;
            w.plug(free, 0, "output", 0); w.plug(held, 0, vca, 0); w.plug(vca, 0, "output", 1);
            w.set(vca, "Level", 0.5); s.newPreset(rack);
            w.set(vca, "Level", 1); s.newPreset(rack);
            document.querySelector<HTMLElement>("#transport .transportPlay")!.click();
            await w.wait(1500);
            s.racks.turn(rack, false);
            await w.wait(1370);
            s.stepPreset(rack, -1);
            await w.wait(200);
            s.racks.turn(rack, true);
            await w.wait(900);
            const tape = await w.record(2500);
            const edges = (c: number[], level: number) => c.flatMap((x, i) => i > 0 && x > level && c[i - 1] <= level ? [i] : []);
            out.free = edges(tape[0], 0.5); out.held = edges(tape[1], 0.25); out.top = Math.max(0, ...out.held.map((i: number) => tape[1][i + 5]));
            return out;
        });
        expect(r.free.length).toBeGreaterThan(3);
        expect(r.held).toEqual(r.free);
        expect(r.top).toBeCloseTo(0.5, 5);
        expect(errors).toEqual([]);
        await context.close();
    }, 90_000);

    it("does not ask for the microphone, and closes it", async () => {
        const { context, page, errors } = await open();
        const r = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const mic = await w.add("Input", await w.library("Input"), 60);
            const rack = s.racks.create(40, 60, [mic]).id;
            s.racks.turn(rack, false);
            w.plug(mic, 0, "output", 0);
            await w.wait(500);
            out.stopped = s.microphoneState;
            s.racks.turn(rack, true);
            await w.wait(1000);
            out.on = s.microphoneState;
            s.racks.turn(rack, false);
            await w.wait(1500);
            out.again = s.microphoneState;
            return out;
        });
        expect(r).toEqual({ stopped: "idle", on: "on", again: "idle" });
        expect(errors).toEqual([]);
        await context.close();
    }, 90_000);

    it("is saved stopped: a scene opened, a rack pasted or an undo is not heard at all; its button is one step of the history", async () => {
        const { context, page, errors } = await open();
        const setup = await page.evaluate(async () => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene;
            const a = await w.add("A", "process = 0.4;", 60);
            w.plug(a, 0, "output", 0);
            s.racks.create(40, 60, [a, "output"]);
            await s.history.flush();
            s.history.reset();
            return a;
        });
        const power = page.locator(".rack-power");
        expect([await power.getAttribute("aria-pressed"), await power.getAttribute("title")]).toEqual(["true", "Stop the rack"]);
        await power.click();
        expect([await power.getAttribute("aria-pressed"), await power.getAttribute("title")]).toEqual(["false", "Start the rack"]);
        expect(await page.locator(".moduleFaust.stopped").count()).toBe(2);
        const r = await page.evaluate(async (a) => {
            const w = window as any, s = (globalThis as any).faustPlayground.scene, out: any = {};
            const peak = async (action: () => Promise<unknown>) => { w.start(); await action(); await w.wait(700); return (await w.stop()).flat().reduce((m: number, x: number) => Math.max(m, Math.abs(x)), 0); };
            const turn = async (back: boolean) => { await s.history.flush(); await (back ? s.undo() : s.redo()); return [s.racks.list()[0].on ?? true, (await w.level())[0]]; };
            out.undo = await turn(true);
            out.redo = await turn(false);
            const file = s.getJson?.() ?? JSON.stringify(s.describePatch());
            out.saved = JSON.parse(file).racks[0].on;
            out.reopened = await peak(() => s.replaceScene(file));
            out.on = s.racks.list()[0].on;
            const id = s.racks.list()[0].modules[0];
            out.pasted = await peak(() => s.duplicateModules(s.racks.list()[0].modules, true, [s.racks.list()[0].id]));
            out.racks = s.racks.list().map((r: any) => r.on);
            await s.history.flush();
            out.undone = await peak(async () => { await s.deleteModules([id]); await s.history.flush(); await s.undo(); });
            out.modules = s.racks.list()[0].modules.length;
            const rackFile = await s.rackFile(s.racks.list()[0].id);
            out.exported = JSON.parse(rackFile.text).racks[0].on;
            for (const r of s.racks.list()) s.racks.turn(r.id, true);
            out.started = (await w.level())[0];
            return out;
        }, setup);
        expect(r).toEqual({ undo: [true, 0.4], redo: [false, 0], saved: false, reopened: 0, on: false, pasted: 0, racks: [false, false], undone: 0, modules: 2, exported: false, started: 0.8 });
        await page.locator(".rack-name").first().click({ button: "right" });
        expect(await page.getByText("Stop the rack", { exact: true }).count()).toBe(1);
        expect(errors).toEqual([]);
        await context.close();
    }, 90_000);
});
