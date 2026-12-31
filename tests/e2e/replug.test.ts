// A cable unplugged at one end and plugged elsewhere (src/view/PatchView.ts): from an input by a drag, from an output or
// a modulation with Cmd/Ctrl, from the menu of a port; the last one plugged comes.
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
    page = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: "en-US" });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

// A and B: one output; C: two inputs, two outputs; D: one input; T: two sliders. A → C1, B → C1, A → D.
let ids: Record<string, string>;
beforeEach(async () => {
    ids = await page.evaluate(async () => {
        const g = globalThis as any, s = g.faustPlayground.scene, ids: Record<string, string> = {};
        await s.history.flush();
        s.clearScene();
        const add = async (n: string, c: string, x: number, y: number) => { ids[n] = (await s.addModuleFromCode(n, c, { x, y })).moduleId; };
        await add("A", "process = 0.1;", 60, 100);
        await add("B", "process = 0.2;", 60, 350);
        await add("C", 'declare inlets "left; right";\nprocess = _, _;', 450, 100);
        await add("D", "process = _;", 450, 400);
        await add("T", 'process = hslider("one", 0, 0, 1, 0.1) + hslider("two", 0, 0, 1, 0.1);', 850, 100);
        const plug = (a: string, i: number, b: string, j: number) => s.patch.connect({ module: ids[a], port: i }, { module: ids[b], port: j });
        plug("A", 0, "C", 0); plug("B", 0, "C", 0); plug("A", 0, "D", 0);
        await s.history.flush();
        s.history.reset();
        return ids;
    });
    await page.mouse.move(1300, 850);
}, 60_000);

const cables = () => page.evaluate((ids) => {
    const s = (globalThis as any).faustPlayground.scene, name = (id: string) => Object.keys(ids).find((n) => ids[n] == id) ?? id;
    return s.patch.getConnections().map((c: any) => {
        const m = s.patch.modulationAt(c.to.module, c.to.port);
        return `${name(c.from.module)}${c.from.port + 1}>${name(c.to.module)}${m ? "." + m.widget.split("/").pop() : c.to.port + 1}`;
    }).sort() as string[];
}, ids);
const at = (m: string, dir: "in" | "out", port = 0) => page.evaluate(([m, dir, port]) => {
    const s = (globalThis as any).faustPlayground.scene, c = s.getModuleById(m).moduleView;
    const r = (c.getPort(dir, port) ?? c.fModuleContainer.querySelector(`.modulation-port[data-port="${port}"]`)).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, [ids[m], dir, port] as const);
const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, mod = false) => {
    if (mod) await page.keyboard.down("ControlOrMeta");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    if (mod) await page.keyboard.up("ControlOrMeta");
};
const EMPTY = { x: 1200, y: 700 };
const START = ["A1>C1", "A1>D1", "B1>C1"];
const undo = () => page.evaluate(async () => { const s = (globalThis as any).faustPlayground.scene; await s.history.flush(); await s.undo(); });

