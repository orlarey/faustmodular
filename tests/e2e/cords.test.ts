// The cables in the application (src/view/Cords.ts): hanging, swinging when a module is moved, then still; the one in the
// hand becomes the one that is plugged; no swing when the system asks for less motion.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
    await page.evaluate(async () => {
        const g = globalThis as any, s = g.faustPlayground.scene;
        g.a = await s.addModuleFromCode("A", "process = _;", { x: 100, y: 150 });
        g.b = await s.addModuleFromCode("B", "process = _;", { x: 700, y: 150 });
        s.patch.connect({ module: g.a.moduleId, port: 0 }, { module: g.b.moduleId, port: 0 });
        // the paths drawn, one per change
        g.watch = () => {
            g.drawn = [];
            g.observer?.disconnect();
            g.observer = new MutationObserver(() => g.drawn.push(g.middle()));
            g.observer.observe(document.querySelector("#svgCanvas .cable")!, { attributes: true, attributeFilter: ["d"] });
        };
        g.middle = () => {
            const path = document.querySelector<SVGPathElement>("#svgCanvas .cable")!, p = path.getPointAtLength(path.getTotalLength() / 2);
            return { x: p.x, y: p.y };
        };
    });
    await page.waitForTimeout(1500);
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

const middle = () => page.evaluate(() => (globalThis as any).middle() as { x: number; y: number });
const move = (dy: number) => page.evaluate((dy) => { const g = globalThis as any, s = g.faustPlayground.scene; g.watch(); s.moveModule(g.b, g.b.moduleView.x, g.b.moduleView.y + dy); }, dy);
const drawn = () => page.evaluate(() => (globalThis as any).drawn as Array<{ x: number; y: number }>);

describe("the cables", () => {
    it("hang under their ports", async () => {
        const ends = await page.evaluate(() => { const p = document.querySelector<SVGPathElement>("#svgCanvas .cable")!; return [p.getPointAtLength(0).y, p.getPointAtLength(p.getTotalLength()).y]; });
        expect(ends[0]).toBeCloseTo(ends[1], 0);
        expect((await middle()).y).toBeGreaterThan(ends[0] + 60);
    });

    it("follow a module that moves, a little late and without a bounce, then are still: nothing is drawn any more", async () => {
        await move(200);
        await page.waitForTimeout(1500);
        const path = await drawn(), rest = await middle();
        expect(path.length).toBeGreaterThan(5);
        const late = rest.y - path[0].y;                                 // of the 100 px or more that its belly goes
        expect(late).toBeGreaterThan(5);
        expect(late).toBeLessThan(50);
        expect(Math.max(...path.map((p) => p.y))).toBeLessThan(rest.y + 0.1 * late + 1);
        expect(Math.hypot(path.at(-1)!.x - rest.x, path.at(-1)!.y - rest.y)).toBeLessThan(0.5);
        await page.waitForTimeout(300);
        expect((await drawn()).length).toBe(path.length);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patchView.fCords.moving)).toBe(false);
    }, 30_000);

    it("do not swing when the view is moved or zoomed", async () => {
        await page.evaluate(() => { const g = globalThis as any; g.watch(); g.faustPlayground.scene.setView(0.8, 30, 40); g.faustPlayground.scene.setView(1, 0, 0); });
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patchView.fCords.moving)).toBe(false);
    });

    it("hang in the hand, and swing from there once plugged", async () => {
        const port = (dir: string, m: string) => page.evaluate(([dir, m]) => {
            const r = (globalThis as any)[m].moduleView.getPort(dir, 0).getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }, [dir, m]);
        await page.evaluate(() => { const s = (globalThis as any).faustPlayground.scene; s.patch.getConnections().forEach((c: any) => s.patch.disconnect(c.id)); });
        const from = await port("out", "a"), to = await port("in", "b");
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 5 });
        const held = await page.evaluate(() => { const p = document.querySelector<SVGPathElement>(".cable.dragging")!; return p.getPointAtLength(p.getTotalLength() / 2).y; });
        expect(held).toBeGreaterThan((from.y + to.y) / 2);
        await page.mouse.up();
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patch.getConnections().length)).toBe(1);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patchView.fCords.moving)).toBe(true);
        await page.waitForTimeout(1500);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patchView.fCords.moving)).toBe(false);
        expect(errors).toEqual([]);
    }, 30_000);

    it("go to their place at once when less motion is asked for", async () => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await move(-200);
        const at = await middle();
        await page.waitForTimeout(300);
        expect(await middle()).toEqual(at);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patchView.fCords.moving)).toBe(false);
    }, 30_000);
});
