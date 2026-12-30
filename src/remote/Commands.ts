/*				COMMANDS.TS
    The commands of the assistant (Documentation/REMOTE-SPEC.md): it reads the open scene, changes it, measures its signals. They do
    not know where a call comes from: the bridge (Bridge.ts) and WebMCP (WebMcp.ts) call run(name, arguments).

    The names, the arguments and the results are described in public/mcp/tools.json, which the bridge and WebMCP read: a command
    changed here is changed there.

    The commands run one after the other (E5). They open no window (E6): what the application would say goes with the answer.
*/

import type { FaustDspFactory } from "@grame/faustwasm";
import { MODULE_LIMIT } from "../audio/ModuleLimit";
import type { Library, RemoteModule } from "../Menu/Library";
import { Message } from "../Messages";
import { isModulable } from "../model/Modulation";
import { search } from "../model/LibrarySearch";
import { choicesOf } from "../model/WidgetStyle";
import { userCode, userError, wrapModuleCode } from "../model/ModuleCode";
import type { ModuleClass } from "../Modules/ModuleClass";
import type { Scene } from "../Scenes/SceneClass";
import { measure, MAX_OUTPUTS } from "./Measure";
import { RemoteError } from "./RemoteError";
import { checkArguments, EditPlan, findControl, findPort, freePlace, Known, Missing, moduleInfo, ModuleInfo, planEdit } from "./SceneEdit";

export interface CommandsHost {
    scene(): Scene;
    library(): Library;
    documentName(): string | null;
    context: AudioContext;
    version: string;
}

export interface Edit { label: string; before: string; after: string }

const RESULTS = 20;             // modules a search gives at most
const HISTORY = 50;             // edits kept, to be undone
const TOOLBAR = 45, MARGIN = 12; // px of the window

export class Commands {
    private fQueue: Promise<unknown> = Promise.resolve();
    private fEdits: Edit[] = [];
    private readonly fListeners = new Set<() => void>();
    private fRunning = 0;
    private readonly fJson = new Map<string, any>();        // a compiled code -> its description (JSON)

    constructor(private readonly host: CommandsHost) { }

    /******************** THE CALLS ********************/

    // The result of a command; rejects with a RemoteError.
    run(name: string, args: any = {}): Promise<Record<string, unknown>> {
        const command = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? COMMANDS[name] : null;
        const task = this.fQueue.then(async () => {
            if (!command) throw new RemoteError("not_found", `no command "${name}"`, { commands: Object.keys(COMMANDS) });
            if (typeof args != "object" || args === null || Array.isArray(args)) throw new RemoteError("invalid", "the arguments are an object");
            checkArguments(args, command.arguments);
            try {
                return await command.run.call(this, args);
            } catch (e) {
                throw e instanceof RemoteError ? e : new RemoteError("failed", (e as Error)?.message ?? String(e));
            }
        });
        this.fQueue = task.catch(() => { });
        this.fRunning++;
        this.emit();
        const done = () => { this.fRunning--; this.emit(); };
        task.then(done, done);
        return task;
    }

    static described(): Record<string, string[]> { return Object.fromEntries(Object.entries(COMMANDS).map(([name, c]) => [name, c.arguments])); }

    // A command begins or ends, an edit is made or undone.
    onChange(listener: () => void): () => void {
        this.fListeners.add(listener);
        return () => { this.fListeners.delete(listener); };
    }

    private emit(): void { this.fListeners.forEach((l) => l()); }

    get running(): boolean { return this.fRunning > 0; }

    // The edits of the assistant, the last one first.
    get edits(): Edit[] { return this.fEdits.slice().reverse(); }

    // Whether the last step of the history is the last edit of the assistant.
    get canUndo(): boolean {
        const last = this.fEdits[this.fEdits.length - 1];
        return !!last && this.host.scene().history.current == last.after;
    }

    /******************** WHAT IS COMPILED ********************/

