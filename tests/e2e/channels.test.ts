// The channels of a module in the application (Documentation/CHANNELS-SPEC.md): the marks + and −, the cables, the history, the
// sound, the documents, the edits of the code, the assistant.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let url: string;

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

// Three constants on the left, an effect in the middle (its gain, a meter, a name for its ports).
const PLAIN = `declare inlets "audio"; declare outlets "audio"; process = *(hslider("Gain", 0.5, 0, 1, 0.01));`;
const EFFECT = `declare inlets "audio"; declare outlets "audio";
process = *(hslider("Gain", 0.5, 0, 1, 0.01)) <: attach(_, hbargraph("Level[format:compact]", 0, 1));`;

async function open(code = EFFECT): Promise<{ page: Page; errors: string[]; source: string; fx: string }> {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: "en-US" });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustmodular?.documents?.current, null, { timeout: 60_000 });
    const [source, fx] = await page.evaluate(async (code) => {
        const s = (globalThis as any).faustmodular.scene;
        const a = await s.addModuleFromCode("Source", "process = 0.2, 0.4, 0.6;", { x: 100, y: 200 });
        const b = await s.addModuleFromCode("Fx", code, { x: 500, y: 200 });
        s.patch.connect({ module: a.moduleId, port: 0 }, { module: b.moduleId, port: 0 });
        await s.history.flush();
        return [a.moduleId as string, b.moduleId as string];
    }, code);
    return { page, errors, source, fx };
}

const state = (page: Page) => page.evaluate(async () => { const s = (globalThis as any).faustmodular.scene; await s.history.flush(); return JSON.parse(await s.captureSnapshot()); });
const steps = (page: Page) => page.evaluate(() => (globalThis as any).faustmodular.scene.history.fStates.length as number);
const undo = (page: Page) => page.evaluate(() => (globalThis as any).faustmodular.scene.undo());
const redo = (page: Page) => page.evaluate(() => (globalThis as any).faustmodular.scene.redo());
const connect = (page: Page, from: [string, number], to: [string, number]) => page.evaluate(([f, t]) => {
    (globalThis as any).faustmodular.scene.patch.connect({ module: f[0], port: f[1] }, { module: t[0], port: t[1] });
}, [from, to] as const);
const channels = (page: Page, id: string) => page.evaluate((id) => (globalThis as any).faustmodular.scene.patch.getModule(id).channels as number, id);
const container = (page: Page, id: string) => page.evaluate((id) => (globalThis as any).faustmodular.scene.getModuleById(id).moduleView.getModuleContainer().id as string, id);

// The marks shown on a module, with the place of their centre.
const marks = (page: Page, id: string) => page.evaluate((id) => {
    const m = (globalThis as any).faustmodular.scene.getModuleById(id).moduleView.getModuleContainer() as HTMLElement;
    return Object.fromEntries([...m.querySelectorAll<HTMLElement>(".channel-mark")].map((x) => {
        const r = x.getBoundingClientRect();
        return [x.dataset.by == "1" ? "+" : "-", { x: r.left + r.width / 2, y: r.top + r.height / 2 }];
    })) as Record<string, { x: number; y: number }>;
}, id);

// A click with the pointer on a mark, until the module has its channels.
async function press(page: Page, id: string, mark: "+" | "-"): Promise<void> {
    const before = await channels(page, id), at = (await marks(page, id))[mark];
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => channels(page, id), { timeout: 20_000 }).toBe(before + (mark == "+" ? 1 : -1));
    await page.evaluate(() => (globalThis as any).faustmodular.scene.history.flush());
}

// What each output of a module gives (constants), and its bargraphs.
const outputs = (page: Page, id: string) => page.evaluate(async (id) => {
    const s = (globalThis as any).faustmodular.scene, node = s.audioGraph.getNode(id), count = s.patch.getModule(id).numOutputs;
    await node.context.resume();
    const splitter = node.context.createChannelSplitter(32);
    node.connect(splitter);
    const taps = Array.from({ length: count }, (_, i) => { const a = node.context.createAnalyser(); splitter.connect(a, i); return a; });
    await new Promise((r) => setTimeout(r, 300));
    const values = taps.map((a) => { const b = new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); return Math.round(b[b.length - 1] * 1000) / 1000; });
    node.disconnect(splitter);
    return values;
}, id);

