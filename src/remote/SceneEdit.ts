/*				SCENEEDIT.TS
    An edit of the scene by the assistant (Documentation/REMOTE-SPEC.md, edit_scene): from a state of the scene and a list of
    operations, the state wanted. Pure: nothing is changed here. The scene then goes from one state to the other as undo does
    (Scene.restoreSnapshot): only what differs is touched.

    An operation needs to know codes: the ports and the widgets of a module, the code of a module of the library. When one is
    missing from what is known (Known), the plan stops and asks for it (Missing); it is looked for, and the plan starts again. So
    everything is found, compiled and checked before the scene changes (E1, all or nothing).

    In a plan, a cable to a modulated setting is that of the setting, not of a port number: the numbers move with the inputs and
    the modulations of the module. They are written at the end.
*/

import { storedCode } from "../documents/DocumentFormat";
import { reservedInputs, speakerOutputs } from "../model/AudioModules";
import { canHaveChannels, channelNames, effectiveCode, MAX_MODULE_CHANNELS } from "../model/Channels";
import { allowedModes, depthWidget, hasDepth, isDepthAddress, isModulable, listWidgets, ModulationMode, ModulationSpec, modulationSpec, supportedModes, WidgetDescription } from "../model/Modulation";
import { wrapModuleCode } from "../model/ModuleCode";
import { MAX_CHANNELS, ModuleId } from "../model/Patch";
import { Racks, RackState } from "../model/Racks";
import { NO_PROVENANCE, renameAddress, uniqueName } from "../model/Resources";
import type { SceneSnapshot, SnapshotModule } from "../Scenes/SceneClass";
import { RemoteError } from "./RemoteError";

// What a compiled code tells: its audio ports (neither the reserved inputs nor the speakers), their names, its widgets.
export interface ModuleInfo {
    inputs: number;
    outputs: number;
    inlets: string[];
    outlets: string[];
    widgets: WidgetDescription[];
}

export function moduleInfo(code: string, json: any): ModuleInfo {
    const meta: Array<Record<string, string>> = json.meta ?? [];
    const names = (key: string) => (meta.find((m) => m[key] !== undefined)?.[key] ?? "").split(";").map((n) => n.trim()).filter(Boolean);
    return {
        inputs: json.inputs - reservedInputs(code), outputs: json.outputs - speakerOutputs(code),
        inlets: names("inlets"), outlets: names("outlets"), widgets: listWidgets(json.ui),
    };
}

// The codes known: compiled ones (name and whole code -> info), modules of the library (path -> name and code).
export class Known {
    readonly infos = new Map<string, ModuleInfo>();
    readonly library = new Map<string, { name: string; code: string }>();
    static key = (name: string, code: string) => JSON.stringify([name, code]);
}

export type Need = { kind: "info"; name: string; code: string } | { kind: "library"; path: string };

export class Missing extends Error {
    constructor(readonly need: Need) { super("needed: " + need.kind); }
}

export interface Point { x: number; y: number }

// What the operations did, and what is left to do once the sizes of the new modules are known.
export interface EditPlan {
    target: SceneSnapshot;
    ids: Record<string, ModuleId>;              // "$name" -> the module
    racks: Record<string, string>;              // the name asked for -> the rack
    changed: ModuleId[];                        // the modules whose code changed
    touched: ModuleId[];                        // the modules the operations name
    codes: string[];                            // the codes written by the call: they stay in the scene
    warnings: string[];
    unplaced: Array<{ modules: ModuleId[] } | { rack: string }>;       // to be put in a free place
}

interface Cable {
    from: { module: ModuleId; port: number };
    to: { module: ModuleId; port: number } | { module: ModuleId; widget: string };
}

