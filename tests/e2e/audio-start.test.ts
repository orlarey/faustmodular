// The audio starts with the first click in the page, as the browser requires: without the autoplay flag of the other
// tests, and without page.evaluate() before the click, that the browser takes for an action of the user.
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, Browser } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    browser = await chromium.launch({ args: ["--mute-audio"] });
}, 60_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

it("starts the audio with the first click", async () => {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const states: string[] = [];
    page.on("console", (m) => { if (m.text().startsWith("audio:")) states.push(m.text().slice(6)); });
    await page.addInitScript(() => {
        const Context = globalThis.AudioContext;
        globalThis.AudioContext = class extends Context {
            constructor(options?: AudioContextOptions) {
                super(options);
                console.log("audio:" + this.state);
                this.addEventListener("statechange", () => console.log("audio:" + this.state));
            }
        };
    });
    await page.goto(server.resolvedUrls!.local[0]);
    // nor any locator, which would be taken for an action too
    await expect.poll(() => states.length, { timeout: 60_000 }).toBe(1);
    await page.waitForTimeout(2000);
    expect(states).toEqual(["suspended"]);
    await page.mouse.click(300, 700);
    await expect.poll(() => states.at(-1), { timeout: 5_000 }).toBe("running");
    await page.close();
}, 90_000);
