/*				COMPILERWORKER.TS
    libfaust in a thread of its own (Compiler.ts): a large program takes seconds to compile, and the page stays alive.
*/

import type { FaustCompiler } from "@grame/faustwasm";
import type { CompileAnswer, CompileRequest, CompilerFiles } from "./Compiler";

// faustwasm tells a browser from Node by `window`, which a worker does not have
(globalThis as any).window ??= globalThis;

let compiler: Promise<FaustCompiler> | null = null;

async function load(files: CompilerFiles): Promise<FaustCompiler> {
    const { instantiateFaustModuleFromFile, FaustCompiler, LibFaust } = await import("@grame/faustwasm");
    return new FaustCompiler(new LibFaust(await instantiateFaustModuleFromFile(files.js, files.data, files.wasm)));
}

const answer = (a: CompileAnswer) => (globalThis as any).postMessage(a);

addEventListener("message", async (e: MessageEvent<CompileRequest>) => {
    const { files, name, code, args } = e.data;
    let ready: FaustCompiler;
    try {
        ready = await (compiler ??= load(files));
    } catch (error) {
        answer({ error: String(error), broken: true });
        return;
    }
    try {
        const factory = await ready.createMonoDSPFactory(name, code, args);
        if (!factory) throw new Error("Faust DSP is not compiled");
        answer({ factory });
    } catch (error) {
        // not an error of the program: the stack is exhausted, or libfaust failed
        answer({ error: String(error), broken: error instanceof RangeError || error instanceof WebAssembly.RuntimeError });
    }
});
