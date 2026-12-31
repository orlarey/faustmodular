/*				SCENECLASS.JS
    HAND-MADE JAVASCRIPT CLASS CONTAINING THE API OF A GENERIC SCENE

    The scene owns the patch model (model/Patch.ts), its Web Audio rendering
    (audio/AudioGraph.ts) and its graphical view (view/PatchView.ts: ports, cables and
    pointer interactions). ModuleClass objects are the views/controllers of the modules;
    each one is bound to a module of the patch by its moduleId.
*/

import type { Recorder } from "../audio/Recorder";
import type { FaustDspFactory } from "@grame/faustwasm";

import { AccelerometerHandler, Axis } from "../Accelerometer";
import { AudioGraph } from "../audio/AudioGraph";
import { MasterVolume } from "../audio/MasterVolume";
import { MicrophoneState, SoundCard } from "../audio/SoundCard";
import { CHANNELS_METADATA, microphoneInputs, newScene, OUTPUT_CODE, OUTPUT_ID, reservedInputs, speakerOutputs, v1AudioModules, withAudioModules } from "../model/AudioModules";
import { MidiModules } from "../midi/MidiModules";
import { SharedTimeline } from "../sync/SharedTimeline";
import { syncInputs } from "../sync/SyncInputs";
import { faustWasmEnv } from "../Main";
import { Confirm, Message } from "../Messages";
import { canHaveChannels, effectiveCode, MAX_MODULE_CHANNELS, mayHaveChannels } from "../model/Channels";
import { allowedModes, defaultDepthAt, depthWidget, designatesGroup, hasDepth, isDepthAddress, isModulable, listWidgets, ModulationError, ModulationMode, ModulationSpec, modulationSpec, WidgetDescription } from "../model/Modulation";
import { KNOBS_COLORS, KnobsColor, PALETTE, PANEL_COLORS, PANEL_GREYS, PanelColor, panelVariables } from "../model/ModuleColors";
import { AccMapping, Connection, MAX_CHANNELS, ModuleColorSettings, ModuleId, ModuleViewSettings, Patch, PortRef, PrecompiledFactory, totalInputs } from "../model/Patch";
import { ORBIT_SIZE } from "../Modules/OrbitPanel";
import { encodeFactoryCode, isPatchFileV2, isRackFile, ModuleFileV2, PATCH_FORMAT, PatchFileV2, ResourceFile, parsePatchV2, parseRacks, patchVersion, serializePatch } from "../model/PatchFormat";
import { connectV1Links, isPatchFileV1, matchParamPath, readV1 } from "../model/PatchFormatV1";
import { ModuleClass } from "../Modules/ModuleClass";
import { setControlerValue } from "../Modules/FaustInterface";
import { CompileFaust, PositionModule, Utilitary } from "../Utilitary";
import { PatchView } from "../view/PatchView";
import { StageScroll } from "../view/StageScroll";
import { RackView } from "../view/RackView";
import { adoptRacks, numberedName, RACK, Racks, RackState, readdressPresets } from "../model/Racks";
import { MenuItem, shortcut, showContextMenu } from "../view/ContextMenu";
import { rewrapModuleCode, unwrapModuleCode, userCode, userError, wrapModuleCode } from "../model/ModuleCode";
import { History } from "./History";
import { saveAs } from "file-saver";
import { normalizePatch, storedCode } from "../documents/DocumentFormat";
import { renameAddress, uniqueName } from "../model/Resources";
import { PortMeters } from "../view/PortMeters";
import { SceneView } from "./SceneView";
import { FailureBatch, LIMIT_LIKELY, MODULE_LIMIT, crossesWarning, listNames } from "../audio/ModuleLimit";

// The side of the sound card whose pair of channels this widget chooses, if it is one (model/AudioModules.ts).
const channelsOf = (c: { itemParam: any }): string | undefined => (c.itemParam?.meta ?? []).find((m: any) => m[CHANNELS_METADATA] !== undefined)?.[CHANNELS_METADATA];

// What is needed to recreate a module from a patch file (v1 or v2).
// A state of the scene for undo and redo (History): what the user can change.
export interface SnapshotModule {
    id: ModuleId; name: string; code: string; x: number; y: number; numInputs: number;
    channels?: number;                      // absent for one
    params: Record<string, number>;
    modulations: Array<{ widget: string; spec: ModulationSpec }>;
    view?: ModuleViewSettings;              // the Orbit and its size (the layout of its points is not undone)
}

export interface SceneSnapshot {
    modules: SnapshotModule[];
    connections: string[];                                      // "from:port>to:port", sorted
    resources?: ResourceFile[];                                 // the resources of the scene, by name
    racks?: RackState[];
}

// A module of a snapshot moved to the group `to` (a renamed resource, a copy made unique): its code wrapped
// in the new group, its parameters and modulations renamed.
function renameSnapshotModule(m: SceneSnapshot["modules"][number], resource: ResourceFile, to: string): void {
    var from = m.name;
    m.name = to;
    m.code = resource.wrapped ? wrapModuleCode(to, resource.code) : resource.code;
    if (!resource.wrapped) return;
    var params: Record<string, number> = {};
    for (var address in m.params) params[renameAddress(address, from, to)] = m.params[address];
    m.params = params;
    m.modulations = m.modulations.map((x) => ({ ...x, widget: renameAddress(x.widget, from, to) }));
}

// The view of each document (zoom and position of the stage), remembered by the browser.
const VIEW_KEY = "faustmodular:view:";
const VIEW_DELAY = 400;     // ms without change before it is written

function readView(id: string): { zoom: number; x: number; y: number } | null {
    try {
        var view = JSON.parse(localStorage.getItem(VIEW_KEY + id) ?? "null");
        return view && [view.zoom, view.x, view.y].every((v) => typeof v == "number" && isFinite(v)) && view.zoom > 0 ? view : null;
    } catch {
        return null;
    }
}

// The documents of the scene (documents/Documents.ts), once the storage is open.
export interface SceneDocuments {
    readonly dirty: boolean;
    readonly current: { id: string } | null;       // the open document
    changed(): void;                                // a new state of the scene (history)
    importPatch(json: string): Promise<boolean>;    // a patch file opened: a new document
    flush(): Promise<void>;                         // pending saves written
    codeEdited(previous: string, code: string, name: string): void;   // stored codes (DocumentFormat.storedCode)
    keepInScene(codes: string[]): Promise<void>;    // stored codes that make no user module
    updateInstance(id: string): Promise<string | null>;
    moduleCode(id: string): Promise<{ name: string; code: string } | null>;
    resourceRenamed(from: string, to: string): void;                    // told to faustcode
    openInFaustcode(name: string): Promise<"tab" | "window" | "blocked" | "unavailable">;
}

// The code of a new module (the context menu of the stage), to be written in faustcode.
const NEW_MODULE_CODE = `import("stdfaust.lib");

// A new module: write it in faustcode, each successful save (Cmd/Ctrl-S) updates it.
process = _;
`;

interface ModuleDescription {
    id: ModuleId;
    name: string;
    code: string;
    x: number;
    y: number;
    params: Record<string, number>;
    acc: AccMapping[];
    factory?: PrecompiledFactory;           // compiled from the effective code
    numInputs?: number;                     // audio inputs, needed with modulations
    channels?: number;                      // model/Channels.ts
    modulations?: Array<{ widget: string; spec: ModulationSpec }>;
    view?: ModuleViewSettings;              // the Orbit interface
    stopped?: string;                       // the stopped rack it is going to be put in
}

// The modules of the stopped racks of a file: module -> rack.
function stoppedIn(racks: RackState[] = []): Map<ModuleId, string> {
    var stopped = new Racks();
    stopped.replace(racks);
    return stopped.stopped();
}

export class Scene {
    isMute: boolean = false;
    // the speakers, the microphone, the volume (audio/SoundCard.ts)
    readonly soundCard: SoundCard;
    // ● Record of the transport (audio/Recorder.ts), once the timeline is ready
    recorder: Recorder | null = null;
    // faust-sync: the timeline shared with the other Faust applications of the browser, and its Timeline node
    // that feeds the reserved inputs of the modules (Documentation/FAUST-SYNC-SPEC.md)
    sync: SharedTimeline | null = null;
    // the MIDI keyboards, played by the MIDI to CV modules (asked for when the first one appears)
    midi = new MidiModules({
        modules: () => this.fModuleList,
        notify: (message) => { new Message(message) },
        messages: () => Utilitary.messageResource,
    });
    //-- Patch model and its audio rendering
    patch: Patch = new Patch();
    audioGraph: AudioGraph;
    patchView: PatchView;
    // The racks (Documentation/RACK-SPEC.md): where modules are side by side.
    readonly racks = new Racks();
    rackView: RackView;
    history: History;
    //-- Modules contained in the scene
    private fModuleList: ModuleClass[] = [];
    // Changes since the scene was opened or saved: opening another patch asks before losing them.
    private fModified = false;
    private fRecalling = 0;
    //-- Graphical Scene container
    sceneView: SceneView;
    sceneName: string = "Patch";
    // Set by the documents once the storage is open: the scene is then the open document.
    documents: SceneDocuments | null = null;
    //used to keep loading page when loading the two input and output default modules
    isInitLoading: boolean = true;

    //callback function to compile faust code from App
    compileFaust: (compile: CompileFaust) => Promise<void>

    constructor(identifiant: string, compileFaust: (compileFaust: CompileFaust) => Promise<void>, sceneView?: SceneView) {
        this.compileFaust = compileFaust;
        this.sceneView = new SceneView();
        this.sceneView.initNormalScene(this)
        this.integrateSceneInBody();
        this.audioGraph = new AudioGraph(Utilitary.audioContext, this.patch);
        this.soundCard = new SoundCard(Utilitary.audioContext, (state) => this.microphoneChanged(state));
        this.audioGraph.setStopped((id) => this.fStopped.get(id) ?? this.fBornStopped.get(id) ?? null);
        this.startSync();
        this.patch.subscribe(() => this.markModified());     // modules, connections, positions, code, modulations
        var svgCanvas = this.sceneView.fSceneContainer.querySelector("#svgCanvas") as SVGSVGElement;
        this.patchView = new PatchView(this.patch, svgCanvas, (id) => this.getModuleById(id), {
            allowedModes: (moduleId, widget) => this.allowedModesOf(moduleId, widget),
            modulate: (from, moduleId, widget, mode) => this.modulate(from, moduleId, widget, mode),
            getDepth: (moduleId, modulation) => this.getDepth(moduleId, modulation),
            setDepth: (moduleId, modulation, depth) => this.setDepth(moduleId, modulation, depth),
        });
        this.rackView = new RackView(this.sceneView.fStage, this.racks, {
            container: (id) => this.getModuleById(id)?.moduleView.getModuleContainer(),
            place: (id, x, y) => { var module = this.getModuleById(id); if (module) this.moveModule(module, x, y); },
            redraw: () => this.patchView.redrawAll(),
        }, {
            power: (id, on) => { this.step(() => this.racks.turn(id, on)) },
            rename: (id, name) => { this.step(() => this.racks.rename(id, name)) },
            presetStep: (id, step) => this.stepPreset(id, step),
            presetNew: (id) => { this.step(() => this.newPreset(id)) },
            presetMenu: (id, x, y) => this.presetMenu(id, x, y),
            unplug: (id) => { this.step(() => this.unplugModules(this.racks.get(id)?.modules ?? [])) },
            export: (id) => { this.exportRack(id) },
            duplicate: (id) => { this.duplicateModules(this.racks.get(id)?.modules ?? [], true, [id]) },
            remove: (id) => { this.deleteRack(id) },
            modified: (rack) => this.presetModified(rack),
            texts: () => {
                var t = Utilitary.messageResource;
                return { start: t.rackStart, stop: t.rackStop, rename: t.rackRename, presets: t.rackPresets, previous: t.rackPresetPrevious, next: t.rackPresetNext, add: t.rackPresetNew, unplug: t.rackUnplug, export: t.rackExport, duplicate: t.menuDuplicate, remove: t.rackDelete };
            },
        });
        this.patchView.attachRacks(this.racks, this.rackView);
        this.racks.subscribe(() => { this.updatePower(); this.markModified(); this.stageScroll?.update(); });
        this.patch.subscribe((event) => {
            if (event.type == "moduleRemoved") this.racks.forget(event.module.id);
            else if (event.type == "arityChanged") this.rackView.later();       // its rows of jacks, so its height
        });
        this.patch.subscribe((event) => { if (["moduleAdded", "moduleRemoved", "connectionAdded", "connectionRemoved"].includes(event.type)) this.checkMicrophone(); });
        // a pair of channels chosen
        document.getElementById("modules")!.addEventListener("change", (e) => {
            var module = this.getModuleById(this.patchView.moduleOf(e.target as HTMLElement) ?? "");
            if (module) this.showSoundCard(module);
        });
        Utilitary.hideFullPageLoading();
        this.isInitLoading = false;
        // a modulation whose last cable is removed is removed with it (once the change is complete)
        this.patch.subscribe((event) => {
            if (event.type == "connectionRemoved" && this.patch.getModule(event.connection.to.module)) {
                var modulation = this.patch.modulationAt(event.connection.to.module, event.connection.to.port);
                if (modulation) {
                    var id = event.connection.to.module;
                    queueMicrotask(() => this.pruneModulation(id, modulation!.id));
                }
            }
        });
        // the ports lit by their signal, discreetly (view/PortMeters.ts)
        this.portMeters = new PortMeters({
            meter: this.audioGraph,
            // nothing leaves a stopped module
            connections: () => this.patch.getConnections().filter((c) => !this.fStopped.has(c.from.module)),
            modules: () => this.patch.getModules().map((m) => m.id),
            roots: () => [...this.fModuleList.filter((m) => !this.fStopped.has(m.moduleId)).filter((m) => m.displays?.analysing || speakerOutputs(m.moduleFaust.getSource()) > 0).map((m) => m.moduleId)],
            container: (id) => this.getModuleById(id)?.moduleView.getModuleContainer(),
            running: () => Utilitary.audioContext.state == "running",
        });
        this.patch.subscribe(() => this.portMeters.changed());
        // selection rectangle on the empty stage, undo and redo
        this.patchView.attachStage(this.sceneView.fSceneContainer);
        // a drag near an edge scrolls the stage (view/AutoScroll.ts)
        this.patchView.pan = (dx, dy, keep) => this.setView(this.fView.zoom, this.fView.x + dx, this.fView.y + dy, keep);
        this.attachCommands(this.sceneView.fSceneContainer);
        // zoom (Ctrl/Cmd + wheel, pinch) around the pointer; the wheel alone moves the stage
        this.sceneView.fSceneContainer.addEventListener("wheel", (e) => {
            var target = e.target as HTMLElement;
            if (target.closest?.("#menuContainer, #dialogue, select, textarea")) return;
            e.preventDefault();
            if (e.ctrlKey || e.metaKey) {
                this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
            } else {
                // Shift: horizontally, for a mouse whose wheel only turns one way (some browsers already do it)
                var [dx, dy] = e.shiftKey && e.deltaX == 0 ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
                this.setView(this.fView.zoom, this.fView.x - dx, this.fView.y - dy);
            }
        }, { passive: false });
        // the scrollbars, the arrows of the keyboard, the hand (view/StageScroll.ts)
        this.stageScroll = new StageScroll(this.sceneView.fSceneContainer, {
            view: () => this.fView,
            pan: (dx, dy) => this.setView(this.fView.zoom, this.fView.x + dx, this.fView.y + dy),
            boxes: () => this.moduleBoxes(),
        });
        this.patch.subscribe(() => this.stageScroll!.update());
        this.setView(1, 0, 0);
        // the view of the document opened (documents/Documents.ts emits documentchange)
        document.addEventListener("documentchange", () => this.recallView());
        this.history = new History({
            capture: () => this.captureSnapshot(),
            restore: (state) => this.restoreSnapshot(state),
            changed: () => document.dispatchEvent(new CustomEvent("historychange")),
            settled: () => this.documents?.changed(),
        });
        this.history.reset();
        document.addEventListener("keydown", (e) => {
            var target = e.target as HTMLElement | null;
            if (target?.closest?.("input[type=text], input:not([type]), textarea, [contenteditable=true]")) return;
            var key = e.key.toLowerCase();
            // in an Orbit whose library of presets is open: the undo of the library (faust-orbit-ui)
            var orbit = target?.closest?.(".orbit-ui-root.orbit-ui-overlay-active") as HTMLElement | null;
            if (orbit && (e.ctrlKey || e.metaKey) && key == "z") {
                var owner = this.fModuleList.find((m) => m.orbit?.host === orbit);
                if (owner) {
                    e.preventDefault();
                    if (e.shiftKey) owner.orbit!.orbit.redoLibrary(); else owner.orbit!.orbit.undoLibrary();
                    return;
                }
            }
            if ((e.ctrlKey || e.metaKey) && key == "z") {
                e.preventDefault();
                if (e.shiftKey) this.redo(); else this.undo();
            } else if ((e.ctrlKey || e.metaKey) && key == "y") {
                e.preventDefault();
                this.redo();
            } else if ((e.ctrlKey || e.metaKey) && key == "d") {
                // duplicates the selected modules; with Shift, without the cables coming from outside
                e.preventDefault();
                var selection = this.patchView.getSelection(), rack = this.patchView.selectedRack;
                if (rack) this.duplicateModules(this.racks.get(rack)!.modules, !e.shiftKey, [rack]);
                else if (selection.length > 0) this.duplicateModules(selection, !e.shiftKey);
            }
        });
    }

