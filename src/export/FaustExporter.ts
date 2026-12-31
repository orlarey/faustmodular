/*				FAUSTEXPORTER.TS
    Faust code equivalent to a patch (see Documentation/multi-io/PLAN.md, section 4, phase 4).

    Same semantics as the live audio graph (model/Patch.ts): one mono signal per connection,
    inputs sum their connections, an output feeds any number of connections from a single
    instance of its module, and the connections closing a cycle (Patch.analyze().feedback)
    are delayed, here by one sample (`~`) instead of one render quantum live.

    The patch is compiled into a growing bus of signals:

        bus = [ feedback signals (F) | microphone | outputs of the modules computed so far ]

    Each module, in topological order, is computed from the bus and appends its outputs:

        stage_k = si.bus(w) <: si.bus(w), (route(w, in_k, pairs) : M_k)

    `route` picks (and sums) the signals of the bus feeding each input; unconnected inputs get 0.
    A last `route` produces [ F | speakers ], and `~` feeds F back into the bus:

        process = (stage_1 : ... : stage_n : route(...)) ~ si.bus(F) : (si.block(F), si.bus(outputs))

    The microphone and the speakers are the reserved inputs and outputs of the modules that declare them
    (model/AudioModules.ts): the inputs of the program are the channels of the microphone, its outputs the sums of
    what the modules send to each channel of the speakers.

    Only the modules that reach the speakers are exported (the others are silent live).
    Every module keeps its own controls: modules with the same name get distinct group labels. The colour of its caps
    (model/ModuleColors.ts) is on its group.
*/

import { microphoneInputs, reservedInputs, speakerOutputs } from "../model/AudioModules";
import { syncInputs } from "../sync/SyncInputs";
import { effectiveCode } from "../model/Channels";
import { hueOf } from "../model/ModulationLight";
import { declaredInCode, withoutColors } from "../model/ModuleColors";
import { unwrapModuleCode, wrapModuleCode } from "../model/ModuleCode";
import { busPairs, ConnectionId, ModuleId, ModuleState, Patch, PortRef, totalInputs } from "../model/Patch";
import type { Signal } from "../model/Signals";
import { APP_TITLE } from "../Version";

export interface ExportOptions {
    name: string;
    // The channels of the sound card: the program has these inputs (if a module reads the microphone) and outputs; by default,
    // those the modules declare.
    channels?: { inputs: number; outputs: number };
    // The modules stopped (those of a stopped rack), left out: what they feed gets 0.
    stopped?: ReadonlySet<ModuleId>;
    // Stereo application: the inputs are fed from 2 inputs and the outputs are mixed down to 2 outputs, with the bus
    // connection rule (busPairs).
    forceStereo?: boolean;
    // The signal of an output: the modulations of the program tell the nature of theirs, for the lights of its interface.
    signalOf?: (output: PortRef) => Signal;
}

export interface ExportResult {
    code: string;
    inputs: number;
    outputs: number;
}

// Faust string literal.
function quote(text: string): string {
    return JSON.stringify(text);
}

function routePairs(pairs: Array<[number, number]>): string {
    return pairs.map(([a, b]) => `,(${a},${b})`).join("");
}

// route(n, m, pairs) adapted to the n = 0 case, where all the outputs are silent.
function route(n: number, m: number, pairs: Array<[number, number]>): string {
    if (n == 0) {
        return m == 0 ? "si.bus(0)" : `(0 <: si.bus(${m}))`;
    }
    return `route(${n},${m}${routePairs(pairs)})`;
}