    private async compile(name: string, code: string): Promise<FaustDspFactory> {
        let factory: FaustDspFactory | null = null, error = "";
        await this.host.scene().compileFaust({ name, sourceCode: code, x: 0, y: 0, callback: (f) => { factory = f; }, onError: (e) => { error = e; } } as any);
        if (!factory) throw new RemoteError("compile_error", `"${name}" does not compile: ${userError(error || "unknown error")}`, { error: userError(error) });
        return factory;
    }

    private async json(name: string, code: string): Promise<any> {
        const key = Known.key(name, code);
        let json = this.fJson.get(key);
        if (!json) {
            json = JSON.parse((await this.compile(name, code)).json);
            this.fJson.set(key, json);
            if (this.fJson.size > 400) this.fJson.delete(this.fJson.keys().next().value!);
        }
        return json;
    }

    private async info(name: string, code: string): Promise<ModuleInfo> {
        return moduleInfo(code, await this.json(name, code));
    }

    /******************** READING ********************/

    private module(id: unknown): ModuleClass {
        const scene = this.host.scene(), module = typeof id == "string" ? scene.getModuleById(id) : undefined;
        if (!module) throw new RemoteError("unknown_module", `no module "${id}"`, { modules: scene.patch.getModules().map((m) => ({ id: m.id, name: m.name })) });
        return module;
    }

    async getScene(): Promise<Record<string, unknown>> {
        const scene = this.host.scene(), patch = scene.patch, feedback = patch.analyze().feedback, stopped = scene.racks.stopped();
        const boxes = new Map(scene.getModules().map((m) => [m.moduleId, m.moduleView.getModuleContainer()]));
        const modulations: unknown[] = [], cables: unknown[] = [];
        for (const c of patch.getConnections()) {
            const from = this.portName(c.from.module, c.from.port, "from"), modulation = patch.modulationAt(c.to.module, c.to.port);
            if (modulation) modulations.push({ from, to: c.to.module, control: modulation.widget, mode: modulation.spec.mode, depth: scene.getDepth(c.to.module, modulation.id) });
            else cables.push({ from, to: this.portName(c.to.module, c.to.port, "to"), signal: scene.patchView.signalOf(c.from), ...(feedback.has(c.id) ? { feedback: true } : {}) });
        }
        return {
            application: "faustmodular " + this.host.version, document: this.host.documentName(), audio: this.host.context.state, revision: scene.revision,
            modules: patch.getModules().map((m) => {
                const view = scene.getModuleById(m.id)?.moduleView, box = boxes.get(m.id), rack = scene.racks.rackOf(m.id);
                return {
                    id: m.id, name: m.name, x: Math.round(m.x), y: Math.round(m.y), width: box?.offsetWidth ?? 0, height: box?.offsetHeight ?? 0,
                    inputs: Array.from({ length: m.numInputs }, (_, i) => view?.inlets[i] || String(i)),
                    outputs: Array.from({ length: m.numOutputs }, (_, i) => ({ name: view?.outlets[i] || String(i), signal: scene.patchView.signalOf({ module: m.id, port: i }) })),
                    ...(m.channels > 1 ? { channels: m.channels } : {}),
                    ...(rack ? { rack: rack.id } : {}), ...(stopped.has(m.id) ? { stopped: true } : {}), ...(scene.getModuleById(m.id)?.audioFailed ? { silent: true } : {}),
                };
            }),
            cables, modulations,
            racks: scene.racks.list().map((r) => ({ id: r.id, name: r.name, x: r.x, y: r.y, modules: r.modules, on: r.on !== false, presets: (r.presets ?? []).map((p) => p.name) })),
            selection: { modules: scene.patchView.getSelection(), rack: scene.patchView.selectedRack },
        };
    }

    // "module.port", by its name when it designates it.
    private portName(id: string, port: number, side: "from" | "to"): string {
        const view = this.host.scene().getModuleById(id)?.moduleView, names = (side == "from" ? view?.outlets : view?.inlets) ?? [];
        const name = names[port];
        return `${id}.${name && names.filter((n) => n.toLowerCase() == name.toLowerCase()).length == 1 && !/^\d+$/.test(name) ? name : port}`;
    }

