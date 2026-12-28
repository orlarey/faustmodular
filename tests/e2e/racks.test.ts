// The racks in the application (Documentation/RACK-SPEC.md): their height, the jacks aligned, the gestures (put in, change
// the order, take out, move, take apart), the cables that hang, the clipboard, the history, the documents.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];
const H = 480, BAR = 34, RAIL = 16, POST = 22, FREE = 70;

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
    page = await browser.newPage({ viewport: { width: 1800, height: 1100 }, locale: "en-US" });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

type Ids = Record<string, string>;
let ids: Ids;

// An empty scene, then loose modules under the place of the rack: VCA (219 px), VCF (353), VCO (539), Offset.
async function scene(names: string[]): Promise<Ids> {
    return page.evaluate(async (names) => {
        const s = (globalThis as any).faustPlayground.scene;
        await s.history.flush();
        await s.emptyScene();
        s.setView(1, 0, 0);
        s.moveModule(s.getModuleById("output"), 1650, 950);
        const ids: Record<string, string> = {};
        for (const [i, name] of names.entries()) {
            const code = await (await fetch(`faust-modules/modular/${name}.dsp`)).text();
            ids[name] = (await s.addModuleFromCode(name, code, { x: 60 + i * 260, y: 700 })).moduleId;
        }
        await document.fonts.ready;
        await new Promise((r) => setTimeout(r, 150));
        await s.history.flush();
        s.history.reset();
        return ids;
    }, names);
}

beforeEach(async () => {
    ids = await scene(["VCA", "VCF", "ADSR"]);
}, 60_000);

const racks = () => page.evaluate(() => (globalThis as any).faustPlayground.scene.racks.list() as Array<{ id: string; x: number; y: number; modules: string[] }>);
const settled = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const box = async (id: string) => page.evaluate((id) => {
    const c = (globalThis as any).faustPlayground.scene.getModuleById(id).moduleView.fModuleContainer;
    const r = c.getBoundingClientRect(), t = c.querySelector(".module-title").getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height, title: { x: t.left + t.width / 2, y: t.top + t.height / 2 } };
}, id);
const jack = (id: string, dir: "in" | "out", port = 0) => page.evaluate(([id, dir, port]) => {
    const r = (globalThis as any).faustPlayground.scene.getModuleById(id).moduleView.getPort(dir, port).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, [id, dir, port] as const);
const make = (modules: string[], x = 100, y = 100) => page.evaluate(([modules, x, y]) => (globalThis as any).faustPlayground.scene.racks.create(x, y, modules).id as string, [modules, x, y] as const);
const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, release = true) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    if (release) await page.mouse.up();
    await settled();
};
const undo = () => page.evaluate(async () => { const s = (globalThis as any).faustPlayground.scene; await s.history.flush(); await s.undo(); });
const redo = () => page.evaluate(() => (globalThis as any).faustPlayground.scene.redo());
const snapshot = () => page.evaluate(async () => { const s = (globalThis as any).faustPlayground.scene; await s.history.flush(); return s.captureSnapshot() as Promise<string>; });