// The operations and their arguments, as public/mcp/tools.json describes them.
const OPERATIONS = {
    add: ["as", "library", "code", "copy", "name", "at"], remove: ["modules", "racks"], connect: ["from", "to"], disconnect: ["from", "to"],
    modulate: ["from", "to", "control", "mode", "depth"], unmodulate: ["to", "control", "from"], set_channels: ["module", "channels"], set: ["module", "values"], code: ["module", "code"],
    move: ["module", "at"], rack: ["modules", "rack", "name", "at"], unrack: ["modules"], power: ["rack", "on"],
};
type Operation = keyof typeof OPERATIONS;
export const MAX_OPERATIONS = 200;

const invalid = (message: string, details = {}) => new RemoteError("invalid", message, details);

/******************** THE ARGUMENTS ********************/

// An argument that does not exist is a mistake: told rather than ignored.
export function checkArguments(o: object, known: string[]): void {
    const unknown = Object.keys(o).filter((k) => !known.includes(k));
    if (unknown.length > 0) throw invalid(`no argument "${unknown[0]}" here`, { arguments: known });
}

function text(o: any, key: string): string {
    if (typeof o[key] != "string" || o[key].trim() == "") throw invalid(`"${key}" is needed: a text`);
    return o[key];
}

function texts(o: any, key: string): string[] {
    const list = o[key];
    if (!Array.isArray(list) || list.length == 0 || !list.every((x) => typeof x == "string")) throw invalid(`"${key}" is needed: a list of texts`);
    return list;
}

function point(at: any): Point | null {
    if (at === undefined) return null;
    if (![at?.x, at?.y].every((v) => typeof v == "number" && Number.isFinite(v) && Math.abs(v) < 1e6)) throw invalid('"at" is a place: { "x": number, "y": number }');
    return { x: at.x, y: at.y };
}

// The widget a name or an address designates.
export function findControl(widgets: WidgetDescription[], control: string, usable: (w: WidgetDescription) => boolean = isModulable): WidgetDescription {
    const candidates = widgets.filter(usable);
    const exact = candidates.find((w) => w.address == control);
    if (exact) return exact;
    const same = candidates.filter((w) => w.label == control);
    const loose = same.length > 0 ? same : candidates.filter((w) => w.label.toLowerCase() == control.toLowerCase());
    if (loose.length == 1) return loose[0];
    if (loose.length > 1) throw new RemoteError("ambiguous_control", `several settings are named "${control}": give the address`, { controls: loose.map((w) => w.address) });
    throw new RemoteError("unknown_control", `no setting "${control}"`, { controls: candidates.map((w) => w.label) });
}

// The port a name or a number designates.
export function findPort(port: string, count: number, names: string[], what: string): number {
    if (/^\d+$/.test(port) && Number(port) < count) return Number(port);
    const same = names.slice(0, count).flatMap((n, i) => n.toLowerCase() == port.toLowerCase() ? [i] : []);
    if (same.length == 1) return same[0];
    throw new RemoteError("unknown_port", same.length > 1 ? `several ${what}s are named "${port}": give the number` : `no ${what} "${port}"`,
        { ports: Array.from({ length: count }, (_, i) => names[i] ?? String(i)) });
}

/******************** THE PLAN ********************/

export function planEdit(snapshot: SceneSnapshot, operations: unknown, known: Known, options: { firstId: number; center: Point; limit: number }): EditPlan {
    if (!Array.isArray(operations) || operations.length == 0) throw invalid('"operations" is needed: a list of operations');
    if (operations.length > MAX_OPERATIONS) throw invalid(`${MAX_OPERATIONS} operations at most`);
    const plan = new Planner(snapshot, known, options);
    operations.forEach((o, index) => {
        try {
            plan.run(o);
        } catch (e) {
            if (e instanceof RemoteError) throw new RemoteError(e.code, `operation ${index}: ${e.message}`, { ...e.details, operation: index });
            throw e;
        }
    });
    return plan.finish();
}