    async getModule(args: any): Promise<Record<string, unknown>> {
        const scene = this.host.scene(), module = this.module(args.module), id = module.moduleId, state = scene.patch.getModule(id)!;
        const ui = JSON.parse(module.moduleFaust.getDSP().getJSON()), shown = new Map(module.moduleControles.map((c) => [c.itemParam.address, parseFloat(c.value)]));
        const code = module.moduleFaust.getSource();
        return {
            id, name: state.name, inputs: module.moduleView.inlets.slice(0, state.numInputs), outputs: module.moduleView.outlets.slice(0, state.numOutputs),
            counts: { inputs: state.numInputs, outputs: state.numOutputs }, ...(scene.mayHaveChannels(id) ? { channels: state.channels } : {}), documentation: documentation(ui.meta),
            controls: controls(ui.ui).filter((c) => !c.hidden).map(({ hidden, ...c }) => {
                const modulation = state.modulations.find((m) => m.widget == c.address);
                const value = shown.get(c.address);
                return {
                    ...c, ...(value !== undefined && !isNaN(value) ? { value } : {}),
                    ...(modulation ? { modulation: { mode: modulation.spec.mode, depth: scene.getDepth(id, modulation.id), from: scene.patch.connectionsTo(id).filter((x) => scene.patch.modulationAt(id, x.to.port) === modulation).map((x) => this.portName(x.from.module, x.from.port, "from")) } } : {}),
                };
            }),
            code: userCode(code), instances: scene.instancesOf(state.name).map((m) => m.moduleId),
        };
    }

    async searchLibrary(args: any): Promise<Record<string, unknown>> {
        if (args.query !== undefined && typeof args.query != "string") throw new RemoteError("invalid", '"query" is a text');
        const all = this.host.library().remoteModules(), families = [...new Set(all.map((m) => m.family))];
        let found = all;
        if (args.family !== undefined) {
            found = all.filter((m) => m.family.toLowerCase() == String(args.family).toLowerCase());
            if (found.length == 0) throw new RemoteError("not_found", `no family "${args.family}"`, { families });
        }
        const query = (args.query ?? "").trim();
        if (query) found = search(query, found);
        return {
            count: found.length, families,
            modules: found.slice(0, query ? RESULTS : 200).map((m) => ({ path: m.path, name: m.name, family: m.family, ...(m.summary ? { summary: m.summary } : {}), inputs: m.inlets ?? [], outputs: m.outlets ?? [] })),
        };
    }

    private libraryModule(path: unknown): RemoteModule {
        if (typeof path != "string") throw new RemoteError("invalid", '"path" is a text, as "modular/VCO"');
        const all = this.host.library().remoteModules(), found = all.find((m) => m.path == path);
        if (found) return found;
        const near = search(path.split(/[\/:]/).pop()!, all).slice(0, 8);
        throw new RemoteError("not_found", `no module "${path}" in the library`, { near: near.map((m) => m.path) });
    }

    private async libraryCode(path: string): Promise<{ name: string; code: string }> {
        const found = await this.libraryModule(path).code().catch(() => null);
        if (!found) throw new RemoteError("not_found", `the module "${path}" could not be read`);
        return found;
    }

    async getLibraryModule(args: any): Promise<Record<string, unknown>> {
        const module = this.libraryModule(args.path), { name, code } = await this.libraryCode(module.path), json = await this.json(name, wrapModuleCode(name, code));
        return { path: module.path, family: module.family, summary: module.summary ?? "", description: module.description ?? "", ...this.described(name, wrapModuleCode(name, code), json), code };
    }

    private described(name: string, code: string, json: any): Record<string, unknown> {
        const info = moduleInfo(code, json);
        return {
            name, inputs: Array.from({ length: info.inputs }, (_, i) => info.inlets[i] ?? String(i)), outputs: Array.from({ length: info.outputs }, (_, i) => info.outlets[i] ?? String(i)),
            controls: controls(json.ui).filter((c) => !c.hidden).map(({ hidden, ...c }) => c),
        };
    }