describe("the height of a rack", () => {
    it("is 480, the modules extended to it, side by side, their jacks on a line, none reduced", async () => {
        const natural = [await box(ids.VCA), await box(ids.VCF), await box(ids.ADSR)];
        expect(natural.every((b) => b.height < H)).toBe(true);
        await make([ids.VCA, ids.VCF, ids.ADSR]);
        const placed = [await box(ids.VCA), await box(ids.VCF), await box(ids.ADSR)];
        let x = 100 + POST;
        placed.forEach((b, i) => {
            expect([b.x, b.y, b.width, b.height]).toEqual([x, 100 + BAR, natural[i].width, H]);
            x += b.width;
        });
        const rows = [await jack(ids.VCA, "in"), await jack(ids.VCA, "out"), await jack(ids.VCF, "in"), await jack(ids.VCF, "out"), await jack(ids.ADSR, "out")];
        expect(new Set(rows.map((j) => j.y)).size).toBe(1);
        const frame = (await page.locator(".rack").boundingBox())!;
        expect(frame).toEqual({ x: 100, y: 100, width: x - 100 + FREE + POST, height: BAR + H + RAIL });
    }, 60_000);

    it("follows the tallest module, and the view of a Scope; a module out of it is as before", async () => {
        const natural = await box(ids.VCA);
        const rack = await make([ids.VCA, ids.VCF]);
        const [scope, tall] = await page.evaluate(async () => {
            const s = (globalThis as any).faustPlayground.scene, out: string[] = [];
            for (const name of ["display/Scope", "modular/Sequencer"]) {
                const code = await (await fetch(`faust-modules/${name}.dsp`)).text();
                out.push((await s.addModuleFromCode(name.split("/")[1], code, { x: 900, y: 100 })).moduleId);
            }
            await new Promise((r) => setTimeout(r, 200));
            return out;
        });
        const sequencer = (await box(tall)).height, wave = (await box(scope)).height;
        expect(sequencer).toBeGreaterThan(800);
        const insert = (id: string) => page.evaluate(([rack, id]) => (globalThis as any).faustPlayground.scene.racks.insert(rack, 9, [id]), [rack, id]);
        await insert(tall);
        expect([(await box(ids.VCA)).height, (await box(tall)).height]).toEqual([sequencer, sequencer]);
        await page.evaluate((id) => (globalThis as any).faustPlayground.scene.getModuleById(id).deleteModule(), tall);
        await settled();
        expect((await box(ids.VCA)).height).toBe(H);
        // the Scope: taller than 480 with the settings of the waveform, not with those of the spectrum
        await insert(scope);
        expect(wave).toBeGreaterThan(H);
        expect((await box(ids.VCA)).height).toBe(wave);
        await page.evaluate((id) => {
            const m = (globalThis as any).faustPlayground.scene.getModuleById(id);
            const select = m.moduleView.fModuleContainer.querySelector("select") as HTMLSelectElement;
            select.selectedIndex = 1;
            select.dispatchEvent(new Event("change", { bubbles: true }));
            select.dispatchEvent(new Event("input", { bubbles: true }));
        }, scope);
        await page.waitForTimeout(300);
        expect((await box(ids.VCA)).height).toBe(H);
        expect((await box(scope)).height).toBe(H);
        await page.evaluate((id) => (globalThis as any).faustPlayground.scene.racks.remove([id]), ids.VCA);
        const free = await box(ids.VCA);
        expect([free.width, free.height]).toEqual([natural.width, natural.height]);
    }, 60_000);
});

