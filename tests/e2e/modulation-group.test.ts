// A widget labelled as one of its groups (the Offset slider of modular/Offset.dsp, in the group Offset, in the
// group of the module): Faust's ["Offset" -> e] would modulate the whole group, Gain and Transpose included. The
// application designates the slider by a longer path suffix (3.65.0), and retargets the modulations saved before.
import fs from "fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let url: string;

const OFFSET = fs.readFileSync(path.resolve(__dirname, "../../public/faust-modules/modular/Offset.dsp"), "utf8");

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

const add = (page: Page, name: string, code: string) => page.evaluate(async ([n, c]) =>
    (await (globalThis as any).faustPlayground.scene.addModuleFromCode(n, c, { x: 200 + Math.random() * 500, y: 250 })).moduleId as string, [name, code]);

const connect = (page: Page, from: string, to: string, port: number) => page.evaluate(([f, t, p]) =>
    (globalThis as any).faustPlayground.scene.patch.connect({ module: f, port: 0 }, { module: t, port: p }), [from, to, port] as const);

// The last sample of the output of a module.
const outputOf = (page: Page, id: string) => page.evaluate(async (moduleId) => {
    const s = (globalThis as any).faustPlayground.scene;
    const node = s.audioGraph.getNode(moduleId);
    await node.context.resume();
    const analyser = node.context.createAnalyser();
    node.connect(analyser);
    await new Promise((r) => setTimeout(r, 400));
    const buffer = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buffer);
    node.disconnect(analyser);
    return buffer[buffer.length - 1];
}, id);

// Gain 0.5, Transpose 12 st (0.1 V), by address.
const setSliders = (page: Page, id: string) => page.evaluate((m) => {
    const dsp = (globalThis as any).faustPlayground.scene.getModuleById(m).moduleFaust.getDSP();
    dsp.setParamValue("/Offset/Offset/Gain", 0.5);
    dsp.setParamValue("/Offset/Offset/Transpose", 12);
}, id);

async function open(): Promise<{ page: Page; errors: string[] }> {
    const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
    return { page, errors };
}

describe("modulating a widget labelled as one of its groups", () => {
    it("modulates the Offset slider of Offset only", async () => {
        const { page, errors } = await open();
        const input = await add(page, "In", "process = 0.3;");
        const signal = await add(page, "Signal", "process = 0.5;");
        const offset = await add(page, "Offset", OFFSET);
        await connect(page, input, offset, 0);
        await setSliders(page, offset);
        expect(await page.evaluate(([from, to]) => (globalThis as any).faustPlayground.scene.modulate({ module: from, port: 0 }, to, "/Offset/Offset/Offset", "modulate"), [signal, offset])).toBe(true);
        await page.waitForFunction((m) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleFaust.getDSP().getNumInputs() == 2, offset);
        expect(await page.evaluate((m) => (globalThis as any).faustPlayground.scene.patch.getModule(m).modulations[0].spec.target, offset)).toBe("Offset/Offset/Offset");
        await setSliders(page, offset);
        // depth 1: Offset from 0 to 0.5; 0.3 · 0.5 + 0.5 + 0.1
        await page.evaluate((m) => { const s = (globalThis as any).faustPlayground.scene; s.setDepth(m, s.patch.getModule(m).modulations[0].id, 1); }, offset);
        await expect.poll(() => outputOf(page, offset)).toBeCloseTo(0.75, 3);
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);

    it("retargets a modulation saved with the target Offset, keeping its depth", async () => {
        const { page, errors } = await open();
        const input = await add(page, "In", "process = 0.3;");
        const signal = await add(page, "Signal", "process = 0.5;");
        // as saved before 3.65.0: the target "Offset", its depth slider "depth Offset" at 1
        const offset = await page.evaluate(async (code) => {
            const s = (globalThis as any).faustPlayground.scene;
            const module = await s.createModule({
                id: "", name: "Offset", code: `process = vgroup("Offset",environment{\n${code}\n}.process);`, x: 600, y: 300,
                params: { "/Offset/Offset/depth_Offset": 1 }, acc: [], numInputs: 1,
                modulations: [{ widget: "/Offset/Offset/Offset", spec: { target: "Offset", mode: "modulate", min: -1, max: 1, exponential: false } }],
            });
            return module.moduleId as string;
        }, OFFSET);
        expect(await page.evaluate((m) => (globalThis as any).faustPlayground.scene.patch.getModule(m).modulations[0].spec.target, offset)).toBe("Offset/Offset/Offset");
        const depth = await page.evaluate((m) => {
            const s = (globalThis as any).faustPlayground.scene;
            const module = s.getModuleById(m);
            return [s.widgetsOf(module).filter((w: any) => w.meta.modulation).map((w: any) => w.address), s.getDepth(m, s.patch.getModule(m).modulations[0].id)];
        }, offset);
        expect(depth).toEqual([["/Offset/Offset/depth_Offset_Offset_Offset"], 1]);
        await connect(page, input, offset, 0);
        await connect(page, signal, offset, 1);
        await setSliders(page, offset);
        await expect.poll(() => outputOf(page, offset)).toBeCloseTo(0.75, 3);
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);
});