    async checkCode(args: any): Promise<Record<string, unknown>> {
        if (typeof args.code != "string" || !args.code.trim()) throw new RemoteError("invalid", '"code" is needed: a Faust program');
        const name = typeof args.name == "string" && args.name.trim() ? args.name.trim() : "Module", code = wrapModuleCode(name, args.code);
        return this.described(name, code, await this.json(name, code));
    }

    /******************** CHANGING ********************/

    async editScene(args: any): Promise<Record<string, unknown>> {
        const label = args.label;
        if (typeof label != "string" || !label.trim() || label.length > 200) throw new RemoteError("invalid", '"label" is needed: what this edit does, in a few words');
        const scene = this.host.scene(), known = new Known(), center = this.center({ width: 0, height: 0 });
        let plan!: EditPlan;
        const compute = (snapshot: any) => {
            plan = planEdit(snapshot, args.operations, known, { firstId: scene.patch.nextModuleId, center, limit: MODULE_LIMIT });
            return plan.target;
        };
        // what the plan needs is looked for until it is complete; the user may change the scene meanwhile
        const prepare = async () => {
            for (let state = await scene.captureSnapshot(); ; ) {
                try {
                    compute(JSON.parse(state));
                    return;
                } catch (e) {
                    if (!(e instanceof Missing)) throw e;
                    if (e.need.kind == "library") known.library.set(e.need.path, await this.libraryCode(e.need.path));
                    else known.infos.set(Known.key(e.need.name, e.need.code), await this.info(e.need.name, e.need.code));
                }
            }
        };
        let said: string[] = [], done: { before: string; after: string } | null = null;
        while (!done) {
            await prepare();
            await scene.documents?.keepInScene(plan.codes);
            Message.redirect = (m) => said.push(m);
            try {
                done = await scene.transform(compute, () => this.place(plan));
            } catch (e) {
                if (!(e instanceof Missing)) throw e instanceof RemoteError ? e : new RemoteError("failed", (e as Error).message, said.length > 0 ? { said } : {});
                said = [];              // the scene changed between the two: prepared again
            } finally {
                Message.redirect = null;
            }
        }
        this.fEdits.push({ label: label.trim(), ...done });
        if (this.fEdits.length > HISTORY) this.fEdits.shift();
        this.light(plan.touched);
        return {
            ids: plan.ids, racks: plan.racks, ...(plan.changed.length > 0 ? { changed: plan.changed } : {}),
            // what a new code removes is told by the plan already
            revision: scene.revision, warnings: [...plan.warnings, ...(plan.changed.length == 0 ? said : [])],
        };
    }

    // The new modules without a place, once their sizes are known.
    private place(plan: EditPlan): void {
        const scene = this.host.scene();
        for (const free of plan.unplaced) {
            if ("rack" in free) {
                const frame = scene.rackView.frame(free.rack), inside = new Set(scene.racks.get(free.rack)?.modules);
                if (!frame) continue;
                const others = this.boxes((m) => !inside.has(m), (r) => r != free.rack), at = freePlace(frame, this.center(frame), others);
                scene.racks.move(free.rack, at.x, at.y);
                continue;
            }
            // side by side, in their order
            const GAP = 24, sizes = free.modules.map((id) => { const c = scene.getModuleById(id)!.moduleView.getModuleContainer(); return { id, width: c.offsetWidth, height: c.offsetHeight }; });
            const size = { width: sizes.reduce((w, s) => w + s.width, 0) + GAP * (sizes.length - 1), height: Math.max(...sizes.map((s) => s.height)) };
            const at = freePlace(size, this.center(size), this.boxes((m) => !free.modules.includes(m), () => true));
            let x = at.x;
            for (const s of sizes) {
                scene.moveModule(scene.getModuleById(s.id)!, x, at.y);
                x += s.width + GAP;
            }
        }
    }