class Planner {
    private readonly modules: Map<ModuleId, SnapshotModule>;
    private readonly resources: NonNullable<SceneSnapshot["resources"]>;
    private readonly racks = new Racks();
    private cables: Cable[];
    private readonly depths: Array<{ module: ModuleId; widget: string; value: number; operation: number }> = [];
    private readonly ids: Record<string, ModuleId> = {};
    private readonly rackNames: Record<string, string> = {};
    private readonly added = new Set<ModuleId>();
    private readonly changed = new Set<ModuleId>();
    private readonly touched = new Set<ModuleId>();
    private readonly codes = new Set<string>();
    private readonly free = new Set<ModuleId>();            // modules without a place yet
    private readonly freeRacks = new Set<string>();
    private readonly warnings: string[] = [];
    private next: number;
    private operation = -1;

    constructor(snapshot: SceneSnapshot, private readonly known: Known, private readonly options: { center: Point; firstId: number; limit: number }) {
        const copy: SceneSnapshot = structuredClone(snapshot);
        this.modules = new Map(copy.modules.map((m) => [m.id, m]));
        this.resources = copy.resources ?? [];
        this.racks.replace(copy.racks ?? []);
        this.next = options.firstId;
        this.cables = copy.connections.map((text) => {
            const [from, to] = text.split(">").map((end) => { const i = end.lastIndexOf(":"); return { module: end.slice(0, i), port: Number(end.slice(i + 1)) }; });
            const target = this.modules.get(to.module)!, modulation = target.modulations[to.port - target.numInputs];
            return { from, to: modulation ? { module: to.module, widget: modulation.widget } : to };
        });
    }

    /******************** WHAT IS KNOWN ********************/

    private info(name: string, code: string): ModuleInfo {
        const info = this.known.infos.get(Known.key(name, code));
        if (!info) throw new Missing({ kind: "info", name, code });
        return info;
    }

    private infoOf(m: SnapshotModule): ModuleInfo {
        return this.info(m.name, m.code);
    }

    // The ports of a module are those of all its channels; what is known of its code is one of them.
    private outputs(m: SnapshotModule): number {
        return m.channels ?? this.infoOf(m).outputs;
    }

    private names(m: SnapshotModule, names: string[]): string[] {
        return channelNames(names, m.channels ?? 1);
    }

    private id(name: string): ModuleId {
        const id = name.startsWith("$") ? this.ids[name] : name;
        if (id !== undefined && this.modules.has(id)) return id;
        throw new RemoteError("unknown_module", `no module "${name}"`, { modules: [...this.modules.values()].map((m) => ({ id: m.id, name: m.name })), names: Object.keys(this.ids) });
    }

    private module(name: string): SnapshotModule {
        const id = this.id(name);
        this.touched.add(id);
        return this.modules.get(id)!;
    }

    private findRack(name: string): RackState {
        const racks = this.racks.list();
        const rack = racks.find((r) => r.id == (this.rackNames[name] ?? name)) ?? racks.find((r) => r.name == name);
        if (!rack) throw new RemoteError("unknown_rack", `no rack "${name}"`, { racks: racks.map((r) => ({ id: r.id, name: r.name })) });
        return rack;
    }

    // "module.port"; the module may be a "$name", the port a name or a number.
    private port(ref: string, side: "from" | "to"): { module: ModuleId; port: number } {
        const dot = ref.indexOf(".");
        if (dot < 0) throw invalid(`"${side}" is written module.port, as "3.0" or "$osc.saw"`);
        const module = this.module(ref.slice(0, dot)), info = this.infoOf(module), name = ref.slice(dot + 1);
        return {
            module: module.id,
            port: side == "from" ? findPort(name, this.outputs(module), this.names(module, info.outlets), "output") : findPort(name, module.numInputs, this.names(module, info.inlets), "input"),
        };
    }

    /******************** THE OPERATIONS ********************/

