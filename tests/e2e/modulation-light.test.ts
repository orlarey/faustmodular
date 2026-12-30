// The light of the modulated sliders and knobs (src/view/ModulationLight.ts): what it shows, its hue, and when it is off.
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
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
    page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

const AUDIO = "rgb(255, 210, 31)", CONTROL = "rgb(75, 155, 245)", MIXED = "rgb(255, 176, 40)";

// A constant, an oscillator, and a module with a slider, a knob and a slider that is never modulated; its sound is heard.
beforeEach(async () => {
    await page.evaluate(async () => {
        const g = globalThis as any, s = g.faustPlayground.scene;
        s.getModules().slice().forEach((m: any) => { if (m.moduleId != "output") m.deleteModule(); });
        const add = (n: string, c: string, x: number, y: number) => s.addModuleFromCode(n, 'import("stdfaust.lib");\n' + c, { x, y });
        const still = await add("Still", 'declare outlets "control"; process = 0.6;', 60, 80), tone = await add("Tone", "process = os.osc(440);", 60, 300);
        const m = await add("M", 'process = hslider("[0]Slide",0.4,0,1,0.01)*hslider("[1]Knob[style:knob]",0.4,0,1,0.01)*vslider("[2]Free",0.4,0,1,0.01)*hslider("[3]Plain[style:knob]",0.4,0,1,0.01);', 400, 80);
        s.patch.connect({ module: m.moduleId, port: 0 }, { module: "output", port: 0 });
        await m.moduleFaust.getDSP().context.resume();
        g.t = { s, m, still: still.moduleId, tone: tone.moduleId,
            address: (n: string) => s.widgetsOf(m).find((w: any) => w.label == n).address,
            widget: (n: string) => [...m.moduleView.getModuleContainer().querySelectorAll(".widget[data-widget]")].find((w: any) => w.dataset.widget.endsWith("/" + n)) as HTMLElement,
            modulate: (from: string, n: string) => s.modulate({ module: g.t[from], port: 0 }, m.moduleId, g.t.address(n), "modulate"),
            hue: (n: string) => {
                const w = g.t.widget(n), i = s.patch.getModule(m.moduleId).modulations.findIndex((x: any) => x.widget == w.dataset.widget);
                const port = m.moduleView.getModuleContainer().querySelectorAll(".modulation-port")[i];
                const light = w.querySelector(".light-band"), style = getComputedStyle(light);
                return [light instanceof SVGElement ? style.stroke : style.backgroundColor, getComputedStyle(port.querySelector(".depth-arc")).stroke, getComputedStyle(port.querySelector(".mode-icon")).stroke];
            },
            slot: (n: string) => { const st = g.t.widget(n).querySelector(".light-places").style; return ["--from", "--to", "--now", "--point"].map((k) => parseFloat(st.getPropertyValue(k))); },
        };
    });
}, 60_000);

const lit = (n: string, on: boolean) => page.waitForFunction(([n, on]) => (globalThis as any).t.widget(n).classList.contains("lighting") == on, [n, on] as const, { timeout: 5000 });

