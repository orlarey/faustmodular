// The modules already compiled are not compiled again (src/compiler/FactoryCache.ts): the page loaded again, a modulation
// taken off and put back.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
    page = await browser.newPage();
    // each compilation told, from the start of the page
    await page.addInitScript(() => {
        const g = globalThis as any;
        g.compiled = 0;
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (this: Worker, ...a: any[]) { if (a[0]?.code && a[0]?.files) g.compiled++; return (post as any).apply(this, a); } as any;
    });
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

const compiled = () => page.evaluate(() => (globalThis as any).compiled as number);

describe("the modules already compiled", () => {
    it("a modulation taken off then put back, then the page loaded again: nothing compiled, the same modules", async () => {
        const plug = () => page.evaluate(async () => {
            const g = globalThis as any, s = g.faustPlayground.scene;
            await s.modulate({ module: g.lfo, port: 0 }, g.tone, s.widgetsOf(s.getModuleById(g.tone)).find((w: any) => w.label == "freq").address, "modulate");
            await s.history.flush();
        });
        await page.evaluate(async () => {
            const g = globalThis as any, s = g.faustPlayground.scene;
            g.lfo = (await s.addModuleFromCode("Lfo", 'import("stdfaust.lib");\nprocess = os.osc(2);', { x: 50, y: 100 })).moduleId;
            g.tone = (await s.addModuleFromCode("Tone", 'import("stdfaust.lib");\nprocess = os.osc(hslider("freq", 440, 50, 2000, 1));', { x: 400, y: 100 })).moduleId;
        });
        expect(await compiled()).toBe(3);                    // the Output of the scene too
        await plug();
        expect(await compiled()).toBe(4);
        await page.evaluate(async () => {
            const g = globalThis as any, s = g.faustPlayground.scene;
            s.patch.connectionsTo(g.tone).forEach((c: any) => s.patch.disconnect(c.id));
            await s.history.flush();
        });
        await plug();
        expect(await compiled()).toBe(4);
        const inputs = () => page.evaluate(() => (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").map((m: any) => m.moduleFaust.getDSP().getNumInputs()));
        expect(await inputs()).toEqual([0, 1]);
        await page.evaluate(() => (globalThis as any).faustPlayground.documents.flush());
        await page.waitForTimeout(500);
        await page.reload();
        await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current && (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").length == 2, null, { timeout: 60_000 });
        expect(await compiled()).toBe(0);
        expect(await inputs()).toEqual([0, 1]);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patch.getConnections().length)).toBe(1);
    }, 60_000);
});
