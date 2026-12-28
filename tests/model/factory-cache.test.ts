// The modules already compiled (src/compiler/FactoryCache.ts).
import { describe, expect, it } from "vitest";
import { CachedProgram, FactoryCache, ProgramStore } from "../../src/compiler/FactoryCache";

const WASM = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);          // an empty module

class Memory implements ProgramStore {
    programs = new Map<string, CachedProgram>();
    broken = false;
    async get(key: string) { if (this.broken) throw new Error("broken"); return this.programs.get(key); }
    async put(p: CachedProgram) { if (this.broken) throw new Error("broken"); this.programs.set(p.key, { ...p }); }
    async touch(key: string, used: number) { const p = this.programs.get(key); if (p) p.used = used; }
    async sizes() { return Array.from(this.programs.values(), ({ key, used, size }) => ({ key, used, size })); }
    async remove(keys: string[]) { keys.forEach((k) => this.programs.delete(k)); }
}

function compiler() {
    const compiled: string[] = [];
    const compile = (code: string, json = "{}") => async () => {
        compiled.push(code);
        await new Promise((r) => setTimeout(r, 5));
        return { code: WASM, module: new WebAssembly.Module(WASM), json, shaKey: "sha " + code, poly: false, cfactory: 0, soundfiles: {} } as any;
    };
    return { compiled, compile };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

describe("the cache of the compiled modules", () => {
    it("compiles a program once: in the page, asked for twice at a time, and after a reload", async () => {
        const store = new Memory(), { compiled, compile } = compiler();
        const cache = new FactoryCache("v1", store);
        const [a, b] = await Promise.all([cache.factory("X", "a", "", compile("a", '{"n":1}')), cache.factory("X", "a", "", compile("a", '{"n":1}'))]);
        const c = await cache.factory("X", "a", "", compile("a"));
        expect(compiled).toEqual(["a"]);
        expect([a.json, b.json, c.json]).toEqual(['{"n":1}', '{"n":1}', '{"n":1}']);
        // the sounds of an instance are not those of another
        expect(a.soundfiles).not.toBe(c.soundfiles);
        await settle();
        const again = await new FactoryCache("v1", store).factory("X", "a", "", compile("a"));
        expect(compiled).toEqual(["a"]);
        expect(again).toMatchObject({ json: '{"n":1}', shaKey: "sha a", poly: false });
        expect(again.module).toBeInstanceOf(WebAssembly.Module);
    });
    it("tells apart the codes (a module and its modulated variant), the options, the compilers", async () => {
        const store = new Memory(), { compiled, compile } = compiler();
        const cache = new FactoryCache("v1", store);
        for (const code of ["module", "module modulated", "module", "module modulated"]) await cache.factory("X", code, "", compile(code));
        expect(compiled).toEqual(["module", "module modulated"]);
        await cache.factory("X", "module", "-ftz 2", compile("options"));
        await settle();
        await new FactoryCache("v2", store).factory("X", "module", "", compile("v2"));
        expect(compiled.slice(2)).toEqual(["options", "v2"]);
    });
    it("does not keep an error, nor a program that reads the network", async () => {
        const store = new Memory(), { compiled, compile } = compiler();
        const cache = new FactoryCache("v1", store);
        await expect(cache.factory("X", "bad", "", async () => { throw new Error("syntax"); })).rejects.toThrow("syntax");
        await cache.factory("X", "bad", "", compile("bad"));
        const remote = 'import("https://example.org/a.lib"); process = _;';
        for (let i = 0; i < 2; i++) await cache.factory("X", remote, "", compile("remote"));
        expect(compiled).toEqual(["bad", "remote", "remote"]);
    });
    it("works without its database, or when it fails", async () => {
        const store = new Memory(), { compiled, compile } = compiler();
        store.broken = true;
        for (const s of [store, null]) await new FactoryCache("v1", s).factory("X", "a", "", compile("a"));
        expect(compiled).toEqual(["a", "a"]);
    });
    it("keeps the programs used last, within its limit", async () => {
        const store = new Memory(), { compile } = compiler();
        const cache = new FactoryCache("v1", store, 3 * (WASM.byteLength + 2));
        for (const code of ["a", "b", "c"]) { await cache.factory("X", code, "", compile(code)); await settle(); }
        await cache.factory("X", "a", "", compile("a"));            // used again
        await settle();
        await cache.factory("X", "d", "", compile("d"));
        await settle();
        expect(Array.from(store.programs.values(), (p) => p.shaKey).sort()).toEqual(["sha a", "sha c", "sha d"]);
    });
});