    // The center of what is seen of the stage, under the toolbar; lower or more on the right for what is larger than the window:
    // its top left corner is seen.
    private center(size: { width: number; height: number }): { x: number; y: number } {
        const scene = this.host.scene(), corner = scene.toStage(MARGIN, TOOLBAR + MARGIN), middle = scene.toStage(window.innerWidth / 2, (TOOLBAR + window.innerHeight) / 2);
        return { x: Math.max(middle.x, corner.x + size.width / 2), y: Math.max(middle.y, corner.y + size.height / 2) };
    }

    private boxes(module: (id: string) => boolean, rack: (id: string) => boolean) {
        const scene = this.host.scene();
        return [
            ...scene.getModules().filter((m) => module(m.moduleId)).map((m) => { const c = m.moduleView.getModuleContainer(); return { x: m.moduleView.x, y: m.moduleView.y, width: c.offsetWidth, height: c.offsetHeight }; }),
            ...scene.rackView.frames().filter((r) => rack(r.id)),
        ];
    }

    // The modules an edit names, lit for a moment (css/Theme.css).
    private light(ids: string[]): void {
        for (const id of ids) {
            const container = this.host.scene().getModuleById(id)?.moduleView.getModuleContainer();
            if (!container) continue;
            container.classList.remove("assistant-edit");
            void container.offsetWidth;             // the animation starts again
            container.classList.add("assistant-edit");
            container.addEventListener("animationend", () => container.classList.remove("assistant-edit"), { once: true });
        }
    }

    async undoEdit(): Promise<Record<string, unknown>> {
        const scene = this.host.scene();
        await scene.history.flush();
        const last = this.fEdits[this.fEdits.length - 1];
        if (!last) throw new RemoteError("failed", "there is no edit of the assistant to undo");
        if (!this.canUndo) throw new RemoteError("failed", `the scene changed since the edit "${last.label}": only the user can undo now`);
        Message.redirect = () => { };
        try {
            await scene.undo();
        } finally {
            Message.redirect = null;
        }
        this.fEdits.pop();
        // an undo gives back the state before; written again by the history, it is the one the previous edit is compared with
        const previous = this.fEdits[this.fEdits.length - 1];
        if (previous && previous.after == last.before) previous.after = scene.history.current ?? previous.after;
        return { undone: last.label, revision: scene.revision };
    }

    async press(args: any): Promise<Record<string, unknown>> {
        const module = this.module(args.module), scene = this.host.scene();
        const widgets = scene.widgetsOf(module), widget = findControl(widgets, String(args.control ?? ""), (w) => isModulable(w) && w.type == "button");
        const dsp = module.moduleFaust.getDSP();
        dsp.setParamValue(widget.address, 1);
        await new Promise((resolve) => setTimeout(resolve, 100));
        dsp.setParamValue(widget.address, 0);
        return { pressed: widget.label };
    }

    /******************** LISTENING, SHOWING ********************/

    async measure(args: any): Promise<Record<string, unknown>> {
        const scene = this.host.scene(), { outputs, seconds = 1 } = args;
        if (!Array.isArray(outputs) || outputs.length == 0 || outputs.length > MAX_OUTPUTS || !outputs.every((o) => typeof o == "string")) throw new RemoteError("invalid", `"outputs" is needed: 1 to ${MAX_OUTPUTS} outputs, as "3.saw"`);
        if (typeof seconds != "number" || !(seconds >= 0.1 && seconds <= 10)) throw new RemoteError("out_of_range", '"seconds" goes from 0.1 to 10', { min: 0.1, max: 10 });
        const refs = outputs.map((o: string) => {
            const dot = o.indexOf("."), module = this.module(o.slice(0, dot < 0 ? undefined : dot)), state = scene.patch.getModule(module.moduleId)!;
            return { module: state.id, port: findPort(dot < 0 ? "0" : o.slice(dot + 1), state.numOutputs, module.moduleView.outlets, "output") };
        });
        if (this.host.context.state != "running") throw new RemoteError("failed", "the audio does not run yet: ask the user to click in the page of faustmodular");
        const { sampleRate, frames, outputs: measured } = await measure(this.host.context, refs.map((r) => (target, input) => scene.audioGraph.tap(r.module, r.port, target, input)), seconds);
        const stopped = scene.racks.stopped();
        return { sampleRate, frames, outputs: measured.map((m, i) => ({ output: outputs[i], ...m, ...(stopped.has(refs[i].module) ? { stopped: true } : {}) })) };
    }

