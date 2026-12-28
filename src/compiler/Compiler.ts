/*				COMPILER.TS
    Compiles the modules in a worker (CompilerWorker.ts), one after the other. While a program is compiled, the page
    answers, and shows what is compiled and for how long (view/CompileStatus.ts).

    When the worker cannot do it (it does not start, or its stack, which may be smaller than that of the page, is
    exhausted), it is replaced by a new one, and the program is compiled in the page.

    A program already compiled is not compiled again (FactoryCache.ts): it does not wait for the others.
*/

import type { FaustCompiler, FaustDspFactory } from "@grame/faustwasm";
import { FactoryCache } from "./FactoryCache";

// The addresses of libfaust, absolute.
export interface CompilerFiles {
    js: string;
    data: string;
    wasm: string;
}

export interface CompileRequest {
    files: CompilerFiles;
    name: string;
    code: string;
    args: string;
}

// broken: the worker failed, not the program.
export type CompileAnswer = { factory: FaustDspFactory } | { error: string; broken: boolean };

export class Compiler {
    private fWorker: Worker | null = null;
    private fQueue: Promise<unknown> = Promise.resolve();

    constructor(private readonly files: CompilerFiles, private readonly page: FaustCompiler, private readonly cache: FactoryCache, private readonly createWorker: () => Worker = () =>
        new Worker(new URL("./CompilerWorker.ts", import.meta.url), { type: "module" })) { }

    // The factory of a program; rejects with the error of the compiler. `started`: called when its turn to be compiled comes.
    compile(name: string, code: string, args: string, started: () => void = () => { }): Promise<FaustDspFactory> {
        return this.cache.factory(name, code, args, () => {
            const task = this.fQueue.then(() => {
                started();
                return this.compileNow({ files: this.files, name, code, args });
            });
            this.fQueue = task.catch(() => { });
            return task;
        });
    }

    private async compileNow(request: CompileRequest): Promise<FaustDspFactory> {
        const answer = await this.ask(request);
        if ("factory" in answer) return answer.factory;
        if (!answer.broken) throw new Error(answer.error.replace(/^Error: /, ""));
        console.warn("compiled in the page, the worker failed:", answer.error);
        this.fWorker?.terminate();
        this.fWorker = null;
        const factory = await this.page.createMonoDSPFactory(request.name, request.code, request.args);
        if (!factory) throw new Error("Faust DSP is not compiled");
        return factory;
    }

    private ask(request: CompileRequest): Promise<CompileAnswer> {
        return new Promise((resolve) => {
            try {
                const worker = this.fWorker ??= this.createWorker();
                worker.onmessage = (e: MessageEvent<CompileAnswer>) => resolve(e.data);
                worker.onerror = (e) => { e.preventDefault(); resolve({ error: e.message || "the worker did not start", broken: true }); };
                worker.onmessageerror = () => resolve({ error: "the factory could not be received", broken: true });
                worker.postMessage(request);
            } catch (e) {
                resolve({ error: String(e), broken: true });
            }
        });
    }
}