describe("the marks + and −", () => {
    it("add and remove the last channel, one step of the history each; the + keeps its place", async () => {
        const { page, errors, source, fx } = await open(PLAIN);
        const start = await state(page), count = await steps(page), first = await marks(page, fx);
        expect(Object.keys(first)).toEqual(["+"]);
        expect(Object.keys(await marks(page, source))).toEqual([]);

        await press(page, fx, "+");
        expect(await steps(page)).toBe(count + 1);
        const two = await state(page), after = await marks(page, fx);
        // a port more on each side, no cable
        expect(two.modules.find((m: any) => m.id == fx)).toMatchObject({ channels: 2, numInputs: 2, params: { "/Fx/Gain": 0.5 } });
        expect(two.connections).toEqual(start.connections);
        expect(Object.keys(after).sort()).toEqual(["+", "-"]);
        expect(after["+"].x).toBeCloseTo(first["+"].x, 1);
        expect(after["+"].y).toBeCloseTo(first["+"].y, 1);
        expect(after["+"].x - after["-"].x).toBeCloseTo(23, 1);
        expect(await page.evaluate((id) => { const v = (globalThis as any).faustmodular.scene.getModuleById(id).moduleView; return [v.inlets, v.outlets, v.fPortLabels.map((l: HTMLElement) => l.textContent)]; }, fx))
            .toEqual([["audio 1", "audio 2"], ["audio 1", "audio 2"], ["audio 1", "audio 2", "audio 1", "audio 2"]]);

        // a channel removed takes its cables, given back by the undo
        await connect(page, [source, 1], [fx, 1]);
        await connect(page, [fx, 1], ["output", 1]);
        const plugged = await state(page);
        await press(page, fx, "-");
        expect((await state(page)).connections).toEqual(start.connections);
        expect(Object.keys(await marks(page, fx))).toEqual(["+"]);
        await undo(page);
        expect(await state(page)).toEqual(plugged);
        await redo(page);
        expect(await channels(page, fx)).toBe(1);
        await undo(page);
        while ((await channels(page, fx)) > 1) await undo(page);
        expect(await state(page)).toEqual(start);
        expect(await page.evaluate(() => document.querySelectorAll("#dialogue .messageContainer").length)).toBe(0);
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);

    it("stop at eight, and are not on a module that cannot have channels", async () => {
        const { page, errors, fx } = await open("process = _;");
        for (let n = 2; n <= 8; n++) await press(page, fx, "+");
        expect(Object.keys(await marks(page, fx))).toEqual(["-"]);
        for (const code of ["process = _, _;", "process = _ <: _, _;", 'declare display "scope"; process = _;', 'process = hslider("x", 0, 0, 1, 0.1);']) {
            const id = await page.evaluate(async (c) => (await (globalThis as any).faustmodular.scene.addModuleFromCode("Other", c, { x: 900, y: 500 })).moduleId as string, code);
            expect([code, await marks(page, id)]).toEqual([code, {}]);
        }
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);

    it("the menu of the module has the same commands", async () => {
        const { page, fx } = await open();
        const item = async (label: string) => {
            await page.click(`#${await container(page, fx)} h6`, { button: "right" });
            await page.getByText(label, { exact: true }).click();
        };
        await item("Add a channel");
        await expect.poll(() => channels(page, fx)).toBe(2);
        await page.evaluate(() => (globalThis as any).faustmodular.scene.history.flush());
        await item("Remove a channel");
        await expect.poll(() => channels(page, fx)).toBe(1);
        await page.close();
    }, 120_000);
});

describe("the sound", () => {
    it("each channel is its own, with the same settings, and a modulation acts on all of them", async () => {
        const { page, errors, source, fx } = await open();
        await press(page, fx, "+");
        await press(page, fx, "+");
        await connect(page, [source, 1], [fx, 1]);
        await connect(page, [source, 2], [fx, 2]);
        await expect.poll(() => outputs(page, fx)).toEqual([0.1, 0.2, 0.3]);
        // one line per channel, over one scale
        const shown = () => page.evaluate((id) => [...(globalThis as any).faustmodular.scene.getModuleById(id).moduleView.getInterfaceContainer().querySelectorAll(".display-bar")].map((b: any) => [b.querySelector(".label").textContent, parseFloat(b.querySelector(".value").textContent)]), fx);
        await expect.poll(shown).toEqual([["1", 0.1], ["2", 0.2], ["3", 0.3]]);

        await page.evaluate(async ([source, fx]) => { const s = (globalThis as any).faustmodular.scene; await s.modulate({ module: source, port: 1 }, fx, "/Fx/Gain", s.allowedModesOf(fx, "/Fx/Gain")[0]); return document.querySelector("#dialogue .messageContainer")?.textContent; }, [source, fx] as const).then((m) => expect(m).toBeUndefined());
        const one = await page.evaluate((id) => { const m = (globalThis as any).faustmodular.scene.patch.getModule(id); return [m.numInputs, m.modulations.length]; }, fx);
        expect(one).toEqual([3, 1]);
        const [a, b, c] = await outputs(page, fx);
        expect(a).not.toBe(0.1);
        expect(b / a).toBeCloseTo(2, 1);
        expect(c / a).toBeCloseTo(3, 1);
        // a channel less: the modulation keeps its cable
        await press(page, fx, "-");
        expect((await state(page)).connections).toContain(`${source}:1>${fx}:2`);
        const less = await outputs(page, fx);
        expect(less).toEqual([a, b]);
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);
});

describe("the scene", () => {
    it("is saved, opened again, copied and exported with its channels", async () => {
        const { page, errors, source, fx } = await open();
        const plain = await page.evaluate(() => JSON.parse((globalThis as any).faustmodular.scene.saveScene(false)));
        expect([plain.version, plain.modules.some((m: any) => "channels" in m)]).toEqual([6, false]);
        await press(page, fx, "+");
        await connect(page, [source, 1], [fx, 1]);
        await page.evaluate(([fx]) => { const s = (globalThis as any).faustmodular.scene; s.patch.connect({ module: fx, port: 0 }, { module: "output", port: 0 }); s.patch.connect({ module: fx, port: 1 }, { module: "output", port: 1 }); }, [fx]);
        const file = await page.evaluate(() => (globalThis as any).faustmodular.scene.saveScene(false) as string);
        expect([JSON.parse(file).version, JSON.parse(file).modules.find((m: any) => m.id == fx).channels]).toEqual([7, 2]);

        const copy = await page.evaluate(async (fx) => { const s = (globalThis as any).faustmodular.scene; await s.duplicateModules([fx]); return s.getModules()[s.getModules().length - 1].moduleId as string; }, fx);
        expect([copy == fx, await channels(page, copy)]).toEqual([false, 2]);

        await page.evaluate((f) => (globalThis as any).faustmodular.scene.recallScene(f), file);
        const [name] = await page.evaluate(() => (globalThis as any).faustmodular.scene.patch.getModules().filter((m: any) => m.channels == 2).map((m: any) => m.id as string));
        expect(await page.evaluate(() => (globalThis as any).faustmodular.scene.patch.getConnections().length)).toBe(4);
        await expect.poll(() => outputs(page, name)).toEqual([0.1, 0.2]);
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);

    it("keeps the channels when the code is edited, unless it can no longer have them", async () => {
        const { page, errors, source, fx } = await open();
        await press(page, fx, "+");
        await connect(page, [source, 1], [fx, 1]);
        const edit = (code: string) => page.evaluate(([id, c]) => { const s = (globalThis as any).faustmodular.scene; return s.editModuleCode(s.getModuleById(id), c); }, [fx, code] as const);
        expect(await edit("process = *(3);")).toBeNull();
        expect(await channels(page, fx)).toBe(2);
        await expect.poll(() => outputs(page, fx)).toEqual([0.6, 1.2]);
        const before = await state(page);
        expect(await edit("process = _ <: _, *(2), *(3);")).toBeNull();
        expect(await channels(page, fx)).toBe(1);
        expect(await page.evaluate(() => document.querySelector("#dialogue .messageContainer")?.textContent)).toContain("back to one channel. Cables removed: 1");
        await expect.poll(() => outputs(page, fx)).toEqual([0.2, 0.4, 0.6]);
        await undo(page);
        expect(await state(page)).toEqual(before);
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);

    it("the assistant gives channels, in one step", async () => {
        const { page, errors, source, fx } = await open();
        const run = (name: string, args: any) => page.evaluate(async ([n, a]) => { try { return await (globalThis as any).faustmodular.commands.run(n, a); } catch (e: any) { return { error: e.message }; } }, [name, args] as const);
        const before = await state(page), count = await steps(page);
        expect((await run("get_module", { module: fx })).channels).toBe(1);
        const done = await run("edit_scene", { label: "stereo", operations: [
            { op: "set_channels", module: fx, channels: 2 }, { op: "connect", from: `${source}.1`, to: `${fx}.audio 2` },
            { op: "connect", from: `${fx}.audio 1`, to: "output.0" }, { op: "connect", from: `${fx}.audio 2`, to: "output.1" }] });
        expect(done.error).toBeUndefined();
        expect(await steps(page)).toBe(count + 1);
        const scene = await run("get_scene", {});
        expect(scene.modules.find((m: any) => m.id == fx)).toMatchObject({ channels: 2, inputs: ["audio 1", "audio 2"] });
        expect((await run("get_module", { module: fx })).channels).toBe(2);
        await expect.poll(() => outputs(page, fx)).toEqual([0.1, 0.2]);
        expect((await run("edit_scene", { label: "no", operations: [{ op: "set_channels", module: source, channels: 2 }] })).error).toContain("cannot have several channels");
        await run("undo_edit", {});
        expect(await state(page)).toEqual(before);
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);
});
