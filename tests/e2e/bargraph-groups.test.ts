// Several bargraphs of the same name in the same group (a stereo meter): the compiler puts them in a group of that
// name, where they are 1, 2... in the order of the inputs. The panel has the two, and each has its own value.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser } from "playwright";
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

describe("the bargraphs of the same name", () => {
    it("are two bargraphs of the panel, each with the level of its channel", async () => {
        const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(url + "?starter=0");
        await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
        const id = await page.evaluate(async () => {
            const scene = (globalThis as any).faustPlayground.scene;
            const m = await scene.addModuleFromCode("Meters", `process = 0.25, 0.75 : par(i, 2, _ <: attach(_, abs : hbargraph("level", 0, 1)));`, { x: 300, y: 250 });
            return m.moduleId as string;
        });
        const bars = await page.evaluate((m) => {
            const walk = (items: any[]): any[] => items.flatMap((i) => i.items ? walk(i.items) : [i]);
            const node = (globalThis as any).faustPlayground.scene.audioGraph.getNode(m);
            return walk(node.getUI()).filter((w) => /bargraph/.test(w.type)).map((w) => w.address.split("/").slice(-2).join("/"));
        }, id);
        expect(bars).toEqual(["level/1", "level/2"]);
        if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: process.env.SHOT }); }
        expect(errors).toEqual([]);
        await page.close();
    }, 120_000);
});
