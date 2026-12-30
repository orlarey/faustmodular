// The volume of the scene (src/audio/MasterVolume.ts) in the toolbar (src/view/VolumeControl.ts): its slider, the wheel and the
// arrows (Shift: fine) set it, the signal sent to the device is scaled by (v / 100)²; it is remembered by the browser after a
// reload; a click on the speaker mutes the scene by the gain (the audio keeps running). The safety limiter after it: transparent
// under −1 dBFS, a peak brought down to −1 dBFS, NaN silenced, its action shown on the speaker.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, BrowserContext, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";
import { clampVolume, LIMIT_CEILING, volumeGain } from "../../src/audio/MasterVolume";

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

async function open(context?: BrowserContext): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
    context ??= await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
    return { context, page, errors };
}

const volume = (page: Page) => page.evaluate(() => {
    const scene = (globalThis as any).faustPlayground.scene;
    return {
        volume: scene.masterVolume.volume as number,
        muted: scene.masterVolume.muted as boolean,
        target: scene.masterVolume.gain() as number,
        gain: scene.masterVolume.node.gain.value as number,
        state: scene.masterVolume.node.context.state as string,
        crossed: document.querySelector("#volume")!.classList.contains("muted"),
        slider: (document.querySelector("#volume .volume-slider") as HTMLInputElement).valueAsNumber,
        stored: localStorage.getItem("faustmodular-volume"),
    };
});