describe("a cable plugged elsewhere", () => {
    it("leaves an input by a drag, the last one plugged first: to another input, in one step of the history", async () => {
        await drag(await at("C", "in", 0), await at("C", "in", 1));
        expect(await cables()).toEqual(["A1>C1", "A1>D1", "B1>C2"]);
        await undo();
        expect(await cables()).toEqual(START);
    }, 60_000);

    it("is unplugged on the empty stage; stays on its port, and on a module without one port there", async () => {
        await drag(await at("C", "in", 0), EMPTY);
        expect(await cables()).toEqual(["A1>C1", "A1>D1"]);
        await undo();
        await drag(await at("C", "in", 0), await at("C", "in", 0));
        const back = await at("C", "in", 0);
        await page.mouse.move(back.x, back.y);
        await page.mouse.down();
        await page.mouse.move(back.x + 100, back.y + 90, { steps: 3 });
        expect(await page.locator(".front-cable.held").count()).toBe(1);
        await page.mouse.move(back.x, back.y, { steps: 3 });
        await page.mouse.up();
        expect(await cables()).toEqual(START);
        expect(await page.locator(".held, .cable.dragging").count()).toBe(0);
        // on the title of C, that has two inputs: back; on that of D, that has one: plugged in it
        const title = (m: string) => page.evaluate((m) => { const r = (globalThis as any).faustPlayground.scene.getModuleById(m).moduleView.fTitle.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, ids[m]);
        await drag(await at("D", "in"), await title("C"));
        expect(await cables()).toEqual(START);
        await drag(await at("C", "in", 0), await title("D"));
        expect(await cables()).toEqual(["A1>C1", "A1>D1", "B1>D1"]);
    }, 60_000);

    it("from an output, a drag adds a cable, Cmd or Ctrl takes the last one; on an input, it adds one", async () => {
        await drag(await at("A", "out"), await at("C", "in", 1));
        expect(await cables()).toEqual(["A1>C1", "A1>C2", "A1>D1", "B1>C1"]);
        await undo();
        await drag(await at("A", "out"), await at("C", "out", 1), true);        // A → D, by its source
        expect(await cables()).toEqual(["A1>C1", "B1>C1", "C2>D1"]);
        await undo();
        await drag(await at("D", "in"), await at("B", "out"), true);
        expect(await cables()).toEqual([...START, "B1>D1"]);
    }, 60_000);

    it("shows which cable would come, thicker, before it is taken", async () => {
        const thick = () => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(".front-cable.reach"), (c) => {
            const k = (globalThis as any).faustPlayground.scene.patch.getConnection(c.dataset.cable);
            return k.from.module + ">" + k.to.module;
        }));
        const c = await at("C", "in", 0), a = await at("A", "out");
        await page.mouse.move(c.x, c.y);
        expect(await thick()).toEqual([`${ids.B}>${ids.C}`]);
        await page.mouse.move(a.x, a.y);
        expect(await thick()).toEqual([]);
        await page.keyboard.down("ControlOrMeta");
        expect(await thick()).toEqual([`${ids.A}>${ids.D}`]);
        await page.keyboard.up("ControlOrMeta");
        expect(await thick()).toEqual([]);
    }, 60_000);

    it("tells the two drags in the tooltip of a port that has cables, once", async () => {
        const title = async (m: string, dir: "in" | "out", port = 0) => {
            const p = await at(m, dir, port);
            for (let k = 0; k < 3; k++) await page.mouse.move(p.x + k, p.y);
            return (await page.evaluate(([m, dir, port]) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleView.getPort(dir, port).title as string, [ids[m], dir, port] as const)).replace(/Cmd|Ctrl/, "Key").split("\n");
        };
        const add = "drag: add a cable", take = "drag: unplug the last cable plugged";
        expect(await title("A", "out")).toEqual(["output 1", add, "Key + " + take]);
        expect(await title("C", "in")).toEqual(["input 1 : left", take, "Key + " + add]);
        expect(await title("C", "out")).toEqual(["output 1"]);
        await page.evaluate(() => { const s = (globalThis as any).faustPlayground.scene; s.patch.getConnections().forEach((c: any) => s.patch.disconnect(c.id)); });
        expect(await title("A", "out")).toEqual(["output 1"]);
    }, 60_000);

    it("the menu of a port lists its cables: one taken in the hand, plugged by a click, put back by Escape", async () => {
        const c = await at("C", "in", 0), free = await at("C", "in", 1);
        await page.mouse.click(c.x, c.y, { button: "right" });
        expect(await page.locator(".context-menu-item").allTextContents()).toEqual(["Move ← B · 1", "Move ← A · 1", "Unplug this input"]);
        await page.getByText("Move ← A · 1").click();
        await page.mouse.move(600, 600, { steps: 3 });
        expect(await page.locator(".cable.dragging").count()).toBe(1);
        await page.keyboard.press("Escape");
        expect(await page.locator(".cable.dragging, .held").count()).toBe(0);
        expect(await cables()).toEqual(START);
        await page.mouse.click(c.x, c.y, { button: "right" });
        await page.getByText("Move ← A · 1").click();
        await page.mouse.move(free.x, free.y, { steps: 4 });
        await page.mouse.click(free.x, free.y);
        expect(await cables()).toEqual(["A1>C2", "A1>D1", "B1>C1"]);
        // of an output: its end there is the one taken
        const a = await at("A", "out"), b = await at("B", "out");
        await page.mouse.click(a.x, a.y, { button: "right" });
        await page.getByText("Move → C · right").click();
        await page.mouse.move(b.x, b.y, { steps: 4 });
        await page.mouse.click(b.x, b.y);
        expect(await cables()).toEqual(["A1>D1", "B1>C1", "B1>C2"]);
    }, 60_000);

    it("goes from an input to a slider, from a slider to another, its source changed: the modulations follow", async () => {
        const slider = (label: string) => page.evaluate(([m, label]) => {
            const s = (globalThis as any).faustPlayground.scene, address = s.widgetsOf(s.getModuleById(m)).find((w: any) => w.label == label).address;
            const r = s.getModuleById(m).moduleView.fModuleContainer.querySelector(`[data-widget="${CSS.escape(address)}"] input`).getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }, [ids.T, label] as const);
        const settled = () => page.evaluate(async () => { const s = (globalThis as any).faustPlayground.scene; await s.history.flush(); await s.captureSnapshot(); });
        await drag(await at("D", "in"), await slider("one"));
        await settled();
        expect(await cables()).toEqual(["A1>C1", "A1>T.one", "B1>C1"]);
        // the drag on its port sets the depth; with Cmd or Ctrl, it takes the cable
        const port = await at("T", "in", 0);
        await drag(port, { x: port.x, y: port.y - 30 });
        expect(await cables()).toEqual(["A1>C1", "A1>T.one", "B1>C1"]);
        await drag(port, await slider("two"), true);
        await settled();
        expect(await cables()).toEqual(["A1>C1", "A1>T.two", "B1>C1"]);
        expect(await page.evaluate((m) => (globalThis as any).faustPlayground.scene.getModuleById(m).moduleFaust.getDSP().getNumInputs(), ids.T)).toBe(1);
        // on its own slider: nothing changes; its source elsewhere: the modulation stays
        await drag(await at("T", "in", 0), await slider("two"), true);
        expect(await cables()).toEqual(["A1>C1", "A1>T.two", "B1>C1"]);
        await drag(await at("A", "out"), await at("B", "out"), true);
        await settled();
        expect(await cables()).toEqual(["A1>C1", "B1>C1", "B1>T.two"]);
        expect(await page.locator(".modulation-port").count()).toBe(1);
        expect(errors).toEqual([]);
    }, 90_000);
});
