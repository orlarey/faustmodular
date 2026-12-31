// The colours of the modules in the application (src/model/ModuleColors.ts): what takes them, what does not, and the choice of
// the user, in the menu of a module: undone, copied, saved.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { chromium, Browser, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";
import path from "path";
import { capVariables, KnobsColor } from "../../src/model/ModuleColors";

let server: ViteDevServer;
let browser: Browser;
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
    server = await createServer({ root: path.resolve(__dirname, "../.."), server: { port: 0 }, logLevel: "error" });
    await server.listen();
    browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
    page = await browser.newPage({ viewport: { width: 1500, height: 900 }, locale: "en-US" });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(server.resolvedUrls!.local[0] + "?starter=0");
    await page.waitForFunction(() => (globalThis as any).faustPlayground?.documents?.current, null, { timeout: 60_000 });
}, 90_000);

afterAll(async () => {
    await browser?.close();
    await server?.close();
});

const CODE = `process = hgroup("[0]One", hslider("[0]Knob[style:knob]", 0.5, 0, 1, 0.01) * hslider("[1]Slide", 0.5, 0, 1, 0.01)
    * vgroup("[2]Two[color:green]", vslider("[0]Up", 0.5, 0, 1, 0.01) * hslider("[1]Black[style:knob][color:black]", 0.5, 0, 1, 0.01)
    * vgroup("[2]Three", hslider("[0]Deep[style:knob]", 0.5, 0, 1, 0.01) * checkbox("[1]Key") * button("[2]Push") * nentry("[3]Menu[style:menu{'a':0;'b':1}]", 0, 0, 1, 1))));`;

const HELPERS = () => {
    const g = globalThis as any, s = g.faustPlayground.scene;
    g.c = {
        s,
        add: async (code: string, x = 60) => (g.c.m = await s.addModuleFromCode("M", code, { x, y: 80 })).moduleId,
        // what is seen of a module: its panel, its prints, the drawing of its caps and their mark, and what has no parameter
        look: (m: any) => {
            const box = m.moduleView.getModuleContainer(), of = (e: Element, p: string, pseudo?: string) => getComputedStyle(e, pseudo).getPropertyValue(p);
            const widget = (n: string) => [...box.querySelectorAll(".widget[data-widget]")].find((w: any) => w.dataset.widget.endsWith("/" + n)) as HTMLElement;
            const stop = (image: string) => /stop-color="(#\w+)"/.exec(decodeURIComponent(image))?.[1] ?? "file";
            const cap = (n: string) => stop(of(widget(n).querySelector("svg.knob, .fader-cap")!, "background-image"));
            return {
                panel: of(box, "background-color"), plate: of(box.querySelector(".ui-plate-3"), "background-color"), ink: of(widget("Knob").querySelector(".label")!, "color"),
                value: of(widget("Knob").querySelector(".value")!, "color"),
                caps: Object.fromEntries(["Knob", "Slide", "Up", "Black", "Deep"].map((n) => [n, cap(n)])),
                pointers: ["Knob", "Deep"].map((n) => of(widget(n).querySelector(".knob-pointer")!, "stroke")),
                fixed: [of(widget("Slide").querySelector(".fader-rail")!, "background-color", "::after"), of(widget("Menu").querySelector("select")!, "background-color"),
                    of(widget("Menu").querySelector("select")!, "color"), ...["Key .led", "Push input"].map((q) => { const [n, e] = q.split(" "); return of(widget(n).querySelector(e)!, "background-image").length; }),
                    of(box.querySelector(".port-output"), "background-image").length],
                size: [box.offsetWidth, box.offsetHeight],
            };
        },
    };
};

beforeEach(async () => {
    await page.evaluate(HELPERS);
    await page.evaluate(() => { const { s } = (globalThis as any).c; s.getModules().slice().forEach((m: any) => { if (m.moduleId != "output") m.deleteModule(); }); });
});

const look = (code?: string) => page.evaluate(async (code) => { const { c } = globalThis as any; if (code) await c.add(code); return c.look(c.m); }, code);