    /*********************** ZOOM ***************************/
    // The stage (cables, modules) is shown at stage·zoom + (x, y): a view of the scene, not a change of
    // it (no history, not saved with the document). The browser remembers the view of each document
    // (localStorage, as the volume): opened again, a document is shown as it was left.

    static ZOOM_MIN = 0.2;
    static ZOOM_MAX = 3;
    private fView = { zoom: 1, x: 0, y: 0 };
    private stageScroll?: StageScroll;
    private fViewDocument: string | null = null;   // the document whose view is shown, and remembered
    private fViewTimer = 0;

    get view(): { zoom: number; x: number; y: number } {
        return { ...this.fView };
    }

    // `keepMagnified`: the magnified module stays so (a module moved magnified, while the stage scrolls under it).
    setView(zoom: number, x: number, y: number, keepMagnified = false): void {
        zoom = Math.min(Scene.ZOOM_MAX, Math.max(Scene.ZOOM_MIN, zoom));
        this.fView = { zoom, x, y };
        var stage = this.sceneView.fStage;
        stage.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
        // the stage covers the window whatever the zoom
        stage.style.width = (100 / zoom) + "%";
        stage.style.height = (100 / zoom) + "%";
        // the grid of the background follows
        document.body.style.backgroundSize = `${24 * zoom}px ${24 * zoom}px`;
        document.body.style.backgroundPosition = `${x}px ${y}px`;
        this.stageScroll?.update();
        if (!keepMagnified) this.patchView.magnifier.release(true);
        this.patchView.zoom = zoom;
        this.patchView.redrawAll();
        document.dispatchEvent(new CustomEvent("viewchange"));
        this.rememberView();
    }

    // The view of the open document, written once it stops changing (a zoom by the wheel is many steps).
    private rememberView(): void {
        var id = this.fViewDocument;
        if (!id) return;
        var view = { ...this.fView };
        window.clearTimeout(this.fViewTimer);
        this.fViewTimer = window.setTimeout(() => {
            try { localStorage.setItem(VIEW_KEY + id, JSON.stringify(view)); } catch { /* not kept */ }
        }, VIEW_DELAY);
    }

    // Another document is open: its view, if the browser remembers one (else the view stays).
    private recallView(): void {
        var id = this.documents?.current?.id ?? null;
        if (!id || id == this.fViewDocument) return;
        window.clearTimeout(this.fViewTimer);
        this.fViewDocument = id;
        var view = readView(id);
        if (view) this.setView(view.zoom, view.x, view.y);
    }

    // Zooms by a factor, the point under (clientX, clientY) staying in place.
    zoomAt(clientX: number, clientY: number, factor: number): void {
        var { zoom, x, y } = this.fView;
        var next = Math.min(Scene.ZOOM_MAX, Math.max(Scene.ZOOM_MIN, zoom * factor));
        var origin = this.sceneView.fSceneContainer.getBoundingClientRect();
        var px = clientX - origin.left, py = clientY - origin.top;
        this.setView(next, px - (px - x) * next / zoom, py - (py - y) * next / zoom);
    }

    // Zooms around the center of the window.
    zoomBy(factor: number): void {
        this.zoomAt(window.innerWidth / 2, window.innerHeight / 2, factor);
    }

    // The modules on the stage, and the racks.
    moduleBoxes(): Array<{ x: number; y: number; width: number; height: number }> {
        return this.fModuleList.map((m) => {
            var c = m.moduleView.getModuleContainer();
            return { x: m.moduleView.x, y: m.moduleView.y, width: c.offsetWidth, height: c.offsetHeight };
        }).concat(this.rackView.frames());
    }

