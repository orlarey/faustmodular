// The magnifier (src/view/Magnifier.ts): zoomed out under 75 %, a module is shown at its real size, above the others, once
// the pointer has rested for 600 ms on one of its controls, and goes back when the pointer leaves it. Its panel, its
// title and its jacks do not magnify it, nor does a pointer that passes: the modules are moved and connected at their
// size on the stage. It stays usable (a slider moved, even out of it); a module moved keeps its size, as a widget used,
// and is aligned at its size on the stage; a cable held still on a control magnifies its module, so that the control can
// be aimed at (a modulation).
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
    browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
}, 60_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

// A scene with a SineVCO and a Compressor, zoomed out at `zoom`.
async function open(zoom: number): Promise<{ context: BrowserContext; page: Page; errors: string[]; sine: string; comp: string }> {
    const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
    const ids = await page.evaluate(async (z) => {
        const { app, scene } = (globalThis as any).faustPlayground;
        const code = 'process = vgroup("Sine", os.osc(hslider("freq", 440, 40, 8000, 1)) * 0.1);';
        await app.compileFaust({ name: "Sine", sourceCode: 'import("stdfaust.lib");\n' + code, x: 900, y: 500, callback: (f: any) => app.createModule(f, "Sine", 'import("stdfaust.lib");\n' + code, 900, 500) });
        while (scene.getModules().filter((m: any) => m.moduleId != "output").length < 1) await new Promise((r) => setTimeout(r, 20));
        app.uploadUrl(app, null, 200, 120, location.origin + "/faust-modules/faustlib/Compressor.dsp");
        while (scene.getModules().filter((m: any) => m.moduleId != "output").length < 2) await new Promise((r) => setTimeout(r, 20));
        await new Promise((r) => setTimeout(r, 300));
        scene.setView(z, 100, 100);
        return scene.getModules().filter((m: any) => m.moduleId != "output").map((m: any) => m.moduleId as string);
    }, zoom);
    await page.waitForTimeout(200);
    return { context, page, errors, sine: ids[0], comp: ids[1] };
}