describe("the light of the modulations", () => {
    it("goes from the setting to a still value, its point there; the setting keeps its place and its text", async () => {
        await page.evaluate(async () => { const { t } = globalThis as any; await t.modulate("still", "Slide"); await t.modulate("still", "Knob"); });
        await lit("Slide", true);
        // the depth is reached in some 100 ms; w + 0.5·0.6·(1 − w) = 0.58
        await page.waitForFunction(() => Math.abs((globalThis as any).t.slot("Slide")[2] - 0.58) < 1e-3, null, { timeout: 5000 });
        const seen = await page.evaluate(async () => {
            const { t } = globalThis as any;
            await new Promise((r) => setTimeout(r, 600));
            const band = t.widget("Knob").querySelector(".light-band");
            return { slot: t.slot("Slide"), at: t.widget("Slide").querySelector(".fader").style.getPropertyValue("--at"), text: t.widget("Slide").querySelector(".value").textContent.trim(),
                dash: parseFloat(band.getAttribute("stroke-dasharray")), offset: parseFloat(band.getAttribute("stroke-dashoffset")), others: ["Free", "Plain"].map((n) => t.widget(n).querySelectorAll("[class^=light-]").length) };
        });
        expect(seen.slot[0]).toBeCloseTo(0.4, 3);
        expect(seen.slot[1]).toBeCloseTo(0.58, 2);
        expect(seen.slot[3]).toBeGreaterThan(0.95);
        expect([seen.at, seen.text]).toEqual(["0.4000", "0.40"]);
        expect(seen.dash).toBeCloseTo(0.18, 2);
        expect(seen.offset).toBeCloseTo(-0.4, 3);
        expect(seen.others).toEqual([0, 0]);
    }, 60_000);

    it("is a still band without a point for a sound", async () => {
        await page.evaluate(() => (globalThis as any).t.modulate("tone", "Slide"));
        await lit("Slide", true);
        await page.waitForTimeout(500);
        const slots: number[][] = await page.evaluate(async () => {
            const out: number[][] = [];
            for (let i = 0; i < 20; i++) { out.push((globalThis as any).t.slot("Slide")); await new Promise((r) => setTimeout(r, 30)); }
            return out;
        });
        for (const [from, to, , point] of slots) {
            expect(from).toBeGreaterThan(0.19); expect(from).toBeLessThan(0.23);
            expect(to).toBeGreaterThan(0.66); expect(to).toBeLessThan(0.71);
            expect(point).toBe(0);
        }
    }, 60_000);

    it("goes from the trough to the peak of a slow signal and stays there, until the setting moves", async () => {
        await page.evaluate(async () => { const { t } = globalThis as any; await t.s.editModuleCode(t.s.getModuleById(t.still), 'declare outlets "control"; import("stdfaust.lib"); process = os.osc(2);'); await t.modulate("still", "Slide"); });
        await lit("Slide", true);
        const watch = (ms: number) => page.evaluate(async (ms) => {
            const seen: number[][] = [], end = performance.now() + ms;
            while (performance.now() < end) { seen.push((globalThis as any).t.slot("Slide")); await new Promise((r) => setTimeout(r, 20)); }
            const of = (i: number) => seen.map((s) => s[i]), span = (i: number) => [Math.min(...of(i)), Math.max(...of(i))];
            return { from: span(0), to: span(1), now: span(2) };
        }, ms);
        await page.waitForTimeout(1500);
        const still = await watch(1500);
        // w = 0.4, depth 0.5 : from 0.2 to 0.7
        for (const x of still.from) expect(x).toBeCloseTo(0.2, 1.5);
        for (const x of still.to) expect(x).toBeCloseTo(0.7, 1.5);
        expect(still.from[1] - still.from[0]).toBeLessThan(0.01);
        expect(still.now[1] - still.now[0]).toBeGreaterThan(0.45);
        // the hand moves the setting : from 0.4 to 0.8, w − 0.4 to w + 0.1
        await page.evaluate(() => { const { t } = globalThis as any, slider = t.widget("Slide").querySelector("input[type=range]"); slider.value = "80"; slider.dispatchEvent(new Event("input")); });
        await page.waitForTimeout(1500);
        const moved = await watch(1000);
        expect(moved.from[0]).toBeGreaterThan(0.38);
        expect(moved.to[1]).toBeGreaterThan(0.88);
    }, 60_000);

    it("has the hue of the cable, on the widget and on the depth, and follows it", async () => {
        const hue = (n: string) => page.evaluate((n) => (globalThis as any).t.hue(n), n);
        await page.evaluate(async () => { const { t } = globalThis as any; await t.modulate("still", "Slide"); await t.modulate("tone", "Knob"); });
        expect(await hue("Slide")).toEqual([CONTROL, CONTROL, CONTROL]);
        expect(await hue("Knob")).toEqual([AUDIO, AUDIO, AUDIO]);
        // a negative depth too: the direction of its arc tells the sign
        await page.evaluate(() => { const { t } = globalThis as any, id = t.m.moduleId; t.s.setDepth(id, t.s.patch.getModule(id).modulations[0].id, -0.5); t.s.patchView.refreshModule(id); });
        expect(await hue("Slide")).toEqual([CONTROL, CONTROL, CONTROL]);
        // a second cable of another kind, on the same port, then the first one removed
        await page.evaluate(() => { const { t } = globalThis as any; t.s.patch.connect({ module: t.tone, port: 0 }, { module: t.m.moduleId, port: 0 }); });
        expect(await hue("Slide")).toEqual([MIXED, MIXED, MIXED]);
        await page.evaluate(() => { const { t } = globalThis as any; t.s.patch.disconnect(t.s.patch.getConnections().find((c: any) => c.from.module == t.still).id); });
        expect(await hue("Slide")).toEqual([AUDIO, AUDIO, AUDIO]);
        // another code of the source
        await page.evaluate(() => { const { t } = globalThis as any; return t.s.editModuleCode(t.s.getModuleById(t.tone), 'declare signals "control";\nprocess = 0.2;'); });
        expect(await hue("Knob")).toEqual([CONTROL, CONTROL, CONTROL]);
    }, 60_000);

    it("shows the range the signal can reach while the depth is set", async () => {
        await page.evaluate(() => (globalThis as any).t.modulate("still", "Slide"));
        const box = (await page.locator(".modulation-port").first().boundingBox())!;
        const reach = () => page.evaluate(() => { const w = (globalThis as any).t.widget("Slide"); return [w.classList.contains("reaching"), ...["--reach-from", "--reach-to"].map((k) => parseFloat(w.querySelector(".light-places").style.getPropertyValue(k)))]; });
        await page.mouse.move(box.x + 12, box.y + 12);
        await page.mouse.down();
        await page.waitForTimeout(60);
        const start = await reach();
        expect(start[0]).toBe(true);
        expect(start[1]).toBeCloseTo(0.2, 3);
        expect(start[2]).toBeCloseTo(0.7, 3);
        await page.mouse.move(box.x + 12, box.y + 12 - 300, { steps: 4 });
        await page.waitForTimeout(60);
        expect(await reach()).toEqual([true, 0, 1]);
        await page.mouse.up();
        await page.waitForTimeout(60);
        expect((await reach())[0]).toBe(false);
    }, 60_000);

    it("moves nothing; the widgets that are not modulated keep their image, and all of them after the last modulation", async () => {
        // the module alone, still: neither its cables nor the lights of its jacks
        await page.addStyleTag({ content: ".quiet #svgFront, .quiet .port, .quiet .modulation-port { visibility: hidden !important; }" });
        await page.evaluate(() => document.documentElement.classList.add("quiet"));
        const places = () => page.evaluate(() => ["Slide", "Knob", "Free", "Plain"].map((n) => { const r = (globalThis as any).t.widget(n).getBoundingClientRect(); return [n, r.x, r.y, r.width, r.height].join(" "); }));
        const image = async (n: string) => { const r = await page.evaluate((n) => { const r = (globalThis as any).t.widget(n).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, n); return (await page.screenshot({ clip: r })).toString("base64"); };
        const names = ["Slide", "Knob", "Free", "Plain"];
        const before = await places(), images: string[] = [];
        for (const n of names) images.push(await image(n));
        await page.evaluate(async () => { const { t } = globalThis as any; await t.modulate("still", "Slide"); await t.modulate("tone", "Knob"); });
        await lit("Knob", true);
        expect(await places()).toEqual(before);
        expect(await image("Free")).toBe(images[2]);
        expect(await image("Plain")).toBe(images[3]);
        expect(await image("Slide")).not.toBe(images[0]);
        expect(await image("Knob")).not.toBe(images[1]);
        await page.evaluate(async () => { const { t } = globalThis as any; t.s.patch.connectionsTo(t.m.moduleId).forEach((c: any) => t.s.patch.disconnect(c.id)); });
        await page.waitForFunction(() => document.querySelectorAll(".has-light").length == 0, null, { timeout: 5000 });
        expect(await places()).toEqual(before);
        for (const [i, n] of names.entries()) expect(await image(n) == images[i], n).toBe(true);
        await page.evaluate(() => document.documentElement.classList.remove("quiet"));
    }, 60_000);

    it("is off when the sound or the rack of the module stops, and comes back with it", async () => {
        await page.evaluate(() => (globalThis as any).t.modulate("still", "Knob"));
        await lit("Knob", true);
        await page.evaluate(() => (globalThis as any).t.m.moduleFaust.getDSP().context.suspend());
        await lit("Knob", false);
        await page.evaluate(() => (globalThis as any).t.m.moduleFaust.getDSP().context.resume());
        await lit("Knob", true);
        const rack = await page.evaluate(() => (globalThis as any).t.s.racks.create(40, 600, [(globalThis as any).t.m.moduleId]).id);
        await page.evaluate((id) => (globalThis as any).t.s.racks.turn(id, false), rack);
        await lit("Knob", false);
        await page.evaluate((id) => (globalThis as any).t.s.racks.turn(id, true), rack);
        await lit("Knob", true);
        expect(errors).toEqual([]);
    }, 60_000);
});
