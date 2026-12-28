/*				AUDIOMODULES.TS
    The audio inputs and outputs of a scene are Faust modules as the others (Documentation/RACK-SPEC.md, "Les entrées et les
    sorties audio"): Input and Output, of the library, or any module that declares

        declare microphone "8";      its last 8 inputs are the channels 1 to 8 of the sound card
        declare speakers "8";        its last 8 outputs go to the channels 1 to 8 of the sound card

    These inputs and outputs are not ports of the patch: the ports are the other ones. The reserved inputs come in this
    order: those of the shared timeline (sync/SyncInputs.ts), then the microphone.

    The files saved before version 6 have a fixed input and a fixed output, of kinds "input" and "output" (withAudioModules).
*/

import { INPUT_CODE, OUTPUT_CODE } from "./AudioModulesCode";
import { syncInputs } from "../sync/SyncInputs";
import { wrapModuleCode } from "./ModuleCode";
import { MAX_CHANNELS } from "./Patch";
import type { ModuleFileV2, PatchFileV2, ResourceFile } from "./PatchFormat";
import { uniqueName } from "./Resources";

export { INPUT_CODE, OUTPUT_CODE };

function declaredChannels(code: string, key: string): number {
    const m = new RegExp(`(?:^|[{;])[ \\t]*declare\\s+${key}\\s+"\\s*(\\d+)\\s*"\\s*;`, "m").exec(code ?? "");
    return m ? Math.min(MAX_CHANNELS, Number(m[1])) : 0;
}

// The number of channels of the sound card a code reads.
export const microphoneInputs = (code: string): number => declaredChannels(code, "microphone");

// The number of channels of the sound card a code writes.
export const speakerOutputs = (code: string): number => declaredChannels(code, "speakers");

// The number of inputs of a code that are not ports.
export const reservedInputs = (code: string): number => syncInputs(code).length + microphoneInputs(code);

// The widget by which a module chooses its pair of channels: its value k is the pair 2k + 1, 2k + 2. Its metadata tells which
// ones, [channels:speakers] or [channels:microphone].
export const CHANNELS_METADATA = "channels";

interface Point { x: number; y: number }

// The first Output of a scene has this id, that the output of the older files had.
export const OUTPUT_ID = "output";
const INPUT_ID = "input";
const CHANNELS_ADDRESS = { Input: "Input/Channels", Output: "Output/Channels" };
const PAIRS = 4;
const BELOW = 480;              // between the Output of a pair and the one of the next pair

function audioModule(kind: "Input" | "Output", id: string, name: string, at: Point, pair = 0, row = 0): ModuleFileV2 {
    return {
        id, kind: "faust", name, code: wrapModuleCode(name, kind == "Input" ? INPUT_CODE : OUTPUT_CODE), x: at.x, y: at.y + row * BELOW,
        inputs: kind == "Input" ? 0 : 2, outputs: kind == "Input" ? 2 : 0,
        params: pair > 0 ? { [`/${name}/${CHANNELS_ADDRESS[kind]}`]: pair } : {}, acc: [],
    };
}

const resource = (kind: "Input" | "Output", name: string): ResourceFile =>
    ({ name, code: kind == "Input" ? INPUT_CODE : OUTPUT_CODE, wrapped: true, provenance: { kind: "builtin", path: `faust-modules/modular/${kind}.dsp` } });

// A new scene: an Output.
export function newScene(sceneName: string, output: Point): PatchFileV2 {
    return {
        format: "faustplayground-patch", version: 6, sceneName,
        modules: [audioModule("Output", OUTPUT_ID, "Output", output)], connections: [], resources: [resource("Output", "Output")],
    };
}

// The Output of a version 1 file, whose links name the fixed "output", and its Input if a link leaves "input".
export function v1AudioModules(links: Array<{ from: string }>, taken: string[], places: { input: Point; output: Point }): ModuleFileV2[] {
    return [
        audioModule("Output", OUTPUT_ID, uniqueName("Output", taken), places.output),
        ...(links.some((l) => l.from == INPUT_ID) ? [audioModule("Input", INPUT_ID, uniqueName("Input", taken), places.input)] : []),
    ];
}

// A file with the fixed input and output of the versions before 6: they become Output, and Input if a cable leaves it, at the
// same place with the same cables; the channels after 2, others of them, one for each pair used, under the first one. `places`:
// where they are put when the file does not tell ((0, 0), before 3.1.1).
export function withAudioModules(file: PatchFileV2, places: { input: Point; output: Point }): PatchFileV2 {
    if (!Array.isArray(file?.modules) || !file.modules.some((m) => (m?.kind as string) == "input" || (m?.kind as string) == "output")) return file;
    const modules = file.modules.filter((m) => m.kind == "faust");
    let connections = Array.isArray(file.connections) ? file.connections : [];
    const resources = Array.isArray(file.resources) ? file.resources.slice() : [];
    const names = [...modules.map((m) => m.name), ...resources.map((r) => r.name)];
    const ids = new Set(file.modules.map((m) => m.id));
    for (const old of file.modules) {
        if (old.kind == "faust") continue;
        const kind = (old.kind as string) == "input" ? "Input" : "Output", end = kind == "Input" ? "from" : "to";
        const pairs = new Set(connections.filter((c) => c?.[end]?.module == old.id).map((c) => Math.floor(c[end].port / 2)));
        if (kind == "Output") pairs.add(0);
        if (pairs.size == 0) continue;
        // an instance of the same resource if the scene has it already
        const same = resources.find((r) => r.name == kind && r.wrapped && r.code == resource(kind, kind).code);
        const name = same?.name ?? uniqueName(kind, names), at = old.x == 0 && old.y == 0 ? places[kind == "Input" ? "input" : "output"] : old;
        names.push(name);
        if (!same) resources.push(resource(kind, name));
        const idOf = new Map<number, string>();
        for (const pair of [...pairs].sort((a, b) => a - b)) {
            if (pair >= PAIRS) continue;            // these cables are dropped
            let id = idOf.size == 0 ? (kind == "Input" ? INPUT_ID : OUTPUT_ID) : `${old.id}-${pair + 1}`;
            while (id != old.id && ids.has(id)) id += "'";
            ids.add(id);
            idOf.set(pair, id);
            modules.push(audioModule(kind, id, name, at, pair, idOf.size - 1));
        }
        connections = connections.flatMap((c) => {
            if (c?.[end]?.module != old.id) return [c];
            const id = idOf.get(Math.floor(c[end].port / 2));
            return id === undefined ? [] : [{ ...c, [end]: { module: id, port: c[end].port % 2 } }];
        });
    }
    return { ...file, version: 6, modules, connections, resources };
}
