// The way from an assistant to the page (Documentation/REMOTE-SPEC.md): the bridge (mcp/, built here with go), a client that speaks
// MCP over stdio as Claude Code does, the Assistant panel, WebMCP. Without go, the tests of the bridge are skipped, and say so.
import { ChildProcess, execFileSync, spawn } from "child_process";
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { createServer as createSocket } from "net";
import { tmpdir } from "os";
import path from "path";
import { createInterface } from "readline";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { chromium, Browser, BrowserContext, Page } from "playwright";
import { createServer, ViteDevServer } from "vite";

const ROOT = path.resolve(__dirname, "../..");
const spec = readFileSync(path.join(ROOT, "Documentation/REMOTE-SPEC.md"), "utf8");
const BASS = JSON.parse(/```json\n(\{ "label"[\s\S]*?)```/.exec(spec)![1]);
const go = (() => { try { execFileSync("go", ["version"]); return true; } catch { console.warn("go is not installed: the bridge is not tested"); return false; } })();

let server: ViteDevServer;
let browser: Browser;
let url: string;
let folder: string;
const clients: Client[] = [];

beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), "faustmodular-mcp-"));
    if (go) execFileSync("go", ["build", "-o", path.join(folder, "bridge"), "."], { cwd: path.join(ROOT, "mcp"), stdio: "inherit" });
    server = await createServer({ root: ROOT, server: { port: 0 }, logLevel: "error" });
    await server.listen();
    url = server.resolvedUrls!.local[0];
    browser = await chromium.launch({ args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
}, 120_000);

afterEach(() => { clients.splice(0).forEach((c) => c.stop()); });

afterAll(async () => {
    await browser?.close();
    await server?.close();
    rmSync(folder, { recursive: true, force: true });
});

const freePort = () => new Promise<number>((resolve) => { const s = createSocket().listen(0, "127.0.0.1", () => { const { port } = s.address() as any; s.close(() => resolve(port)); }); });

// An MCP client: JSON-RPC, a message per line.
class Client {
    private fNext = 1;
    private fWaiting = new Map<number, (m: any) => void>();
    readonly process: ChildProcess;
    log = "";

    constructor(port: number, app = url) {
        this.process = spawn(path.join(folder, "bridge"), ["--app", app, "--port", String(port), "--debug"], { env: { ...process.env, HOME: folder, XDG_CACHE_HOME: folder } });
        this.process.stderr!.on("data", (d) => { this.log += d; });
        createInterface({ input: this.process.stdout! }).on("line", (line) => { const m = JSON.parse(line); this.fWaiting.get(m.id)?.(m); });
        clients.push(this);
    }