describe("the colours of the modules", () => {
    it("a program without an indication, or with names that are not in the palette, has the look of the style sheet", async () => {
        const plain = await look(CODE.replace(/\[color:\w+\]/g, ""));
        expect([plain.panel, plain.plate, plain.ink]).toEqual(["rgb(233, 233, 231)", "rgb(200, 200, 198)", "rgb(34, 35, 40)"]);
        expect(new Set(Object.values(plain.caps))).toEqual(new Set(["file"]));
        const variables = () => page.evaluate(() => { const box = (globalThis as any).c.m.moduleView.getModuleContainer(); return [box, ...box.querySelectorAll(".widget")].map((e: any) => e.getAttribute("style") ?? "").join(";"); });
        expect(await variables()).not.toMatch(/--mod-|--knob|--cap|--pointer/);
        expect(await look(`declare panel "mauve"; declare knobs "grey"; ${CODE.replace(/\[color:\w+\]/g, "[color:none]")}`)).toEqual(plain);
        expect(await variables()).not.toMatch(/--mod-|--knob|--cap|--pointer/);
    }, 60_000);

    it("the panel, its prints and the caps have theirs; the slots, the displays, the lights and the jacks do not change", async () => {
        const plain = await look(CODE.replace(/\[color:\w+\]/g, ""));
        const blue = await look(`declare panel "blue"; declare knobs "yellow"; ${CODE}`);
        expect([blue.panel, blue.ink, blue.value]).toEqual(["rgb(220, 234, 255)", "rgb(15, 35, 64)", "rgb(40, 78, 132)"]);
        expect(blue.plate).not.toBe(plain.plate);
        expect(blue.fixed).toEqual(plain.fixed);
        expect(blue.size).toEqual(plain.size);
        // a setting, its group, the group around it, the module
        const drawn = (color: KnobsColor, drawing: string) => /stop-color="(#\w+)"/.exec(decodeURIComponent(capVariables(color, "blue")[drawing]))![1];
        expect(blue.caps).toEqual({ Knob: drawn("yellow", "--knob"), Slide: drawn("yellow", "--cap-h"), Up: drawn("green", "--cap-v"), Black: drawn("black", "--knob"), Deep: drawn("green", "--knob") });
        expect(blue.pointers).toEqual(["rgb(23, 23, 26)", "rgb(255, 255, 255)"]);
    }, 60_000);

    it("are kept by a modulation and by the channels of a module", async () => {
        const seen = await page.evaluate(async (code) => {
            const { c } = globalThis as any, id = await c.add(`declare panel "green"; declare knobs "red"; ${code}`);
            const before = c.look(c.m), from = await c.s.addModuleFromCode("L", "process = 0.5;", { x: 900, y: 80 });
            await c.s.modulate({ module: from.moduleId, port: 0 }, id, c.s.widgetsOf(c.m).find((w: any) => w.label == "Knob").address, "modulate");
            const after = c.look(c.m);
            const fx = await c.s.addModuleFromCode("Fx", 'declare panel "pink"; process = *(hslider("g", 0.5, 0, 1, 0.1));', { x: 900, y: 300 });
            await c.s.stepChannels(fx.moduleId, 1);
            return { before, after, fx: getComputedStyle(fx.moduleView.getModuleContainer()).backgroundColor, channels: c.s.patch.getModule(fx.moduleId).channels };
        }, CODE);
        expect([seen.after.panel, seen.after.caps]).toEqual([seen.before.panel, { ...seen.before.caps }]);
        expect([seen.fx, seen.channels]).toEqual(["rgb(253, 225, 230)", 2]);
    }, 60_000);

    it("the user chooses them in the menu of the module; the choice is undone, copied, saved, and leaves those of the groups", async () => {
        const program = await look(`declare panel "blue"; ${CODE}`);
        await page.evaluate(() => (globalThis as any).c.s.history.flush());
        const id = await page.evaluate(() => (globalThis as any).c.m.moduleView.getModuleContainer().id);
        await page.locator(`#${id} h6`).click({ button: "right" });
        await page.locator(".context-menu-item", { hasText: "Colours" }).hover();
        const swatch = (row: string, name: string) => page.locator(`.context-menu-swatches [aria-label="${row}"] [aria-label="${name}"]`);
        const chosen = () => page.locator('.swatch[aria-checked="true"]').evaluateAll((all) => all.map((e) => (e as HTMLElement).title));
        expect(await page.locator(".swatch").count()).toBe(20);
        expect(await chosen()).toEqual(["Colour of the program", "Colour of the program"]);
        await swatch("Panel", "Grey").click();
        await swatch("Knobs and sliders", "Red").click();
        expect(await chosen()).toEqual(["Grey", "Red"]);
        await page.keyboard.press("Escape");
        const mine = await look();
        expect(mine.panel).toBe("rgb(233, 233, 231)");
        expect(mine.caps.Knob).not.toBe(program.caps.Knob);
        expect([mine.caps.Up, mine.caps.Black]).toEqual([program.caps.Up, program.caps.Black]);

        const rest = await page.evaluate(async () => {
            const { c } = globalThis as any, s = c.s, id = c.m.moduleId, out: any = {};
            await s.history.flush();
            await s.undo(); out.undone = c.look(s.getModuleById(id));
            await s.redo(); out.redone = c.look(s.getModuleById(id));
            const [copy] = await s.duplicateModules([id]); out.copy = c.look(s.getModuleById(copy));
            await s.editModuleCode(s.getModuleById(id), s.patch.getModule(id).code.replace(/^[^{]*\{|\}[^}]*$/g, "").replace('"blue"', '"pink"')); out.edited = c.look(s.getModuleById(id));
            const file = JSON.parse(s.saveScene(false)); out.saved = file.modules.find((m: any) => m.id == id).view;
            s.setModuleColors([id], { panel: undefined }); out.back = c.look(s.getModuleById(id));
            return out;
        });
        expect(rest.undone).toEqual(program);
        expect(rest.redone).toEqual(mine);
        expect(rest.copy).toEqual(mine);
        expect(rest.edited).toEqual(mine);
        expect(rest.saved).toEqual({ colors: { panel: "gray", knobs: "red" } });
        expect(rest.back.panel).toBe("rgb(253, 225, 230)");
        expect(errors).toEqual([]);
    }, 60_000);
});