describe("the gestures", () => {
    it("puts a module between two others, changes the order, takes it out, one step of the history each", async () => {
        await make([ids.VCA, ids.VCF]);
        const start = await snapshot();
        const between = (await box(ids.VCF)).x;
        await drag((await box(ids.ADSR)).title, { x: between + 5, y: 300 }, false);
        expect(await page.locator(".rack-mark").isVisible()).toBe(true);
        expect((await racks())[0].modules).toEqual([ids.VCA, ids.VCF]);         // not before it is dropped
        await page.mouse.up();
        expect(await page.locator(".rack-mark").isVisible()).toBe(false);
        expect((await racks())[0].modules).toEqual([ids.VCA, ids.ADSR, ids.VCF]);
        const first = await box(ids.VCA), second = await box(ids.ADSR), third = await box(ids.VCF);
        expect([second.x, third.x]).toEqual([first.x + first.width, second.x + second.width]);
        const inside = await snapshot();
        // the first one to the free place, at the end
        await drag((await box(ids.VCA)).title, { x: third.x + third.width + 30, y: 300 });
        expect((await racks())[0].modules).toEqual([ids.ADSR, ids.VCF, ids.VCA]);
        const reordered = await snapshot();
        // out, from under its natural height: the pointer still on it
        const low = await box(ids.VCF);
        await drag({ x: low.x + low.width / 2, y: low.y + low.height - 60 }, { x: 900, y: 850 });
        expect((await racks())[0].modules).toEqual([ids.ADSR, ids.VCA]);
        const out = await box(ids.VCF);
        expect(out.height).toBeLessThan(H);
        expect(out.x).toBeLessThan(900);
        expect(out.x + out.width).toBeGreaterThan(900);
        expect(out.y).toBeLessThan(850);
        expect(out.y + out.height).toBeGreaterThan(850);
        const outside = await snapshot();
        expect(new Set([start, inside, reordered, outside]).size).toBe(4);
        for (const state of [reordered, inside, start]) {
            await undo();
            expect(await snapshot() == state).toBe(true);
        }
        for (const state of [inside, reordered, outside]) {
            await redo();
            expect(await snapshot() == state).toBe(true);
        }
        expect((await box(ids.VCF)).height).toBeCloseTo(out.height, 0);
    }, 90_000);

    it("a drag in a rack that comes back to its place changes nothing", async () => {
        await make([ids.VCA, ids.VCF]);
        const before = await snapshot(), b = await box(ids.VCA);
        await drag(b.title, { x: b.title.x + 20, y: b.title.y + 10 });
        expect(await snapshot() == before).toBe(true);
        expect(await box(ids.VCA)).toEqual(b);
    }, 60_000);

    it("moves a rack by its frame, its modules with it; takes it apart with Delete, the modules where they are", async () => {
        await make([ids.VCA, ids.VCF]);
        const a = await box(ids.VCA), b = await box(ids.VCF);
        await page.keyboard.down("Alt");        // no alignment
        await drag({ x: 300, y: 108 }, { x: 437, y: 145 });
        await page.keyboard.up("Alt");
        expect((await racks())[0]).toMatchObject({ x: 237, y: 137 });
        expect([(await box(ids.VCA)).x - a.x, (await box(ids.VCF)).y - b.y]).toEqual([137, 37]);
        expect(await page.locator(".selection-band").count()).toBe(0);
        expect(await page.locator(".rack.selected").count()).toBe(1);
        await page.keyboard.press("Delete");
        await settled();
        expect(await racks()).toEqual([]);
        expect(await page.locator(".rack").count()).toBe(0);
        const left = await box(ids.VCA), right = await box(ids.VCF);
        expect([left.x, right.x]).toEqual([a.x + 137, b.x + 137]);
        expect(left.x + left.width).toBeLessThanOrEqual(right.x);
        expect(left.height).toBeLessThan(H);
        await undo();
        expect((await racks())[0]).toMatchObject({ x: 237, y: 137, modules: [ids.VCA, ids.VCF] });
    }, 60_000);

    it("keeps the modules of a rack on one plane: a loose module is over all of them, while it is moved and after", async () => {
        // made before the others: under them, without the planes
        const rack = await make([ids.VCF, ids.ADSR]);
        const frame = (await page.locator(".rack").boundingBox())!;
        const front = (x: number, y: number) => page.evaluate(([x, y]) => {
            const s = (globalThis as any).faustPlayground.scene;
            return s.patchView.moduleOf(document.elementFromPoint(x, y));
        }, [x, y]);
        // held by its title, under the rack: the module covers the joint of the two modules of the rack, from below
        await page.evaluate(([id, y]) => { const s = (globalThis as any).faustPlayground.scene; s.moveModule(s.getModuleById(id), 250, y); }, [ids.VCA, frame.y + frame.height + 20] as const);
        const now = await box(ids.VCA), joint = (await box(ids.ADSR)).x;
        expect([now.x < joint - 20, now.x + now.width > joint + 20]).toEqual([true, true]);
        await page.mouse.move(now.title.x, now.title.y);
        await page.mouse.down();
        await page.mouse.move(now.title.x, frame.y + 330, { steps: 8 });
        await settled();
        const held = await box(ids.VCA);
        for (const x of [joint - 15, joint + 15]) for (const dy of [30, 100]) expect(await front(x, held.y + dy)).toBe(ids.VCA);
        // selected modules of the rack too
        await page.evaluate((id) => (globalThis as any).faustPlayground.scene.getModuleById(id).moduleView.fModuleContainer.classList.add("selected"), ids.ADSR);
        expect(await front(joint + 15, held.y + 60)).toBe(ids.VCA);
        // out of the rack, overlapping it from below
        await page.keyboard.down("Alt");
        await page.mouse.move(now.title.x, frame.y + frame.height + 4, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.up("Alt");
        await settled();
        expect((await racks()).find((r) => r.id == rack)!.modules).toEqual([ids.VCF, ids.ADSR]);
        const dropped = await box(ids.VCA);
        expect(dropped.y).toBeLessThan(frame.y + frame.height);
        await page.evaluate(([id, y]) => { const s = (globalThis as any).faustPlayground.scene; s.moveModule(s.getModuleById(id), 250, y); }, [ids.VCA, frame.y + 300] as const);
        for (const x of [joint - 15, joint + 15]) expect(await front(x, frame.y + 360)).toBe(ids.VCA);
        expect(await page.locator(".moduleFaust.lifted").count()).toBe(0);
    }, 60_000);

    it("the menus: a new rack, modules put in a rack, a rack deleted with its modules", async () => {
        await page.mouse.click(400, 300, { button: "right" });
        await page.getByText("New rack", { exact: true }).click();
        await settled();
        expect(await racks()).toMatchObject([{ x: 400, y: 300, modules: [] }]);
        await page.evaluate(([a, b]) => (globalThis as any).faustPlayground.scene.patchView.select([b, a]), [ids.VCA, ids.VCF]);
        const first = await box(ids.VCA);
        await page.mouse.click(first.title.x, first.title.y, { button: "right" });
        await page.getByText("Put in a rack", { exact: true }).click();
        await settled();
        expect((await racks())[1].modules).toEqual([ids.VCA, ids.VCF]);
        expect(await box(ids.VCA)).toMatchObject({ x: first.x, y: first.y });
        await page.mouse.click(first.x + 100, first.y - 8, { button: "right" });
        await page.getByText("Delete the rack and its modules").click();
        await settled();
        expect((await racks()).length).toBe(1);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").length)).toBe(1);
    }, 60_000);

    it("a module added over a rack goes in it", async () => {
        await make([ids.VCA]);
        const free = await box(ids.VCA);
        await page.evaluate(([x, y]) => {
            const { app } = (globalThis as any).faustPlayground;
            app.uploadUrl(app, null, x, y, location.origin + "/faust-modules/modular/LFO.dsp");
        }, [free.x + free.width + 20, 300]);
        await page.waitForFunction(() => (globalThis as any).faustPlayground.scene.racks.list()[0].modules.length == 2, null, { timeout: 20_000 });
        expect(errors).toEqual([]);
    }, 60_000);
});

describe("the cables of a rack", () => {
    it("hang under the jacks of the modules between, and can be clicked on the rail", async () => {
        await page.evaluate(([a, b, c]) => {
            const s = (globalThis as any).faustPlayground.scene;
            s.racks.create(100, 100, [a, b, c]);
            s.patch.connect({ module: a, port: 0 }, { module: c, port: 0 });
        }, [ids.VCF, ids.ADSR, ids.VCA]);
        await settled();
        const measured = await page.evaluate(() => {
            const path = document.querySelector<SVGPathElement>("#svgCanvas .cable")!, m = path.getScreenCTM()!, points: Array<{ x: number; y: number }> = [];
            for (let i = 0; i <= 400; i++) {
                const p = path.getPointAtLength((path.getTotalLength() * i) / 400).matrixTransform(m);
                points.push({ x: p.x, y: p.y });
            }
            return points;
        });
        const [from, to] = [await jack(ids.VCF, "out"), await jack(ids.VCA, "in")];
        expect(Math.hypot(measured[0].x - from.x, measured[0].y - from.y)).toBeLessThan(1);
        expect(Math.hypot(measured[400].x - to.x, measured[400].y - to.y)).toBeLessThan(1);
        // under the jacks of the module between, on most of its width
        const between = await box(ids.ADSR), row = (await jack(ids.ADSR, "out")).y;
        for (const p of measured.filter((p) => p.x > between.x + 40 && p.x < between.x + between.width - 40)) expect(p.y).toBeGreaterThan(row + 15);
        // where it is lowest: over the rail, it takes the click
        const low = measured.reduce((a, b) => (b.y > a.y ? b : a));
        expect(low.y).toBeGreaterThan(100 + BAR + H);
        await page.mouse.click(low.x, low.y);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.patch.getConnections().length)).toBe(0);
    }, 60_000);
});