const selector = (page: Page, id: string) => page.evaluate((m) => "#" + (globalThis as any).faustPlayground.scene.getModuleById(m).moduleView.fModuleContainer.id, id);
const shown = (page: Page, sel: string) => page.evaluate((s) => {
    const e = document.querySelector(s) as HTMLElement;
    const r = e.getBoundingClientRect();
    return { magnified: e.classList.contains("magnified"), width: r.width, height: r.height, real: e.offsetWidth, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}, sel);

const magnified = async (page: Page, sel: string) => (await shown(page, sel)).magnified;
const centre = async (page: Page, sel: string) => {
    const box = (await page.locator(sel).first().boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const KNOB = " .control-knob svg.knob";
const REST = 900;       // ms: more than the 600 of the magnifier

describe("magnifier", () => {
    it("does nothing at 75 % and more", async () => {
        const { context, page, errors, comp } = await open(0.8);
        const sel = await selector(page, comp);
        const knob = await centre(page, sel + KNOB);
        await page.mouse.move(knob.x, knob.y, { steps: 3 });
        await page.waitForTimeout(REST);
        expect((await shown(page, sel)).magnified).toBe(false);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("shows a module at its real size once the pointer has rested 600 ms on a control, inside the window, until the pointer leaves", async () => {
        const { context, page, errors, comp } = await open(0.45);
        const sel = await selector(page, comp);
        const small = await shown(page, sel);
        const knob = await centre(page, sel + KNOB);
        await page.mouse.move(knob.x, knob.y, { steps: 3 });
        await page.waitForTimeout(350);
        expect((await shown(page, sel)).magnified).toBe(false);
        await page.waitForTimeout(550);
        const big = await shown(page, sel);
        expect(big.magnified).toBe(true);
        expect(big.width).toBeCloseTo(big.real, 0);         // 100 % on the screen
        // the cables stay over it
        const order = await page.evaluate((q) => {
            const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            layer.id = "svgFront";
            const front = document.querySelector("#stage > #svgFront") ?? document.getElementById("stage")!.appendChild(layer);
            return { cables: Number(getComputedStyle(front).zIndex), module: Number(getComputedStyle(document.querySelector(q)!).zIndex) };
        }, sel);
        expect(order.cables).toBeGreaterThan(order.module);
        expect(big.left).toBeGreaterThanOrEqual(8 - 0.5);
        expect(big.top).toBeGreaterThanOrEqual(48 + 8 - 0.5);
        expect(big.right).toBeLessThanOrEqual(1300 - 8 + 0.5);
        expect(big.bottom).toBeLessThanOrEqual(800 - 8 + 0.5);
        // out of it: back
        await page.mouse.move(1250, 760, { steps: 4 });
        await page.waitForTimeout(400);
        const back = await shown(page, sel);
        expect(back.magnified).toBe(false);
        expect(back.width).toBeCloseTo(small.width, 0);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("stays usable: a slider moved, even out of the module; a module moved keeps its size", async () => {
        const { context, page, errors, comp } = await open(0.45);
        const sel = await selector(page, comp);
        const knob = await centre(page, sel + KNOB);
        await page.mouse.move(knob.x, knob.y, { steps: 3 });
        await page.waitForTimeout(REST);
        expect((await shown(page, sel)).magnified).toBe(true);
        // the Makeup Gain slider, dragged to the left and out of the module
        const slider = page.locator(`${sel} .control-group:not(.control-knob) input[type=range]`).last();
        const s = (await slider.boundingBox())!;
        const value = () => page.evaluate((m) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleControles.find((c: any) => /makeup/i.test(c.itemParam.label)).value, comp);
        const before = await value();
        await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
        await page.mouse.down();
        await page.mouse.move(s.x + s.width * 0.1, s.y + s.height / 2, { steps: 4 });
        await page.mouse.move(s.x + s.width * 0.1, s.y + 400, { steps: 4 });      // out of the module
        expect((await shown(page, sel)).magnified).toBe(true);
        await page.mouse.up();
        expect(Number(await value())).toBeLessThan(Number(before));
        // moved by its title: magnified all along, the point under the pointer staying under it, moved by
        // the drag on the stage
        await page.waitForTimeout(100);
        const big = await shown(page, sel);
        const x0 = await page.evaluate((m) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleView.x, comp);
        await page.mouse.move(big.left + big.width / 2, big.top + 14, { steps: 2 });
        await page.waitForTimeout(50);
        await page.mouse.down();
        await page.mouse.move(big.left + big.width / 2 + 45, big.top + 14, { steps: 5 });
        const moving = await shown(page, sel);
        expect(moving.magnified).toBe(true);
        expect(moving.width).toBeCloseTo(big.width, 0);
        expect(moving.left - big.left).toBeCloseTo(45, 0);
        await page.mouse.up();
        await page.mouse.move(big.left + big.width / 2 + 47, big.top + 15, { steps: 2 });
        await page.waitForTimeout(400);
        expect((await shown(page, sel)).magnified).toBe(true);      // still under the pointer
        const x1 = await page.evaluate((m) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleView.x, comp);
        expect(x1 - x0).toBeCloseTo(45 / 0.45, -1);
        // the pointer leaves it: back to its size on the stage, where it was dropped
        await page.mouse.move(5, 790, { steps: 4 });
        await page.waitForTimeout(400);
        const back = await shown(page, sel);
        expect(back.magnified).toBe(false);
        expect(back.width).toBeCloseTo(back.real * 0.45, 0);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("does not magnify under the title bar, the panel, the jacks: the module is moved at its size on the stage", async () => {
        const { context, page, errors, comp } = await open(0.3);
        const sel = await selector(page, comp);
        const small = await shown(page, sel);
        const title = (await page.locator(`${sel} > .module-title`).boundingBox())!;
        const x = title.x + title.width / 2, y = title.y + title.height / 2;
        const place = () => page.evaluate((m) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleView.x, comp);
        const x0 = await place();
        await page.mouse.move(x, y, { steps: 3 });
        await page.waitForTimeout(500);
        expect((await shown(page, sel)).magnified).toBe(false);
        // moved by its title: small all along, and after the drop while the pointer stays on the title
        await page.mouse.down();
        await page.mouse.move(x + 90, y + 60, { steps: 6 });
        await page.waitForTimeout(400);
        const moving = await shown(page, sel);
        expect(moving.magnified).toBe(false);
        expect(moving.width).toBeCloseTo(small.width, 0);
        await page.mouse.up();
        const dropped = (await page.locator(`${sel} > .module-title`).boundingBox())!;
        const cx = dropped.x + dropped.width / 2, cy = dropped.y + dropped.height / 2;
        await page.mouse.move(cx, cy, { steps: 2 });
        await page.waitForTimeout(500);
        expect((await shown(page, sel)).magnified).toBe(false);
        expect(((await place()) - x0) * 0.3).toBeGreaterThan(70);
        // at rest on a jack, on a screw of the panel: nothing
        const jack = await centre(page, `${sel} .port-output`), edge = await shown(page, sel);
        for (const [px, py] of [[jack.x, jack.y], [edge.left + 5, edge.bottom - 3]]) {
            await page.mouse.move(px, py, { steps: 3 });
            await page.waitForTimeout(REST);
            expect(await magnified(page, sel)).toBe(false);
        }
        // on a control: magnified; back on the title of the magnified module: it stays so
        const knob = await centre(page, sel + KNOB);
        await page.mouse.move(knob.x, knob.y, { steps: 3 });
        await page.waitForTimeout(REST);
        expect((await shown(page, sel)).magnified).toBe(true);
        const big = (await page.locator(`${sel} > .module-title`).boundingBox())!;
        await page.mouse.move(big.x + big.width / 2, big.y + big.height / 2, { steps: 4 });
        await page.waitForTimeout(400);
        expect((await shown(page, sel)).magnified).toBe(true);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("does not magnify under a pointer that moves, even on one control, nor after a control was used", async () => {
        const { context, page, errors, sine } = await open(0.6);
        const sel = await selector(page, sine);
        const range = (await page.locator(`${sel} input[type=range]`).first().boundingBox())!;
        const y = range.y + range.height / 2, left = range.x + 8, right = range.x + range.width - 8;
        // to and fro along the slider for 1.5 s
        for (let k = 0; k < 30; k++) {
            await page.mouse.move(k % 2 ? right : left, y, { steps: 2 });
            await page.waitForTimeout(50);
            expect(await magnified(page, sel)).toBe(false);
        }
        // a click on it sets it at once; the pointer stays on it: no magnifier
        const value = () => page.evaluate((m) => Number((globalThis as any).faustPlayground.scene.getModuleById(m).moduleControles[0].value), sine);
        const before = await value();
        await page.mouse.move((left + right) / 2, y);
        await page.mouse.down();
        await page.mouse.up();
        expect(await value()).not.toBe(before);
        await page.mouse.move((left + right) / 2 + 2, y);
        await page.waitForTimeout(REST);
        expect(await magnified(page, sel)).toBe(false);
        // left, then back at rest on it: magnified
        const out = await shown(page, sel);
        await page.mouse.move(out.left - 30, out.top - 30, { steps: 3 });
        await page.mouse.move((left + right) / 2, y, { steps: 3 });
        await page.waitForTimeout(REST);
        expect(await magnified(page, sel)).toBe(true);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("takes the screen of a Scope, a menu, a check box, a value and an Orbit for controls, not a name", async () => {
        const { context, page, errors, comp } = await open(0.45);
        const scope = await page.evaluate(async () => {
            const scene = (globalThis as any).faustPlayground.scene;
            const code = await (await fetch("faust-modules/display/Scope.dsp")).text();
            const id = (await scene.addModuleFromCode("Scope", code, { x: 1300, y: 100 })).moduleId;
            scene.setView(0.45, 100, 100);
            return id as string;
        });
        await page.waitForTimeout(300);
        const scopeSel = await selector(page, scope), compSel = await selector(page, comp);
        const rests = async (sel: string, part: string) => {
            await page.mouse.move(5, 790, { steps: 3 });        // out of all the modules
            await page.waitForTimeout(300);
            const c = await centre(page, `${sel} ${part}`);
            await page.mouse.move(c.x, c.y, { steps: 3 });
            await page.waitForTimeout(REST);
            return magnified(page, sel);
        };
        expect(await rests(scopeSel, ".display-frame")).toBe(true);
        expect(await rests(scopeSel, "select.choice-menu")).toBe(true);
        expect(await rests(scopeSel, ".control-fader .value")).toBe(true);
        expect(await rests(scopeSel, ".control-fader .label")).toBe(false);
        expect(await rests(compSel, ".control-checkbox .led")).toBe(true);
        await page.mouse.move(5, 790, { steps: 3 });
        await page.locator(`${compSel} > .orbit-toggle`).click();
        await page.waitForSelector(`${compSel} .orbit-frame`);
        expect(await rests(compSel, ".orbit-frame")).toBe(true);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("connects two jacks without magnifying, however long the cable is held over them", async () => {
        const { context, page, errors, sine, comp } = await open(0.45);
        const compSel = await selector(page, comp);
        const from = await centre(page, `${await selector(page, sine)} .port-output`), to = await centre(page, `${compSel} .port-input`);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 10 });
        await page.waitForTimeout(REST);
        expect(await magnified(page, compSel)).toBe(false);
        await page.mouse.up();
        expect(await page.evaluate((m) => (globalThis as any).faustPlayground.scene.patch.connectionsTo(m).length, comp)).toBe(1);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("magnifies the module under a cable held still on a control: a knob aimed at, a modulation", async () => {
        const { context, page, errors, sine, comp } = await open(0.45);
        const sineSel = await selector(page, sine), compSel = await selector(page, comp);
        const port = (await page.locator(`${sineSel} .port-output`).first().boundingBox())!;
        const target = await centre(page, compSel + KNOB);
        await page.mouse.move(port.x + port.width / 2, port.y + port.height / 2);
        await page.mouse.down();
        await page.mouse.move(target.x, target.y, { steps: 8 });
        await page.waitForTimeout(REST);
        expect((await shown(page, compSel)).magnified).toBe(true);
        // the Ratio knob, at its real size
        const knob = (await page.locator(`${compSel} .control-knob svg.knob`).first().boundingBox())!;
        expect(knob.width).toBeGreaterThan(40);
        await page.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2, { steps: 6 });
        await page.mouse.up();
        await page.waitForFunction((m) => (globalThis as any).faustPlayground.scene.patch.getModule(m).modulations.length == 1, comp, { timeout: 60_000 });
        const widget = await page.evaluate((m) => (globalThis as any).faustPlayground.scene.patch.getModule(m).modulations[0].widget as string, comp);
        expect(widget.toLowerCase()).toContain("ratio");
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);
});