    run(o: any): void {
        this.operation++;
        if (typeof o?.op != "string" || !Object.prototype.hasOwnProperty.call(OPERATIONS, o.op)) throw invalid(`"op" is needed: one of ${Object.keys(OPERATIONS).join(", ")}`);
        const op = o.op as Operation;
        checkArguments(o, ["op", ...OPERATIONS[op]]);
        (this[op] as (o: any) => void).call(this, o);
    }

    private add(o: any): void {
        const sources = ["library", "code", "copy"].filter((k) => o[k] !== undefined);
        if (sources.length != 1) throw invalid('one of "library", "code" and "copy" is needed');
        if (o.as !== undefined && (typeof o.as != "string" || !/^\$[\w-]+$/.test(o.as))) throw invalid('"as" is a name that starts with $, as "$osc"');
        if (o.as !== undefined && o.as in this.ids) throw invalid(`"${o.as}" is already the name of a module of this call`);
        const at = point(o.at);
        let name: string, code: string, source: SnapshotModule | null = null;
        if (o.copy !== undefined) {
            source = this.module(text(o, "copy"));
            const stored = storedCode(source.name, source.code);
            if (!stored.wrapped) throw new RemoteError("failed", `the module ${source.id} comes from an old file: it cannot be copied`);
            ({ code } = stored);
            name = typeof o.name == "string" ? o.name : source.name;
        } else if (o.library !== undefined) {
            const path = text(o, "library"), found = this.known.library.get(path);
            if (!found) throw new Missing({ kind: "library", path });
            ({ name, code } = found);
            if (typeof o.name == "string") name = o.name;
        } else {
            code = text(o, "code");
            this.codes.add(code);
            name = typeof o.name == "string" ? o.name : "Module";
        }
        name = name.replace(/\.dsp$/i, "").trim();
        if (!name || /["\\/]/.test(name) || name.length > 100) throw invalid('"name" is a short text without quotes or slashes');
        // an instance of the resource of this name and code, or a new resource, renamed if its name is taken
        const family = new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(-\\d+)?$");
        const same = this.resources.find((r) => r.wrapped && r.code == code && family.test(r.name));
        const given = same?.name ?? uniqueName(name, this.resources.map((r) => r.name));
        if (!same) this.resources.push({ name: given, code, wrapped: true, provenance: NO_PROVENANCE });
        const whole = wrapModuleCode(given, code), info = this.info(given, whole);
        if (info.inputs > MAX_CHANNELS || info.outputs > MAX_CHANNELS) throw new RemoteError("limit", `${info.inputs} inputs and ${info.outputs} outputs: ${MAX_CHANNELS} at most`);
        if (this.modules.size >= this.options.limit) throw new RemoteError("limit", `a scene has ${this.options.limit} modules at most`, { modules: this.modules.size, limit: this.options.limit });
        const id = String(this.next++);
        this.modules.set(id, {
            id, name: given, code: whole, ...(at ?? this.options.center), numInputs: source?.channels ?? info.inputs, ...(source?.channels ? { channels: source.channels } : {}), modulations: [],
            // the settings of the module copied; not the depths of its modulations, which are not copied
            params: Object.fromEntries(Object.entries(source?.params ?? {}).filter(([a]) => !isDepthAddress(a)).map(([a, v]) => [renameAddress(a, source!.name, given), v])),
        });
        this.added.add(id);
        this.touched.add(id);
        if (!at) this.free.add(id);
        if (o.as !== undefined) this.ids[o.as] = id;
    }

    private remove(o: any): void {
        if (o.modules === undefined && o.racks === undefined) throw invalid('"modules" or "racks" is needed');
        const racks = o.racks === undefined ? [] : texts(o, "racks").map((r) => this.findRack(r));
        const modules = [...(o.modules === undefined ? [] : texts(o, "modules").map((m) => this.id(m))), ...racks.flatMap((r) => r.modules)];
        for (const id of new Set(modules)) {
            this.unplug((c) => c.from.module == id || c.to.module == id);
            this.modules.delete(id);
            this.racks.forget(id);
            for (const set of [this.added, this.changed, this.touched, this.free]) set.delete(id);
            for (const name in this.ids) if (this.ids[name] == id) delete this.ids[name];
        }
        for (const rack of racks) {
            this.racks.dissolve(rack.id);
            this.freeRacks.delete(rack.id);
        }
    }

    // Removes cables; a modulation goes with its last one, as in the application.
    private unplug(which: (c: Cable) => boolean): number {
        const out = this.cables.filter(which);
        this.cables = this.cables.filter((c) => !which(c));
        for (const { to } of out) {
            if (!("widget" in to) || this.cables.some((c) => c.to.module == to.module && "widget" in c.to && c.to.widget == to.widget)) continue;
            const m = this.modules.get(to.module);
            if (m) m.modulations = m.modulations.filter((x) => x.widget != to.widget);
        }
        return out.length;
    }

    private find(from: Cable["from"], to: Cable["to"]): Cable | undefined {
        return this.cables.find((c) => c.from.module == from.module && c.from.port == from.port && c.to.module == to.module
            && ("widget" in to ? "widget" in c.to && c.to.widget == to.widget : "port" in c.to && c.to.port == to.port));
    }

    private plug(from: Cable["from"], to: Cable["to"]): void {
        if (this.find(from, to)) this.warnings.push(`operation ${this.operation}: this cable was there already`);
        else this.cables.push({ from, to });
    }

    private connect(o: any): void {
        const from = this.port(text(o, "from"), "from");
        this.plug(from, this.port(text(o, "to"), "to"));
    }

    private disconnect(o: any): void {
        const from = this.port(text(o, "from"), "from"), to = this.port(text(o, "to"), "to"), cable = this.find(from, to);
        if (!cable) throw new RemoteError("not_connected", `no cable from ${o.from} to ${o.to}`, { cables: this.cablesOf(from.module) });
        this.unplug((c) => c === cable);
    }

    // The cables that leave a module, as they are written.
    private cablesOf(id: ModuleId): string[] {
        const m = this.modules.get(id)!, outlets = this.names(m, this.infoOf(m).outlets);
        return this.cables.filter((c) => c.from.module == id).map((c) => `${id}.${outlets[c.from.port] || c.from.port} > ${c.to.module}${"widget" in c.to ? ` "${c.to.widget}"` : "." + c.to.port}`);
    }

    private modulate(o: any): void {
        const from = this.port(text(o, "from"), "from"), module = this.module(text(o, "to")), info = this.infoOf(module);
        const widget = findControl(info.widgets, text(o, "control"));
        const existing = module.modulations.find((m) => m.widget == widget.address);
        const mode = (o.mode ?? existing?.spec.mode ?? allowedModes(widget)[0]) as ModulationMode;
        if (!supportedModes(widget).includes(mode)) throw invalid(`the mode "${mode}" is not for "${widget.label}"`, { modes: supportedModes(widget) });
        if (!existing && module.numInputs + module.modulations.length >= MAX_CHANNELS) throw new RemoteError("limit", `a module has ${MAX_CHANNELS} inputs at most, modulations included`);
        const spec = this.spec(widget, info.widgets, mode);
        if (existing) module.modulations = module.modulations.map((m) => m === existing ? { widget: m.widget, spec } : m);
        else module.modulations.push({ widget: widget.address, spec });
        this.plug(from, { module: module.id, widget: widget.address });
        if (o.depth === undefined) return;
        if (typeof o.depth != "number" || !Number.isFinite(o.depth)) throw invalid('"depth" is a number');
        if (!hasDepth(mode)) throw invalid(`a modulation "${mode}" has no depth`);
        this.depths.push({ module: module.id, widget: widget.address, value: o.depth, operation: this.operation });
    }

    private spec(widget: WidgetDescription, widgets: WidgetDescription[], mode: ModulationMode): ModulationSpec {
        try {
            return modulationSpec(widget, widgets, mode);
        } catch (e) {
            throw new RemoteError("failed", (e as Error).message);
        }
    }

    private unmodulate(o: any): void {
        const module = this.module(text(o, "to")), widget = findControl(this.infoOf(module).widgets, text(o, "control"));
        const from = o.from === undefined ? null : this.port(text(o, "from"), "from");
        const removed = this.unplug((c) => c.to.module == module.id && "widget" in c.to && c.to.widget == widget.address
            && (!from || (c.from.module == from.module && c.from.port == from.port)));
        if (removed == 0) throw new RemoteError("not_connected", `"${widget.label}" is not modulated${from ? " by " + o.from : ""}`, { modulated: module.modulations.map((m) => m.widget) });
    }

    // One input and one output more for each channel, without cable; those of the channels removed go with their cables.
    private set_channels(o: any): void {
        const module = this.module(text(o, "module")), info = this.infoOf(module), n = o.channels;
        if (!Number.isInteger(n) || n < 1 || n > MAX_MODULE_CHANNELS) throw invalid(`"channels" is needed: a whole number from 1 to ${MAX_MODULE_CHANNELS}`);
        if (!canHaveChannels(module.code, info.inputs, info.outputs)) throw new RemoteError("failed", `the module ${module.id} cannot have several channels: only a module with one input and one output can`);
        this.giveChannels(module, n, n, n);
    }

    // The channels and the ports of a module; gives the number of cables removed.
    private giveChannels(m: SnapshotModule, channels: number, inputs: number, outputs: number): number {
        if (channels > 1) m.channels = channels; else delete m.channels;
        m.numInputs = inputs;
        return this.unplug((c) => (c.from.module == m.id && c.from.port >= outputs) || (c.to.module == m.id && "port" in c.to && c.to.port >= inputs));
    }

    private set(o: any): void {
        const module = this.module(text(o, "module")), widgets = this.infoOf(module).widgets;
        if (typeof o.values != "object" || o.values === null || Array.isArray(o.values) || Object.keys(o.values).length == 0) throw invalid('"values" is needed: { "setting": number }');
        for (const [control, value] of Object.entries(o.values)) {
            const widget = findControl(widgets, control);
            if (widget.type == "button") throw invalid(`"${widget.label}" is a button: use the command press`);
            if (typeof value != "number" || !Number.isFinite(value)) throw invalid(`the value of "${widget.label}" is a number`);
            checkRange(widget, value);
            module.params[widget.address] = value;
        }
    }

    // The code of a module, for all the instances of its resource. The cables and the modulations that have no longer their port
    // or their setting are removed, and told.
    private code(o: any): void {
        const edited = this.module(text(o, "module")), code = text(o, "code"), resource = this.resources.find((r) => r.name == edited.name);
        const whole = !resource || resource.wrapped ? wrapModuleCode(edited.name, code) : code;
        const info = this.info(edited.name, whole);
        if (resource) resource.code = code;
        this.codes.add(storedCode(edited.name, whole).code);
        for (const m of [...this.modules.values()].filter((m) => m.name == edited.name)) {
            m.code = whole;
            this.changed.add(m.id);
            const kept = m.channels && canHaveChannels(whole, info.inputs, info.outputs) ? m.channels : 1;
            if (m.channels && kept == 1) this.warnings.push(`module ${m.id}: back to one channel, the new code has not one input and one output`);
            const lost = kept > 1 ? this.giveChannels(m, kept, kept, kept) : this.giveChannels(m, 1, info.inputs, info.outputs);
            if (lost > 0) this.warnings.push(`module ${m.id}: ${lost} cable(s) removed, their port is no longer there`);
            for (const modulation of m.modulations.slice()) {
                const widget = info.widgets.find((w) => w.address == modulation.widget);
                try {
                    if (!widget) throw new Error("no longer there");
                    const spec = modulationSpec(widget, info.widgets, modulation.spec.mode);
                    m.modulations = m.modulations.map((x) => x === modulation ? { widget: x.widget, spec } : x);
                } catch {
                    this.unplug((c) => c.to.module == m.id && "widget" in c.to && c.to.widget == modulation.widget);
                    m.modulations = m.modulations.filter((x) => x.widget != modulation.widget);
                    this.warnings.push(`module ${m.id}: the modulation of ${modulation.widget} is removed`);
                }
            }
            // the values of the settings still there, within their bounds
            m.params = Object.fromEntries(Object.entries(m.params).flatMap(([address, value]) => {
                if (isDepthAddress(address)) return [[address, value]];
                const widget = info.widgets.find((w) => w.address == address);
                return widget ? [[address, isModulable(widget) && widget.type != "button" && widget.type != "checkbox" ? Math.min(widget.max, Math.max(widget.min, value)) : value]] : [];
            }));
        }
    }

    private move(o: any): void {
        const module = this.module(text(o, "module")), at = point(o.at);
        if (!at) throw invalid('"at" is needed: { "x": number, "y": number }');
        const rack = this.racks.rackOf(module.id);
        if (rack) throw new RemoteError("failed", `the module ${module.id} is in the rack "${rack.name}": its place is that of the rack`);
        Object.assign(module, at);
        this.free.delete(module.id);
    }

    private rackModules(o: any): ModuleId[] {
        return [...new Set(texts(o, "modules").map((m) => this.module(m).id))];
    }

    private rack(o: any): void {
        const modules = this.rackModules(o), at = point(o.at);
        if (o.rack !== undefined) {
            if (at) throw invalid('"at" is the place of a new rack');
            const rack = this.findRack(text(o, "rack"));
            this.racks.insert(rack.id, Infinity, modules);
        } else {
            // where the first of its modules is, as the command of the application; a free place if they are all new
            const placed = modules.filter((m) => !this.free.has(m)).map((m) => this.modules.get(m)!);
            const place = at ?? (placed.length > 0 ? { x: Math.min(...placed.map((m) => m.x)), y: Math.min(...placed.map((m) => m.y)) } : this.options.center);
            const name = o.name === undefined ? undefined : text(o, "name").trim();
            const rack = this.racks.create(place.x, place.y, modules, { name });
            if (!at && placed.length == 0) this.freeRacks.add(rack.id);
            if (name) this.rackNames[name] = rack.id;
            if (name && rack.name != name) this.warnings.push(`operation ${this.operation}: the name "${name}" is taken, the rack is "${rack.name}"`);
        }
        modules.forEach((m) => this.free.delete(m));
    }

    private unrack(o: any): void {
        const modules = this.rackModules(o);
        for (const m of modules) if (!this.racks.rackOf(m)) throw new RemoteError("failed", `the module ${m} is not in a rack`);
        this.racks.remove(modules);
        modules.forEach((m) => this.free.add(m));
    }

    private power(o: any): void {
        if (typeof o.on != "boolean") throw invalid('"on" is needed: true or false');
        this.racks.turn(this.findRack(text(o, "rack")).id, o.on);
    }

    /******************** THE RESULT ********************/

    finish(): EditPlan {
        const racks = this.racks.list();
        // the modules of a rack are where it is (Scene.storedPlace)
        for (const rack of racks) for (const id of rack.modules) Object.assign(this.modules.get(id)!, { x: rack.x, y: rack.y });
        // the code of a modulated module is another program: compiled, and checked, before the scene changes
        for (const m of this.modules.values()) {
            const depths = this.depths.filter((d) => d.module == m.id && m.modulations.some((x) => x.widget == d.widget));
            if ((m.modulations.length == 0 && !m.channels) || !this.touched.has(m.id) && !this.changed.has(m.id)) continue;
            const reserved = reservedInputs(m.code), effective = effectiveCode(m.code, m.channels ?? 1, m.numInputs, m.modulations.map((x) => x.spec));
            const info = this.info(m.name, effective), inputs = m.numInputs + m.modulations.length + reserved;
            // the reserved inputs are declared in the code of the module, which the effective one contains
            if (info.inputs + reservedInputs(effective) != inputs) throw new RemoteError("failed", `the module ${m.id} cannot be ${m.modulations.length > 0 ? "modulated" : "given channels"}: ${info.inputs + reservedInputs(effective)} inputs instead of ${inputs}`);
            for (const d of depths) {
                const widget = depthWidget(info.widgets, m.modulations.find((x) => x.widget == d.widget)!.spec);
                if (!widget) continue;
                try {
                    checkRange(widget, d.value);
                } catch (e) {
                    throw new RemoteError((e as RemoteError).code, `operation ${d.operation}: ${(e as Error).message}`, { ...(e as RemoteError).details, operation: d.operation });
                }
                m.params[widget.address] = d.value;
            }
        }
        const port = (c: Cable) => {
            if ("port" in c.to) return c.to.port;
            const m = this.modules.get(c.to.module)!, widget = c.to.widget;
            return m.numInputs + m.modulations.findIndex((x) => x.widget == widget);
        };
        const target: SceneSnapshot = {
            modules: [...this.modules.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })),
            connections: this.cables.map((c) => `${c.from.module}:${c.from.port}>${c.to.module}:${port(c)}`).sort(),
            resources: this.resources.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
            racks,
        };
        const free = [...this.free].filter((id) => !this.racks.rackOf(id));
        return {
            target, ids: this.ids, racks: this.rackNames, changed: [...this.changed], touched: [...this.touched], codes: [...this.codes], warnings: this.warnings,
            unplaced: [...[...this.freeRacks].map((rack) => ({ rack })), ...(free.length > 0 ? [{ modules: free }] : [])],
        };
    }
}