    async show(args: any): Promise<Record<string, unknown>> {
        if (!Array.isArray(args.modules) || args.modules.length == 0) throw new RemoteError("invalid", '"modules" is needed: a list of modules');
        const scene = this.host.scene(), ids: string[] = args.modules.map((m: unknown) => this.module(m).moduleId);
        const boxes = this.boxes((m) => ids.includes(m), () => false), view = scene.view;
        // already in the window: nothing moves
        const seen = boxes.every((b) => b.x * view.zoom + view.x >= 0 && b.y * view.zoom + view.y >= TOOLBAR
            && (b.x + b.width) * view.zoom + view.x <= window.innerWidth && (b.y + b.height) * view.zoom + view.y <= window.innerHeight);
        if (!seen) scene.fit(boxes);
        scene.patchView.select(ids);
        this.light(ids);
        return { shown: ids };
    }
}

// The settings of a description of Faust, as the assistant reads them: neither the bargraphs of the modulations nor their depths,
// which are those of the modulations. `hidden`: what the interface hides.
function controls(ui: any[]): Array<{ address: string; label: string; type: string; min?: number; max?: number; step?: number; init?: number; unit?: string; tooltip?: string; choices?: Record<string, number>; hidden: boolean }> {
    const list: any[] = [];
    const walk = (items: any[]) => {
        for (const item of items) {
            if (item.items) { walk(item.items); continue; }
            const meta: Record<string, string> = Object.assign({}, ...(item.meta ?? []));
            const menu = choicesOf(item.meta), choices = menu ? Object.fromEntries(menu.items.map((c) => [c.label, c.value])) : undefined;
            list.push({
                address: item.address, label: item.label, type: item.type, ...(item.min !== undefined ? { min: Number(item.min), max: Number(item.max) } : {}),
                ...(item.step !== undefined ? { step: Number(item.step) } : {}), ...(item.init !== undefined ? { init: Number(item.init) } : {}),
                ...(meta.unit ? { unit: meta.unit } : {}), ...(meta.tooltip ? { tooltip: meta.tooltip } : {}), ...(choices ? { choices } : {}),
                hidden: "modulation" in meta || "driven" in meta || (meta.hidden !== undefined && meta.hidden != "0"),
            });
        }
    };
    walk(ui);
    return list;
}

function documentation(meta: Array<Record<string, string>> = []): Record<string, string> {
    const of = (key: string) => meta.find((m) => m[key] !== undefined)?.[key];
    return Object.fromEntries(["summary", "description", "author", "license"].flatMap((k) => { const v = of(k); return v ? [[k, v]] : []; }));
}

// The commands, and the names of their arguments.
const COMMANDS: Record<string, { run: (this: Commands, args: any) => Promise<Record<string, unknown>>; arguments: string[] }> = {
    get_scene: { run: Commands.prototype.getScene, arguments: [] },
    get_module: { run: Commands.prototype.getModule, arguments: ["module"] },
    search_library: { run: Commands.prototype.searchLibrary, arguments: ["query", "family"] },
    get_library_module: { run: Commands.prototype.getLibraryModule, arguments: ["path"] },
    check_code: { run: Commands.prototype.checkCode, arguments: ["code", "name"] },
    edit_scene: { run: Commands.prototype.editScene, arguments: ["label", "operations"] },
    undo_edit: { run: Commands.prototype.undoEdit, arguments: [] },
    press: { run: Commands.prototype.press, arguments: ["module", "control"] },
    measure: { run: Commands.prototype.measure, arguments: ["outputs", "seconds"] },
    show: { run: Commands.prototype.show, arguments: ["modules"] },
};