describe("volume of the scene", () => {
    it("has a perceptual curve, from 0 to 100 %", () => {
        expect(volumeGain(100)).toBe(1);
        expect(volumeGain(50)).toBeCloseTo(0.25, 12);
        expect(volumeGain(0)).toBe(0);
        expect(volumeGain(140)).toBe(1);
        expect(clampVolume(-3)).toBe(0);
        expect(clampVolume(42.04)).toBe(42);
    });

    it("is set by the slider, the wheel and the arrows, and remembered after a reload", async () => {
        const { context, page, errors } = await open();
        expect(await volume(page)).toMatchObject({ volume: 100, gain: 1, slider: 100, crossed: false });
        // the toolbar moves when its meter is there, some 300 ms after the opening: a press once the slider is still
        await page.waitForFunction(() => {
            const g = globalThis as any, x = document.querySelector("#volume .volume-slider")!.getBoundingClientRect().x;
            if (g.sliderAt?.x !== x) g.sliderAt = { x, since: performance.now() };
            return performance.now() - g.sliderAt.since > 1000;
        }, null, { timeout: 10_000 });
        // a press on the slider, at 40 % of its length
        const box = (await page.locator("#volume .volume-slider").boundingBox())!;
        await page.mouse.click(box.x + 4 + 0.4 * (box.width - 8), box.y + box.height / 2);
        await page.waitForTimeout(200);
        let v = await volume(page);
        expect(Math.abs(v.volume - 40)).toBeLessThanOrEqual(2);
        expect(v.target).toBeCloseTo(volumeGain(v.volume), 6);
        expect(v.gain).toBeCloseTo(v.target, 2);
        expect(v.stored).toBe(String(v.volume));
        // the wheel over it: 1 % for each step, 0.1 % with Shift; the stage does not move
        const at = v.volume, view = await page.evaluate(() => (globalThis as any).faustPlayground.scene.view);
        await page.mouse.wheel(0, -10);
        await page.mouse.wheel(0, -10);
        expect((await volume(page)).volume).toBe(at + 2);
        await page.keyboard.down("Shift");
        await page.mouse.wheel(0, 10);
        await page.keyboard.up("Shift");
        expect((await volume(page)).volume).toBeCloseTo(at + 1.9, 6);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.view)).toEqual(view);
        // the arrows
        await page.locator("#volume .volume-slider").focus();
        await page.keyboard.press("ArrowUp");
        expect((await volume(page)).volume).toBeCloseTo(at + 2.9, 6);
        await page.keyboard.press("Shift+ArrowDown");
        expect((await volume(page)).volume).toBeCloseTo(at + 2.8, 6);
        // 0 %: the crossed speaker
        await page.keyboard.press("Home");
        await page.evaluate(() => (globalThis as any).faustPlayground.scene.masterVolume.setVolume(0));
        expect(await volume(page)).toMatchObject({ volume: 0, slider: 0, crossed: true });
        await page.evaluate(() => (globalThis as any).faustPlayground.scene.masterVolume.setVolume(45));
        expect(await page.locator("#volume").getAttribute("title")).toContain("45 %");

        // a reload: the volume of the browser, not of the scene
        await page.close();
        const again = await open(context);
        v = await volume(again.page);
        expect(v).toMatchObject({ volume: 45, slider: 45 });
        expect(v.gain).toBeCloseTo(volumeGain(45), 6);
        expect(errors).toEqual([]);
        expect(again.errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("scales the signal sent to the device by (v / 100)²", async () => {
        const { context, page, errors } = await open();
        const result = await page.evaluate(async () => {
            const { app, scene } = (globalThis as any).faustPlayground;
            const before = scene.getModules().filter((m: any) => m.moduleId != "output").length;
            const code = 'process = vgroup("Half", 0.5);';
            await app.compileFaust({ name: "Half", sourceCode: code, x: 300, y: 100, callback: (f: any) => app.createModule(f, "Half", code, 300, 100) });
            while (scene.getModules().filter((m: any) => m.moduleId != "output").length == before) await new Promise((r) => setTimeout(r, 20));
            const id = scene.getModules().filter((m: any) => m.moduleId != "output")[before].moduleId;
            scene.patch.connect({ module: id, port: 0 }, { module: "output", port: 0 });
            const ctx = scene.masterVolume.node.context as AudioContext;
            await ctx.resume();
            const probe = `registerProcessor("level", class extends AudioWorkletProcessor {
                constructor() { super(); this.peak = 0; this.port.onmessage = () => { this.port.postMessage(this.peak); this.peak = 0; }; }
                process(inputs) { const x = inputs[0][0]; if (x) for (const v of x) this.peak = Math.max(this.peak, Math.abs(v)); return true; }
            });`;
            await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([probe], { type: "application/javascript" })));
            const tap = new AudioWorkletNode(ctx, "level");
            const sink = ctx.createGain();
            sink.gain.value = 0;
            tap.connect(sink).connect(ctx.destination);
            scene.masterVolume.node.connect(tap);
            const read = () => new Promise<number>((r) => { tap.port.onmessage = (e) => r(e.data); tap.port.postMessage(0); });
            const settle = async () => { await new Promise((r) => setTimeout(r, 300)); await read(); await new Promise((r) => setTimeout(r, 200)); return read(); };
            const full = await settle();
            scene.masterVolume.setVolume(50);
            const half = await settle();
            scene.masterVolume.setMuted(true);
            const muted = await settle();
            return { full, half, muted, state: ctx.state };
        });
        expect(result.full).toBeCloseTo(0.5, 4);
        expect(result.half).toBeCloseTo(0.125, 4);
        expect(result.muted).toBeLessThan(1e-4);
        expect(result.state).toBe("running");
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("is muted by a click on the speaker, the audio running", async () => {
        const { context, page, errors } = await open();
        await page.evaluate(() => (globalThis as any).faustPlayground.scene.masterVolume.setVolume(70));
        await page.click("#volume .volume-speaker");
        await page.waitForTimeout(200);
        let v = await volume(page);
        expect(v).toMatchObject({ muted: true, volume: 70, state: "running", crossed: true });
        expect(v.gain).toBeLessThan(1e-3);
        await page.click("#volume .volume-speaker");
        await page.waitForTimeout(200);
        v = await volume(page);
        expect(v).toMatchObject({ muted: false, crossed: false });
        expect(v.gain).toBeCloseTo(volumeGain(70), 2);
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);

    it("is followed by a safety limiter: transparent under −1 dBFS, peaks brought down, NaN silenced", async () => {
        const { context, page, errors } = await open();
        const result = await page.evaluate(async () => {
            const { scene } = (globalThis as any).faustPlayground;
            const volume = scene.masterVolume;
            if (!(await volume.ready)) return null;
            const ctx = volume.node.context as AudioContext;
            await ctx.resume();
            // a source of a level set by a message (NaN included), into the volume (in place of the modules)
            const code = `registerProcessor("source", class extends AudioWorkletProcessor {
                constructor() { super(); this.level = 0; this.port.onmessage = (e) => { this.level = e.data; }; }
                process(inputs, outputs) { for (const ch of outputs[0]) ch.fill(this.level); return true; }
            });
            registerProcessor("peak", class extends AudioWorkletProcessor {
                constructor() { super(); this.peak = 0; this.bad = 0; this.port.onmessage = () => { this.port.postMessage({ peak: this.peak, bad: this.bad }); this.peak = 0; this.bad = 0; }; }
                process(inputs) { for (const ch of inputs[0]) for (const v of ch) { if (!Number.isFinite(v)) this.bad++; else this.peak = Math.max(this.peak, Math.abs(v)); } return true; }
            });`;
            await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "application/javascript" })));
            const source = new AudioWorkletNode(ctx, "source", { outputChannelCount: [2] });
            const tap = new AudioWorkletNode(ctx, "peak");
            const sink = ctx.createGain();
            sink.gain.value = 0;
            tap.connect(sink).connect(ctx.destination);
            source.connect(volume.node);
            volume.limiter.connect(tap);
            const read = () => new Promise<{ peak: number; bad: number }>((r) => { tap.port.onmessage = (e) => r(e.data); tap.port.postMessage(0); });
            const level = async (x: number) => { source.port.postMessage(x); await new Promise((r) => setTimeout(r, 300)); await read(); await new Promise((r) => setTimeout(r, 300)); return read(); };
            const quiet = await level(0.5);
            const loud = await level(4);
            const glowing = document.querySelector("#volume .volume-speaker")!.classList.contains("limiting");
            const nan = await level(NaN);
            const back = await level(0.5);
            return { quiet, loud, glowing, nan, back };
        });
        expect(result).not.toBeNull();
        expect(result!.quiet.peak).toBeCloseTo(0.5, 6);      // transparent: exactly the input
        expect(result!.loud.peak).toBeLessThanOrEqual(LIMIT_CEILING + 1e-6);
        expect(result!.loud.peak).toBeGreaterThan(LIMIT_CEILING - 0.01);
        expect(result!.glowing).toBe(true);
        expect(result!.nan).toEqual({ peak: 0, bad: 0 });
        expect(result!.back.peak).toBeCloseTo(0.5, 3);       // the gain came back
        expect(errors).toEqual([]);
        await context.close();
    }, 120_000);
});