    // Shows all the modules (at most at 100%), or these boxes of the stage.
    fit(boxes = this.moduleBoxes()): void {
        if (boxes.length == 0) { this.setView(1, 0, 0); return; }
        var left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y));
        var right = Math.max(...boxes.map((b) => b.x + b.width)), bottom = Math.max(...boxes.map((b) => b.y + b.height));
        var header = 50, margin = 30;
        var width = window.innerWidth - 2 * margin, height = window.innerHeight - header - 2 * margin;
        var zoom = Math.min(1, width / Math.max(1, right - left), height / Math.max(1, bottom - top));
        zoom = Math.max(Scene.ZOOM_MIN, zoom);
        this.setView(zoom, margin + (width - (right - left) * zoom) / 2 - left * zoom, header + margin + (height - (bottom - top) * zoom) / 2 - top * zoom);
    }

    // A point of the window in the coordinates of the stage (where to put a module dropped there).
    toStage(clientX: number, clientY: number): { x: number; y: number } {
        var origin = this.sceneView.fSceneContainer.getBoundingClientRect();
        return { x: (clientX - origin.left - this.fView.x) / this.fView.zoom, y: (clientY - origin.top - this.fView.y) / this.fView.zoom };
    }

    /*********************** UNDO / REDO ***************************/
    // See History. A state lists the modules (code, position, parameter values, modulations) and the connections.

    undo(): Promise<void> { return this.history.undo(); }
    redo(): Promise<void> { return this.history.redo(); }

    async captureSnapshot(): Promise<string> {
        await Promise.all(Array.from(this.fRecompilations.values()));
        await Promise.all(Array.from(this.fOperations));
        var snapshot: SceneSnapshot = { modules: [], connections: [] };
        snapshot.racks = this.racks.list();
        for (var state of this.patch.getModules()) {
            var module = this.getModuleById(state.id);
            var params: Record<string, number> = {};
            module?.moduleControles.forEach((c) => {
                var value = parseFloat(c.value);
                if (!isNaN(value)) params[c.itemParam.address] = value;
            });
            var remembered = module?.getInterfaceParams() ?? {};
            for (var address in remembered) {
                var depth = parseFloat(remembered[address]);
                if (!(address in params) && isDepthAddress(address) && !isNaN(depth) && depth != defaultDepthAt(address)) params[address] = depth;
            }
            var view = module?.viewSettings(false);
            snapshot.modules.push({
                id: state.id, name: state.name, code: state.code, ...this.storedPlace(state), numInputs: state.numInputs, ...(state.channels > 1 ? { channels: state.channels } : {}), params,
                modulations: state.modulations.map((m) => ({ widget: m.widget, spec: m.spec })),
                ...(view ? { view } : {}),
            });
        }
        // in the order of the ids: a module created again (undo of a removal) is not at the same place in the patch
        snapshot.modules.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
        snapshot.connections = this.patch.getConnections().map((c) => `${c.from.module}:${c.from.port}>${c.to.module}:${c.to.port}`).sort();
        this.syncResources();
        snapshot.resources = this.fResources.map((r) => ({ ...r })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        return JSON.stringify(snapshot);
    }

    // Brings the scene to a state: only what differs is changed (a parameter value does not
    // recompile anything; a module is recompiled when its code or its modulations differ).
    async restoreSnapshot(json: string): Promise<void> {
        var target: SceneSnapshot = JSON.parse(json);
        await Promise.all(Array.from(this.fRecompilations.values()));
        if (target.resources) this.fResources = target.resources.map((r) => ({ ...r }));
        var wanted = new Set(target.modules.map((m) => m.id));
        for (var module of this.fModuleList.slice()) {
            if (!wanted.has(module.moduleId)) module.deleteModule();
        }
        var stopped = stoppedIn(target.racks);
        for (var t of target.modules) {
            var existing = this.getModuleById(t.id);
            if (!existing) {
                await this.createModule({ id: t.id, name: t.name, code: t.code, x: t.x, y: t.y, params: t.params, acc: [], numInputs: t.numInputs, channels: t.channels, modulations: t.modulations, view: t.view, stopped: stopped.get(t.id) }, true);
                continue;
            }
            var state = this.patch.getModule(t.id)!;
            var sameModulations = JSON.stringify(state.modulations.map((m) => ({ widget: m.widget, spec: m.spec }))) == JSON.stringify(t.modulations);
            if (!sameModulations) {
                state.modulations.slice().forEach((m) => this.patch.removeModulation(t.id, m.id));
                t.modulations.forEach((m) => this.patch.addModulation(t.id, m.widget, m.spec));
            }
            var channels = t.channels ?? 1;
            if (state.code != t.code) {
                var compiled = await this.compileModuleCode(existing, t.name, t.code, undefined, channels);
                if (compiled) await existing.replaceDSP(compiled.factory, { name: t.name, code: t.code, channels: compiled.channels });
            } else if (!sameModulations || state.channels != channels) {
                await this.recompileModule(existing, channels);
            }
            this.restoreParams(existing, t.params);
            this.restoreView(existing, t.view);
            this.moveModule(existing, t.x, t.y);
            this.patchView.refreshModule(t.id);
        }
        var key = (c: Connection) => `${c.from.module}:${c.from.port}>${c.to.module}:${c.to.port}`;
        var wantedConnections = new Set(target.connections);
        this.patch.getConnections().filter((c) => !wantedConnections.has(key(c))).forEach((c) => this.patch.disconnect(c.id));
        var present = new Set(this.patch.getConnections().map(key));
        for (var k of target.connections) {
            if (present.has(k)) continue;
            var [from, to] = k.split(">").map((end) => { var i = end.lastIndexOf(":"); return { module: end.slice(0, i), port: Number(end.slice(i + 1)) }; });
            try {
                this.patch.connect(from, to);
            } catch (e) {
                console.warn(`undo/redo: connection ${k} not restored`, e);
            }
        }
        this.racks.replace(target.racks ?? []);
        this.settlePower();
        this.rackView.update();
        this.syncResources();
    }

    // Parameter values through the interface (what the user sees, and saves).
    private restoreParams(module: ModuleClass, params: Record<string, number>): void {
        for (var address in params) {
            var value = params[address];
            var controler = module.moduleControles.find((c) => c.itemParam.address == address);
            if (!controler || parseFloat(controler.value) == value) continue;
            var slider = controler.faustInterfaceView.slider;
            if (slider || controler.faustInterfaceView.checkbox) {
                // the value as it is (with a logarithmic scale, the position is not exact); a checkbox shown checked or not
                setControlerValue(controler, value, (a, v) => module.moduleFaust.getDSP().setParamValue(a, v));
            } else {
                controler.value = String(value);
                module.moduleFaust.getDSP().setParamValue(address, value);
            }
        }
        module.syncOrbit();
        this.showSoundCard(module);
    }

    // The Orbit interface of a module, or the classic one (an undo, a redo): its size; the layout of its
    // points stays as it is.
    private restoreView(module: ModuleClass, view: ModuleViewSettings | undefined): void {
        var orbit = view?.orbit;
        module.setOrbit(orbit ? { width: orbit.width, height: orbit.height } : null);
        module.setGraphLooks(view?.graphs);
        module.setColors(view?.colors);
        this.patch.updateModule(module.moduleId, { view: module.viewSettings(false) });
    }

    /*********************** ORBIT INTERFACE ***************************/
    // The Orbit interface (faust-orbit-ui) of the modules, in place of the classic one (ModuleClass.setOrbit).

    // Shows the Orbit of the modules, or their classic interface if they all show the Orbit.
    toggleOrbit(ids: ModuleId[]): void {
        var modules = ids.map((id) => this.getModuleById(id)).filter((m): m is ModuleClass => !!m && m.canShowOrbit());
        if (modules.length == 0) return;
        var classic = modules.every((m) => m.orbit);
        for (var module of modules) {
            module.setOrbit(classic ? null : { width: ORBIT_SIZE.width, height: ORBIT_SIZE.height });
            this.viewChanged(module);
        }
    }

    // The colours of the modules: that of their panel or of their caps; undefined, that of their program.
    setModuleColors(ids: ModuleId[], colors: ModuleColorSettings): void {
        for (var id of ids) {
            var module = this.getModuleById(id);
            if (!module) continue;
            module.setColors({ ...module.colors, ...colors });
            this.viewChanged(module);
        }
    }

    // The two rows of swatches of the menu of the modules. The first swatch, dashed, is the colour of the program.
    private colorItems(ids: ModuleId[]): MenuItem[] {
        var t = Utilitary.messageResource;
        var modules = ids.map((id) => this.getModuleById(id)).filter((m): m is ModuleClass => !!m);
        var row = <C extends PanelColor | KnobsColor>(key: "panel" | "knobs", label: string, names: C[], look: (name: C) => { fill: string; rim?: string }): MenuItem => {
            var declared = (modules[0]?.declaredColors[key] ?? names[0]) as C;
            var swatch = (name: C | undefined) => ({
                title: name === undefined ? t.colorOfProgram : t.colorNames[name], auto: name === undefined, ...look(name ?? declared),
                checked: () => modules.every((m) => m.colors[key] === name),
                action: () => this.setModuleColors(ids, { [key]: name }),
            });
            return { label, square: key == "panel", swatches: [swatch(undefined), ...names.map(swatch)] };
        };
        return [
            row("panel", t.colorPanel, PANEL_COLORS, (name) => ({ fill: panelVariables(name)["--mod-0"] ?? PANEL_GREYS.material["--mod-0"], rim: name == "gray" ? PANEL_GREYS.material["--mod-edge"] : PALETTE[name] })),
            row("knobs", t.colorKnobs, KNOBS_COLORS, (name) => ({ fill: name == "black" ? "#3e3f43" : PALETTE[name] })),
        ];
    }

    // The Orbit of a module shown, hidden or resized, its colours, or the look of one of its graphs (the patch, so the history), or the
    // layout of the points of its Orbit (saved with the document, not recorded by the history).
    viewChanged(module: ModuleClass): void {
        var state = this.patch.getModule(module.moduleId);
        if (!state) return;
        var view = module.viewSettings(false);
        if (JSON.stringify(state.view ?? null) != JSON.stringify(view ?? null)) {
            this.patch.updateModule(module.moduleId, { view });
        } else {
            this.markModified();
        }
        this.patchView.refreshModule(module.moduleId);
    }

    // The place of a module as it is saved: in a rack, that of the rack, its own being computed (Documentation/RACK-SPEC.md,
    // K4) from sizes that depend on the browser.
    private storedPlace(state: { id: ModuleId; x: number; y: number }): { x: number; y: number } {
        var rack = this.racks.rackOf(state.id);
        return rack ? { x: rack.x, y: rack.y } : { x: state.x, y: state.y };
    }

    moveModule(module: ModuleClass, x: number, y: number): void {
        var view = module.moduleView;
        if (view.x == x && view.y == y) return;
        view.x = x;
        view.y = y;
        view.getModuleContainer().style.left = x + "px";
        view.getModuleContainer().style.top = y + "px";
        this.patch.updateModule(module.moduleId, { x, y });
        this.patchView.redrawModule(module.moduleId);
    }

    getSceneContainer(): HTMLDivElement { return this.sceneView.fSceneContainer; }

    // The reserved inputs and outputs of the modules: the shared timeline of faust-sync (its Timeline node), the microphone,
    // the speakers. The modules created before the Timeline node is ready get its inputs once it is.
    private startSync(): void {
        var sourceOf = (id: ModuleId) => this.getModuleById(id)?.moduleFaust.getSource() ?? "";
        this.audioGraph.setReserved((id) => {
            var code = sourceOf(id), silent = this.soundCard.silence;
            return [
                ...syncInputs(code).map((output) => this.sync?.output ? { source: this.sync.output, output } : { source: silent, output: 0 }),
                ...Array.from({ length: microphoneInputs(code) }, (_, output) => ({ source: this.soundCard.microphone, output })),
            ];
        }, (id) => {
            var count = speakerOutputs(sourceOf(id));
            return count > 0 ? { target: this.soundCard.speakers, count } : null;
        });
        var context = Utilitary.audioContext as AudioContext;
        if (!context?.audioWorklet) return;
        var sync = new SharedTimeline(context, "faustmodular");
        sync.start().then(() => {
            this.sync = sync;
            this.audioGraph.refreshReserved();
            // the modules that read the timeline, created before: their gates watched (diagnosis)
            this.fModuleList.forEach((m) => {
                const node = m.moduleId !== undefined ? this.audioGraph.getNode(m.moduleId) : undefined;
                if (node && syncInputs(m.moduleFaust.getSource()).length > 0) sync.probe(node);
            });
            document.dispatchEvent(new CustomEvent("syncready"));
        }).catch((e) => console.warn("faust-sync unavailable:", e));
    }

    /*********************** MUTE/UNMUTE SCENE ***************************/
    // By the gain of the volume (audio/MasterVolume.ts): the audio keeps running, the volume is kept.
    muteScene(): void {
        this.masterVolume.setMuted(true);
        this.isMute = true;
    }
    unmuteScene(): void {
        this.masterVolume.setMuted(false);
        this.isMute = false;
    }

    /******************** HANDLE MODULES IN SCENE ************************/
    getModules(): ModuleClass[] { return this.fModuleList; }

    // Registers a module whose DSP is created: adds it to the patch, the audio graph and the view.
    // `modulations`: those of the effective code the DSP was compiled from (recalled modules). `stopped`: the stopped rack
    // it is going to be put in (settlePower).
    addModule(module: ModuleClass, modulations: Array<{ widget: string; spec: ModulationSpec }> = [], id?: ModuleId, stopped?: string, channels: number = 1): void {
        var dsp = module.moduleFaust.getDSP();
        var state = this.patch.addModule({
            id,
            name: module.moduleFaust.getName(),
            code: module.moduleFaust.getSource(),
            x: module.moduleView.x,
            y: module.moduleView.y,
            numInputs: dsp.getNumInputs() - modulations.length - reservedInputs(module.moduleFaust.getSource()),
            numOutputs: dsp.getNumOutputs() - speakerOutputs(module.moduleFaust.getSource()),
            channels,
            modulations,
        });
        module.moduleId = state.id;
        // in the list before its node: the graph asks for its reserved inputs (startSync)
        this.fModuleList.push(module);
        if (stopped !== undefined) this.fBornStopped.set(state.id, stopped);
        this.audioGraph.setNode(state.id, dsp);
        if (syncInputs(module.moduleFaust.getSource()).length > 0) this.sync?.probe(dsp);
        this.patchView.addModule(module);
        this.showSoundCard(module);
        this.midi.moduleAdded(module);          // a MIDI to CV module: the MIDI devices asked for (once)
        this.fReserved.delete(module.moduleFaust.getName());
        this.syncResources();
        if (this.fRecalling == 0) this.checkModuleLimit(this.fModuleList.length - 1);
    }

    removeModule(module: ModuleClass): void {
        var index = this.fModuleList.indexOf(module);
        if (index >= 0) {
            this.fModuleList.splice(index, 1);
        }
        if (module.moduleId !== undefined && this.patch.getModule(module.moduleId)) {
            this.patch.removeModule(module.moduleId);
        }
        if (index >= 0 && !module.audioFailed) this.retryFailed();
    }

    /******************** THE LIMIT OF MODULES ************************/
    // A tab runs about 120 Faust modules (audio/ModuleLimit.ts): past it, the audio of a module fails. The
    // modules whose audio failed are reported together; near the limit, a warning; a module removed lets a
    // silent one start again.

    private fFailures = new FailureBatch((names) => {
        var t = Utilitary.messageResource;
        var count = this.fModuleList.length;
        var text = t.audioFailed.replace("{names}", listNames(names, (n) => t.audioFailedOthers.replace("{count}", String(n))));
        text += " " + (count >= LIMIT_LIKELY
            ? t.audioFailedLimit.replace("{modules}", String(count)).replace("{limit}", String(MODULE_LIMIT))
            : t.audioFailedOther);
        new Message(text, undefined, 20000);
    });

    private fLimitTimer = 0;

    reportAudioFailure(module: ModuleClass): void {
        this.fFailures.add(module.moduleFaust.getName());
    }

    // The number of modules goes from `before` to now: the warning when it enters the band, unless modules
    // are already silent (their message says more).
    private checkModuleLimit(before: number): void {
        var count = this.fModuleList.length;
        if (!crossesWarning(before, count) || this.fModuleList.some((m) => m.audioFailed)) return;
        new Message(Utilitary.messageResource.moduleLimitWarning.replace("{modules}", String(count)).replace("{limit}", String(MODULE_LIMIT)), undefined, 15000);
    }

    // A module was removed: the first silent module starts again (one module removed, one memory given back).
    private retryFailed(): void {
        if (this.fRecalling > 0) return;
        var silent = this.fModuleList.find((m) => m.audioFailed);
        if (silent) void silent.retryAudio();
    }

    // Called once a module has a new DSP (recompilation). Returns the connections removed
    // because their ports no longer exist.
    // `replaced` receives nothing: it is called when the previous DSP of the module, crossfaded with the
    // new one (AudioGraph), can be destroyed.
    updateModuleDSP(module: ModuleClass, replaced?: () => void, channels?: number): Connection[] {
        var dsp = module.moduleFaust.getDSP();
        // the DSP is compiled from the effective code: its first inputs are the audio inputs
        var modulations = this.patch.getModule(module.moduleId)!.modulations.length;
        var source = module.moduleFaust.getSource();
        var removed = this.patch.setArity(module.moduleId, dsp.getNumInputs() - modulations - reservedInputs(source), dsp.getNumOutputs() - speakerOutputs(source), channels);
        this.patch.updateModule(module.moduleId, { name: module.moduleFaust.getName(), code: module.moduleFaust.getSource() });
        this.audioGraph.setNode(module.moduleId, dsp, replaced);
        if (syncInputs(source).length > 0) this.sync?.probe(dsp);
        this.showSoundCard(module);
        this.patchView.colourCables();          // its outputs may have other names
        return removed;
    }

    // The module bound to a module of the patch.
    getModuleById(id: ModuleId): ModuleClass | undefined {
        return this.fModuleList.find((m) => m.moduleId == id);
    }

    /*******************************  PUBLIC METHODS  **********************************/

    integrateSceneInBody(): void {
        document.body.appendChild(this.sceneView.fSceneContainer);
    }

    /*************** AUDIO INPUTS AND OUTPUTS ***************************/
    // The modules that read the microphone or write to the speakers (model/AudioModules.ts), and what they are connected to
    // (audio/SoundCard.ts).

    get masterVolume(): MasterVolume { return this.soundCard.volume; }
    get microphoneState(): MicrophoneState { return this.soundCard.state; }
    // Whether the microphone is open (a recording notes it: the recipe does not replay it).
    get microphoneOn(): boolean { return this.soundCard.state == "on"; }

    // The entry of the context menu of a module to publish it to a store (FileMenu.publishItem, set by Main.ts).
    publishMenuItem: ((label: string, publish: (store: string) => void, enabled: boolean) => MenuItem) | null = null;

    private readsMicrophone(state: { code: string } | undefined): boolean {
        return !!state && microphoneInputs(state.code) > 0;
    }

    // The microphone is open while the signal of a module that reads it goes somewhere: a cable leaves the module, or it
    // sends to the speakers itself; not for a module of a stopped rack.
    private checkMicrophone(): void {
        this.soundCard.want(this.patch.getModules().some((m) => this.readsMicrophone(m) && !this.fStopped.has(m.id) && !this.fBornStopped.has(m.id) && (speakerOutputs(m.code) > 0 || this.patch.connectionsFrom(m.id).length > 0)));
    }

    private microphoneChanged(state: MicrophoneState): void {
        if (state == "refused") new Message(Utilitary.messageResource.errorGettingAudioInput);
        this.fModuleList.forEach((m) => this.showSoundCard(m));
    }

    // On the modules connected to the sound card: the state of the microphone (refused, a click asks for it again), and the
    // channels the sound card does not have, that cannot be chosen; the module is outlined if one of them was.
    private showSoundCard(module: ModuleClass): void {
        var container = module.moduleView.fModuleContainer, code = module.moduleFaust.getSource();
        var t = Utilitary.messageResource, title = "";
        if (microphoneInputs(code) > 0) {
            container.dataset.microphone = this.soundCard.state;
            if (this.soundCard.state == "refused") title = t.microphoneRefused;
            container.onclick = (e) => { if (!(e.target as HTMLElement).closest(".port, .content")) this.soundCard.retry(); };
        } else if (container.dataset.microphone) {
            delete container.dataset.microphone;
            container.onclick = null;
        }
        var absent = false;
        for (var c of module.moduleControles) {
            var side = channelsOf(c);
            var channels = side == "speakers" ? this.soundCard.outputs : side == "microphone" ? this.soundCard.inputs : null;
            if (!side) continue;
            var select = c.faustInterfaceView.group?.querySelector("select.choice-menu") as HTMLSelectElement | null;
            if (select) Array.from(select.options).forEach((o, k) => { o.disabled = k > 0 && channels !== null && 2 * k >= channels; });
            if (channels !== null && parseFloat(c.value) > 0 && 2 * parseFloat(c.value) >= channels) absent = true;
        }
        if (absent) title = t.channelsAbsent;
        container.classList.toggle("channels-absent", absent);
        if (module.audioFailed) return;
        if (title) container.title = title; else container.removeAttribute("title");
    }

    // The channels of the speakers that receive something (2 at least, those of the device at most): what a recording keeps.
    usedChannels(): number {
        var used = 2;
        for (var module of this.fModuleList) {
            var sent = speakerOutputs(module.moduleFaust.getSource());
            if (sent == 0) continue;
            var choice = module.moduleControles.find((c) => channelsOf(c) == "speakers");
            used = Math.max(used, choice ? 2 * (parseFloat(choice.value) || 0) + 2 : sent);
        }
        return Math.min(this.soundCard.outputs, used);
    }

    // The scene emptied by the user: a new one, with its Output, in one step of the history.
    emptyScene(): Promise<void> {
        return this.operation(async () => {
            this.clearScene();
            this.fResources = newScene("", this.outputPlace()).resources!;
            await this.recallModules(parsePatchV2(newScene("", this.outputPlace())).patch.getModules(), [], true);
        });
    }

    /*********************** SAVE/RECALL SCENE ***************************/

    // Copies into the patch model what lives in the modules: position, name, code, parameter
    // values, accelerometer mappings and (if isPrecompiled) the compiled factory.
    updatePatchFromModules(isPrecompiled: boolean): void {
        for (var module of this.fModuleList) {
            // values of the interface (what the user sees): getParamValue reads the AudioParam of an
            // AudioWorklet node, which may lag behind (e.g. a value set while the context is suspended)
            var params = this.moduleParams(module);
            var acc: AccMapping[] = module.moduleControles.map((controler) => {
                var slider = controler.accelerometerSlider;
                return { address: slider.address, axis: slider.axis, curve: slider.curve, amin: slider.amin, amid: slider.amid, amax: slider.amax, enabled: slider.isEnabled };
            });
            // exact coordinates (style.left/top are read back rounded to 3 decimals)
            this.patch.updateModule(module.moduleId, {
                name: module.moduleFaust.getName(),
                code: module.moduleFaust.getSource(),
                x: module.moduleView.x,
                y: module.moduleView.y,
                params,
                acc,
                factory: isPrecompiled ? this.exportFactory(module.moduleFaust.factory) : undefined,
                view: module.viewSettings(true),
            });
        }
    }

    private exportFactory(factory: FaustDspFactory): PrecompiledFactory {
        const { code, json, poly, shaKey } = factory;
        return { code: encodeFactoryCode(code), json: JSON.parse(json), poly, shaKey };
    }

    // The parameter values of a module, as its interface shows them, and the depths it remembers
    // for widgets no longer modulated (model/Modulation.ts, isDepthAddress), unless it is the default
    // one (a modulation made and undone leaves the module as it was).
    private moduleParams(module: ModuleClass): Record<string, number> {
        var dsp = module.moduleFaust.getDSP();
        var shown = new Map<string, number>();
        module.moduleControles.forEach((c) => {
            var value = parseFloat(c.value);
            if (!isNaN(value)) shown.set(c.itemParam.address, value);
        });
        var params: Record<string, number> = {};
        for (var path of dsp.getParams() ?? []) {
            params[path] = shown.get(path) ?? dsp.getParamValue(path);
        }
        var remembered = module.getInterfaceParams();
        for (var address in remembered) {
            var value = parseFloat(remembered[address]);
            if (!(address in params) && isDepthAddress(address) && !isNaN(value) && value != defaultDepthAt(address)) params[address] = value;
        }
        return params;
    }

    // The scene as a patch file, without changing the patch model (the documents save it at every
    // step of the history): the values shown by the interface, the code of the modules, and the
    // positions of the model (those the history records).
    describePatch(): PatchFileV2 {
        var modules: ModuleFileV2[] = [];
        for (var state of this.patch.getModules()) {
            var base = { id: state.id, kind: "faust" as const, inputs: state.numInputs, outputs: state.numOutputs, ...(state.channels > 1 ? { channels: state.channels } : {}) };
            var module = this.getModuleById(state.id);
            if (!module) continue;
            var params = this.moduleParams(module);
            var acc: AccMapping[] = module.moduleControles.map((controler) => {
                var slider = controler.accelerometerSlider;
                return { address: slider.address, axis: slider.axis, curve: slider.curve, amin: slider.amin, amid: slider.amid, amax: slider.amax, enabled: slider.isEnabled };
            });
            var file: ModuleFileV2 = { ...base, name: module.moduleFaust.getName(), code: module.moduleFaust.getSource(), ...this.storedPlace(state), params, acc };
            if (state.modulations.length > 0) file.modulations = state.modulations.map((m) => ({ widget: m.widget, ...m.spec }));
            var view = module.viewSettings(true);
            if (view) file.view = view;
            modules.push(file);
        }
        var racks = this.racks.list();
        return {
            format: PATCH_FORMAT,
            version: patchVersion(modules),
            sceneName: this.sceneName,
            modules,
            connections: this.patch.getConnections().map((c) => ({ from: { ...c.from }, to: { ...c.to } })),
            resources: this.fResources.map((r) => ({ ...r })),
            ...(racks.length > 0 ? { racks } : {}),
        };
    }

    // Saves the scene as a version 2 patch file (JSON string).
    // isPrecompiled is used to save or not the compiled wasm code
    saveScene(isPrecompiled: boolean): string {
        this.updatePatchFromModules(isPrecompiled);
        return JSON.stringify(serializePatch(this.patch, this.sceneName, isPrecompiled, this.fResources, this.racks.list()));
    }

    // A change the patch model does not see (a parameter value).
    markModified(): void {
        if (this.fRecalling == 0) {
            this.fModified = true;
            this.fRevision++;
            this.history?.touch();
            this.rackView?.settingsChanged();
        }
    }

    // Grows with every change of the scene (the assistant: src/remote/Commands.ts).
    private fRevision = 0;
    get revision(): number { return this.fRevision; }

    markSaved(): void {
        this.fModified = false;
    }

    // Work that opening another patch would lose (an empty scene has none). With documents: the
    // open document differs from its committed copy (nothing is lost, it has a working copy).
    hasUnsavedChanges(): boolean {
        if (this.documents) return this.documents.dirty;
        return this.fModified && (this.fModuleList.length > 0 || this.patch.getConnections().length > 0);
    }

    private confirmReplace(): Promise<boolean> {
        return new Promise((resolve) => {
            new Confirm(Utilitary.messageResource.confirmReplaceScene, (close) => { close(); resolve(true); }, () => resolve(false));
        });
    }

    /******************** RESOURCES ********************/
    // Documentation/SCENE-RESOURCES-SPEC.md: the modules are instances of resources (a name, the user's code,
    // a provenance). The name of a resource is the name of its instances (their Faust group), and all its
    // instances have its code (R1); a resource may have no instance (the family "This scene" of the
    // Modules menu). Editing the code of a module edits its resource: all its instances follow (R4).

    // the ports lit by their signal (view/PortMeters.ts)
    portMeters!: PortMeters;

    private fResources: ResourceFile[] = [];
    private fReserved = new Map<string, string>();      // names given to modules being created -> their code

    getResources(): ResourceFile[] {
        this.syncResources();
        return this.fResources.map((r) => ({ ...r }));
    }

    // The instances of a resource.
    instancesOf(name: string): ModuleClass[] {
        return this.fModuleList.filter((m) => m.moduleFaust.getName() == name);
    }

    // The table follows the modules: each module has its resource, with the module's code (the modules are
    // the truth: a code just edited); the provenance and the resources without instance are kept.
    private syncResources(): void {
        var byName = new Map(this.fResources.map((r) => [r.name, r]));
        for (var module of this.fModuleList) {
            var name = module.moduleFaust.getName();
            var { code, wrapped } = storedCode(name, module.moduleFaust.getSource());
            var resource = byName.get(name);
            if (!resource) {
                resource = { name, code, wrapped, provenance: { kind: "none" } };
                this.fResources.push(resource);
                byName.set(name, resource);
            } else if (resource.code != code || resource.wrapped != wrapped) {
                resource.code = code;
                resource.wrapped = wrapped;
            }
        }
    }

    // The name a new module of this code gets: that of a resource of the same code and of this name (or of
    // this name suffixed: VCO-2), whose instance it becomes; otherwise a name not taken.
    resourceNameFor(name: string, code: string): string {
        this.syncResources();
        var family = new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(-\\d+)?$");
        var same = this.fResources.find((r) => r.code == code && family.test(r.name))
            ?? Array.from(this.fReserved).map(([n, c]) => ({ name: n, code: c })).find((r) => r.code == code && family.test(r.name));
        if (same) return same.name;
        var given = uniqueName(name, [...this.fResources.map((r) => r.name), ...this.fReserved.keys()]);
        this.fReserved.set(given, code);
        return given;
    }

    // A module coming from elsewhere (pasted, maybe from another scene): an instance of the resource of the same
    // name and code, or of a new resource, renamed if its name is taken by another code (its group, its
    // addresses).
    private adoptModule(m: ModuleFileV2): ModuleFileV2 {
        var { code, wrapped } = storedCode(m.name, m.code);
        if (!wrapped) return m;
        var name = this.resourceNameFor(m.name, code);
        if (name == m.name) return m;
        var renamed: ModuleFileV2 = {
            ...m, name, code: wrapModuleCode(name, code),
            params: Object.fromEntries(Object.entries(m.params).map(([address, value]) => [renameAddress(address, m.name, name), value])),
            acc: m.acc.map((x) => ({ ...x, address: renameAddress(x.address, m.name, name) })),
        };
        if (m.modulations) renamed.modulations = m.modulations.map((x) => ({ ...x, widget: renameAddress(x.widget, m.name, name) }));
        delete renamed.factory;
        return renamed;
    }

    // A resource without instance removed from the scene (the family "This scene").
    removeResource(name: string): void {
        if (this.instancesOf(name).length > 0) return;
        this.fResources = this.fResources.filter((r) => r.name != name);
        this.markModified();
    }

    // A change of the resources through the history: the snapshot edited, then restored, as one step.
    private async editResources(edit: (snapshot: SceneSnapshot) => string | null): Promise<string | null> {
        await this.history.flush();
        var snapshot: SceneSnapshot = JSON.parse(await this.captureSnapshot());
        var error = edit(snapshot);
        if (error) return error;
        await this.restoreSnapshot(JSON.stringify(snapshot));
        this.history.touch();
        await this.history.flush();
        return null;
    }

    // An edit of the assistant (src/remote): `plan` computes the state wanted from the present one, at once; `finish` completes it
    // (the places that depend on the sizes of the new modules). One step of the history, whatever its duration; what the user
    // changed just before is a step of its own. If what is reached is not what was wanted, the scene goes back to where it was.
    async transform(plan: (snapshot: SceneSnapshot) => SceneSnapshot, finish: () => void): Promise<{ before: string; after: string }> {
        await this.history.flush();
        var before = await this.captureSnapshot();
        var target = plan(JSON.parse(before));
        var reached = false;
        await this.operation(async () => {
            await this.restoreSnapshot(JSON.stringify(target));
            var modules = target.modules.map((m) => m.id).sort().join(), connections = target.connections.slice().sort().join();
            reached = this.patch.getModules().map((m) => m.id).sort().join() == modules
                && target.modules.every((m) => this.patch.getModule(m.id)!.code == m.code && this.patch.getModule(m.id)!.modulations.length == m.modulations.length
                    && this.patch.getModule(m.id)!.channels == (m.channels ?? 1))
                && this.patch.getConnections().map((c) => `${c.from.module}:${c.from.port}>${c.to.module}:${c.to.port}`).sort().join() == connections;
            if (reached) finish(); else await this.restoreSnapshot(before);
        });
        this.history.touch();
        await this.history.flush();
        if (!reached) throw new Error("the scene could not be brought to the state wanted");
        return { before, after: this.history.current ?? "" };
    }

    // Renames a resource: its instances change group, their parameters and modulations follow.
    renameResource(from: string, to: string): Promise<string | null> {
        to = to.trim();
        if (!to || to == from) return Promise.resolve(null);
        if (/["\\]/.test(to)) return Promise.resolve(Utilitary.messageResource.resourceNameInvalid);
        if (this.fResources.some((r) => r.name == to)) return Promise.resolve(Utilitary.messageResource.resourceNameTaken.replace("{name}", to));
        return this.editResources((snapshot) => {
            var resource = snapshot.resources!.find((r) => r.name == from);
            if (!resource) return "unknown resource";
            for (var m of snapshot.modules.filter((m) => m.name == from)) {
                renameSnapshotModule(m, resource, to);
                snapshot.racks = readdressPresets(snapshot.racks ?? [], m.id, (a) => renameAddress(a, from, to));
            }
            resource.name = to;
            this.documents?.resourceRenamed(from, to);
            return null;
        });
    }

    // Gives a module a resource of its own (a copy of its resource, under a free name), for it to diverge.
    makeUnique(module: ModuleClass): Promise<string | null> {
        var from = module.moduleFaust.getName();
        var id = module.moduleId;
        return this.editResources((snapshot) => {
            var resource = snapshot.resources!.find((r) => r.name == from);
            var m = snapshot.modules.find((x) => x.id == id);
            if (!resource || !m) return "unknown module";
            var copy = { ...resource, name: uniqueName(from, snapshot.resources!.map((r) => r.name)) };
            snapshot.resources!.push(copy);
            renameSnapshotModule(m, resource, copy.name);
            snapshot.racks = readdressPresets(snapshot.racks ?? [], m.id, (a) => renameAddress(a, from, copy.name));
            return null;
        });
    }

    // Removes every module, connection and rack.
    clearScene(): void {
        this.fResources = [];
        this.racks.replace([]);
        var modules = this.getModules();
        while (modules.length != 0) {
            modules[0].deleteModule();      // removes it from the list and from the patch
        }
        this.sceneName = "Patch";
    }

    // Opens a patch file (version 1, 2 or 3). With documents, it becomes a new document (the open
    // one keeps its copies); otherwise it replaces the scene, after confirmation if it was modified.
    // The file of a rack is added to the scene, at a point of the stage.
    async recallScene(json: string | null, at?: { x: number; y: number }): Promise<void> {
        if (await this.openRack(json, at)) return;
        if (json != null && this.documents) {
            await this.documents.importPatch(json);
            return;
        }
        await this.replaceScene(json, { confirm: true });
    }

    // Replaces the scene by a patch file. A file that cannot be read leaves the scene as it is
    // (false). keepIds: the modules keep the ids of the file (documents).
    async replaceScene(json: string | null, options: { confirm?: boolean; keepIds?: boolean } = {}): Promise<boolean> {
        if (json == null) {
            Utilitary.hideFullPageLoading();
            new Message(Utilitary.messageResource.errorLoading);
            return false;
        }
        var replaced = false;
        var warnings: string[] = [];
        try {
            var data: unknown = JSON.parse(json);
            // the file is read whole before the scene is cleared
            var recall: () => Promise<string[]>;
            if (isPatchFileV2(data)) {
                // the modules are instances of resources: those of the same name have the same code
                var v2 = parsePatchV2(normalizePatch(withAudioModules(data as PatchFileV2, { input: this.inputPlace(), output: this.outputPlace() })));
                recall = () => this.recallV2(v2, options.keepIds ?? false);
            } else if (isPatchFileV1(data)) {
                var v1 = readV1(data);
                recall = () => this.recallV1(v1);
            } else {
                throw new Error("unknown patch format");
            }
            if (options.confirm && this.hasUnsavedChanges()) {
                Utilitary.hideFullPageLoading();
                if (!(await this.confirmReplace())) return false;
                Utilitary.showFullPageLoading();
            }
            this.fRecalling++;
            try {
                this.clearScene();
                warnings = await recall();
                replaced = true;
                // the failures of the processors come a moment after the modules: the warning after them, once
                // (a scene opened just after another: the check of the last one)
                window.clearTimeout(this.fLimitTimer);
                this.fLimitTimer = window.setTimeout(() => this.checkModuleLimit(0), 1000);
            } finally {
                this.fRecalling--;
                this.fModified = false;     // a scene just opened has nothing to save
                this.history.reset();       // nor anything to undo
            }
        } catch (e) {
            console.error(e);
            new Message(Utilitary.messageResource.errorJsonCorrupted + " : " + e);
        }
        if (warnings.length > 0) {
            warnings.forEach((w) => console.warn(w));
            new Message(warnings.join("\n"));
        }
        if (replaced && !this.documents) document.dispatchEvent(new CustomEvent("updatename"));
        Utilitary.hideFullPageLoading();
        return replaced;
    }

    private async recallV2({ patch: file, sceneName, resources, racks }: ReturnType<typeof parsePatchV2>, keepIds: boolean): Promise<string[]> {
        this.sceneName = sceneName;
        this.fResources = (resources ?? []).map((r) => ({ ...r }));
        var warnings: string[] = [];
        var ids = await this.recallModules(file.getModules(), warnings, keepIds, stoppedIn(racks));
        for (var c of file.getConnections()) {
            var from = ids.get(c.from.module);
            var to = ids.get(c.to.module);
            if (from === undefined || to === undefined) {
                warnings.push(`connection ${c.from.module}:${c.from.port} -> ${c.to.module}:${c.to.port}: unknown module, connection dropped`);
                continue;
            }
            try {
                this.patch.connect({ module: from, port: c.from.port }, { module: to, port: c.to.port });
            } catch (e) {
                warnings.push(`connection ${c.from.module}:${c.from.port} -> ${c.to.module}:${c.to.port}: ${(e as Error).message}, connection dropped`);
            }
        }
        this.racks.replace(adoptRacks(racks, (id) => ids.get(id), warnings));
        this.settlePower();
        return warnings;
    }

    private async recallV1(draft: ReturnType<typeof readV1>): Promise<string[]> {
        if (draft.sceneName) {
            this.sceneName = draft.sceneName;
        }
        var warnings = [...draft.warnings];
        var ids = await this.recallModules([...draft.modules, ...v1AudioModules(draft.links, draft.modules.map((m) => m.name), { input: this.inputPlace(), output: this.outputPlace() })], warnings);
        warnings.push(...connectV1Links(this.patch, draft.links, (id) => ids.get(id)));
        return warnings;
    }

    // Creates the modules (in sequence) and returns the map: id in the file -> id in the patch.
    private async recallModules(descriptions: ModuleDescription[], warnings: string[], keepIds: boolean = false, stopped?: Map<ModuleId, string>): Promise<Map<ModuleId, ModuleId>> {
        var ids = new Map<ModuleId, ModuleId>();
        for (var description of descriptions) {
            // the first Output keeps its id, in all the scenes
            var module = await this.createModule({ ...description, stopped: stopped?.get(description.id) }, keepIds || (description.id == OUTPUT_ID && !this.patch.getModule(OUTPUT_ID)));
            if (module) {
                ids.set(description.id, module.moduleId);
            } else {
                warnings.push(`module ${description.id} (${description.name}) could not be created`);
            }
        }
        return ids;
    }

    private async importFactory(factory: PrecompiledFactory): Promise<FaustDspFactory | null> {
        const { code, json, poly, shaKey } = factory;
        const [factories] = await faustWasmEnv.faustwasm.FaustCompiler.importDSPFactories(JSON.stringify({ [shaKey]: { code, json, poly } }));
        return factories.get(shaKey) ?? null;
    }

    private async compile(name: string, code: string, x: number, y: number, onError?: (error: string) => void): Promise<FaustDspFactory | null> {
        var result: FaustDspFactory | null = null;
        await this.compileFaust({ name, sourceCode: code, x, y, onError, callback: (factory) => { result = factory } });
        return result;
    }

    /*********************** WIDGET MODULATIONS ***************************/
    // See model/Modulation.ts and Documentation/widget-modulation/PLAN.md.

    private fRecompilations = new Map<ModuleId, Promise<boolean>>();
    // operations of several steps (a duplication): a history step waits for them, so that they make one
    private fOperations = new Set<Promise<unknown>>();

    /*********************** DUPLICATION, CLIPBOARD ***************************/
    // Offset of the copies from the originals (stage px).
    static DUPLICATE_OFFSET = 40;
    static RACK_OFFSET = 24;                    // between a rack and its copy, under it

    // Duplicates modules with their code, their settings (modulation depths included) and their
    // modulations, offset down and to the right; the copies become the selection. The connections
    // between the duplicated modules are duplicated; with `withInputs`, the connections coming from
    // other modules (audio inputs, modulation sources) too, so that the copy is fed as the original.
    // The outputs to other modules are not: the copy would double their signal. A modulation left
    // without any source is not duplicated. Undone in one step.
    // In a rack, the copy of a module comes on its right; the copy of a rack, or of all its modules, is a rack under it.
    duplicateModules(ids: ModuleId[], withInputs: boolean = true, racks: string[] = []): Promise<ModuleId[]> {
        return this.operation(async () => {
            var fragment = await this.fragment(ids, withInputs, racks);
            if (!fragment) {
                // a rack without modules
                for (var id of racks) this.racks.create(this.racks.get(id)!.x, this.racks.get(id)!.y + this.rackView.frame(id)!.height + Scene.RACK_OFFSET);
                return [];
            }
            var copied = fragment.racks ?? [];
            var below = copied.length > 0 ? Math.max(...copied.map((r) => this.rackView.frame(r.id)!.height)) + Scene.RACK_OFFSET : 0;
            var copies = await this.insertFragment(fragment, below ? 0 : Scene.DUPLICATE_OFFSET, below || Scene.DUPLICATE_OFFSET, this.racks.stopped());
            for (var [original, copy] of copies) {
                var rack = this.racks.rackOf(original);
                if (rack && !copied.some((r) => r.id == rack!.id)) this.racks.insert(rack.id, rack.modules.indexOf(original) + 1, [copy]);
            }
            this.settlePower();
            return Array.from(copies.values());
        });
    }

    // An operation of several steps (duplication, paste, deletion): a history step waits for it, so
    // that it makes one.
    private operation<T>(run: () => Promise<T>): Promise<T> {
        var task = run();
        this.fOperations.add(task);
        var done = () => { this.fOperations.delete(task); };
        task.then(done, done);
        return task;
    }

    // The modules among `ids` as a patch file: their code, settings and modulations, the
    // connections between them and, with `withInputs`, those coming from other modules (whose ids are
    // then those of this scene). A modulation left without any source is left out, and the modulation
    // ports are numbered anew in the connections.
    private async fragment(ids: ModuleId[], withInputs: boolean, racks: string[] = []): Promise<PatchFileV2 | null> {
        await Promise.all(Array.from(this.fRecompilations.values()));
        return this.fragmentNow(ids, withInputs, racks);
    }

    // The same, at once (a copy event must fill the clipboard before it returns).
    // Its racks: `racks`, and those whose modules, two at least, are all chosen.
    private fragmentNow(ids: ModuleId[], withInputs: boolean, racks: string[] = []): PatchFileV2 | null {
        var chosen = new Set(ids.filter((id) => this.patch.getModule(id)));
        if (chosen.size == 0) return null;
        var file = this.describePatch();
        var incoming = file.connections.filter((c) => chosen.has(c.to.module) && (chosen.has(c.from.module) || withInputs));
        var ports = new Map<string, number>();          // "module:old port" -> new port
        var modules = file.modules.filter((m) => chosen.has(m.id)).map((m) => {
            var copy: ModuleFileV2 = { ...m };
            delete copy.modulations;
            for (var p = 0; p < m.inputs; p++) ports.set(`${m.id}:${p}`, p);
            var next = m.inputs;
            var kept = (m.modulations ?? []).filter((_, i) => {
                var port = m.inputs + i;
                if (!incoming.some((c) => c.to.module == m.id && c.to.port == port)) return false;
                ports.set(`${m.id}:${port}`, next++);
                return true;
            });
            if (kept.length > 0) copy.modulations = kept;
            return copy;
        });
        var connections = incoming.map((c) => ({ from: { ...c.from }, to: { module: c.to.module, port: ports.get(`${c.to.module}:${c.to.port}`)! } }));
        // the places they have, in a rack too: they may be copied without it
        modules.forEach((m) => { var state = this.patch.getModule(m.id)!; m.x = state.x; m.y = state.y; });
        var whole = this.racks.list().filter((r) => racks.includes(r.id) || (r.modules.length > 1 && r.modules.every((m) => chosen.has(m))));
        return { ...file, version: patchVersion(modules), sceneName: "", modules, connections, racks: whole };
    }

    // Creates the modules of a fragment, moved by (dx, dy), its racks, and its connections: between its modules,
    // and from the modules of this scene its other connections name. Returns the new modules, by the id
    // they have in the fragment; they become the selection. `stopped`: the modules, by the same id, whose copies go in a
    // stopped rack; by default, that of the fragment.
    private async insertFragment(fragment: PatchFileV2, dx: number, dy: number, stopped?: Map<ModuleId, string>): Promise<Map<ModuleId, ModuleId>> {
        var inside = new Set(fragment.modules.map((m) => m.id));
        var modules = fragment.modules.filter((m) => m.kind == "faust").map((m) => this.adoptModule({ ...m, x: m.x + dx, y: m.y + dy }));
        var parsed = parsePatchV2({ ...fragment, version: patchVersion(modules), modules, connections: [], resources: undefined, racks: undefined });
        var warnings: string[] = [];
        var racks = parseRacks(fragment.racks, "racks");
        var created = await this.recallModules(parsed.patch.getModules(), warnings, false, stopped ?? stoppedIn(racks));
        for (var c of fragment.connections) {
            var from = inside.has(c.from.module) ? created.get(c.from.module) : this.patch.getModule(c.from.module) ? c.from.module : undefined;
            var to = created.get(c.to.module);
            if (from === undefined || to === undefined) continue;
            try {
                this.patch.connect({ module: from, port: c.from.port }, { module: to, port: c.to.port });
            } catch (e) {
                warnings.push(`connection ${from}:${c.from.port} -> ${to}:${c.to.port}: ${(e as Error).message}`);
            }
        }
        var copies = new Map(modules.map((m) => [m.id, created.get(m.id)] as const).filter((c): c is [ModuleId, ModuleId] => c[1] !== undefined));
        // a module whose name was taken here has another group, so other addresses
        for (var m of modules) {
            var before = fragment.modules.find((f) => f.id == m.id)!.name, after = m.name;
            if (before != after) racks = readdressPresets(racks, m.id, (a) => renameAddress(a, before, after));
        }
        for (var rack of adoptRacks(racks, (id) => copies.get(id), warnings)) this.racks.create(rack.x + dx, rack.y + dy, rack.modules, rack);
        if (!stopped) this.settlePower();
        warnings.forEach((w) => console.warn("insert:", w));
        this.patchView.select(copies.values());
        return copies;
    }

    // The clipboard of the scene: the last modules copied, as a patch file (also put in the system
    // clipboard, so that they can be pasted in another document, another tab, or saved as a patch).
    private fClipboard: string | null = null;
    // The last position of the pointer on the stage (stage coordinates): where a paste puts the modules.
    private fPointer: { x: number; y: number } | null = null;
    private fPointerClient: { x: number; y: number } | null = null;    // in the window, while it is over the stage
    private fPastes = 0;

    // The selected modules as a patch file, kept as the clipboard: the connections between them only.
    copyModules(ids: ModuleId[], racks: string[] = []): string | null {
        var fragment = this.fragmentNow(ids, false, racks);
        if (!fragment) return null;
        this.fClipboard = JSON.stringify(fragment);
        this.fPastes = 0;
        return this.fClipboard;
    }

    cutModules(ids: ModuleId[]): string | null {
        var text = this.copyModules(ids);
        if (text) this.deleteModules(ids);
        return text;
    }

    /*********************** CONTEXT MENU, SHORTCUTS ***************************/
    // A right click on a module acts on the selection (the module alone if it is not part of it);
    // on the empty stage, it pastes there, selects all, opens the modules, makes a new module (written in faustcode)
    // or imports a Faust file there. The same commands have shortcuts.
    private attachCommands(stage: HTMLElement): void {
        var t = () => Utilitary.messageResource;
        // keys typed in a text field, or in an Orbit (its keys: L, Delete of its presets, Esc), are not commands
        var editing = (target: EventTarget | null) => !!(target as HTMLElement | null)?.closest?.("input[type=text], input:not([type]), textarea, [contenteditable=true], .orbit-ui-root");
        stage.addEventListener("pointermove", (e) => {
            this.fPointer = this.toStage(e.clientX, e.clientY);
            this.fPointerClient = { x: e.clientX, y: e.clientY };
        });
        stage.addEventListener("pointerleave", () => { this.fPointerClient = null; });
        // the quick add (view/QuickAdd.ts, App): a double click on the empty stage, or Tab with the pointer
        // over it, opens a search field there; the module chosen is added there
        var quickAdd = (clientX: number, clientY: number) => document.dispatchEvent(new CustomEvent("quickadd", { detail: { clientX, clientY } }));
        stage.addEventListener("dblclick", (e) => {
            var target = e.target as HTMLElement;
            if (this.patchView.moduleOf(target) !== undefined) return;
            if (target.closest?.(".port, .cable, #menuContainer, #dialogue, .quick-add, .context-menu")) return;
            e.preventDefault();
            quickAdd(e.clientX, e.clientY);
        });
        document.addEventListener("keydown", (e) => {
            if (e.key != "Tab" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !this.fPointerClient) return;
            // the focus on a field, a button or a dialog: Tab moves it, as usual
            var focused = document.activeElement;
            if (focused && focused !== document.body && focused !== document.documentElement) return;
            e.preventDefault();
            quickAdd(this.fPointerClient.x, this.fPointerClient.y);
        });
        this.patchView.onOutputClick = (id, port, x, y) => this.outputPortMenu(id, port, x, y);
        stage.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            var at = this.toStage(e.clientX, e.clientY);
            // an output port: its menu (the speakers)
            var outputPort = (e.target as HTMLElement).closest?.(".port-output") as HTMLElement | null;
            if (outputPort?.dataset.module !== undefined && !outputPort.classList.contains("modulation-port")) {
                this.outputPortMenu(outputPort.dataset.module, Number(outputPort.dataset.port), e.clientX, e.clientY);
                return;
            }
            // an input with cables, a modulation: its cables
            var inputPort = (e.target as HTMLElement).closest?.(".port-input") as HTMLElement | null;
            if (inputPort?.dataset.module !== undefined && this.patchView.cablesOf(inputPort.dataset.module, "in", Number(inputPort.dataset.port)).length > 0) {
                this.inputPortMenu(inputPort.dataset.module, Number(inputPort.dataset.port), e.clientX, e.clientY);
                return;
            }
            var id = this.patchView.moduleOf(e.target as Element);
            var paste: MenuItem = { label: t().menuPaste, shortcut: shortcut("mod+V"), action: () => this.pasteFromClipboard(at) };
            var rack = id === undefined ? this.patchView.rackAt(e.clientX, e.clientY) : null;
            if (rack) {
                this.patchView.selectRack(rack);
                var held = this.racks.get(rack)!.modules, r = rack;
                showContextMenu(e.clientX, e.clientY, [
                    { label: t().menuCopy, shortcut: shortcut("mod+C"), enabled: held.length > 0, action: () => this.copyToClipboard(held, [r]) },
                    { label: t().menuCut, shortcut: shortcut("mod+X"), enabled: held.length > 0, action: () => { this.copyToClipboard(held, [r]); this.deleteRack(r); } },
                    paste,
                    { label: t().menuDuplicate, shortcut: shortcut("mod+D"), action: () => this.duplicateModules(held, true, [r]) },
                    "separator",
                    this.racks.get(rack)!.on === false
                        ? { label: t().rackStart, action: () => { this.step(() => this.racks.turn(r, true)) } }
                        : { label: t().rackStop, action: () => { this.step(() => this.racks.turn(r, false)) } },
                    { label: t().rackRename, action: () => this.rackView.rename(r) },
                    { label: t().rackExport, enabled: held.length > 0, action: () => { this.exportRack(r) } },
                    { label: t().rackUnplug, enabled: held.length > 0, action: () => { this.step(() => this.unplugModules(held)) } },
                    { label: t().rackUnplugInside, enabled: this.insideRack(r).length > 0, action: () => { this.step(() => this.insideRack(r).forEach((c) => this.patch.disconnect(c.id))) } },
                    "separator",
                    { label: t().rackDissolve, shortcut: shortcut("Delete"), action: () => { this.step(() => this.racks.dissolve(r)) } },
                    { label: t().rackDelete, action: () => this.deleteRack(r) },
                ]);
                return;
            }
            if (id === undefined) {
                showContextMenu(e.clientX, e.clientY, [
                    paste,
                    { label: t().menuSelectAll, shortcut: shortcut("mod+A"), enabled: this.fModuleList.length > 0, action: () => this.selectAll() },
                    "separator",
                    { label: t().menuModules, action: () => document.dispatchEvent(new CustomEvent("openmodules")) },
                    { label: t().menuNewModule, action: () => this.newModule(at) },
                    { label: t().rackNew, action: () => { this.step(() => this.newRack(at)) } },
                    "separator",
                    { label: t().menuAnimatePorts, checked: this.portMeters.enabled, action: () => this.portMeters.setEnabled(!this.portMeters.enabled) },
                    { label: t().menuImportDsp, action: () => this.importDsp(at) },
                ]);
                return;
            }
            if (this.patchView.getSelection().indexOf(id) < 0) this.patchView.select([id]);
            var selection = this.patchView.getSelection();
            var faust = selection.length > 0;
            var plugged = this.patch.getConnections().some((c) => selection.indexOf(c.from.module) >= 0 || selection.indexOf(c.to.module) >= 0);
            var orbitable = selection.map((m) => this.getModuleById(m)).filter((m): m is ModuleClass => !!m && m.canShowOrbit());
            var single = selection.length == 1 ? this.getModuleById(selection[0]) : undefined;
            var several = single && this.mayHaveChannels(single.moduleId) ? this.patch.getModule(single.moduleId) : undefined;
            var report = (error: string | null) => { if (error) new Message(error); };
            var orbitShown = orbitable.length > 0 && orbitable.every((m) => m.orbit);
            var minimized = selection.map((m) => this.getModuleById(m))
                .filter((m): m is ModuleClass => !!m).every((m) => m.moduleView.fInterfaceContainer.classList.contains("mini"));
            showContextMenu(e.clientX, e.clientY, [
                { label: t().menuCopy, shortcut: shortcut("mod+C"), enabled: faust, action: () => this.copyToClipboard(selection) },
                { label: t().menuCut, shortcut: shortcut("mod+X"), enabled: faust, action: () => { this.copyToClipboard(selection); this.deleteModules(selection); } },
                paste,
                { label: t().menuDuplicate, shortcut: shortcut("mod+D"), enabled: faust, action: () => this.duplicateModules(selection) },
                { label: t().menuDuplicateAlone, shortcut: shortcut("shift+mod+D"), enabled: faust, action: () => this.duplicateModules(selection, false) },
                "separator",
                // the resource of the module (Documentation/SCENE-RESOURCES-SPEC.md)
                { label: t().menuMakeUnique, enabled: !!single && this.instancesOf(single.moduleFaust.getName()).length > 1, action: () => this.makeUnique(single!).then(report) },
                { label: t().menuRenameResource, enabled: !!single, action: () => {
                    var from = single!.moduleFaust.getName();
                    var to = window.prompt(t().renameResourcePrompt.replace("{n}", String(this.instancesOf(from).length)), from);
                    if (to != null) this.renameResource(from, to).then(report);
                } },
                "separator",
                { label: t().menuUnplug, enabled: plugged, action: () => this.unplugModules(selection) },
                { label: t().moduleToSpeakers, enabled: selection.some((m) => this.canReachSpeakers(m)), action: () => { this.step(() => this.toSpeakers(selection)) } },
                { label: t().moduleOffSpeakers, enabled: selection.some((m) => this.speakerConnections(m).length > 0), action: () => { this.step(() => this.offSpeakers(selection)) } },
                { label: t().rackMake, enabled: faust, action: () => { this.step(() => this.makeRack(selection)) } },
                { label: minimized ? t().menuExpand : t().menuMinimize, enabled: faust, action: () => this.toggleMinimized(selection) },
                { label: t().channelAdd, enabled: !!several && several.channels < MAX_MODULE_CHANNELS, action: () => { this.stepChannels(selection[0], 1) } },
                { label: t().channelRemove, enabled: !!several && several.channels > 1, action: () => { this.stepChannels(selection[0], -1) } },
                { label: t().menuColors, enabled: faust, items: this.colorItems(selection) },
                { label: orbitShown ? t().menuClassicInterface : t().menuOrbitInterface, enabled: orbitable.length > 0, action: () => this.toggleOrbit(selection) },
                "separator",
                // its code to a store in read and write (Documentation/STORE-SPEC.md, "Publier"): Main.ts
                this.publishMenuItem
                    ? this.publishMenuItem(t().publishModule, (store) => document.dispatchEvent(new CustomEvent("storepublishmodule", { detail: { module: selection[0], store } })), selection.length == 1 && faust)
                    : { label: t().publishModule, enabled: false },
                "separator",
                { label: t().menuDelete, shortcut: shortcut("Delete"), enabled: faust, action: () => this.deleteModules(selection) },
            ]);
        });
        document.addEventListener("keydown", (e) => {
            if (editing(e.target)) return;
            var selection = this.patchView.getSelection();
            var rack = this.patchView.selectedRack;
            if ((e.key == "Delete" || e.key == "Backspace") && rack) {
                e.preventDefault();
                this.step(() => this.racks.dissolve(rack!));
            } else if ((e.key == "Delete" || e.key == "Backspace") && selection.length > 0) {
                e.preventDefault();
                this.deleteModules(selection);
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() == "a") {
                e.preventDefault();
                this.selectAll();
            }
        });
        // copy, cut, paste: the events of the browser, which give the system clipboard without asking
        document.addEventListener("copy", (e) => {
            if (editing(e.target) || !e.clipboardData) return;
            var text = this.copySelection();
            if (!text) return;
            e.preventDefault();
            e.clipboardData.setData("text/plain", text);
        });
        document.addEventListener("cut", (e) => {
            if (editing(e.target) || !e.clipboardData) return;
            var selection = this.patchView.getSelection(), rack = this.patchView.selectedRack;
            var text = this.copySelection();
            if (!text) return;
            e.preventDefault();
            e.clipboardData.setData("text/plain", text);
            if (rack) this.deleteRack(rack); else this.deleteModules(selection);
        });
        document.addEventListener("paste", (e) => {
            if (editing(e.target)) return;
            var text = e.clipboardData?.getData("text/plain") || this.fClipboard;
            if (!text || !text.trim().startsWith("{")) return;
            e.preventDefault();
            this.pasteModules(text, this.fPointer);
        });
    }

    // From the menu: copies into the clipboard of the scene and into the system clipboard.
    private copyToClipboard(ids: ModuleId[], racks: string[] = []): void {
        var text = this.copyModules(ids, racks);
        if (text) navigator.clipboard?.writeText(text).catch(() => { });
    }

    // From the menu: the system clipboard if it holds modules (copied in another tab), the clipboard
    // of the scene otherwise.
    private async pasteFromClipboard(at: { x: number; y: number }): Promise<void> {
        var text: string | null = null;
        try {
            text = (await navigator.clipboard?.readText()) ?? null;
        } catch {
            text = null;
        }
        if (text && (await this.pasteModules(text, at)).length > 0) return;
        await this.pasteModules(this.fClipboard, at);
    }

    // The selected modules, or the selected rack with its modules.
    private copySelection(): string | null {
        var rack = this.patchView.selectedRack;
        return rack ? this.copyModules(this.racks.get(rack)!.modules, [rack]) : this.copyModules(this.patchView.getSelection());
    }

    /*********************** RACKS ***************************/
    // Documentation/RACK-SPEC.md; the gestures are those of PatchView.

    // The modules of the stopped racks (audio/AudioGraph.ts, updatePower), and those being created for one (a scene opened,
    // a rack pasted, an undo): stopped from the start, so that they are not heard until they are in it.
    private fStopped = new Map<ModuleId, string>();
    private fBornStopped = new Map<ModuleId, string>();

    private updatePower(): void {
        var stopped = this.racks.stopped();
        if (JSON.stringify([...stopped]) == JSON.stringify([...this.fStopped])) return;
        this.fStopped = stopped;
        this.powerChanged();
    }

    // The modules created are in their racks.
    private settlePower(): void {
        if (this.fBornStopped.size == 0) return;
        this.fBornStopped.clear();
        this.powerChanged();
    }

    private powerChanged(): void {
        this.audioGraph.updatePower();
        this.portMeters?.changed();
        this.checkMicrophone();
    }

    // An empty rack, its corner at a point of the stage.
    newRack(at: { x: number; y: number }): string {
        return this.racks.create(at.x, at.y).id;
    }

    // A rack with these modules, from left to right, where the first ones are.
    makeRack(ids: ModuleId[]): string | null {
        var modules = ids.filter((id) => this.patch.getModule(id)).map((id) => this.patch.getModule(id)!);
        if (modules.length == 0) return null;
        modules.sort((a, b) => a.x - b.x || a.y - b.y);
        var x = Math.min(...modules.map((m) => m.x)), y = Math.min(...modules.map((m) => m.y));
        var rack = this.racks.create(x - RACK.post, y - RACK.bar, modules.map((m) => m.id));
        this.patchView.selectRack(rack.id);
        return rack.id;
    }

    // Modules just added at a point of the stage: in the rack that is there, if any.
    putInRack(ids: ModuleId[], at: { x: number; y: number }): void {
        var rack = this.rackView.hit(at.x, at.y);
        if (rack) this.racks.insert(rack, this.rackView.slot(rack, at.x), ids);
    }

    // The cables between two modules of a rack.
    private insideRack(id: string): Connection[] {
        var modules = new Set(this.racks.get(id)?.modules ?? []);
        return this.patch.getConnections().filter((c) => modules.has(c.from.module) && modules.has(c.to.module));
    }

    // The settings of a module a preset keeps: neither its buttons, pressed for a moment, nor what its interface hides (the
    // size of a Scope), but the depths of its modulations.
    private settingsOf(module: ModuleClass): Record<string, number> {
        var settings: Record<string, number> = {};
        for (var c of module.moduleControles) {
            var { address, type, meta } = c.itemParam as any, value = parseFloat(c.value);
            if (type == "button" || isNaN(value)) continue;
            if (!isDepthAddress(address) && (meta ?? []).some((m: any) => "hidden" in m && m.hidden != "0")) continue;
            settings[address] = value;
        }
        return settings;
    }

    private rackSettings(rack: RackState): Record<ModuleId, Record<string, number>> {
        return Object.fromEntries(rack.modules.map((id) => [id, this.getModuleById(id)] as const)
            .filter((e): e is [ModuleId, ModuleClass] => !!e[1]).map(([id, m]) => [id, this.settingsOf(m)]));
    }

    newPreset(id: string): void {
        var rack = this.racks.get(id);
        if (!rack) return;
        var presets = rack.presets ?? [], name = numberedName("Preset", presets.map((p) => p.name));
        this.racks.setPresets(id, [...presets, { name, values: this.rackSettings(rack) }], name);
    }

    // The settings of a preset, for the modules and the widgets that are still there.
    applyPreset(id: string, name: string): Promise<void> {
        return this.step(() => {
            var rack = this.racks.get(id), preset = rack?.presets?.find((p) => p.name == name);
            if (!rack || !preset) return;
            for (var m of rack.modules) {
                var module = this.getModuleById(m);
                if (!module || !preset.values[m]) continue;
                this.restoreParams(module, preset.values[m]);
                this.patchView.refreshModule(m);
            }
            this.racks.setPresets(id, rack.presets!, name);
            this.markModified();
        });
    }

    private stepPreset(id: string, step: 1 | -1): void {
        var rack = this.racks.get(id), presets = rack?.presets ?? [];
        if (presets.length == 0) return;
        var at = presets.findIndex((p) => p.name == rack!.preset);
        var next = at < 0 ? (step > 0 ? 0 : presets.length - 1) : (at + step + presets.length) % presets.length;
        this.applyPreset(id, presets[next].name);
    }

    private presetModified(rack: RackState): boolean {
        var preset = rack.presets?.find((p) => p.name == rack.preset);
        if (!preset) return false;
        var now = this.rackSettings(rack);
        return Object.entries(preset.values).some(([m, values]) => m in now && Object.entries(values).some(([a, v]) => a in now[m] && now[m][a] != v));
    }

    private presetMenu(id: string, clientX: number, clientY: number): void {
        var t = Utilitary.messageResource, rack = this.racks.get(id);
        if (!rack) return;
        var presets = rack.presets ?? [], current = presets.find((p) => p.name == rack!.preset), values = this.rackSettings(rack);
        var set = (next: typeof presets, name?: string) => { this.step(() => this.racks.setPresets(id, next, name)) };
        showContextMenu(clientX, clientY, [
            ...presets.map((p): MenuItem => ({ label: p.name, checked: p === current, action: () => { this.applyPreset(id, p.name) } })),
            ...(presets.length > 0 ? ["separator" as const] : []),
            { label: t.rackPresetNew, action: () => { this.step(() => this.newPreset(id)) } },
            ...(current ? [
                { label: t.rackPresetSave.replace("{name}", current.name), enabled: this.presetModified(rack), action: () => set(presets.map((p) => p === current ? { name: p.name, values } : p), current!.name) },
                { label: t.rackPresetRename, action: () => {
                    var name = window.prompt(t.rackPresetPrompt, current!.name)?.trim();
                    if (!name || presets.some((p) => p !== current && p.name == name)) return;
                    set(presets.map((p) => p === current ? { ...p, name: name! } : p), name);
                } },
                { label: t.rackPresetDelete.replace("{name}", current.name), action: () => set(presets.filter((p) => p !== current)) },
            ] : []),
        ]);
    }

    // The file of a rack: its modules, their settings and the cables between them, its name and its presets. Opened
    // (openRack), it is added to the scene.
    async rackFile(id: string): Promise<{ name: string; text: string } | null> {
        var rack = this.racks.get(id);
        if (!rack || rack.modules.length == 0) return null;
        var fragment = await this.fragment(rack.modules, false, [id]);
        if (!fragment) return null;
        var used = new Set(fragment.modules.map((m) => m.name));
        return {
            name: rack.name.replace(/[\\/:*?"<>|]/g, "_") + ".jfaust",
            text: JSON.stringify({ ...fragment, content: "rack", sceneName: rack.name, racks: fragment.racks!.filter((r) => r.id == id), resources: fragment.resources?.filter((r) => used.has(r.name)) }),
        };
    }

    private async exportRack(id: string): Promise<void> {
        var file = await this.rackFile(id);
        if (file) saveAs(new Blob([file.text], { type: "application/json;charset=utf-8;" }), file.name);
    }

    // A file, if it is that of a rack: added to the scene, its corner at a point of the stage (in the view by default).
    async openRack(text: string | null, at?: { x: number; y: number }): Promise<boolean> {
        try {
            if (!text || !isRackFile(JSON.parse(text))) return false;
        } catch {
            return false;
        }
        await this.pasteModules(text, at ?? this.toStage(60, 90));
        await this.history.flush();
        Utilitary.hideFullPageLoading();
        return true;
    }

    // The rack, its modules and their cables.
    deleteRack(id: string): Promise<void> {
        return this.operation(async () => {
            var modules = this.racks.get(id)?.modules ?? [];
            this.racks.dissolve(id);
            modules.forEach((m) => this.getModuleById(m)?.deleteModule());
            this.patchView.select([]);
        });
    }

    hasClipboard(): boolean {
        return this.fClipboard != null;
    }

    // Pastes modules copied (a patch file as text, the clipboard of the scene by default): their top
    // left corner at `at` (stage coordinates), or offset from where they were copied. Returns the new
    // modules (none if the text is not modules), which become the selection.
    pasteModules(text: string | null = this.fClipboard, at: { x: number; y: number } | null = null): Promise<ModuleId[]> {
        return this.operation(async () => {
            if (!text) return [];
            var data: unknown;
            try {
                data = JSON.parse(text);
            } catch {
                return [];
            }
            if (!isPatchFileV2(data)) return [];
            var fragment = data as PatchFileV2;
            var faust = fragment.modules.filter((m) => m.kind == "faust");
            if (faust.length == 0) return [];
            var dx: number, dy: number;
            if (at) {
                var corners = [...faust, ...parseRacks(fragment.racks, "racks")];
                dx = at.x - Math.min(...corners.map((m) => m.x));
                dy = at.y - Math.min(...corners.map((m) => m.y));
            } else {
                dx = dy = Scene.DUPLICATE_OFFSET * ++this.fPastes;
            }
            // only the connections between the pasted modules: the ids of another scene mean nothing here
            var ids = new Set(faust.map((m) => m.id));
            var pasted = await this.insertFragment({ ...fragment, modules: faust, connections: fragment.connections.filter((c) => ids.has(c.from.module) && ids.has(c.to.module)) }, dx, dy);
            if (at && !fragment.racks?.length) this.putInRack(Array.from(pasted.values()), at);
            return Array.from(pasted.values());
        });
    }

    deleteModules(ids: ModuleId[]): Promise<void> {
        return this.operation(async () => {
            for (var id of ids) this.getModuleById(id)?.deleteModule();
            this.patchView.select([]);
        });
    }

    // Removes every connection to or from these modules (audio and modulation): their modulations
    // lose their sources and are removed.
    /*********************** SPEAKERS ***************************/
    // The menu of an output port (a click on it, or a right click): to the speakers or not, at once, without
    // drawing a cable to the output module, often far. Each command is one step of the history.

    // An Output: a module that sends to the speakers what enters it.
    private isOutput(id: ModuleId): boolean {
        var state = this.patch.getModule(id);
        return !!state && state.numInputs > 0 && speakerOutputs(state.code) > 0;
    }

    // The connections of a module (of one of its outputs) to the Outputs.
    speakerConnections(id: ModuleId, port?: number): Connection[] {
        return this.patch.getConnections().filter((c) => c.from.module == id && this.isOutput(c.to.module) && (port === undefined || c.from.port == port));
    }

    // The Output for a module: that of its rack, or else the nearest one out of the racks.
    outputFor(id: ModuleId): ModuleId | undefined {
        var rack = this.racks.rackOf(id);
        var own = rack?.modules.find((m) => this.isOutput(m));
        if (own !== undefined) return own;
        var center = (m: ModuleClass) => { var c = m.moduleView.fModuleContainer; return { x: m.moduleView.x + c.offsetWidth / 2, y: m.moduleView.y + c.offsetHeight / 2 }; };
        var from = center(this.getModuleById(id)!);
        var distance = (m: ModuleClass) => { var to = center(m); return Math.hypot(to.x - from.x, to.y - from.y); };
        return this.fModuleList.filter((m) => this.isOutput(m.moduleId) && !this.racks.rackOf(m.moduleId)).sort((a, b) => distance(a) - distance(b))[0]?.moduleId;
    }

    // The same, or a new one on the right of the module (of its rack).
    private async needOutput(id: ModuleId): Promise<ModuleId | undefined> {
        var known = this.outputFor(id);
        if (known !== undefined) return known;
        var rack = this.racks.rackOf(id), view = this.getModuleById(id)!.moduleView;
        var frame = rack ? this.rackView.frame(rack.id)! : { x: view.x, y: view.y, width: view.fModuleContainer.offsetWidth };
        var made = await this.addModuleFromCode("Output", OUTPUT_CODE, { x: frame.x + frame.width + Scene.DUPLICATE_OFFSET, y: frame.y });
        return typeof made == "string" ? undefined : made.moduleId;
    }

    // A command of a menu, one step of the history of its own (two commands in a row are two steps, though
    // within the delay that groups the changes of a gesture).
    private async step(run: () => unknown): Promise<void> {
        await this.history.flush();
        await run();
        await this.history.flush();
    }

    // Not the microphone: to the speakers, it would ring (Larsen).
    private canReachSpeakers(id: ModuleId): boolean {
        var state = this.patch.getModule(id);
        return !!state && state.numOutputs > 0 && !this.readsMicrophone(state) && speakerOutputs(state.code) == 0;
    }

    // An output to these inputs of the Output: all connected if one is missing, all unplugged otherwise.
    async toggleSpeakers(id: ModuleId, port: number, channels: number[]): Promise<void> {
        var existing = this.speakerConnections(id, port).filter((c) => channels.includes(c.to.port));
        if (channels.every((ch) => existing.some((c) => c.to.port == ch))) {
            existing.forEach((c) => this.patch.disconnect(c.id));
            return;
        }
        var output = await this.needOutput(id);
        if (output === undefined) return;
        for (var ch of channels) if (!existing.some((c) => c.to.port == ch)) this.patch.connect({ module: id, port }, { module: output, port: ch });
    }

    // All the outputs of modules to the speakers, as a cable dropped on the Output (the bus rule).
    async toSpeakers(ids: ModuleId[]): Promise<void> {
        for (var id of ids) {
            if (!this.canReachSpeakers(id)) continue;
            var output = await this.needOutput(id);
            if (output !== undefined) this.patch.connectBus(id, output);
        }
    }

    offSpeakers(ids: ModuleId[]): void {
        for (var id of ids) this.speakerConnections(id).forEach((c) => this.patch.disconnect(c.id));
    }

    // All the cables of an output.
    unplugOutput(id: ModuleId, port: number): void {
        this.patch.getConnections().filter((c) => c.from.module == id && c.from.port == port).forEach((c) => this.patch.disconnect(c.id));
    }

    outputPortMenu(id: ModuleId, port: number, clientX: number, clientY: number): void {
        var t = Utilitary.messageResource;
        var state = this.patch.getModule(id);
        if (!state) return;
        var reach = this.canReachSpeakers(id);
        var speakers = this.speakerConnections(id, port);
        var output = this.outputFor(id);
        var channels = output === undefined ? 2 : this.patch.getModule(output)!.numInputs;
        var on = (ch: number) => speakers.some((c) => c.to.port == ch);
        var item = (label: string, chs: number[]): MenuItem => ({ label, checked: chs.every(on), enabled: reach, action: () => { this.step(() => this.toggleSpeakers(id, port, chs)) } });
        var items: MenuItem[] = [];
        if (channels == 1) {
            items.push(item(t.speakerMono, [0]));
        } else if (channels >= 2) {
            items.push(item(t.speakersBoth, [0, 1]), item(t.speakerLeft, [0]), item(t.speakerRight, [1]));
            if (channels > 2) {
                var others = Array.from({ length: channels - 2 }, (_, k) => item(t.speakerChannel.replace("{n}", String(k + 3)), [k + 2]));
                items.push({ label: t.speakersOther, enabled: reach, items: others });
            }
        }
        items.push("separator", ...this.cableItems(id, "out", port, clientX, clientY), {
            label: t.unplugOutput,
            enabled: this.patch.getConnections().some((c) => c.from.module == id && c.from.port == port),
            action: () => { this.step(() => this.unplugOutput(id, port)) },
        });
        if (state.numOutputs > 1 && reach) {
            items.push("separator",
                { label: t.moduleToSpeakers, action: () => { this.step(() => this.toSpeakers([id])) } },
                { label: t.moduleOffSpeakers, enabled: this.speakerConnections(id).length > 0, action: () => { this.step(() => this.offSpeakers([id])) } });
        }
        showContextMenu(clientX, clientY, items);
    }

    // The cables of a port, to take one in the hand and plug it elsewhere: the last one plugged first.
    private cableItems(id: ModuleId, dir: "in" | "out", port: number, clientX: number, clientY: number): MenuItem[] {
        var t = Utilitary.messageResource;
        return this.patchView.cablesOf(id, dir, port).reverse().map((cable) => {
            var end = dir == "out" ? cable.to : cable.from;
            return {
                label: `${t.cableMove} ${dir == "out" ? "\u2192" : "\u2190"} ${this.portName(end, dir == "out" ? "in" : "out")}`, title: t.cableMoveTitle,
                signal: this.patchView.signalOf(cable.from), action: () => this.patchView.takeInHand(cable, dir, clientX, clientY),
            };
        });
    }

    // "VCF · audio", "VCF · Cutoff", "Speakers 1"
    private portName(ref: PortRef, dir: "in" | "out"): string {
        var t = Utilitary.messageResource, n = String(ref.port + 1);
        var module = this.getModuleById(ref.module)!, modulation = dir == "in" ? this.patch.modulationAt(ref.module, ref.port) : undefined;
        var name = modulation ? modulation.widget.split("/").pop()!.replace(/_/g, " ") : module.moduleView.portName(dir, ref.port) || n;
        return `${module.moduleFaust.getName()} \u00b7 ${name}`;
    }

    private inputPortMenu(id: ModuleId, port: number, clientX: number, clientY: number): void {
        showContextMenu(clientX, clientY, [
            ...this.cableItems(id, "in", port, clientX, clientY),
            { label: Utilitary.messageResource.unplugInput, action: () => { this.step(() => this.patchView.cablesOf(id, "in", port).forEach((c) => this.patch.disconnect(c.id))) } },
        ]);
    }

    unplugModules(ids: ModuleId[]): void {
        var chosen = new Set(ids);
        for (var c of this.patch.getConnections()) {
            if (chosen.has(c.from.module) || chosen.has(c.to.module)) this.patch.disconnect(c.id);
        }
    }

    // Minimizes the modules, or expands them if they all are minimized.
    toggleMinimized(ids: ModuleId[]): void {
        var modules = ids.map((id) => this.getModuleById(id)).filter((m): m is ModuleClass => !!m);
        var expand = modules.every((m) => m.moduleView.fInterfaceContainer.classList.contains("mini"));
        modules.forEach((m) => expand ? m.maxModule() : m.minModule());
    }

    // A Faust file (.dsp) chosen by the user becomes a module at a point of the stage (App.loadFile, "fileloadat").
    importDsp(at: { x: number; y: number }): void {
        var input = document.createElement("input");
        input.type = "file";
        input.accept = ".dsp";
        input.addEventListener("change", () => {
            var file = input.files?.item(0);
            if (file) document.dispatchEvent(new CustomEvent("fileloadat", { detail: { file: file, x: at.x, y: at.y } }));
        });
        input.click();
    }

    selectAll(): void {
        this.patchView.select(this.fModuleList.map((m) => m.moduleId));
    }
    private fWidgets = new WeakMap<object, WidgetDescription[]>();

    // Widgets of the current DSP of a module (cached per DSP: asked at every move of a cable).
    widgetsOf(module: ModuleClass): WidgetDescription[] {
        var dsp = module.moduleFaust.getDSP();
        var widgets = this.fWidgets.get(dsp);
        if (!widgets) {
            widgets = listWidgets(JSON.parse(dsp.getJSON()).ui);
            this.fWidgets.set(dsp, widgets);
        }
        return widgets;
    }

    // Depth slider of a "modulate" or "add" modulation in the current DSP of its module (absent while the
    // module is being recompiled with a new modulation).
    private depthOf(moduleId: ModuleId, modulationId: string): { module: ModuleClass; address: string } | undefined {
        var module = this.getModuleById(moduleId);
        var modulation = this.patch.getModule(moduleId)?.modulations.find((m) => m.id == modulationId);
        if (!module || !modulation || !hasDepth(modulation.spec.mode)) return undefined;
        var widget = depthWidget(this.widgetsOf(module), modulation.spec);
        return widget ? { module, address: widget.address } : undefined;
    }

    // Read from the interface state, updated at once (the parameter value of an AudioWorklet node is
    // only updated when the audio thread reports it).
    getDepth(moduleId: ModuleId, modulationId: string): number | undefined {
        var depth = this.depthOf(moduleId, modulationId);
        if (!depth) return undefined;
        var controler = depth.module.moduleControles.find((c) => c.itemParam.address == depth!.address);
        var value = controler ? parseFloat(controler.value) : NaN;
        return isNaN(value) ? depth.module.moduleFaust.getDSP().getParamValue(depth.address) : value;
    }

    // Sets a depth through its (hidden) slider, so that the interface state, saved with the patch and
    // kept across recompilations, follows.
    setDepth(moduleId: ModuleId, modulationId: string, value: number): void {
        var depth = this.depthOf(moduleId, modulationId);
        if (!depth) return;
        var controler = depth.module.moduleControles.find((c) => c.itemParam.address == depth!.address);
        var slider = controler?.faustInterfaceView.slider;
        if (controler && slider) {
            setControlerValue(controler, value, (a, v) => depth!.module.moduleFaust.getDSP().setParamValue(a, v));
            this.markModified();
        } else {
            depth.module.moduleFaust.getDSP().setParamValue(depth.address, value);
        }
    }

    // Modulation types a cable may choose for a widget: those allowed for its kind, or the type of
    // its modulation if it has one (one type per widget); none beyond 32 inputs.
    allowedModesOf(moduleId: ModuleId, widget: string): ModulationMode[] {
        var state = this.patch.getModule(moduleId);
        var module = this.getModuleById(moduleId);
        if (!state || !module) return [];
        var existing = state.modulations.find((m) => m.widget == widget);
        if (existing) return [existing.spec.mode];
        var description = this.widgetsOf(module).find((w) => w.address == widget);
        if (!description || !isModulable(description) || totalInputs(state) >= MAX_CHANNELS) return [];
        return allowedModes(description);
    }

    // Connects an output to a widget of a module. The first cable creates the modulation (the module
    // is recompiled with it); the next ones are added to it (one modulation, and type, per widget).
    async modulate(from: PortRef, moduleId: ModuleId, widget: string, mode: ModulationMode): Promise<boolean> {
        var module = this.getModuleById(moduleId);
        var state = this.patch.getModule(moduleId);
        if (!module || !state) return false;
        var existing = state.modulations.find((m) => m.widget == widget);
        if (existing) {
            var to = { module: moduleId, port: this.patch.modulationPort(moduleId, existing.id) };
            if (!this.patch.findConnection(from, to)) this.patch.connect(from, to);
            return true;
        }
        var spec: ModulationSpec;
        try {
            var widgets = this.widgetsOf(module);
            var description = widgets.find((w) => w.address == widget);
            if (!description) throw new ModulationError(`no widget ${widget}`);
            spec = modulationSpec(description, widgets, mode);
        } catch (e) {
            new Message(Utilitary.messageResource.modulationFailed.replace("{reason}", (e as Error).message));
            return false;
        }
        var modulation = this.patch.addModulation(moduleId, widget, spec);
        this.patch.connect(from, { module: moduleId, port: this.patch.modulationPort(moduleId, modulation.id) });
        var done = await this.recompileModulations(module);
        if (!done && this.patch.getModule(moduleId)?.modulations.some((m) => m.id == modulation.id)) {
            this.patch.removeModulation(moduleId, modulation.id);
        }
        return done;
    }

    recompileModulations(module: ModuleClass): Promise<boolean> {
        return this.recompileModule(module);
    }

    // The channels of a module (Documentation/CHANNELS-SPEC.md): whether it may have several, and how many it is given. A channel
    // added has no cable; the last one is removed with its cables. Resolves with why it could not be done, null if it was.
    mayHaveChannels(id: ModuleId): boolean {
        var state = this.patch.getModule(id);
        return !!state && mayHaveChannels(state);
    }

    async setChannels(id: ModuleId, channels: number): Promise<string | null> {
        var state = this.patch.getModule(id), module = this.getModuleById(id);
        if (!state || !module) return "the module was removed";
        if (!mayHaveChannels(state)) return "this module has not one input and one output";
        if (!Number.isInteger(channels) || channels < 1 || channels > MAX_MODULE_CHANNELS) return `a module has 1 to ${MAX_MODULE_CHANNELS} channels`;
        if (channels == state.channels) return null;
        return (await this.recompileModule(module, channels)) ? null : Utilitary.messageResource.errorCreateDSP;
    }

    // One more channel, or one less, by its marks or its menu: one step of the history for each click; those made while the
    // module is compiled are ignored.
    private fChannelChanges = new Set<ModuleId>();

    async stepChannels(id: ModuleId, by: 1 | -1): Promise<void> {
        var state = this.patch.getModule(id), container = this.getModuleById(id)?.moduleView.getModuleContainer();
        if (!state || !container || this.fChannelChanges.has(id) || container.classList.contains("compiling")) return;
        var wanted = state.channels + by;
        if (wanted < 1 || wanted > MAX_MODULE_CHANNELS || !mayHaveChannels(state)) return;
        this.fChannelChanges.add(id);
        try {
            await this.step(() => this.setChannels(id, wanted));
        } finally {
            this.fChannelChanges.delete(id);
        }
    }

    // Recompiles a module from its base code, its channels (`channels`: a new number of them) and its current modulations, after
    // the pending recompilations of the same module. The scene keeps playing meanwhile.
    private recompileModule(module: ModuleClass, channels?: number): Promise<boolean> {
        var id = module.moduleId;
        var task = async (): Promise<boolean> => {
            var state = this.patch.getModule(id);
            if (!state) return false;
            var source = module.moduleFaust.getSource(), reserved = reservedInputs(source);
            var given = channels ?? state.channels, ports = given == state.channels ? state.numInputs : given;
            var code = effectiveCode(source, given, ports, state.modulations.map((m) => m.spec));
            var container = module.moduleView.getModuleContainer();
            container.classList.add("compiling");
            var factory = await this.compile(state.name, code, state.x, state.y);
            container.classList.remove("compiling");
            if (!factory || !this.patch.getModule(id)) return false;
            var inputs = JSON.parse(factory.json).inputs;
            if (inputs != ports + state.modulations.length + reserved) {
                new Message(Utilitary.messageResource.modulationFailed.replace("{reason}", `${inputs} inputs instead of ${ports + state.modulations.length + reserved}`));
                return false;
            }
            return module.replaceDSP(factory, { name: state.name, code: source, channels: given });
        };
        var next = (this.fRecompilations.get(id) ?? Promise.resolve(true)).then(task, task);
        this.fRecompilations.set(id, next);
        return next;
    }

    // Removes a modulation that has no cable any more, and recompiles its module.
    private pruneModulation(moduleId: ModuleId, modulationId: string): void {
        var state = this.patch.getModule(moduleId);
        if (!state || !state.modulations.some((m) => m.id == modulationId)) return;
        var port = this.patch.modulationPort(moduleId, modulationId);
        if (this.patch.connectionsTo(moduleId).some((c) => c.to.port == port)) return;
        this.patch.removeModulation(moduleId, modulationId);
        var module = this.getModuleById(moduleId);
        if (module) this.recompileModulations(module);
    }

    // Compiles the new code of an edited module with its modulations: the modulations of widgets that
    // no longer exist are removed (and reported), the others follow the new code. The module keeps its channels (or gets
    // `wanted` ones) if the new code can have several.
    // Errors are passed to onError if given (shown as messages otherwise).
    async compileModuleCode(module: ModuleClass, name: string, code: string, onError?: (error: string) => void, wanted?: number): Promise<{ factory: FaustDspFactory; channels: number } | null> {
        var state = module.moduleId !== undefined ? this.patch.getModule(module.moduleId) : undefined;
        var base = await this.compile(name, code, module.moduleView.x, module.moduleView.y, onError);
        if (!base) return null;
        var channels = wanted ?? state?.channels ?? 1;
        if (!state || (state.modulations.length == 0 && channels == 1)) return { factory: base, channels: 1 };
        var json = JSON.parse(base.json);
        if (!canHaveChannels(code, json.inputs - reservedInputs(code), json.outputs - speakerOutputs(code))) channels = 1;
        var widgets = listWidgets(json.ui);
        var dropped: string[] = [];
        for (var modulation of state.modulations.slice()) {
            var widget = widgets.find((w) => w.address == modulation.widget);
            try {
                if (!widget) throw new ModulationError(`no widget ${modulation.widget}`);
                this.patch.setModulationSpec(state.id, modulation.id, modulationSpec(widget, widgets, modulation.spec.mode));
            } catch (e) {
                dropped.push(widget ? widget.label : modulation.widget);
                this.patch.removeModulation(state.id, modulation.id);
            }
        }
        if (dropped.length > 0) {
            new Message(Utilitary.messageResource.modulationsRemoved.replace("{widgets}", dropped.join(", ")));
        }
        if (state.modulations.length == 0 && channels == 1) return { factory: base, channels };
        var inputs = channels > 1 ? channels : json.inputs - reservedInputs(code);
        var factory = await this.compile(name, effectiveCode(code, channels, inputs, state.modulations.map((m) => m.spec)), module.moduleView.x, module.moduleView.y, onError);
        if (factory && JSON.parse(factory.json).inputs != inputs + reservedInputs(code) + state.modulations.length) {
            var error = Utilitary.messageResource.modulationFailed.replace("{reason}", "unexpected number of inputs");
            if (onError) onError(error); else new Message(error);
            return null;
        }
        return factory && { factory, channels };
    }

    // Replaces the code of the resource of a module by edited user code (faustcode, a file dropped on the
    // module, an update): all the instances of the resource are recompiled, the module first (R4). Each keeps
    // its parameters, connections and modulations. Resolves with null when done, or with the reason of the
    // failure of the module (the instances keep their DSP); `instances`: how many were updated.
    async editModuleCode(module: ModuleClass, edited: string): Promise<string | null> {
        var name = module.moduleFaust.getName();
        var previous = storedCode(name, module.moduleFaust.getSource()).code;
        var error = await this.editInstanceCode(module, edited);
        if (error) return error;
        this.fLastEdited = 1;
        for (var other of this.instancesOf(name)) {
            if (other === module) continue;
            var failed = await this.editInstanceCode(other, edited);
            if (failed) new Message(Utilitary.messageResource.moduleUpdateFailed.replace("{name}", name).replace("{error}", failed));
            else this.fLastEdited++;
        }
        this.syncResources();
        // a new version of the user module (documents/Documents.ts)
        this.documents?.codeEdited(previous, storedCode(name, module.moduleFaust.getSource()).code, name);
        return null;
    }

    // How many instances the last editModuleCode updated.
    private fLastEdited = 0;
    get lastEditedInstances(): number {
        return this.fLastEdited;
    }

    // Replaces the code of one module by edited user code: rewrapped in the group of the module, so that its
    // parameters keep their addresses and values; with its modulations; after the pending recompilations of
    // the module. The scene keeps playing.
    private editInstanceCode(module: ModuleClass, edited: string): Promise<string | null> {
        var id = module.moduleId;
        var task = async (): Promise<string | null> => {
            if (!this.getModules().includes(module)) return "the module was removed";
            var name = module.moduleFaust.getName();
            var code = rewrapModuleCode(module.moduleFaust.getSource(), edited);
            var error: string | null = null;
            var container = module.moduleView.getModuleContainer();
            container.classList.add("compiling");
            var compiled = await this.compileModuleCode(module, name, code, (e) => { error = e });
            container.classList.remove("compiling");
            if (!compiled) {
                error = error ?? Utilitary.messageResource.errorCreateDSP;
                return unwrapModuleCode(code) ? userError(error) : error;
            }
            if (!this.getModules().includes(module)) return "the module was removed";
            if (!(await module.replaceDSP(compiled.factory, { name, code, channels: compiled.channels }))) return module.lastError ?? Utilitary.messageResource.errorCreateDSP;
            return null;
        };
        var result = (this.fRecompilations.get(id) ?? Promise.resolve(true)).then(task, task);
        this.fRecompilations.set(id, result.then((error) => error == null));
        return result;
    }

    // Edits the code of a module in faustcode (see FaustcodeLink).
    // An update of a module to the latest version of its user module (the ↑ of its title bar).
    showUpdate(id: ModuleId, available: boolean): void {
        this.getModuleById(id)?.moduleView.setUpdateAvailable(available);
    }

    updateModuleCode(id: ModuleId, code: string): Promise<string | null> {
        var module = this.getModuleById(id);
        return module ? this.editModuleCode(module, code) : Promise.resolve("the module was removed");
    }

    updateModule(module: ModuleClass): void {
        if (module.moduleId !== undefined && this.documents) {
            this.documents.updateInstance(module.moduleId).then((error) => {
                if (error) new Message(Utilitary.messageResource.moduleUpdateFailed.replace("{name}", module.moduleFaust.getName()).replace("{error}", error));
            });
        }
    }

    // The pencil: the resource of the module opened in faustcode (documents/ResourceLink.ts).
    editInFaustcode(module: ModuleClass): void {
        var name = module.moduleFaust.getName();
        if (!this.documents) return;
        this.documents.openInFaustcode(name).then((how) => {
            var t = Utilitary.messageResource;
            if (how == "blocked") new Message(t.faustcodePopupBlocked);
            else if (how == "tab") new Message(t.faustcodeOpenedInTab.replace("{name}", name), undefined, 4000);
            else if (how == "unavailable") new Message(t.faustcodeUnavailable);
        });
    }

    // A resource given a new code by faustcode: all its instances (R4), or the table only if it has none.
    async applyResourceCode(name: string, code: string): Promise<{ error: string | null; instances: number }> {
        var instances = this.instancesOf(name);
        if (instances.length == 0) {
            var resource = this.fResources.find((r) => r.name == name);
            if (!resource) return { error: "unknown resource", instances: 0 };
            resource.code = code;
            this.markModified();
            return { error: null, instances: 0 };
        }
        var error = await this.editModuleCode(instances[0], code);
        return { error, instances: error ? 0 : this.lastEditedInstances };
    }

    // A resource added by faustcode (Save as ▸ faustmodular): in the table, and an instance if `place`.
    async adoptResource(name: string, code: string, place: boolean): Promise<string | null> {
        if (!this.fResources.some((r) => r.name == name)) {
            this.fResources.push({ name, code, wrapped: true, provenance: { kind: "none" } });
            this.markModified();
        }
        if (!place) return null;
        var module = await this.addModuleFromCode(name, code);
        return typeof module == "string" ? module : null;
    }

    resourceNames(): string[] {
        this.syncResources();
        return this.fResources.map((r) => r.name);
    }

    // A module made from the code of the user (faustcode, a new module) at a point of the stage (the center
    // of the window by default); the module, or why it could not be made (the error of the compiler).
    async addModuleFromCode(name: string, code: string, at?: { x: number; y: number }): Promise<ModuleClass | string> {
        name = this.resourceNameFor(name.replace(/\.dsp$/i, "").trim() || "Module", code);
        var position = at ?? this.positionDblTapModule();
        var wrapped = wrapModuleCode(name, code);
        var error = "";
        if (!(await this.compile(name, wrapped, position.x, position.y, (e) => { error = e }))) return error || "the code does not compile";
        var module = await this.createModule({ id: "", name, code: wrapped, x: position.x, y: position.y, params: {}, acc: [] });
        return module ?? "the module could not be created";
    }

    // A new module, at a point of the stage, opened in faustcode to be written.
    async newModule(at: { x: number; y: number }): Promise<void> {
        var module = await this.addModuleFromCode(Utilitary.messageResource.newModuleName, NEW_MODULE_CODE, at);
        if (typeof module == "string") return;
        this.putInRack([module.moduleId], at);
        this.editInFaustcode(module);
    }

    // Creates a module from its description: precompiled factory if any, otherwise compilation.
    // keepId: the module gets the id of its description (undo/redo), instead of a new one.
    private async createModule(description: ModuleDescription, keepId: boolean = false): Promise<ModuleClass | null> {
        var factory: FaustDspFactory | null = null;
        try {
            factory = description.factory ? await this.importFactory(description.factory) : null;
        } catch (e) {
            console.warn(`module ${description.id}: precompiled factory unusable, recompiling`, e);
        }
        var modulations = description.modulations ?? [];
        if (!factory) {
            var code = effectiveCode(description.code, description.channels ?? 1, description.numInputs ?? 0, modulations.map((m) => m.spec));
            factory = await this.compile(description.name, code, description.x, description.y);
        }
        if (!factory) {
            return null;
        }
        var module: ModuleClass = new ModuleClass(Utilitary.idX++, description.x, description.y, description.name, document.getElementById("modules")!, (module) => { this.removeModule(module) }, this.compileFaust);
        module.moduleFaust.setSource(description.code);
        var created = false;
        await module.createDSP(factory, () => { created = true });
        if (!created) {
            module.deleteModule();
            return null;
        }
        var known: string[] = module.moduleFaust.getDSP().getParams() ?? [];
        for (var path in description.params) {
            var current = matchParamPath(path, known);
            if (current !== undefined) {
                module.addInterfaceParam(current, description.params[path]);
            } else if (isDepthAddress(path)) {
                module.addInterfaceParam(path, description.params[path]);      // remembered for a later modulation
            } else {
                console.warn(`module ${description.id} (${description.name}): unknown parameter ${path} ignored`);
            }
        }
        module.recallInterfaceParams();
        module.setFaustInterfaceControles();
        module.setGraphLooks(description.view?.graphs);
        module.setColors(description.view?.colors);
        module.setSavedTabs(description.view?.tabs);
        module.createFaustInterface();
        this.addModule(module, modulations.map((m) => ({ widget: m.widget, spec: m.spec })), keepId ? description.id : undefined, description.stopped, description.channels);
        this.recallAccValues(description.acc, module);
        var orbit = description.view?.orbit;
        var shown = orbit !== undefined && module.setOrbit(orbit);
        if (module.viewSettings(false)) this.patch.updateModule(module.moduleId, { view: module.viewSettings(false) });
        if (shown) this.patchView.refreshModule(module.moduleId);
        await this.retargetModulations(module);
        return module;
    }

    // Modulations saved before 3.65.0 may have a target that also designates a group (a widget labelled as
    // one of its groups, as the Offset slider of modular/Offset.dsp): Faust then modulates every widget of the
    // group. Their targets are computed again, and the module recompiled; the depth set is kept.
    private async retargetModulations(module: ModuleClass): Promise<void> {
        var state = this.patch.getModule(module.moduleId);
        var widgets = this.widgetsOf(module);
        if (!state || !state.modulations.some((m) => designatesGroup(widgets, m.spec.target))) return;
        var depths: Array<{ modulationId: string; value: number }> = [];
        for (var modulation of state.modulations.slice()) {
            var widget = widgets.find((w) => w.address == modulation.widget);
            if (!widget || !designatesGroup(widgets, modulation.spec.target)) continue;
            try {
                var spec = modulationSpec(widget, widgets, modulation.spec.mode);
            } catch (e) {
                continue;       // kept as it is
            }
            var depth = hasDepth(spec.mode) ? this.getDepth(state.id, modulation.id) : undefined;
            if (depth !== undefined) depths.push({ modulationId: modulation.id, value: depth });
            this.patch.setModulationSpec(state.id, modulation.id, spec);
        }
        if (!(await this.recompileModulations(module))) return;
        for (var d of depths) this.setDepth(state.id, d.modulationId, d.value);
    }

    //recall of the accelerometer mapping parameters for each FaustInterfaceControler of the Module
    recallAccValues(mappings: AccMapping[], module: ModuleClass) {
        for (var controle of mappings) {
            for (var moduleControle of module.moduleControles) {
                // only sliders have an accelerometer mapping shown (buttons and checkboxes have no group)
                if (moduleControle.itemParam.address == controle.address && moduleControle.faustInterfaceView.group && moduleControle.faustInterfaceView.slider) {
                    var group = moduleControle.faustInterfaceView.group;
                    var slider = moduleControle.faustInterfaceView.slider;
                    var acc = moduleControle.accelerometerSlider;
                    moduleControle.accelerometerSlider.acc = controle.axis + " " + controle.curve + " " + controle.amin + " " + controle.amid + " " + controle.amax;
                    moduleControle.acc = controle.axis + " " + controle.curve + " " + controle.amin + " " + controle.amid + " " + controle.amax;
                    acc.amax = controle.amax;
                    acc.amid = controle.amid;
                    acc.amin = controle.amin;
                    acc.axis = controle.axis;
                    acc.curve = controle.curve;
                    acc.isEnabled = controle.enabled;
                    AccelerometerHandler.curveSplitter(acc);

                    // only the accelerometer classes are reset: the others (widget, modulation-depth,
                    // modulated...) belong to the view
                    group.classList.remove("x", "y", "z", "disabledAcc");
                    group.classList.add(Axis[controle.axis]);
                    if (!controle.enabled) {
                        group.classList.add("disabledAcc");
                        slider.classList.add("allowed");
                        slider.classList.remove("not-allowed");
                        slider.disabled = false;
                    } else {
                        if (acc.isActive) {
                            slider.classList.add("not-allowed");
                            slider.classList.remove("allowed");
                            slider.disabled = true;
                        } else {
                            slider.classList.add("allowed");
                            slider.classList.remove("not-allowed");
                            slider.disabled = false;
                        }
                    }
                }
            }
        }
    }

    //use to replace all éèàù ' from string and replace it with eeau__
    static cleanName(newName: string): string {
        newName = Utilitary.replaceAll(newName, "é", "e");
        newName = Utilitary.replaceAll(newName, "è", "e");
        newName = Utilitary.replaceAll(newName, "à", "a");
        newName = Utilitary.replaceAll(newName, "ù", "u");
        newName = Utilitary.replaceAll(newName, " ", "_");
        newName = Utilitary.replaceAll(newName, "'", "_");
        return newName;
    }
    //check if string start only with letter (no accent)
    //and contains only letter (no accent) underscore and number for a lenght between 1 and 50 char
    static isNameValid(newName: string): boolean {
        var pattern: RegExp = new RegExp("^[a-zA-Z_][a-zA-Z_0-9]{1,50}$");
        if (pattern.test(newName)) {
            return true
        } else {
            return false
        }
    }

    //rename scene if format is correct and return true otherwise return false
    static rename(input: HTMLInputElement, spanRule: HTMLSpanElement, spanDynamic: HTMLSpanElement): boolean {
        var newName = input.value;
        newName = Scene.cleanName(newName);
        if (Scene.isNameValid(newName)) {
            Utilitary.currentScene.sceneName = newName;
            spanDynamic.textContent = Utilitary.currentScene.sceneName;
            spanRule.style.opacity = "0.6";
            input.style.boxShadow = "0 0 0 green inset";
            input.style.border = "none";
            input.value = Utilitary.currentScene.sceneName;
            var event: CustomEvent = new CustomEvent("updatename")
            document.dispatchEvent(event);
            return true;
        } else {
            spanRule.style.opacity = "1";
            input.style.boxShadow = "0 0 6px yellow inset";
            input.style.border = "3px solid red";
            new Message(Utilitary.messageResource.invalidSceneName);
            return false;
        }
    }

    /***************** PLACES ***************/
    // Where the Output of a new scene is (and the Input of an old one that does not tell), in the window at 100 %.
    inputPlace(): { x: number; y: number } { return { x: 20, y: 90 }; }
    outputPlace(): { x: number; y: number } { return { x: Math.max(20, window.innerWidth - 320), y: 90 }; }

    // the center of the window, on the stage
    positionDblTapModule(): PositionModule {
        var position: PositionModule = new PositionModule();
        var center = this.toStage(window.innerWidth / 2, window.innerHeight / 2);
        position.x = center.x;
        position.y = center.y;
        return position
    }
}