export function checkRange(widget: WidgetDescription, value: number): void {
    const [min, max] = widget.type == "checkbox" ? [0, 1] : [widget.min, widget.max];
    if (value < min || value > max || (widget.type == "checkbox" && value != 0 && value != 1)) {
        throw new RemoteError("out_of_range", `"${widget.label}" goes from ${min} to ${max}: ${value} is out of it`, { control: widget.address, min, max });
    }
}

/******************** A FREE PLACE ********************/

export interface Box { x: number; y: number; width: number; height: number }

const GAP = 24;

// The place nearest to `center` where a box of this size touches none of the others, on a grid of GAP.
export function freePlace(size: { width: number; height: number }, center: Point, others: Box[]): Point {
    const origin = { x: center.x - size.width / 2, y: center.y - size.height / 2 };
    const clear = (p: Point) => !others.some((b) => p.x < b.x + b.width + GAP && b.x < p.x + size.width + GAP && p.y < b.y + b.height + GAP && b.y < p.y + size.height + GAP);
    if (clear(origin)) return { x: Math.round(origin.x), y: Math.round(origin.y) };
    // beside, over or under one of the others, aligned with it or with the center: the nearest one
    const xs = [origin.x, ...others.flatMap((b) => [b.x, b.x + b.width + GAP, b.x - size.width - GAP])];
    const ys = [origin.y, ...others.flatMap((b) => [b.y, b.y + b.height + GAP, b.y - size.height - GAP])];
    let best: Point | null = null, distance = Infinity;
    for (const x of xs) for (const y of ys) {
        const d = Math.hypot(x - origin.x, y - origin.y);
        if (d < distance && clear({ x, y })) { best = { x, y }; distance = d; }
    }
    // the place on the right of everything is clear, so there is always one
    return { x: Math.round(best!.x), y: Math.round(best!.y) };
}
