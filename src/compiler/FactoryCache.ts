/*				FACTORYCACHE.TS
    The modules already compiled, kept by the browser: a program compiled once is not compiled again, in this page, after
    a reload, or in another scene. A module with a modulation is another program than the module alone, so each variant is
    kept: a modulation taken off then put back does not compile anything.

    The key is the whole program, the options, and the compiler: another version of faustwasm compiles everything again.
    The database (IndexedDB) keeps LIMIT bytes, the programs used last; without it (a private window), the cache is that
    of the page only. What is kept can always be compiled again: any failure here is a miss.
*/

import type { FaustDspFactory } from "@grame/faustwasm";
import { sha1 } from "../documents/Sha1";

export const LIMIT = 100e6;             // bytes in the database
const IN_PAGE = 60;                     // factories, compiled by the browser too

export interface CachedProgram {
    key: string;
    code: Uint8Array;                   // wasm
    json: string;
    shaKey: string;
    poly: boolean;
    used: number;                       // when, ms
    size: number;
}

export interface ProgramStore {
    get(key: string): Promise<CachedProgram | undefined>;
    put(program: CachedProgram): Promise<void>;
    touch(key: string, used: number): Promise<void>;
    sizes(): Promise<Array<{ key: string; used: number; size: number }>>;
    remove(keys: string[]): Promise<void>;
}

// A program that reads files of the network may give something else next time.
const REMOTE = /\b(import|library|component)\s*\(\s*"https?:/;

export class FactoryCache {
    private fPage = new Map<string, FaustDspFactory>();         // the last used at the end
    private fCompiling = new Map<string, Promise<FaustDspFactory>>();

    // compiler: what identifies it
    constructor(private readonly compiler: string, private readonly store: ProgramStore | null, private readonly limit = LIMIT) { }

    // The factory of a program: kept, or made by `compile` (once, if it is asked for several times meanwhile).
    async factory(name: string, code: string, args: string, compile: () => Promise<FaustDspFactory>): Promise<FaustDspFactory> {
        if (REMOTE.test(code)) return compile();
        const key = await sha1(JSON.stringify([this.compiler, name, code, args]));
        const waiting = this.fCompiling.get(key);
        if (waiting) return copy(await waiting);
        const task = this.find(key).then(async (kept) => {
            if (kept) return kept;
            const factory = await compile();
            this.keepInPage(key, factory);
            void this.save(key, factory);
            return factory;
        });
        this.fCompiling.set(key, task);
        try {
            return copy(await task);
        } finally {
            this.fCompiling.delete(key);
        }
    }

    private async find(key: string): Promise<FaustDspFactory | null> {
        const known = this.fPage.get(key);
        if (known) {
            this.keepInPage(key, known);
            void this.store?.touch(key, Date.now()).catch(() => { });
            return known;
        }
        try {
            const program = await this.store?.get(key);
            if (!program) return null;
            const { code, json, shaKey, poly } = program;
            const module = await WebAssembly.compile(code as Uint8Array<ArrayBuffer>);
            const factory = { cfactory: 0, code, module, json, poly, shaKey, soundfiles: {} } as FaustDspFactory;
            this.keepInPage(key, factory);
            void this.store!.touch(key, Date.now()).catch(() => { });
            return factory;
        } catch (e) {
            console.warn("a compiled module could not be read again:", e);
            return null;
        }
    }

    private keepInPage(key: string, factory: FaustDspFactory): void {
        this.fPage.delete(key);
        this.fPage.set(key, factory);
        if (this.fPage.size > IN_PAGE) this.fPage.delete(this.fPage.keys().next().value!);
    }

    private async save(key: string, factory: FaustDspFactory): Promise<void> {
        if (!this.store || !factory.code) return;
        try {
            const size = factory.code.byteLength + factory.json.length;
            await this.store.put({ key, code: factory.code, json: factory.json, shaKey: factory.shaKey ?? key, poly: !!factory.poly, used: Date.now(), size });
            // the oldest ones out
            const all = (await this.store.sizes()).sort((a, b) => b.used - a.used);
            let total = 0;
            await this.store.remove(all.filter((p) => (total += p.size) > this.limit).map((p) => p.key));
        } catch (e) {
            console.warn("a compiled module could not be kept:", e);
        }
    }
}

// Its own table of sounds: that of an instance.
function copy(factory: FaustDspFactory): FaustDspFactory {
    return { ...factory, soundfiles: {} };
}

/******************** THE DATABASE ********************/

const DB = "faustmodular-compiled", PROGRAMS = "programs", USES = "uses";

// Two tables: the programs, and what is needed to choose those that leave, read without them.
export class IndexedPrograms implements ProgramStore {
    private fOpened: Promise<IDBDatabase> | null = null;

    private open(): Promise<IDBDatabase> {
        return this.fOpened ??= new Promise((resolve, reject) => {
            const request = indexedDB.open(DB, 1);
            request.onupgradeneeded = () => {
                request.result.createObjectStore(PROGRAMS, { keyPath: "key" });
                request.result.createObjectStore(USES, { keyPath: "key" });
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error("the database is blocked"));
        });
    }

    private async run<T>(mode: IDBTransactionMode, work: (programs: IDBObjectStore, uses: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([PROGRAMS, USES], mode);
            const request = work(transaction.objectStore(PROGRAMS), transaction.objectStore(USES));
            transaction.oncomplete = () => resolve(request ? request.result : undefined as T);
            transaction.onerror = transaction.onabort = () => reject(transaction.error);
        });
    }

    get(key: string): Promise<CachedProgram | undefined> {
        return this.run("readonly", (programs) => programs.get(key) as IDBRequest<CachedProgram | undefined>);
    }

    put(program: CachedProgram): Promise<void> {
        return this.run("readwrite", (programs, uses) => {
            programs.put(program);
            uses.put({ key: program.key, used: program.used, size: program.size });
        });
    }

    touch(key: string, used: number): Promise<void> {
        return this.run("readwrite", (_, uses) => {
            const request = uses.get(key);
            request.onsuccess = () => { if (request.result) uses.put({ ...request.result, used }); };
        });
    }

    sizes(): Promise<Array<{ key: string; used: number; size: number }>> {
        return this.run("readonly", (_, uses) => uses.getAll());
    }

    remove(keys: string[]): Promise<void> {
        return keys.length == 0 ? Promise.resolve() : this.run("readwrite", (programs, uses) => {
            keys.forEach((key) => { programs.delete(key); uses.delete(key); });
        });
    }
}
