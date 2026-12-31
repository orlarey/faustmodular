/*				PATCHFORMAT.TS
    Patch files, version 2: serialization and validated parsing.

    {
      "format": "faustplayground-patch", "version": 2, "sceneName": "...",
      "modules": [ { "id", "kind", "name", "code", "x", "y", "inputs", "outputs",
                     "params": { path: value }, "acc": [...], "factory"? } ],
      "connections": [ { "from": { "module", "port" }, "to": { "module", "port" } } ]
    }

    Ports are numbered from 0. Connection ids are not saved.
    Version 1 files are read by PatchFormatV1.ts.
*/

import { channelsError } from "./Channels";
import { ModulationMode, ModulationSpec } from "./Modulation";
import { knobsColor, panelColor } from "./ModuleColors";
import { AccMapping, ModuleViewSettings, Patch, PatchError, PortRef, PrecompiledFactory } from "./Patch";
import type { RackPreset, RackState } from "./Racks";
import type { Provenance } from "./Resources";

export const PATCH_FORMAT = "faustplayground-patch";
export const PATCH_VERSION = 2;
// Version of the files with widget modulations (a 2.0 application must not read them).
export const PATCH_VERSION_MODULATIONS = 3;
// Version of the files with the resources of the scene (Documentation/SCENE-RESOURCES-SPEC.md).
export const PATCH_VERSION_RESOURCES = 4;
// Version of the files with racks (Documentation/RACK-SPEC.md).
export const PATCH_VERSION_RACKS = 5;
// Version of the files whose audio inputs and outputs are Faust modules as the others (model/AudioModules.ts, which converts
// the older files), with racks or not: the one that is written.
export const PATCH_VERSION_AUDIO = 6;
// Version of the files where a module has several channels (Documentation/CHANNELS-SPEC.md); the others keep the version before.
export const PATCH_VERSION_CHANNELS = 7;
const PATCH_VERSIONS: unknown[] = [PATCH_VERSION, PATCH_VERSION_MODULATIONS, PATCH_VERSION_RESOURCES, PATCH_VERSION_RACKS, PATCH_VERSION_AUDIO, PATCH_VERSION_CHANNELS];

// The version to write for these modules.
export const patchVersion = (modules: Array<{ channels?: number }>) => modules.some((m) => (m.channels ?? 1) > 1) ? PATCH_VERSION_CHANNELS : PATCH_VERSION_AUDIO;

// A resource of the scene: a name (the group of its instances), the user's code, its provenance. The
// modules of the file are its instances: their name is the name of their resource.
export interface ResourceFile {
    name: string;
    code: string;
    wrapped: boolean;
    provenance: Provenance;
}

export interface ModulationFile {
    widget: string;                 // address of the widget in the module's DSP
    target: string;
    mode: ModulationMode;
    min: number;
    max: number;
    exponential: boolean;
}

export interface ModuleFileV2 {
    id: string;
    kind: "faust";                      // before version 6, the fixed "input" and "output" too
    name: string;
    code: string;
    x: number;
    y: number;
    inputs: number;
    outputs: number;
    channels?: number;                  // version 7, absent for one; inputs and outputs count them all
    params: Record<string, number>;
    acc: AccMapping[];
    modulations?: ModulationFile[];     // version 3; ports inputs .. inputs + n - 1
    factory?: PrecompiledFactory;
    view?: ModuleViewSettings;          // the Orbit interface (3.28.0), absent for the classic one
}

export interface ConnectionFileV2 {
    from: PortRef;
    to: PortRef;
}

export interface PatchFileV2 {
    format: typeof PATCH_FORMAT;
    version: 2 | 3 | 4 | 5 | 6 | 7;
    sceneName: string;
    modules: ModuleFileV2[];
    connections: ConnectionFileV2[];
    resources?: ResourceFile[];         // version 4
    racks?: RackState[];                // from version 5, absent without racks; the x and y of their modules mean nothing
    content?: "rack";                   // the file of a rack exported: opened, it is added to the scene
}

export class PatchFormatError extends Error { }

