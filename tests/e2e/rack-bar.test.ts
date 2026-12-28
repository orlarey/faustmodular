// The title bar of a rack (src/view/RackBar.ts): its name, its presets, its commands, its file.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import fs from "fs";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
    page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, locale: "en-US" });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

// An LFO that modulates the cutoff of a VCF, the VCF to a VCA in a rack; the VCA to the speakers.
let ids: Record<string, string>;
beforeEach(async () => {
    ids = await page.evaluate(async () => {
        const g = globalThis as any, s = g.faustPlayground.scene;
        await s.history.flush();
        await s.emptyScene();
        s.setView(1, 0, 0);
        const ids: Record<string, string> = {};
        for (const [i, name] of ["VCF", "VCA", "LFO"].entries()) {
            ids[name] = (await s.addModuleFromCode(name, await (await fetch(`faust-modules/modular/${name}.dsp`)).text(), { x: 60 + 260 * i, y: 200 })).moduleId;
        }
        s.racks.create(50, 80, [ids.VCF, ids.VCA]);
        s.patch.connect({ module: ids.VCF, port: 0 }, { module: ids.VCA, port: 0 });
        s.patch.connect({ module: ids.VCA, port: 0 }, { module: "output", port: 0 });
        const cutoff = s.widgetsOf(s.getModuleById(ids.VCF)).find((w: any) => w.label == "Cutoff").address;
        await s.modulate({ module: ids.LFO, port: 0 }, ids.VCF, cutoff, "modulate");
        await s.history.flush();
        s.history.reset();
        g.set = (m: string, label: string, v: number) => {
            const c = s.getModuleById(m).moduleControles.find((c: any) => c.itemParam.label == label || new RegExp(label).test(c.itemParam.address));
            s.restoreParams(s.getModuleById(m), { [c.itemParam.address]: v });
            s.markModified();
        };
        g.get = (m: string, label: string) => parseFloat(s.getModuleById(m).moduleControles.find((c: any) => c.itemParam.label == label || new RegExp(label).test(c.itemParam.address)).value);
        return ids;
    });
}, 60_000);

const set = (m: string, label: string, v: number) => page.evaluate(([m, l, v]) => (globalThis as any).set(m, l, v), [m, label, v] as const);
const get = (m: string, label: string) => page.evaluate(([m, l]) => (globalThis as any).get(m, l) as number, [m, label] as const);
const rack = (i = 0) => page.evaluate((i) => (globalThis as any).faustPlayground.scene.racks.list()[i], i);
const settled = () => page.waitForTimeout(250);
const connections = () => page.evaluate(() => (globalThis as any).faustPlayground.scene.patch.getConnections().length as number);
const undo = async () => { await page.evaluate(async () => { const s = (globalThis as any).faustPlayground.scene; await s.history.flush(); await s.undo(); }); await settled(); };

