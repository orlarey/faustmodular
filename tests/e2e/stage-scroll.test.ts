// The stage moved (src/view/StageScroll.ts): in the four directions by the arrows of the keyboard, by the scrollbars, always
// there, by the hand (Space or the middle button and a drag, over a module too), by Shift and the wheel. The page itself
// never scrolls, the toolbar stays.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
    page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls!.local[0]);
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current && (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").length == 1, null, { timeout: 60_000 });
    await page.waitForTimeout(500);
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

beforeEach(async () => {
    await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        (globalThis as any).faustPlayground.scene.setView(1, 0, 0);
    });
});

const view = () => page.evaluate(() => (globalThis as any).faustPlayground.scene.view as { zoom: number; x: number; y: number });
const settled = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const thumbs = async () => {
    await settled();
    return { h: (await page.locator(".stage-scrollbar.horizontal > div").boundingBox())!, v: (await page.locator(".stage-scrollbar.vertical > div").boundingBox())! };
};

describe("the stage", () => {
    it("is moved in the four directions by the arrows, wherever it is; the page does not scroll", async () => {
        for (const [x, y] of [[0, 0], [400, 300], [-900, -700]]) {
            await page.evaluate(([x, y]) => (globalThis as any).faustPlayground.scene.setView(1, x, y), [x, y]);
            await page.keyboard.press("ArrowRight");
            expect(await view()).toEqual({ zoom: 1, x: x - 60, y });
            await page.keyboard.press("ArrowDown");
            expect(await view()).toEqual({ zoom: 1, x: x - 60, y: y - 60 });
            await page.keyboard.press("ArrowLeft");
            await page.keyboard.press("ArrowUp");
            expect(await view()).toEqual({ zoom: 1, x, y });
            const root = await page.evaluate(() => {
                window.scrollTo(500, 500);
                return { x: window.scrollX, y: window.scrollY, toolbar: document.getElementById("buttonsMenu")!.getBoundingClientRect().top };
            });
            expect(root).toEqual({ x: 0, y: 0, toolbar: 0 });
        }
        await page.keyboard.press("Shift+ArrowRight");
        expect((await view()).x).toBeCloseTo(-900 - 960);
    }, 60_000);

    it("leaves the arrows to a slider that has the focus, and takes them back after a click on the stage", async () => {
        const slider = page.locator('[data-widget*="/freq"] input[type=range]:visible').first();
        await slider.focus();
        const before = await slider.inputValue();
        await page.keyboard.press("ArrowRight");
        expect(await slider.inputValue()).not.toBe(before);
        expect((await view()).x).toBe(0);
        await page.mouse.click(300, 600);
        await page.keyboard.press("ArrowRight");
        expect((await view()).x).toBe(-60);
    }, 60_000);

    it("has its two scrollbars whatever is shown, and they move it", async () => {
        for (const [zoom, x, y] of [[1, 0, 0], [1, 2000, 1500], [1, -3000, -2500], [0.3, 100, 100]]) {
            await page.evaluate(([z, x, y]) => (globalThis as any).faustPlayground.scene.setView(z, x, y), [zoom, x, y]);
            const { h, v } = await thumbs();
            expect(h.width).toBeGreaterThanOrEqual(30);
            expect(h.width).toBeLessThan(1186 - 100);
            expect(v.height).toBeLessThan(644 - 50);
            for (const [low, high, end] of [[h.x, h.x + h.width, 1186], [v.y, v.y + v.height, 686]]) {
                expect(low).toBeGreaterThanOrEqual(-0.5);
                expect(high).toBeLessThanOrEqual(end + 0.5);
            }
        }
        await page.evaluate(() => (globalThis as any).faustPlayground.scene.setView(1, 0, 0));
        const { h } = await thumbs();
        const x = h.x + h.width / 2, y = h.y + h.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 100, y, { steps: 5 });
        const moved = await thumbs();
        expect(moved.h.x - h.x).toBeCloseTo(100, 0);            // under the pointer
        expect((await view()).x).toBeLessThan(-100);
        expect((await view()).y).toBe(0);
        // beyond the end: it stops
        await page.mouse.move(3000, y, { steps: 5 });
        const end = (await view()).x;
        await page.mouse.move(4000, y, { steps: 2 });
        expect((await view()).x).toBeCloseTo(end);
        await page.mouse.up();
        expect(await page.locator(".selection-band").count()).toBe(0);
    }, 60_000);

    it("is moved by the hand, over a module too, which stays in its place", async () => {
        const title = (await page.locator('.moduleFaust .module-title:text-is("SineVCO")').boundingBox())!;
        const place = () => page.evaluate(() => { const v = (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output")[0].moduleView; return [v.x, v.y]; });
        const before = await place();
        const x = title.x + title.width / 2, y = title.y + title.height / 2;
        for (const button of ["left", "middle"] as const) {
            await page.evaluate(() => (globalThis as any).faustPlayground.scene.setView(1, 0, 0));
            await page.mouse.move(x, y);
            if (button == "left") await page.keyboard.down("Space");
            await page.mouse.down({ button });
            await page.mouse.move(x - 120, y + 45, { steps: 4 });
            await page.mouse.up({ button });
            if (button == "left") await page.keyboard.up("Space");
            expect(await view()).toEqual({ zoom: 1, x: -120, y: 45 });
            expect(await place()).toEqual(before);
        }
        // without Space, the module is moved again
        const now = (await page.locator('.moduleFaust .module-title:text-is("SineVCO")').boundingBox())!;
        await page.mouse.move(now.x + now.width / 2, now.y + now.height / 2);
        await page.mouse.down();
        await page.mouse.move(now.x + now.width / 2 + 200, now.y + now.height / 2, { steps: 4 });
        await page.mouse.up();
        expect((await place())[0]).toBeGreaterThan(before[0] + 150);
        expect((await view()).x).toBe(-120);
    }, 60_000);

    it("is moved horizontally by Shift and the wheel", async () => {
        await page.mouse.move(300, 600);
        await page.mouse.wheel(0, 50);
        await settled();
        expect(await view()).toEqual({ zoom: 1, x: 0, y: -50 });
        await page.keyboard.down("Shift");
        await page.mouse.wheel(0, 50);
        await settled();
        await page.keyboard.up("Shift");
        expect(await view()).toEqual({ zoom: 1, x: -50, y: -50 });
        expect(errors).toEqual([]);
    }, 60_000);
});
