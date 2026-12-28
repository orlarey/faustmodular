// The compilation of a module (src/compiler, src/view/CompileStatus.ts): in a worker, shown while it lasts, the page
// usable again after an error; and the settings of the Scope that its view does not use, not shown.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import fs from "fs";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
    page = await browser.newPage({ viewport: { width: 1300, height: 900 }, locale: "en-US" });
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

const load = (name: string, code: string) => page.evaluate(([name, code]) => {
    document.dispatchEvent(new CustomEvent("fileload", { detail: new File([code], name) }));
}, [name, code]);
const waiting = () => page.evaluate(() => document.getElementById("loadingPage")!.classList.contains("shown"));

describe("the compilation of a module", () => {
    it("runs in a worker, and its name is shown while it lasts", async () => {
        await page.evaluate(() => {
            const seen: string[] = (globalThis as any).seen = [];
            new MutationObserver(() => {
                const pill = document.getElementById("compileStatus");
                if (pill?.classList.contains("shown")) seen.push(pill.textContent!);
            }).observe(document.body, { subtree: true, childList: true, attributes: true });
        });
        await load("Tone.dsp", 'import("stdfaust.lib");\nprocess = os.osc(hslider("freq", 440, 50, 2000, 1));');
        await page.waitForFunction(() => (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").length == 1, null, { timeout: 30_000 });
        expect(await page.evaluate(() => (globalThis as any).seen)).toContain("Compiling Tone…");
        expect(await page.evaluate(() => document.getElementById("compileStatus")!.classList.contains("shown"))).toBe(false);
        expect(page.workers().length).toBeGreaterThan(0);
        expect(await waiting()).toBe(false);
    }, 60_000);

    it("leaves the page usable after an error", async () => {
        await load("Bad.dsp", "process = nothing_here;");
        await page.waitForSelector(".messageContainer", { state: "attached", timeout: 30_000 });
        expect(await page.textContent(".messageContainer")).toContain("nothing_here");
        expect(await waiting()).toBe(false);
    }, 60_000);

    it("is done in the page when the worker fails", async () => {
        // a string: vitest would rewrite the imports of a function
        const size = await page.evaluate(`(async () => {
            const { faustWasmEnv } = await import("/src/Main.ts"), { Compiler } = await import("/src/compiler/Compiler.ts"), { FactoryCache } = await import("/src/compiler/FactoryCache.ts");
            const broken = () => new Worker("data:text/javascript,throw new Error('no')");
            const compiler = new Compiler(faustWasmEnv.compiler.files, faustWasmEnv.faustCompiler, new FactoryCache("", null), broken);
            return (await compiler.compile("FaustDSP", "process = _;", "-ftz 1")).code.length;
        })()`);
        expect(size).toBeGreaterThan(0);
    }, 60_000);
});

describe("the Scope", () => {
    it("shows the settings of its view only", async () => {
        const code = fs.readFileSync(path.resolve(__dirname, "../../public/faust-modules/display/Scope.dsp"), "utf8");
        const shown = async (view: number) => {
            await page.evaluate((view) => {
                const m = (globalThis as any).scope;
                const c = m.moduleControles.find((c: any) => c.itemParam.label == "View");
                m.moduleFaust.getDSP().setParamValue(c.itemParam.address, view);
                c.value = String(view);
            }, view);
            await page.waitForTimeout(300);
            return page.evaluate(() => [...(globalThis as any).scope.moduleView.fModuleContainer.querySelectorAll(".control-group")]
                .filter((e: any) => [e, ...e.querySelectorAll("*")].some((x: any) => x.getClientRects().length > 0))
                .map((e: any) => e.querySelector(".label").textContent));
        };
        await page.evaluate(async (code) => { (globalThis as any).scope = await (globalThis as any).faustPlayground.scene.addModuleFromCode("Scope", code, { x: 500, y: 150 }) }, code);
        expect(await shown(0)).toEqual(["View", "Time", "Trigger", "Slope", "Threshold"]);
        expect(await shown(1)).toEqual(["View", "Scale"]);
    }, 60_000);
});