describe("the commands", () => {
    it("duplicates a module on its right, a rack under it with its cables; copies a rack", async () => {
        const rack = await make([ids.VCF, ids.VCA]);
        await page.evaluate(([a, b]) => (globalThis as any).faustPlayground.scene.patch.connect({ module: a, port: 0 }, { module: b, port: 0 }), [ids.VCF, ids.VCA]);
        const [copy] = await page.evaluate((id) => (globalThis as any).faustPlayground.scene.duplicateModules([id]), ids.VCF) as string[];
        expect((await racks())[0].modules).toEqual([ids.VCF, copy, ids.VCA]);
        await page.evaluate((id) => (globalThis as any).faustPlayground.scene.patchView.selectRack(id), rack);
        await page.keyboard.press("ControlOrMeta+d");
        await page.waitForFunction(() => (globalThis as any).faustPlayground.scene.racks.list().length == 2, null, { timeout: 20_000 });
        const [first, second] = await racks();
        expect(second).toMatchObject({ x: first.x, y: first.y + BAR + H + RAIL + 24 });
        expect(second.modules.length).toBe(3);
        expect(second.modules.some((m) => first.modules.includes(m))).toBe(false);
        expect(await page.evaluate(([a, b]) => (globalThis as any).faustPlayground.scene.patch.getConnections().some((c: any) => c.from.module == a && c.to.module == b), [second.modules[0], second.modules[2]])).toBe(true);
        await page.evaluate(async (id) => {
            const s = (globalThis as any).faustPlayground.scene;
            await s.pasteModules(s.copyModules(s.racks.get(id).modules, [id]), { x: 1000, y: 50 });
        }, rack);
        expect((await racks())[2]).toMatchObject({ x: 1000, y: 50 });
        expect(errors).toEqual([]);
    }, 90_000);

    it("changes nothing to the sound: no module is compiled nor connected again", async () => {
        await page.evaluate((id) => {
            const g = globalThis as any, s = g.faustPlayground.scene;
            g.node = s.getModuleById(id).moduleFaust.getDSP();
            g.calls = 0;
            const connect = AudioNode.prototype.connect;
            AudioNode.prototype.connect = function (this: AudioNode, ...a: any[]) { g.calls++; return (connect as any).apply(this, a); } as any;
            g.unhook = () => { AudioNode.prototype.connect = connect; };
        }, ids.VCA);
        const rack = await make([ids.VCA, ids.VCF]);
        await page.evaluate((r) => { const s = (globalThis as any).faustPlayground.scene; s.racks.move(r, 200, 200); s.racks.dissolve(r); }, rack);
        await page.waitForTimeout(300);
        expect(await page.evaluate((id) => { const g = globalThis as any; g.unhook(); return [g.calls, g.node === g.faustPlayground.scene.getModuleById(id).moduleFaust.getDSP()]; }, ids.VCA)).toEqual([0, true]);
    }, 60_000);

    it("is saved with the scene: the document opened again, a file exported and opened", async () => {
        await make([ids.VCF, ids.VCA], 150, 60);
        await make([], 900, 60);
        const places = [await box(ids.VCF), await box(ids.VCA)];
        const saved = await page.evaluate(async () => {
            const { scene, documents } = (globalThis as any).faustPlayground;
            await scene.history.flush();
            await documents.flush();
            return scene.saveScene(false) as string;
        });
        expect(JSON.parse(saved)).toMatchObject({ version: 6, racks: [{ x: 150, y: 60, modules: [ids.VCF, ids.VCA] }, { modules: [] }] });
        await page.reload();
        await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current && (globalThis as any).faustPlayground.scene.getModules().filter((m: any) => m.moduleId != "output").length == 3, null, { timeout: 60_000 });
        await page.waitForTimeout(300);
        expect((await racks())).toMatchObject([{ x: 150, y: 60, modules: [ids.VCF, ids.VCA] }, { x: 900, y: 60, modules: [] }]);
        expect([await box(ids.VCF), await box(ids.VCA)]).toEqual(places);
        expect(await page.evaluate(() => (globalThis as any).faustPlayground.scene.history.canUndo())).toBe(false);
        // a file whose rack names a module it does not have
        const file = JSON.parse(saved);
        file.racks[0].modules.push("ghost");
        await page.evaluate((j) => (globalThis as any).faustPlayground.scene.recallScene(j), JSON.stringify(file));
        await page.waitForTimeout(500);
        const opened = await racks();
        expect(opened.map((r) => r.modules.length)).toEqual([2, 0]);
        expect(errors).toEqual([]);
    }, 90_000);
});