describe("the title bar of a rack", () => {
    it("shows its name, changed by a double click: Enter keeps it, Escape does not; the bar moves the rack", async () => {
        const name = page.locator(".rack-name");
        expect(await name.textContent()).toBe("Rack 1");
        await name.dblclick();
        await page.keyboard.type("Acid bass");
        await page.keyboard.press("Enter");
        await settled();
        expect(await name.textContent()).toBe("Acid bass");
        await name.dblclick();
        await page.keyboard.type("No");
        await page.keyboard.press("Escape");
        expect((await rack()).name).toBe("Acid bass");
        expect(await page.locator(".quick-add").count()).toBe(0);
        await undo();
        expect(await name.textContent()).toBe("Rack 1");
        const at = (await name.boundingBox())!;
        await page.keyboard.down("Alt");
        await page.mouse.move(at.x + 60, at.y + 8);
        await page.mouse.down();
        await page.mouse.move(at.x + 100, at.y + 38, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.up("Alt");
        expect(await rack()).toMatchObject({ x: 90, y: 110 });
    }, 60_000);

    it("keeps the settings in presets, recalls them, the depth of a modulation too, without compiling", async () => {
        await set(ids.VCF, "Resonance", 0.3);
        await set(ids.VCF, "depth_", 0.25);
        await page.locator(".rack-add").click();
        await settled();
        expect(await rack()).toMatchObject({ preset: "Preset 1" });
        expect(await page.locator(".rack-preset.modified").count()).toBe(0);
        await set(ids.VCF, "Resonance", 0.9);
        await set(ids.VCF, "depth_", -0.5);
        await set(ids.VCA, "Gain", 0.7);
        await settled();
        expect(await page.locator(".rack-preset.modified").count()).toBe(1);
        await page.locator(".rack-add").click();
        await settled();
        expect((await rack()).presets.map((p: any) => p.name)).toEqual(["Preset 1", "Preset 2"]);
        const node = await page.evaluateHandle((m) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleFaust.getDSP(), ids.VCF);
        await page.locator(".rack-previous").click();
        await settled();
        expect([await get(ids.VCF, "Resonance"), await get(ids.VCF, "depth_"), await get(ids.VCA, "Gain")]).toEqual([0.3, 0.25, 0]);
        expect(await page.evaluate(([n, m]) => n === (globalThis as any).faustPlayground.scene.getModuleById(m).moduleFaust.getDSP(), [node, ids.VCF] as const)).toBe(true);
        await undo();
        expect([await get(ids.VCF, "Resonance"), (await rack()).preset]).toEqual([0.9, "Preset 2"]);
        // the menu: a preset chosen, the settings saved in it, deleted
        await page.locator(".rack-preset").click();
        await page.locator(".context-menu").getByText("Preset 1", { exact: true }).click();
        await settled();
        expect(await get(ids.VCF, "Resonance")).toBe(0.3);
        await set(ids.VCF, "Resonance", 0.5);
        await settled();
        await page.locator(".rack-preset").click();
        await page.getByText("Save the settings in “Preset 1”").click();
        await settled();
        expect(await page.locator(".rack-preset.modified").count()).toBe(0);
        await page.locator(".rack-next").click();
        await settled();
        await page.locator(".rack-next").click();
        await settled();
        expect([(await rack()).preset, await get(ids.VCF, "Resonance")]).toEqual(["Preset 1", 0.5]);
        await page.locator(".rack-preset").click();
        await page.getByText("Delete “Preset 1”").click();
        await settled();
        expect((await rack()).presets.map((p: any) => p.name)).toEqual(["Preset 2"]);
        // a module put in the rack afterwards is left as it is
        await page.evaluate((m) => { const s = (globalThis as any).faustPlayground.scene; s.racks.insert(s.racks.list()[0].id, 9, [m]); }, ids.LFO);
        await set(ids.LFO, "Rate", 3);
        await page.locator(".rack-next").click();
        await settled();
        expect(await get(ids.LFO, "Rate")).toBe(3);
        expect(errors).toEqual([]);
    }, 90_000);

    it("unplugs all the cables, or those inside, in one step", async () => {
        expect(await connections()).toBe(3);
        await page.locator(".rack-unplug").click();
        await settled();
        expect(await connections()).toBe(0);
        await undo();
        expect(await connections()).toBe(3);
        await page.locator(".rack-name").click({ button: "right" });
        await page.getByText("Unplug the cables inside").click();
        await settled();
        expect(await connections()).toBe(2);
    }, 60_000);

    it("exports the rack to a file; the file is added to the scene, not in its place", async () => {
        await page.evaluate(() => { const s = (globalThis as any).faustPlayground.scene; s.racks.rename(s.racks.list()[0].id, "Bass/1"); });
        await set(ids.VCF, "Resonance", 0.3);
        await page.locator(".rack-add").click();
        await settled();
        await set(ids.VCF, "Resonance", 0.8);
        const download = page.waitForEvent("download");
        await page.locator(".rack-export").click();
        const file = await download;
        expect(file.suggestedFilename()).toBe("Bass_1.jfaust");
        const text = fs.readFileSync((await file.path())!, "utf8"), data = JSON.parse(text);
        expect([data.content, data.modules.length, data.connections.length, data.racks.length]).toEqual(["rack", 2, 1, 1]);
        expect(data.resources.map((r: any) => r.name).sort()).toEqual(["VCA", "VCF"]);
        // another code under a name of the file: the modules added are renamed, their presets with them
        await page.evaluate(async (text) => {
            const g = globalThis as any, s = g.faustPlayground.scene;
            await s.emptyScene();
            await s.addModuleFromCode("VCF", "process = _;", { x: 900, y: 600 });
            await s.history.flush();
            document.dispatchEvent(new CustomEvent("fileload", { detail: new File([text], "Bass_1.jfaust") }));
        }, text);
        await page.waitForFunction(() => (globalThis as any).faustPlayground.scene.racks.list().length == 1, null, { timeout: 30_000 });
        await settled();
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").length)).toBe(3);
        expect(await page.evaluate(() => document.getElementById("loadingPage")!.classList.contains("shown"))).toBe(false);
        const added = await rack();
        expect(added).toMatchObject({ name: "Bass/1", preset: "Preset 1" });
        expect(await connections()).toBe(1);
        expect(await get(added.modules[0], "Resonance")).toBe(0.8);
        await page.locator(".rack-preset").click();
        await page.locator(".context-menu-item").filter({ hasText: /^✓?Preset 1$/ }).click();
        await settled();
        expect(await get(added.modules[0], "Resonance")).toBe(0.3);
        expect(errors).toEqual([]);
    }, 90_000);

    it("duplicates the rack with its presets, under another name, and deletes it with its modules", async () => {
        await page.locator(".rack-add").click();
        await settled();
        await page.locator(".rack-duplicate").click();
        await page.waitForFunction(() => (globalThis as any).faustPlayground.scene.racks.list().length == 2, null, { timeout: 30_000 });
        await settled();
        const [a, b] = [await rack(0), await rack(1)];
        expect([b.name, b.preset, Object.keys(b.presets[0].values).sort()]).toEqual(["Rack 2", "Preset 1", b.modules.slice().sort()]);
        expect(a.modules.some((m: string) => b.modules.includes(m))).toBe(false);
        await page.locator(".rack-remove").first().click();
        await settled();
        expect(await page.evaluate(() => [(globalThis as any).faustPlayground.scene.racks.list().length, (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").length])).toEqual([1, 3]);
        await undo();
        expect((await rack(0)).presets[0].values).toEqual(a.presets[0].values);
        // renamed, a resource keeps the presets of its instances
        await page.evaluate(() => (globalThis as any).faustPlayground.scene.renameResource("VCF", "Filter"));
        await set(a.modules[0], "Resonance", 0.77);
        await page.evaluate((id) => (globalThis as any).faustPlayground.scene.applyPreset(id, "Preset 1"), a.id);
        expect(await get(a.modules[0], "Resonance")).toBe(0.2);
        expect(errors).toEqual([]);
    }, 90_000);
});