export function exportFaust(patch: Patch, options: ExportOptions): ExportResult {
    const { feedback, order } = patch.analyze();
    const connections = patch.getConnections();

    const reaching = reachingOutput(patch, options.stopped);
    const used = connections.filter((c) => reaching.has(c.from.module) && reaching.has(c.to.module));
    const modules = order.map((id) => patch.getModule(id)!).filter((m) => reaching.has(m.id));

    // The channels of the microphone and of the speakers.
    const declaredInputs = Math.max(0, ...modules.map((m) => microphoneInputs(m.code)));
    const numInputs = declaredInputs > 0 ? options.channels?.inputs ?? declaredInputs : 0;
    const numOutputs = options.channels?.outputs ?? Math.max(0, ...modules.map((m) => speakerOutputs(m.code)));

    // Positions (1-based) of the signals in the bus.
    const position = new Map<string, number>();
    const key = (module: ModuleId, port: number) => `${module}:${port}`;
    let width = 0;
    const feedbackSources: string[] = [];
    for (const c of used) {
        if (feedback.has(c.id) && !position.has("fb " + key(c.from.module, c.from.port))) {
            position.set("fb " + key(c.from.module, c.from.port), ++width);
            feedbackSources.push(key(c.from.module, c.from.port));
        }
    }
    const numFeedback = width;
    for (let i = 0; i < numInputs; i++) {
        position.set("microphone:" + i, ++width);
    }
    const sourcePosition = (c: { id: ConnectionId; from: { module: ModuleId; port: number } }) =>
        position.get((feedback.has(c.id) ? "fb " : "") + key(c.from.module, c.from.port))!;

    // The nature of the signals that come in a port, undefined if it is not known.
    const signalAt = (module: ModuleId, port: number) =>
        options.signalOf ? hueOf(used.filter((c) => c.to.module == module && c.to.port == port).map((c) => options.signalOf!(c.from))) ?? undefined : undefined;

    // Module definitions, with distinct group labels for modules of the same name.
    const names = new Map<string, number>();
    modules.forEach((m) => names.set(m.name, (names.get(m.name) ?? 0) + 1));
    const seen = new Map<string, number>();
    const definitions: string[] = [];
    const identifier = new Map<ModuleId, string>();
    modules.forEach((m, k) => {
        const id = `fp_module${k + 1}`;
        identifier.set(m.id, id);
        // effective code: the channels and the widget modulations are part of the module
        // its reserved inputs (model/AudioModules.ts): the shared timeline is fed by 0, the exported program has none; the
        // microphone by the inputs of the program
        const reserved = reservedInputs(m.code), timeline = syncInputs(m.code).length;
        // the colour of its caps is that of its group; its panel has none, the program has only one
        const { knobs = "black" } = { ...declaredInCode(m.code), ...m.view?.colors }, color = knobs == "black" ? "" : `[color:${knobs}]`;
        const several = (names.get(m.name) ?? 0) > 1, wrapped = unwrapModuleCode(m.code);
        let code = withoutColors(m.code);
        if (color && !several && wrapped) code = wrapModuleCode(wrapped.name + color, withoutColors(wrapped.code));
        let body = `environment{\n${effectiveCode(code, m.channels, m.numInputs, m.modulations.map((x, i) => ({ ...x.spec, signal: signalAt(m.id, m.numInputs + i) })))}\n}.process`;
        const wires = totalInputs(m), microphone = reserved - timeline;
        if (timeline > 0) body = `(${wires > 0 ? `si.bus(${wires}), ` : ""}par(i, ${timeline}, 0)${microphone > 0 ? `, si.bus(${microphone})` : ""}) : ${body}`;
        if (several) {
            const n = (seen.get(m.name) ?? 0) + 1;
            seen.set(m.name, n);
            body = `vgroup(${quote(`${m.name} ${n}${color}`)}, ${body})`;
        } else if (color && !wrapped) {
            body = `vgroup(${quote(m.name + color)}, ${body})`;
        }
        definitions.push(`// module ${m.id}: ${m.name} (${m.channels > 1 ? `${m.channels} channels, ` : ""}${m.numInputs} in, ${m.modulations.length} modulation(s), ${m.numOutputs} out)\n${id} = ${body};`);
    });

    // Stages.
    const stages: string[] = [];
    for (const m of modules) {
        const pairs: Array<[number, number]> = used.filter((c) => c.to.module == m.id).map((c) => [sourcePosition(c), c.to.port + 1]);
        const module = identifier.get(m.id)!;
        const inputs = totalInputs(m) + microphoneInputs(m.code);
        for (let i = 0; i < Math.min(numInputs, microphoneInputs(m.code)); i++) pairs.push([position.get("microphone:" + i)!, totalInputs(m) + i + 1]);
        if (width == 0) {
            stages.push(inputs == 0 ? module : `${route(0, inputs, [])} : ${module}`);
        } else if (inputs == 0) {
            stages.push(`(si.bus(${width}), ${module})`);
        } else {
            stages.push(`(si.bus(${width}) <: si.bus(${width}), (${route(width, inputs, pairs)} : ${module}))`);
        }
        for (let i = 0; i < m.numOutputs + speakerOutputs(m.code); i++) {
            position.set(key(m.id, i), ++width);
        }
    }

    // Final routing: [feedback sources | speakers].
    const finalPairs: Array<[number, number]> = feedbackSources.map((source, i) => [position.get(source)!, i + 1]);
    for (const m of modules) {
        for (let i = 0; i < Math.min(numOutputs, speakerOutputs(m.code)); i++) finalPairs.push([position.get(key(m.id, m.numOutputs + i))!, numFeedback + i + 1]);
    }
    stages.push(route(width, numFeedback + numOutputs, finalPairs));

    let body = stages.join("\n    : ");
    if (numFeedback > 0) {
        body = `(${body})\n    ~ si.bus(${numFeedback}) : (si.block(${numFeedback}), si.bus(${numOutputs}))`;
    }

    // Optional stereo adaptation of the channels.
    let inputs = numInputs;
    let outputs = numOutputs;
    if (options.forceStereo) {
        if (numInputs > 0) {
            body = `${route(2, numInputs, busPairs(2, numInputs).map(([a, b]) => [a + 1, b + 1]))}\n    : ${body}`;
            inputs = 2;
        }
        body = `(${body})\n    : ${route(numOutputs, 2, busPairs(numOutputs, 2).map(([a, b]) => [a + 1, b + 1]))}`;
        outputs = 2;
    }

    const header = `// Faust code generated by ${APP_TITLE} from the patch ${quote(options.name)}:\n`
        + `// ${modules.length} module(s), ${used.length} connection(s), ${numFeedback} feedback signal(s) delayed by one sample.\n`;
    const code = header
        + `import("stdfaust.lib");\n\n`
        + definitions.join("\n\n") + (definitions.length ? "\n\n" : "")
        + `process = vgroup(${quote(options.name)},\n    ${body}\n);\n`;
    return { code, inputs, outputs };
}

// The modules that send to the speakers, and those that lead to one (through any connection, feedback included); without those
// that are stopped.
function reachingOutput(patch: Patch, stopped: ReadonlySet<ModuleId> = new Set()): Set<ModuleId> {
    const reaching = new Set<ModuleId>(patch.getModules().filter((m) => speakerOutputs(m.code) > 0 && !stopped.has(m.id)).map((m) => m.id));
    for (let changed = true; changed;) {
        changed = false;
        for (const c of patch.getConnections()) {
            if (reaching.has(c.to.module) && !reaching.has(c.from.module) && !stopped.has(c.from.module)) {
                reaching.add(c.from.module);
                changed = true;
            }
        }
    }
    return reaching;
}

// The modules left out by the export because they do not reach the speakers (silent live too).
export function unexportedModules(patch: Patch, stopped?: ReadonlySet<ModuleId>): ModuleState[] {
    const reaching = reachingOutput(patch, stopped);
    return patch.getModules().filter((m) => !reaching.has(m.id));
}
