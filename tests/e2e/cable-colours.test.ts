// The colour of a cable is that of the signal of its source (src/model/Signals.ts), on the cable, its plugs, and in the hand.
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
    page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

const SOUND = "rgb(242, 197, 0)", PITCH = "rgb(123, 133, 137)", GATE = "rgb(217, 64, 47)", CONTROL = "rgb(47, 127, 216)";

describe("the colours of the cables", () => {
    it("follow the source, through the modules that do not change the signal, and change with it", async () => {
        const ids = await page.evaluate(async () => {
            const g = globalThis as any, s = g.faustPlayground.scene, ids: Record<string, string> = {};
            const add = async (n: string, c: string, x: number, y: number) => { ids[n] = (await s.addModuleFromCode(n, c, { x, y })).moduleId; };
            await add("Seq", 'declare outlets "pitch; gate";\nprocess = 0, 1;', 60, 100);
            await add("Env", 'declare outlets "envelope";\nprocess = 0.5;', 60, 400);
            await add("Shift", "process = _;", 400, 100);
            await add("Tone", 'process = hslider("freq", 0, 0, 1, 0.1);', 800, 100);
            g.colour = (from: string, port: number) => {
                const c = s.patch.getConnections().find((c: any) => c.from.module == ids[from] && c.from.port == port);
                const line = document.querySelector(`#svgFront [data-cable="${c.id}"]`)!;
                const plug = s.getModuleById(ids[from]).moduleView.getPort("out", port).querySelector("span");
                return [getComputedStyle(line).stroke, getComputedStyle(plug).backgroundColor, getComputedStyle(line).opacity];
            };
            s.patch.connect({ module: ids.Seq, port: 0 }, { module: ids.Shift, port: 0 });
            s.patch.connect({ module: ids.Shift, port: 0 }, { module: "output", port: 0 });
            s.patch.connect({ module: ids.Tone, port: 0 }, { module: "output", port: 0 });
            await s.modulate({ module: ids.Seq, port: 1 }, ids.Tone, s.widgetsOf(s.getModuleById(ids.Tone))[0].address, "modulate");
            return ids;
        });
        const colour = (from: string, port = 0) => page.evaluate(([f, p]) => (globalThis as any).colour(f, p), [from, port] as const);
        expect(await colour("Seq")).toEqual([PITCH, PITCH, "1"]);
        expect(await colour("Shift")).toEqual([PITCH, PITCH, "1"]);
        expect(await colour("Seq", 1)).toEqual([GATE, GATE, "1"]);
        expect(await colour("Tone")).toEqual([SOUND, SOUND, "1"]);
        // another source: what is further on follows
        await page.evaluate((ids) => {
            const s = (globalThis as any).faustPlayground.scene;
            s.patch.connectionsTo(ids.Shift).forEach((c: any) => s.patch.disconnect(c.id));
            s.patch.connect({ module: ids.Env, port: 0 }, { module: ids.Shift, port: 0 });
        }, ids);
        expect(await colour("Shift")).toEqual([CONTROL, CONTROL, "1"]);
        // another code, that says what its output is
        await page.evaluate((ids) => { const s = (globalThis as any).faustPlayground.scene; return s.editModuleCode(s.getModuleById(ids.Shift), 'declare signals "gate";\nprocess = _;'); }, ids);
        expect(await colour("Shift")).toEqual([GATE, GATE, "1"]);
        // in the hand
        const at = await page.evaluate((ids) => { const r = (globalThis as any).faustPlayground.scene.getModuleById(ids.Env).moduleView.getPort("out", 0).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, ids);
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        await page.mouse.move(at.x + 100, at.y + 60, { steps: 3 });
        expect(await page.evaluate(() => getComputedStyle(document.querySelector(".cable.dragging")!).stroke)).toBe(CONTROL);
        await page.mouse.up();
    }, 60_000);
});