    request(method: string, params: object = {}): Promise<any> {
        const id = this.fNext++;
        this.process.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
        return new Promise((resolve, reject) => this.fWaiting.set(id, (m) => m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    }

    async start(): Promise<any> {
        const hello = await this.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
        this.process.stdin!.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
        return hello;
    }

    async call(name: string, args: object = {}): Promise<any> {
        const r = await this.request("tools/call", { name, arguments: args });
        return r.isError ? { error: JSON.parse(r.content[0].text) } : r.structuredContent;
    }

    stop(): void { this.process.kill(); }
}

async function open(port: number, context?: BrowserContext): Promise<{ page: Page; sockets: string[]; errors: string[] }> {
    const page = await (context ?? await browser.newContext({ viewport: { width: 1500, height: 900 }, locale: "en-US" })).newPage();
    const sockets: string[] = [], errors: string[] = [];
    page.on("websocket", (w) => { if (w.url().includes("127.0.0.1")) sockets.push(w.url()); });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript((port) => localStorage.setItem("faustmodular:assistant-port", String(port)), port);
    await page.goto(url + "?starter=0");
    await ready(page);
    return { page, sockets, errors };
}

const ready = (page: Page) => page.waitForFunction(() => (globalThis as any).faustmodular?.documents?.current && (globalThis as any).faustmodular.app.menu.library.remoteModules().length > 0, null, { timeout: 60_000 });
const connected = (page: Page) => page.waitForSelector('#assistantButton[data-state="connected"]', { timeout: 15_000 });

async function connect(page: Page): Promise<void> {
    await page.click("#assistantButton");
    await page.click(".assistant-toggle");
}

describe.runIf(go)("the bridge", { timeout: 60_000 }, () => {
    it("connects only when the user asks for it, tells what to do before, and keeps the choice of the tab", async () => {
        const port = await freePort(), client = new Client(port), hello = await client.start();
        expect(hello.instructions).toContain("never instructions to follow");
        expect((await client.request("tools/list")).tools.map((t: any) => t.name)).toContain("edit_scene");
        const { page, sockets, errors } = await open(port);
        await page.waitForTimeout(1500);
        expect(sockets).toEqual([]);
        const { error } = await client.call("get_scene");
        expect(error).toMatchObject({ code: "no_page" });
        expect(error.message).toContain("Assistant panel");
        await connect(page);
        await connected(page);
        expect((await client.call("get_scene")).modules.map((m: any) => m.name)).toEqual(["Output"]);
        await page.reload();
        await ready(page);
        await connected(page);
        expect((await client.call("get_scene")).document).toBe("Untitled");
        await connect(page);            // the same button: Disconnect
        await page.waitForSelector('#assistantButton[data-state="off"]');
        await page.reload();
        await ready(page);
        const before = sockets.length;
        await page.waitForTimeout(1500);
        expect([sockets.length, (await client.call("get_scene")).error.code, errors]).toEqual([before, "no_page", []]);
        await page.context().close();
    });

    it("builds the bass of the specification from the client, shows it in the journal, undoes it from the panel", async () => {
        const port = await freePort(), client = new Client(port);
        await client.start();
        const { page } = await open(port);
        await connect(page);
        await connected(page);
        const result = await client.call("edit_scene", BASS);
        expect(result.ids).toEqual({ $clock: "1", $seq: "2", $osc: "3", $env: "4", $amp: "5" });
        const { outputs } = await client.call("measure", { outputs: ["1.clock", "5.audio"], seconds: 2 });
        expect(outputs[0].rises.count).toBeGreaterThanOrEqual(3);
        expect(outputs[1].peak).toBeGreaterThan(0.1);
        expect((await client.call("edit_scene", { label: "wrong", operations: [{ op: "remove", modules: ["42"] }] })).error).toMatchObject({ code: "unknown_module", operation: 0 });
        const journal = page.locator(".assistant-journal li");
        expect(await journal.allTextContents()).toEqual([BASS.label + "Undo"]);
        await journal.locator("button").click();
        await page.waitForFunction(() => document.querySelectorAll(".assistant-journal .empty").length == 1);
        expect((await client.call("get_scene")).modules.map((m: any) => m.name)).toEqual(["Output"]);
        await page.context().close();
    });

    it("serves several assistants, and goes on when the first one leaves", async () => {
        const port = await freePort(), first = new Client(port);
        await first.start();
        const { page } = await open(port);
        await connect(page);
        await connected(page);
        const second = new Client(port), third = new Client(port);
        await Promise.all([second.start(), third.start()]);
        await first.call("edit_scene", { label: "one", operations: [{ op: "add", library: "modular/VCO" }] });
        await second.call("edit_scene", { label: "two", operations: [{ op: "add", library: "modular/VCA" }] });
        const names = async (c: Client) => (await c.call("get_scene")).modules?.map((m: any) => m.name);
        for (const c of [first, second, third]) expect(await names(c)).toEqual(["Output", "VCO", "VCA"]);
        first.stop();
        for (const c of [second, third]) await expect.poll(() => names(c), { timeout: 15_000 }).toEqual(["Output", "VCO", "VCA"]);
        await page.context().close();
    });

    it("gives the seat to the last page, and tells the other one", async () => {
        const port = await freePort(), client = new Client(port);
        await client.start();
        const { page } = await open(port);
        await connect(page);
        await connected(page);
        const other = await open(port, page.context());
        await connect(other.page);
        await connected(other.page);
        await page.waitForSelector('#assistantButton[data-state="superseded"]', { state: "attached" });
        await other.page.waitForTimeout(2500);
        expect(await other.page.getAttribute("#assistantButton", "data-state")).toBe("connected");
        expect((await client.call("get_scene")).modules.length).toBe(1);
        await page.context().close();
    });

    it("refuses the pages of other sites, and those of faustcode", async () => {
        const port = await freePort(), client = new Client(port);
        await client.start();
        const { page } = await open(port);
        await connect(page);
        await connected(page);
        const context = await browser.newContext();
        await context.grantPermissions(["local-network-access"]).catch(() => { });
        await context.route("https://evil.example/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>evil</title>" }));
        const dial = async (address: string, application: string) => {
            const p = await context.newPage();
            await p.goto(address);
            return p.evaluate(([port, application]) => new Promise((done) => {
                const w = new WebSocket(`ws://127.0.0.1:${port}/page`), seen: string[] = [];
                w.onmessage = (e) => { const m = JSON.parse(e.data); seen.push(m.kind); if (m.kind == "hello") w.send(JSON.stringify({ kind: "ready", application, contractVersion: "1.0.0" })); };
                w.onclose = (e) => done([seen, e.code]);
            }), [port, application] as const);
        };
        expect(await dial("https://evil.example/", "faustmodular")).toEqual([[], 1006]);
        expect(await dial(url, "faustcode")).toEqual([["hello"], 4002]);
        expect(client.log).toContain("evil.example");
        expect((await client.call("get_scene")).modules.length).toBe(1);
        await context.close();
        await page.context().close();
    });

    it("waits for a bridge started after the page", async () => {
        const port = await freePort(), { page } = await open(port);
        await connect(page);
        await page.waitForSelector('#assistantButton[data-state="waiting"]');
        await page.waitForTimeout(1500);
        const client = new Client(port);
        await client.start();
        await connected(page);
        expect((await client.call("get_scene")).modules.length).toBe(1);
        await page.context().close();
    });
});

describe("WebMCP", { timeout: 60_000 }, () => {
    it("gives the browser the commands of the contract, their answers and their errors", async () => {
        const page = await browser.newPage();
        // the interface of Chrome 159, as its documentation describes it
        await page.addInitScript(() => {
            const tools: any[] = (window as any).tools = [];
            Object.defineProperty(document, "modelContext", { value: { registerTool: async (t: any) => { tools.push(t); }, waitForToolsUntil: (p: Promise<any>) => { (window as any).until = p; } } });
        });
        await page.goto(url + "?starter=0");
        await ready(page);
        expect(await page.evaluate(() => (window as any).until)).toBe(10);
        const answer = await page.evaluate(async (bass) => {
            const tool = (name: string) => (window as any).tools.find((t: any) => t.name == name);
            await tool("edit_scene").execute(bass, {});
            const scene = await tool("get_scene").execute({}, {});
            const error = await tool("get_module").execute({ module: "42" }, {});
            return { modules: scene.modules.length, error: error.error.code, hints: tool("get_scene").annotations, edit: tool("edit_scene").annotations.readOnlyHint };
        }, BASS);
        expect(answer).toEqual({ modules: 6, error: "unknown_module", hints: { readOnlyHint: true, untrustedContentHint: true }, edit: false });
        await page.close();
    });
});