// Base64 encoding of the wasm code of a factory. By chunks: converting a large module in one
// String.fromCharCode call (as faustwasm's ab2str does) exceeds the call stack.
export function encodeFactoryCode(code: Uint8Array | ArrayBuffer): string {
    const bytes = code instanceof Uint8Array ? code : new Uint8Array(code);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

// `precompiled`: also save the precompiled factories, when the modules have one.
export function serializePatch(patch: Patch, sceneName: string, precompiled: boolean = false, resources?: ResourceFile[], racks: RackState[] = []): PatchFileV2 {
    return {
        format: PATCH_FORMAT,
        version: patchVersion(patch.getModules()),
        ...(resources ? { resources: resources.map((r) => ({ ...r })) } : {}),
        sceneName,
        modules: patch.getModules().map((m) => {
            const module: ModuleFileV2 = {
                id: m.id,
                kind: "faust",
                name: m.name,
                code: m.code,
                x: m.x,
                y: m.y,
                inputs: m.numInputs,
                outputs: m.numOutputs,
                ...(m.channels > 1 ? { channels: m.channels } : {}),
                params: { ...m.params },
                acc: m.acc.map((a) => ({ ...a })),
            };
            if (m.modulations.length > 0) {
                module.modulations = m.modulations.map((x) => ({ widget: x.widget, ...x.spec }));
            }
            if (precompiled && m.factory) {
                module.factory = m.factory;
            }
            if (m.view) {
                module.view = m.view;
            }
            return module;
        }),
        connections: patch.getConnections().map((c) => ({
            from: { module: c.from.module, port: c.from.port },
            to: { module: c.to.module, port: c.to.port },
        })),
        ...(racks.length > 0 ? { racks } : {}),
    };
}

export function isPatchFileV2(data: unknown): boolean {
    return isObject(data) && data.format == PATCH_FORMAT;
}

// Builds the patch described by a version 2 file; throws PatchFormatError with the
// location of the first problem found.
export function parsePatchV2(data: unknown): { patch: Patch; sceneName: string; resources?: ResourceFile[]; racks: RackState[] } {
    if (!isObject(data) || data.format != PATCH_FORMAT) {
        throw new PatchFormatError("not a faustmodular patch file");
    }
    if (!PATCH_VERSIONS.includes(data.version)) {
        throw new PatchFormatError(`unsupported patch version ${String(data.version)}`);
    }
    const resources = data.resources === undefined ? undefined
        : expectArray(data.resources, "resources").map((value, i) => parseResource(value, `resources[${i}]`));
    const sceneName = expectString(data.sceneName, "sceneName");
    const modules = expectArray(data.modules, "modules");
    const connections = expectArray(data.connections, "connections");

    const patch = new Patch();
    modules.forEach((value, i) => {
        const where = `modules[${i}]`;
        const m = expectObject(value, where);
        const kind = expectString(m.kind, `${where}.kind`);
        if (kind != "faust") {
            throw new PatchFormatError(`${where}.kind: unknown module kind "${kind}"`);
        }
        wrap(where, () => patch.addModule({
            id: expectString(m.id, `${where}.id`),
            name: expectString(m.name, `${where}.name`),
            code: expectString(m.code, `${where}.code`),
            x: expectNumber(m.x, `${where}.x`),
            y: expectNumber(m.y, `${where}.y`),
            numInputs: expectNumber(m.inputs, `${where}.inputs`),
            numOutputs: expectNumber(m.outputs, `${where}.outputs`),
            channels: m.channels === undefined ? undefined : parseChannels(m, `${where}.channels`),
            params: parseParams(m.params, `${where}.params`),
            acc: expectArray(m.acc, `${where}.acc`).map((a, j) => parseAcc(a, `${where}.acc[${j}]`)),
            modulations: m.modulations === undefined ? [] : expectArray(m.modulations, `${where}.modulations`).map((x, j) => parseModulation(x, `${where}.modulations[${j}]`)),
            factory: m.factory === undefined ? undefined : parseFactory(m.factory, `${where}.factory`),
            view: m.view === undefined ? undefined : parseView(m.view, `${where}.view`),
        }));
    });
    connections.forEach((value, i) => {
        const where = `connections[${i}]`;
        const c = expectObject(value, where);
        const from = parsePortRef(c.from, `${where}.from`);
        const to = parsePortRef(c.to, `${where}.to`);
        wrap(where, () => patch.connect(from, to));
    });
    const racks = parseRacks(data.racks, "racks");
    return resources ? { patch, sceneName, resources, racks } : { patch, sceneName, racks };
}

// The racks of a file (absent: none). Their modules are checked by adoptRacks (model/Racks.ts).
export function parseRacks(value: unknown, where: string): RackState[] {
    if (value === undefined) return [];
    return expectArray(value, where).map((r, i) => {
        const rack = expectObject(r, `${where}[${i}]`);
        return {
            id: expectString(rack.id, `${where}[${i}].id`),
            // 3.72.0 did not name them
            name: rack.name === undefined ? `Rack ${i + 1}` : expectString(rack.name, `${where}[${i}].name`),
            x: expectNumber(rack.x, `${where}[${i}].x`),
            y: expectNumber(rack.y, `${where}[${i}].y`),
            modules: expectArray(rack.modules, `${where}[${i}].modules`).map((m, j) => expectString(m, `${where}[${i}].modules[${j}]`)),
            ...(rack.presets === undefined ? {} : { presets: expectArray(rack.presets, `${where}[${i}].presets`).map((p, j) => parsePreset(p, `${where}[${i}].presets[${j}]`)) }),
            ...(rack.preset === undefined ? {} : { preset: expectString(rack.preset, `${where}[${i}].preset`) }),
            ...(rack.on === undefined || expectBoolean(rack.on, `${where}[${i}].on`) ? {} : { on: false }),
        };
    });
}

function parsePreset(value: unknown, where: string): RackPreset {
    const preset = expectObject(value, where);
    const values = expectObject(preset.values, `${where}.values`);
    return {
        name: expectString(preset.name, `${where}.name`),
        values: Object.fromEntries(Object.entries(values).map(([m, v]) => [m, parseParams(v, `${where}.values.${m}`)])),
    };
}

// The file of a rack (content: "rack"), with one rack.
export function isRackFile(data: unknown): boolean {
    return isObject(data) && data.format == PATCH_FORMAT && data.content == "rack" && Array.isArray(data.racks) && data.racks.length == 1;
}

export function parseProvenance(value: unknown, where: string): Provenance {
    const p = expectObject(value, where);
    switch (p.kind) {
        case "builtin": return { kind: "builtin", path: expectString(p.path, `${where}.path`) };
        case "user": return { kind: "user", module: expectString(p.module, `${where}.module`), version: expectString(p.version, `${where}.version`) };
        case "store": return { kind: "store", store: expectString(p.store, `${where}.store`), path: expectString(p.path, `${where}.path`), commit: expectString(p.commit, `${where}.commit`) };
        case "none": return { kind: "none" };
        default: throw new PatchFormatError(`${where}.kind: unknown provenance "${String(p.kind)}"`);
    }
}

function parseResource(value: unknown, where: string): ResourceFile {
    const r = expectObject(value, where);
    if (typeof r.wrapped != "boolean") throw new PatchFormatError(`${where}.wrapped: boolean expected`);
    return {
        name: expectString(r.name, `${where}.name`),
        code: expectString(r.code, `${where}.code`),
        wrapped: r.wrapped,
        provenance: parseProvenance(r.provenance, `${where}.provenance`),
    };
}

// The number of channels of a module: as many inputs and outputs.
function parseChannels(m: Json, where: string): number {
    const error = channelsError(m.channels, m.inputs, m.outputs);
    if (error) throw new PatchFormatError(`${where}: ${error}`);
    return m.channels as number;
}

// How a module is shown: { orbit: { width, height, state? }, graphs: { address: { width?, height?, scale? } }, tabs: { address: index },
// colors: { panel?, knobs? } }.
export function parseView(value: unknown, where: string): ModuleViewSettings {
    const view = expectObject(value, where);
    const settings: ModuleViewSettings = {};
    if (view.orbit !== undefined) {
        const orbit = expectObject(view.orbit, `${where}.orbit`);
        settings.orbit = {
            width: expectNumber(orbit.width, `${where}.orbit.width`),
            height: expectNumber(orbit.height, `${where}.orbit.height`),
            ...(orbit.state === undefined ? {} : { state: orbit.state }),
        };
    }
    if (view.graphs !== undefined) {
        settings.graphs = Object.fromEntries(Object.entries(expectObject(view.graphs, `${where}.graphs`)).map(([address, v]) => {
            const at = `${where}.graphs[${address}]`, look = expectObject(v, at);
            return [address, {
                ...(look.width === undefined ? {} : { width: expectNumber(look.width, `${at}.width`) }),
                ...(look.height === undefined ? {} : { height: expectNumber(look.height, `${at}.height`) }),
                ...(look.scale === "linear" ? { scale: "linear" as const } : {}),
            }];
        }));
    }
    if (view.tabs !== undefined) {
        settings.tabs = Object.fromEntries(Object.entries(expectObject(view.tabs, `${where}.tabs`)).map(([key, v]) => [key, expectNumber(v, `${where}.tabs[${key}]`)]));
    }
    if (view.colors !== undefined) {
        // a name that is not in the palette is without effect
        const colors = expectObject(view.colors, `${where}.colors`), panel = panelColor(colors.panel), knobs = knobsColor(colors.knobs);
        if (panel || knobs) settings.colors = { ...(panel ? { panel } : {}), ...(knobs ? { knobs } : {}) };
    }
    return settings;
}

/******************** VALIDATION HELPERS ********************/

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
    return typeof value == "object" && value !== null && !Array.isArray(value);
}

function expectObject(value: unknown, where: string): Json {
    if (!isObject(value)) throw new PatchFormatError(`${where}: object expected`);
    return value;
}

function expectArray(value: unknown, where: string): unknown[] {
    if (!Array.isArray(value)) throw new PatchFormatError(`${where}: array expected`);
    return value;
}

function expectString(value: unknown, where: string): string {
    if (typeof value != "string") throw new PatchFormatError(`${where}: string expected`);
    return value;
}

function expectNumber(value: unknown, where: string): number {
    if (typeof value != "number" || !Number.isFinite(value)) throw new PatchFormatError(`${where}: number expected`);
    return value;
}

function expectBoolean(value: unknown, where: string): boolean {
    if (typeof value != "boolean") throw new PatchFormatError(`${where}: boolean expected`);
    return value;
}

function wrap<T>(where: string, action: () => T): T {
    try {
        return action();
    } catch (e) {
        if (e instanceof PatchError) throw new PatchFormatError(`${where}: ${e.message}`);
        throw e;
    }
}

function parsePortRef(value: unknown, where: string): PortRef {
    const p = expectObject(value, where);
    return { module: expectString(p.module, `${where}.module`), port: expectNumber(p.port, `${where}.port`) };
}

function parseParams(value: unknown, where: string): Record<string, number> {
    const params: Record<string, number> = {};
    for (const [path, v] of Object.entries(expectObject(value, where))) {
        params[path] = expectNumber(v, `${where}["${path}"]`);
    }
    return params;
}

function parseAcc(value: unknown, where: string): AccMapping {
    const a = expectObject(value, where);
    return {
        address: expectString(a.address, `${where}.address`),
        axis: expectNumber(a.axis, `${where}.axis`),
        curve: expectNumber(a.curve, `${where}.curve`),
        amin: expectNumber(a.amin, `${where}.amin`),
        amid: expectNumber(a.amid, `${where}.amid`),
        amax: expectNumber(a.amax, `${where}.amax`),
        enabled: expectBoolean(a.enabled, `${where}.enabled`),
    };
}

function parseModulation(value: unknown, where: string): { widget: string; spec: ModulationSpec } {
    const x = expectObject(value, where);
    const mode = expectString(x.mode, `${where}.mode`);
    if (mode != "modulate" && mode != "add" && mode != "linear" && mode != "multiply" && mode != "scale" && mode != "drive") {
        throw new PatchFormatError(`${where}.mode: unknown modulation mode "${mode}"`);
    }
    return {
        widget: expectString(x.widget, `${where}.widget`),
        spec: {
            target: expectString(x.target, `${where}.target`),
            mode,
            min: expectNumber(x.min, `${where}.min`),
            max: expectNumber(x.max, `${where}.max`),
            exponential: expectBoolean(x.exponential, `${where}.exponential`),
        },
    };
}

export function parseFactory(value: unknown, where: string): PrecompiledFactory {
    const f = expectObject(value, where);
    return {
        code: expectString(f.code, `${where}.code`),
        json: expectObject(f.json, `${where}.json`),
        poly: expectBoolean(f.poly, `${where}.poly`),
        shaKey: expectString(f.shaKey, `${where}.shaKey`),
    };
}
