/*				
    MODULECLASS.JS
    HAND-MADE JAVASCRIPT CLASS CONTAINING A FAUST MODULE AND ITS INTERFACE
*/
import type { FaustDspFactory } from "@grame/faustwasm";

import { reachOf } from "../model/ModulationLight";
import { sliderRange, valueAt } from "../model/SliderScale";
import { ModuleDisplays, ValueRange } from "./Displays";
import type { GraphLook } from "./GraphDisplay";
import { capColors, capVariables, COLOR_VARIABLES, declaredColors, moduleVariables } from "../model/ModuleColors";
import type { ModuleColorSettings, ModuleViewSettings } from "../model/Patch";
import { InterfaceLayout, LayoutItem } from "../view/InterfaceLayout";
import { LayoutNode, UIItem, uiLayout } from "../model/UILayout";
import { isCompact, shortValue } from "../model/CompactBars";
import { ElementCodeFaustParser, FaustInterfaceControler, FaustInterfaceView, setControlerValue } from "./FaustInterface";
import { declaredSignals } from "../model/Signals";
import { Message } from "../Messages";
import { ModuleFaust } from "./ModuleFaust";
import { ModuleView } from "./ModuleView";
import { CompileFaust, IfDSP, Utilitary } from "../Utilitary";
import { AccelerometerHandler } from "../Accelerometer";
import { faustWasmEnv } from "../Main";
import { forgeAccMetadata, updateAccInFaustCode } from "../CodeFaustParser";
import { DEPTH_METADATA, DRIVEN_METADATA, ModulationSpec, depthKey, listWidgets, widgetTarget } from "../model/Modulation";
import { MAX_CHANNELS, ModuleId } from "../model/Patch";
import { userCode } from "../model/ModuleCode";
import { hasOrbitWidgets, orbitDescriptor, OrbitPanel, OrbitSettings } from "./OrbitPanel";

interface DSPCallback { (): void; }

// The delays (ms) of the new attempts to start a silent module, after a module was removed.
const RETRY_DELAYS = [300, 1000, 3000];

// The widest text the value of a slider or a knob can have: one of its bounds.
function longestValue(controler: FaustInterfaceControler): string {
    var digits = parseFloat(controler.precision);
    var texts = [controler.itemParam.min, controler.itemParam.max].map((v) => parseFloat(v).toFixed(isNaN(digits) ? 0 : digits) + " " + (controler.unit ?? ""));
    return texts[0].length > texts[1].length ? texts[0] : texts[1];
}

// An address without the group named after the module, which a new name changes.
const withinModule = (address: string) => address.replace(/^\/[^/]*/, "");

// That of a bargraph (Displays.ts): two decimals under 100, three digits for a compact vertical one.
function longestLevel(item: UIItem & { min?: number; max?: number }): string {
    var min = Number(item.min ?? 0), max = Number(item.max ?? 1);
    if (item.type == "vbargraph" && isCompact(item)) {
        return [min, max, Math.min(Math.max(min, -9.99), max)].map(shortValue).reduce((a, b) => b.length > a.length ? b : a);
    }
    var unit = (item.meta ?? []).find((m) => m.unit)?.unit;
    var bounds = [Math.min(Math.max(min, -99.99), max), Math.max(Math.min(max, 99.99), min), min, max];
    var texts = bounds.map((v) => Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2));
    return texts.reduce((a, b) => b.length > a.length ? b : a) + (unit ? " " + unit : "");
}

export class ModuleClass {
    //id of the module in the patch model (set when the module is added to the scene)
    moduleId: ModuleId;

    moduleView: ModuleView;
    moduleFaust: ModuleFaust;
    moduleControles: FaustInterfaceControler[] = [];

    private deleteCallback: (module: ModuleClass) => void;
    // why the last createDSP failed (shown by the code editors)
    displays: ModuleDisplays | null = null;
    lastError: string | null = null;
    // its audio could not start (its processor failed: past about 120 modules in a tab, audio/ModuleLimit.ts)
    audioFailed = false;
    private fRetrying = false;      // started again by the scene: a new failure is not reported again
    private fModuleInterfaceParams: { [label: string]: string } = {};
    // the Orbit interface, in place of the classic one (null: the classic one), and the widgets it shows
    orbit: OrbitPanel | null = null;
    private fOrbitWidgets = "";

    compileFaust: (conpileFaust: CompileFaust) => Promise<void>;

    constructor(id: number, x: number, y: number, name: string, htmlElementModuleContainer: HTMLElement, removeModuleCallBack: (m: ModuleClass) => void, compileFaust: (compileFaust: CompileFaust) => Promise<void>) {
        this.compileFaust = compileFaust;

        this.deleteCallback = removeModuleCallBack;

        this.moduleView = new ModuleView();
        this.moduleView.createModuleView(id, x, y, name, htmlElementModuleContainer);
        this.moduleFaust = new ModuleFaust(name);
        this.addEvents();
    }

    //add all event listener to the moduleView
    addEvents() {
        // dragging of the module and of its cables is handled by the PatchView (Pointer Events)
        if (this.moduleView.closeButton != undefined) {
            this.moduleView.closeButton.addEventListener("click", () => { this.deleteModule(); });
            this.moduleView.closeButton.addEventListener("touchend", () => { this.deleteModule(); });
        }
        if (this.moduleView.miniButton != undefined) {
            this.moduleView.miniButton.addEventListener("click", () => { this.minModule(); });
            this.moduleView.miniButton.addEventListener("touchend", () => { this.minModule(); });
        }
        if (this.moduleView.maxButton != undefined) {
            this.moduleView.maxButton.addEventListener("click", () => { this.maxModule(); });
            this.moduleView.maxButton.addEventListener("touchend", () => { this.maxModule(); });
        }
        if (this.moduleView.fEditImg != undefined) {
            // the pencil edits the code in faustcode (FaustcodeLink)
            this.moduleView.fEditImg.title = Utilitary.messageResource.editInFaustcode;
            this.moduleView.fEditImg.addEventListener("click", () => { Utilitary.currentScene.editInFaustcode(this) });
        }
        if (this.moduleView.fDuplicate != undefined) {
            this.moduleView.fDuplicate.title = Utilitary.messageResource.moduleDuplicate;
            this.moduleView.fDuplicate.addEventListener("click", () => {
                var scene = Utilitary.currentScene;
                var selection = scene.patchView.getSelection();
                scene.duplicateModules(selection.indexOf(this.moduleId) >= 0 ? selection : [this.moduleId]);
            });
        }
        if (this.moduleView.fOrbitToggle != undefined) {
            this.moduleView.fOrbitToggle.title = Utilitary.messageResource.moduleOrbit;
            this.moduleView.fOrbitToggle.addEventListener("click", () => {
                var scene = Utilitary.currentScene;
                var selection = scene.patchView.getSelection();
                scene.toggleOrbit(selection.indexOf(this.moduleId) >= 0 ? selection : [this.moduleId]);
            });
        }
        if (this.moduleView.fUpdate != undefined) {
            this.moduleView.fUpdate.title = Utilitary.messageResource.moduleUpdate;
            this.moduleView.fUpdate.addEventListener("click", () => { Utilitary.currentScene.updateModule(this) });
        }
    }

    /***************  PRIVATE METHODS  ******************************/

    /*******************************  PUBLIC METHODS  **********************************/
    // Removes the module; its connections are removed with it from the patch (Scene.removeModule).
    deleteModule(): void {

        this.deleteFaustInterface();

        // Then delete the visual element
        if (this.moduleView) {
            this.moduleView.fModuleContainer.parentNode!.removeChild(this.moduleView.fModuleContainer);
        }

        this.deleteDSP(this.moduleFaust.fDSP);
        (this.moduleFaust.fDSP as any) = null;
        (this.moduleFaust.factory as any) = null;
        this.deleteCallback(this);
    }
    //make module smaller
    minModule() {
        this.moduleView.fInterfaceContainer.classList.add("mini");
        this.moduleView.fTitle.classList.add("miniTitle");
        this.moduleView.miniButton.style.display = "none";
        this.moduleView.maxButton.style.display = "block";
        this.redrawCables();
    }
    //restore module size
    maxModule() {
        this.moduleView.fInterfaceContainer.classList.remove("mini");
        this.moduleView.fTitle.classList.remove("miniTitle");
        this.moduleView.maxButton.style.display = "none";
        this.redrawCables();
    }

    //--- Create and Update are called once a source code is compiled and the factory exists
    async createDSP(factory: FaustDspFactory, callback: DSPCallback): Promise<void> {
        this.moduleFaust.factory = factory;
        this.lastError = null;
        try {
            if (factory != null) {
                const { inputs, outputs } = JSON.parse(factory.json);
                if (inputs > MAX_CHANNELS || outputs > MAX_CHANNELS) {
                    this.lastError = `${Utilitary.messageResource.errorCreateDSP} : ${inputs} inputs and ${outputs} outputs, the maximum is ${MAX_CHANNELS}`;
                    new Message(`${Utilitary.messageResource.errorCreateDSP} : ${inputs} inputs and ${outputs} outputs, the maximum is ${MAX_CHANNELS}`);
                    Utilitary.hideFullPageLoading();
                    return;
                }
                var moduleFaust = this.moduleFaust;
                const faustMonoDspGenerator = new faustWasmEnv.FaustMonoDspGenerator();
                const dsp = typeof AudioWorklet !== "undefined"
                        ? await faustMonoDspGenerator.createNode(Utilitary.audioContext, "FaustDSP", factory)
                        : await faustMonoDspGenerator.createNode(Utilitary.audioContext, "FaustDSP", factory, true, 1024);
                // To activate the AudioWorklet mode
                //faust.createDSPWorkletInstance(factory, Utilitary.audioContext, function(dsp) { moduleFaust.fDSP = dsp; callback(); });
                if (dsp != null) {
                    moduleFaust.fDSP = dsp;
                    // faustwasm throws the error of the processor, which nobody sees: the module is shown silent
                    var node = dsp as unknown as AudioWorkletNode;
                    if (typeof AudioWorkletNode != "undefined" && node instanceof AudioWorkletNode) {
                        var quiet = this.fRetrying;
                        node.onprocessorerror = () => this.onAudioFailed(node as unknown as IfDSP, quiet);
                    }
                    // the names of the ports the module declares (declare inlets "..."; declare outlets "...";)
                    var meta: Array<Record<string, string>> = JSON.parse(factory.json).meta ?? [];
                    var names = (key: string) => (meta.find((m) => m[key] !== undefined)?.[key] ?? "").split(";").map((n) => n.trim()).filter(Boolean);
                    this.moduleView.setPortNames(names("inlets"), names("outlets"));
                    this.fDeclaredColors = declaredColors(meta);
                    this.moduleView.signals = declaredSignals(meta.find((m) => m.signals !== undefined)?.signals);
                    callback();
                } else {
                    new Message(Utilitary.messageResource.errorCreateDSP);
                    Utilitary.hideFullPageLoading();
                }
            } else {
                throw new Error("create DSP Error : null factory");
            }
        } catch (e) {
            this.lastError = Utilitary.messageResource.errorCreateDSP + " : " + e;
            new Message(this.lastError)
            Utilitary.hideFullPageLoading();
        }
    }

    // The processor of a DSP failed: if it is the DSP of the module, the module is shown silent and the
    // scene reports it (with the others of the moment).
    private onAudioFailed(dsp: IfDSP, quiet: boolean): void {
        if (dsp !== this.moduleFaust.fDSP) return;
        this.setAudioFailed(true);
        if (!quiet) {
            Utilitary.currentScene?.reportAudioFailure(this);
        } else if (this.fAttempt < RETRY_DELAYS.length) {
            // started again too early: the memory of the module removed is not given back yet (it is, once
            // its processor is collected in the audio thread)
            var attempt = this.fAttempt;
            setTimeout(() => { if (this.audioFailed) void this.retryAudio(attempt + 1); }, RETRY_DELAYS[attempt]);
        }
    }
    private fAttempt = 0;

    private setAudioFailed(failed: boolean): void {
        this.audioFailed = failed;
        var container = this.moduleView.fModuleContainer;
        container.classList.toggle("audio-failed", failed);
        if (failed) container.title = Utilitary.messageResource.audioFailedTitle;
        else container.removeAttribute("title");
    }

    // Starts the audio of a silent module again (a module was removed: there may be room now); silent again,
    // it is not reported again.
    async retryAudio(attempt = 0): Promise<void> {
        if (!this.audioFailed || this.fRetrying || !this.moduleFaust.factory) return;
        this.fAttempt = attempt;
        this.fRetrying = true;
        this.setAudioFailed(false);
        try {
            await this.replaceDSP(this.moduleFaust.factory);
        } finally {
            this.fRetrying = false;
        }
    }

    //--- Replace the DSP of the module
    // Used after a code edition (`source`: new name and base code) and when its widget modulations
    // change (same code). The current DSP and interface stay until the new DSP exists; parameter
    // values are kept. The connections whose ports still exist are kept (Scene.updateModuleDSP),
    // the others are removed and reported.
    async replaceDSP(factory: FaustDspFactory, source?: { name: string; code: string; channels?: number }): Promise<boolean> {
        var toDelete: IfDSP = this.moduleFaust.fDSP;
        var previousFactory = this.moduleFaust.factory;
        this.saveInterfaceParams();
        var created = false;
        await this.createDSP(factory, () => { created = true; });
        if (!created) {
            this.moduleFaust.factory = previousFactory;
            return false;
        }
        var edited = !source || source.code != this.moduleFaust.fSource;
        if (source) {
            this.moduleFaust.fName = source.name;
            this.moduleFaust.fSource = source.code;
        }
        this.deleteFaustInterface();
        this.setFaustInterfaceControles();
        this.createFaustInterface();
        this.recallInterfaceParams();
        this.refreshOrbit();

        // the previous DSP is destroyed after the crossfade with the new one (AudioGraph)
        var channels = Utilitary.currentScene.patch.getModule(this.moduleId)?.channels ?? 1;
        var removed = Utilitary.currentScene.updateModuleDSP(this, () => this.deleteDSP(toDelete), source?.channels);
        if (edited && source?.channels == 1 && channels > 1) {
            new Message(Utilitary.messageResource.channelsLost.replace("{name}", this.moduleFaust.getName()).replace("{count}", String(removed.length)));
        } else if (edited && removed.length > 0) {
            var dsp = this.moduleFaust.getDSP();
            new Message(Utilitary.messageResource.connectionsRemovedByArity
                .replace("{name}", this.moduleFaust.getName())
                .replace("{inputs}", String(dsp.getNumInputs()))
                .replace("{outputs}", String(dsp.getNumOutputs()))
                .replace("{count}", String(removed.length)));
        }
        return true;
    }

    /******************** ORBIT INTERFACE *************************/
    // The Orbit interface (OrbitPanel, faust-orbit-ui) in place of the classic one: the values stay those
    // of the controllers (a gesture in the Orbit sets them as a slider does).

    // The widgets of the module the Orbit can show (none: a display, a module without settings).
    canShowOrbit(): boolean {
        return hasOrbitWidgets(this.uiDescriptor());
    }

    private uiDescriptor(): any[] {
        var dsp = this.moduleFaust.getDSP();
        return dsp ? JSON.parse(dsp.getJSON()).ui : [];
    }

    // Shows the Orbit interface (its size, the layout of its points) or the classic one (null); false
    // when the module has nothing the Orbit can show.
    setOrbit(settings: OrbitSettings | null): boolean {
        if (!settings) {
            if (this.orbit) {
                this.orbit.destroy();
                this.orbit = null;
                this.moduleView.fModuleContainer.classList.remove("orbit-mode");
                this.layoutInterface();
            }
            return true;
        }
        var ui = this.uiDescriptor();
        if (!hasOrbitWidgets(ui)) return false;
        if (this.orbit) {
            this.orbit.setSize(settings.width, settings.height);
            this.redrawCables();
            return true;
        }
        this.orbit = new OrbitPanel(ui, {
            values: () => this.orbitValues(),
            setValue: (address, value) => {
                var controler = this.moduleControles.find((c) => c.itemParam.address == address);
                if (!controler) return;
                setControlerValue(controler, value, (a, v) => this.moduleFaust.getDSP().setParamValue(a, v));
                // a button, pressed and released, is not a state of the scene
                if (controler.itemParam.type != "button") Utilitary.currentScene?.markModified();
            },
            gesture: () => { },
            changed: () => Utilitary.currentScene?.viewChanged(this),
        }, settings, (frame) => {
            var container = this.moduleView.fModuleContainer;
            container.classList.add("orbit-mode");
            container.insertBefore(frame, this.moduleView.fInterfaceContainer.nextSibling);
        });
        this.fOrbitWidgets = JSON.stringify(orbitDescriptor(ui));
        this.redrawCables();
        return true;
    }

    orbitSettings(): OrbitSettings | null {
        return this.orbit ? this.orbit.settings() : null;
    }

    // The values of the controllers shown in the Orbit (after an undo, a recall).
    syncOrbit(): void {
        this.orbit?.sync();
    }

    // The interface of the module changed (its code): the Orbit is made again if its widgets changed (the
    // layout of the former ones would not fit), else its values are updated.
    private refreshOrbit(): void {
        if (!this.orbit) return;
        var ui = this.uiDescriptor();
        if (JSON.stringify(orbitDescriptor(ui)) == this.fOrbitWidgets) {
            this.orbit.sync();
            return;
        }
        var { width, height } = this.orbit.settings();
        this.setOrbit(null);
        if (!this.setOrbit({ width, height })) Utilitary.currentScene?.viewChanged(this);
    }

    private orbitValues(): Record<string, number> {
        var values: Record<string, number> = {};
        for (var c of this.moduleControles) {
            var value = parseFloat(c.value);
            if (!isNaN(value)) values[c.itemParam.address] = value;
        }
        return values;
    }

    // Redraws the cables of the module (its size or ports changed).
    private redrawCables(): void {
        if (this.moduleId !== undefined) {
            Utilitary.currentScene.patchView.redrawModule(this.moduleId);
        }
    }

    private deleteDSP(todelete: IfDSP): void {
        if (todelete)
            todelete.destroy();
            // faust.deleteDSPInstance(todelete);
    }
    /******************** EDIT SOURCE & RECOMPILE *************************/
    // The code is edited in faustcode (the pencil, FaustcodeLink, Scene.editModuleCode).

    // Replaces the code of the module (code dropped on it): `code` is a complete module code.
    // A code dropped on the module: it replaces the code of its resource, so of all its instances, which
    // keep their name (Documentation/SCENE-RESOURCES-SPEC.md, R5).
    update(_name: string, code: string): Promise<boolean> {
        return Utilitary.currentScene.editModuleCode(this, userCode(code)).then((error) => {
            if (error) new Message(error);
            Utilitary.hideFullPageLoading();
            return error == null;
        });
    }

    /***************** CREATE/DELETE the DSP Interface ********************/

    // Fill fInterfaceContainer with the DSP's Interface (--> see FaustInterface.js)
    setFaustInterfaceControles(): void {

        this.moduleView.fTitle.textContent = this.moduleFaust.fName;
        var moduleFaustInterface = new FaustInterfaceControler(
            (faustInterface) => { this.interfaceSliderCallback(faustInterface) },
            (adress, value) => { this.moduleFaust.fDSP.setParamValue(adress, +value) }
        );
        this.moduleControles = moduleFaustInterface.parseFaustJsonUI(JSON.parse(this.moduleFaust.fDSP.getJSON()).ui, this);
    }

    // Create FaustInterfaceControler, set its callback and add its AccelerometerSlider. The widgets are
    // laid out in the groups of the code, shown as sections (model/UILayout.ts).
    createFaustInterface() {
        var elements = new Map<string, HTMLElement>();
        for (var i = 0; i < this.moduleControles.length; i++) {
            var faustInterfaceControler = this.moduleControles[i];
            faustInterfaceControler.setParams();
            faustInterfaceControler.faustInterfaceView = new FaustInterfaceView(faustInterfaceControler.itemParam.type)
            var element = faustInterfaceControler.createFaustInterfaceElement()!;
            // widgets are drop targets of modulation cables (PatchView), designated by their address
            element.dataset.widget = faustInterfaceControler.itemParam.address;
            element.classList.add("widget");
            if ((faustInterfaceControler.itemParam.meta ?? []).some((m: any) => DEPTH_METADATA in m)) {
                // depth of a widget modulation: shown as a compact control next to the widget
                element.classList.add("modulation-depth");
                if (faustInterfaceControler.faustInterfaceView.label) {
                    faustInterfaceControler.faustInterfaceView.label.textContent = Utilitary.messageResource.modulationDepth;
                }
            }
            elements.set(faustInterfaceControler.itemParam.address, element);
            // a value typed in place of the value shown: kept in the range, on the grid of the step, set as
            // it is (with a logarithmic scale, the position of the slider would not give it exactly)
            const typed = faustInterfaceControler;
            typed.faustInterfaceView.onValueTyped = (value) => {
                setControlerValue(typed, typedValue(typed.itemParam, value), (a, v) => this.moduleFaust.getDSP().setParamValue(a, v));
                Utilitary.currentScene?.markModified();
                this.syncOrbit();
            };
            faustInterfaceControler.interfaceCallback = this.interfaceSliderCallback.bind(this);
            faustInterfaceControler.updateFaustCodeCallback = this.updateCodeFaust.bind(this);
            faustInterfaceControler.setEventListener();
            faustInterfaceControler.createAccelerometer();
        }
        // the sections and the widgets, in the order of the code; a place for each bargraph
        var container = this.moduleView.getInterfaceContainer();
        var bars = new Map<string, HTMLElement>();
        var layout: LayoutItem[] = [];
        var later = new Map<string, { items: LayoutItem[]; at: number; vertical: boolean; longest: string; compact?: UIItem }>();
        // an hgroup: a row of its children (wrapped); a tgroup: a tab per child, the one chosen remembered
        // items: the same tree, for the placement (view/InterfaceLayout.ts)
        var build = (nodes: LayoutNode[], parent: HTMLElement, path: string, items: LayoutItem[]) => {
            for (var node of nodes) {
                if (node.kind == "group") {
                    var section = document.createElement("div");
                    section.className = "ui-group ui-" + node.type + (node.label ? " ui-section ui-level-" + Math.min(node.level, 3) : "");
                    var title: HTMLElement | null = null;
                    // the tabs have their own titles: that of their group has no place
                    if (node.label && node.type != "tgroup") {
                        var heading = document.createElement("div");
                        heading.className = "ui-group-label";
                        heading.textContent = node.label;
                        if (node.tooltip) heading.title = node.tooltip;
                        section.appendChild(heading);
                        title = heading;
                    }
                    var key = path + "/" + node.title;
                    if (node.type == "hgroup") {
                        var row = document.createElement("div");
                        row.className = "ui-row";
                        section.appendChild(row);
                        const elements: LayoutItem[] = [];
                        items.push({ kind: "row", section, heading: title, items: elements });
                        build(node.children, row, key, elements);
                    } else if (node.type == "tgroup") {
                        items.push(this.buildTabs(node.children, section, key, build));
                    } else {
                        const elements: LayoutItem[] = [];
                        items.push({ kind: "column", section, heading: title, items: elements });
                        build(node.children, section, key, elements);
                    }
                    parent.appendChild(section);
                } else if (["hbargraph", "vbargraph", "graph"].includes(node.item.type)) {
                    var place = document.createElement("div");
                    place.className = "display-place";
                    bars.set(node.item.address!, place);
                    parent.appendChild(place);
                    if (!node.hidden) later.set(node.item.address!, { items, at: items.length, vertical: node.item.type == "vbargraph", longest: longestLevel(node.item), compact: isCompact(node.item) ? node.item : undefined });
                    if (!node.hidden) items.push(null as any);          // the bar is made by the displays, below
                } else {
                    var widget = elements.get(node.item.address!);
                    if (!widget) continue;
                    elements.delete(node.item.address!);
                    if (node.hidden) widget.classList.add("ui-hidden");
                    if (node.tooltip) widget.title = node.tooltip;
                    parent.appendChild(widget);
                    var controler = this.moduleControles.find((c) => c.itemParam.address == (node as any).item.address)!;
                    items.push({ kind: "control", element: widget, vertical: node.item.type == "vslider", longest: longestValue(controler) });
                }
            }
        };
        build(uiLayout(JSON.parse(this.moduleFaust.getDSP().getJSON()).ui, this.moduleFaust.getName()), container, "", layout);
        elements.forEach((widget) => container.appendChild(widget));     // none expected
        // bargraphs, oscilloscope or spectrum (Displays.ts)
        this.displays?.dispose();
        // the widgets a modulation may move: their key (Modulation.depthKey), and the hidden bargraph that reports
        // the value it gives them ([driven:<key>])
        var ui = JSON.parse(this.moduleFaust.getDSP().getJSON()).ui;
        var widgets = listWidgets(ui);
        var modulable = new Map<string, FaustInterfaceControler>();
        for (var c of this.moduleControles) {
            if ((c.itemParam.meta ?? []).some((m) => DEPTH_METADATA in m)) continue;
            try { modulable.set(depthKey({ target: widgetTarget(widgets, c.itemParam.address) } as any), c); } catch { /* ambiguous */ }
        }
        var driven = new Map<string, (value: number, range?: ValueRange) => void>();
        for (var w of widgets) {
            const view = modulable.get(w.meta[DRIVEN_METADATA] ?? "")?.faustInterfaceView;
            // a module compiled by the versions 3.79 has bargraphs for the extremes too
            if (!view || "extent" in w.meta) continue;
            if (view.button || view.checkbox) {
                // lit while the signal holds it at 1
                driven.set(w.address, (value) => view.setLit(value >= 0.5));
                continue;
            }
            const light = view.modulationLight();
            if (!light) continue;
            driven.set(w.address, (value, range) => light.report(value, range));
            const depth = this.moduleControles.find((c) => (c.itemParam.meta ?? []).some((m) => m[DEPTH_METADATA] == w.meta[DRIVEN_METADATA]));
            if (depth) depth.faustInterfaceView.onMoved = () => light.touch();
        }
        this.displays = new ModuleDisplays(container, this.moduleFaust.getDSP() as any, Utilitary.audioContext, {
            place: (address) => bars.get(address),
            output: (address, value, range) => driven.get(address)?.(value, range),
            // the values of the interface (those of the DSP of an AudioWorklet node lag behind)
            param: (address) => {
                var controler = this.moduleControles.find((c) => c.itemParam.address == address);
                return controler ? parseFloat(controler.value) : undefined;
            },
            // a widget set by the display (its size): as by the interface, saved and undone
            setParam: (address, value) => {
                var controler = this.moduleControles.find((c) => c.itemParam.address == address);
                if (!controler) return;
                setControlerValue(controler, value, (a, v) => this.moduleFaust.getDSP().setParamValue(a, v));
                Utilitary.currentScene.markModified();
            },
            graphs: {
                setting: (label, near) => {
                    const common = (a: string) => { let i = 0; while (i < a.length && a[i] == near[i]) i++; return i; };
                    const found = this.moduleControles.filter((c) => c.itemParam.label.trim() == label.trim())
                        .sort((a, b) => common(b.itemParam.address) - common(a.itemParam.address))[0];
                    const value = found ? parseFloat(found.value) : NaN;
                    return isNaN(value) ? undefined : value;
                },
                look: (address) => this.fGraphLooks[withinModule(address)] ?? {},
                setLook: (address, look) => {
                    this.fGraphLooks = { ...this.fGraphLooks, [withinModule(address)]: look };
                    Utilitary.currentScene?.viewChanged(this);
                },
            },
            // the size of the display, or the widgets shown, may have changed
            shown: (state) => this.interfaceLayout?.check(state),
        });
        later.forEach((bar, address) => {
            bar.items[bar.at] = { kind: "control", element: bars.get(address)!.querySelector<HTMLElement>(".display-bar, .display-frame")!, vertical: bar.vertical, longest: bar.longest, compact: bar.compact };
        });
        var frame = container.querySelector<HTMLElement>(":scope > .display-frame");
        if (frame) layout.push({ kind: "control", element: frame, vertical: false, longest: "" });
        this.showColors();
        this.interfaceLayout = new InterfaceLayout(container, this.moduleView.fTitle, layout);
        this.layoutInterface();
        document.fonts?.ready.then(() => this.layoutInterface());
        // ◎ for the modules whose settings the Orbit can show
        if (this.moduleView.fOrbitToggle) this.moduleView.fOrbitToggle.style.display = this.canShowOrbit() ? "" : "none";
    }

    // The cables that modulate a widget, as a text.
    showSources(address: string, cables: string): void {
        this.moduleControles.find((c) => c.itemParam.address == address)?.faustInterfaceView?.light?.sources(cables);
    }

    // While the depth of a modulation is set: the range its signal can reach, on its widget (null: not any more).
    showReach(address: string, spec: ModulationSpec, depth: number | null): void {
        var controler = this.moduleControles.find((c) => c.itemParam.address == address);
        var light = controler?.faustInterfaceView?.light;
        light?.reach(depth === null ? null : reachOf(spec, controler!.range, Number(controler!.value), depth));
    }

    private interfaceLayout: InterfaceLayout | null = null;

    // Places the settings: the interface is new, its title has changed, or it is shown again.
    layoutInterface(): void {
        this.interfaceLayout?.update();
        this.redrawCables();
    }

    // The tab chosen in each tgroup of the module (by the path of its labels): kept when the interface is
    // rebuilt (recompilation), saved with the document, not recorded by the history.
    private fTabs = new Map<string, number>();

    // How the graphs of the module are looked at (GraphDisplay.ts), by their address in the module.
    private fGraphLooks: Record<string, GraphLook> = {};

    // How the module is shown, when it is not as at first; `all`: with what the history does not record.
    viewSettings(all: boolean): ModuleViewSettings | undefined {
        const view: ModuleViewSettings = {};
        const orbit = this.orbitSettings();
        if (orbit) view.orbit = all ? orbit : { width: orbit.width, height: orbit.height };
        const looks = Object.entries(this.fGraphLooks).filter(([, look]) => Object.values(look).some((v) => v !== undefined)).sort(([a], [b]) => a < b ? -1 : 1);
        if (looks.length > 0) view.graphs = Object.fromEntries(looks);
        const tabs = [...this.fTabs].filter(([, i]) => i > 0).map(([key, i]) => [withinModule(key), i]);
        if (Object.keys(this.fColors).length > 0) view.colors = this.fColors;
        if (all && tabs.length > 0) view.tabs = Object.fromEntries(tabs);
        return Object.keys(view).length > 0 ? view : undefined;
    }

    // The looks of the graphs, seen at the next frame.
    setGraphLooks(looks: Record<string, GraphLook> | undefined): void {
        this.fGraphLooks = looks ?? {};
    }

    // The colours of its panel and of its caps (model/ModuleColors.ts): those its program declares, and those the user gave it,
    // that take their place.
    private fDeclaredColors: ModuleColorSettings = {};
    private fColors: ModuleColorSettings = {};
    get colors(): ModuleColorSettings { return this.fColors; }
    get declaredColors(): ModuleColorSettings { return this.fDeclaredColors; }

    setColors(colors: ModuleColorSettings | undefined): void {
        const { panel, knobs } = colors ?? {};
        this.fColors = { ...(panel ? { panel } : {}), ...(knobs ? { knobs } : {}) };
        this.showColors();
    }

    // The colours, as CSS variables: on the module, and on each widget whose caps have their own.
    private showColors(): void {
        const { panel = "gray", knobs = "black" } = { ...this.fDeclaredColors, ...this.fColors };
        const paint = (element: HTMLElement, variables: Record<string, string>) => {
            COLOR_VARIABLES.forEach((name) => { if (!(name in variables)) element.style.removeProperty(name); });
            Object.entries(variables).forEach(([name, value]) => element.style.setProperty(name, value));
        };
        paint(this.moduleView.fModuleContainer, moduleVariables(panel, knobs));
        const own = capColors(this.uiDescriptor());
        for (const c of this.moduleControles) {
            const widget = c.faustInterfaceView?.group, color = own.get(c.itemParam.address);
            if (widget) paint(widget, color && color != knobs ? capVariables(color, panel) : {});
        }
    }

    // The tabs chosen in a document, before the interface is made.
    private fSavedTabs: Record<string, number> = {};
    setSavedTabs(tabs: Record<string, number> | undefined): void {
        this.fSavedTabs = tabs ?? {};
    }

    // The children of a tgroup as tabs: a bar of their titles, one page shown.
    private buildTabs(children: LayoutNode[], section: HTMLElement, key: string, build: (nodes: LayoutNode[], parent: HTMLElement, path: string, items: LayoutItem[]) => void): LayoutItem {
        var bar = document.createElement("div");
        bar.className = "ui-tabs";
        var pages = document.createElement("div");
        pages.className = "ui-pages";
        section.append(bar, pages);
        var shown = children.filter((c) => c.kind == "widget" ? !c.hidden : true);
        var buttons: HTMLElement[] = [], contents: HTMLElement[] = [];
        var items: LayoutItem[] = [];
        var select = (i: number, redraw: boolean) => {
            buttons.forEach((b, j) => b.classList.toggle("selected", j == i));
            contents.forEach((p, j) => p.classList.toggle("selected", j == i));
            this.fTabs.set(key, i);
            if (redraw) Utilitary.currentScene?.markModified();
            if (redraw) this.redrawCables();          // the modulation ports of the widgets shown or hidden
        };
        shown.forEach((child, i) => {
            var button = document.createElement("button");
            button.type = "button";
            button.className = "ui-tab";
            button.textContent = (child.kind == "group" ? child.title : child.item.label) || String(i + 1);
            button.addEventListener("click", () => select(i, true));
            ["mousedown", "touchstart", "pointerdown"].forEach((type) => button.addEventListener(type, (e) => e.stopPropagation()));
            bar.appendChild(button);
            buttons.push(button);
            var page = document.createElement("div");
            page.className = "ui-page";
            // the title of the child is that of its tab: not repeated as a section
            build([child.kind == "group" ? { ...child, label: null } : child], page, key, items);
            pages.appendChild(page);
            contents.push(page);
        });
        select(Math.min(this.fTabs.get(key) ?? this.fSavedTabs[withinModule(key)] ?? 0, Math.max(0, shown.length - 1)), false);
        return { kind: "tabs", section, bar, pages: items };
    }

    // Delete all FaustInterfaceControler
    private deleteFaustInterface(): void {
        this.moduleControles.forEach((c) => c.faustInterfaceView?.light?.dispose());
        this.displays?.dispose();
        this.displays = null;
        this.deleteAccelerometerRef();

        while (this.moduleView.fInterfaceContainer.childNodes.length != 0) {
            this.moduleView.fInterfaceContainer.removeChild(this.moduleView.fInterfaceContainer.childNodes[0]);
        }
    }

    // Remove AccelerometerSlider ref from AccelerometerHandler
    private deleteAccelerometerRef() {
        for (var i = 0; i < this.moduleControles.length; i++) {
            if (this.moduleControles[i].accelerometerSlider != null && this.moduleControles[i].accelerometerSlider != undefined) {
                var index = AccelerometerHandler.faustInterfaceControler.indexOf(this.moduleControles[i]);
                AccelerometerHandler.faustInterfaceControler.splice(index, 1);
                delete (this.moduleControles[i] as any).accelerometerSlider;
            }
        }
        this.moduleControles = [];
    }

    // set DSP value to all FaustInterfaceControlers
    setDSPValue() {
        for (var i = 0; i < this.moduleControles.length; i++) {
            this.moduleFaust.fDSP.setParamValue(this.moduleControles[i].itemParam.address, +this.moduleControles[i].value)
        }
    }

    // set DSP value to specific FaustInterfaceControlers
    setDSPValueCallback(address: string, value: string) {
        this.moduleFaust.fDSP.setParamValue(address, +value)
    }

    // Updates Faust Code with new accelerometer metadata
    updateCodeFaust(details: ElementCodeFaustParser) {
        var m = forgeAccMetadata(details.newAccValue, details.isEnabled);
        var s = updateAccInFaustCode(this.moduleFaust.fSource, details.sliderName, m);
        this.moduleFaust.fSource = s;
    }

    //---- Generic callback for Faust Interface
    //---- Called every time an element of the UI changes value
    interfaceSliderCallback(faustControler: FaustInterfaceControler): any {
        var val: string
        if (faustControler.faustInterfaceView.slider) {
            var input: HTMLInputElement = faustControler.faustInterfaceView.slider;
            // linear or logarithmic ([scale:log]) scale: model/SliderScale.ts
            val = valueAt(faustControler.range ?? sliderRange(faustControler.itemParam), parseFloat(input.value)).toFixed(parseFloat(faustControler.precision));
        } else if (faustControler.faustInterfaceView.checkbox) {
            val = faustControler.faustInterfaceView.checkbox.checked ? "1" : "0";
            faustControler.faustInterfaceView.setLit(val == "1");
        } else if (faustControler.faustInterfaceView.button) {
            var input: HTMLInputElement = faustControler.faustInterfaceView.button;
            if (faustControler.value == undefined || faustControler.value == "0") {
                faustControler.value = val = "1"
            } else {
                faustControler.value = val = "0"
            }
            faustControler.faustInterfaceView.setLit(val == "1");      // lit while held down
        }
        var text: string = faustControler.itemParam.address;
        faustControler.value = val!;

        var output: HTMLElement = faustControler.faustInterfaceView.output;

        //---- update the value text
        if (output)
            output.textContent = "" + val! + " " + faustControler.unit;

        // 	Search for DSP then update the value of its parameter.
        this.moduleFaust.fDSP.setParamValue(text, +val!);
        // a slider or a checkbox is a state of the scene (a button, pressed and released, is not)
        if (faustControler.faustInterfaceView.slider || faustControler.faustInterfaceView.checkbox) Utilitary.currentScene?.markModified();
    }
    interfaceButtonCallback(faustControler: FaustInterfaceControler, val?: number): any {

        var text: string = faustControler.itemParam.address;
        faustControler.value = val!.toString();

        var output: HTMLElement = faustControler.faustInterfaceView.output;

        //---- update the value text
        if (output)
            output.textContent = "" + val + " " + faustControler.unit;

        // 	Search for DSP then update the value of its parameter.
        this.moduleFaust.fDSP.setParamValue(text, val!);
    }

    // Save graphical parameters of a Faust Node
    saveInterfaceParams(): void {

        var controls = this.moduleControles;
        for (var j = 0; j < controls.length; j++) {
            var text: string = controls[j].itemParam.address;
            this.fModuleInterfaceParams[text] = controls[j].value;
        }
    }
    recallInterfaceParams(): void {

        for (var key in this.fModuleInterfaceParams)
            this.moduleFaust.fDSP.setParamValue(key, +this.fModuleInterfaceParams[key]);
    }
    getInterfaceParams(): { [label: string]: string } {
        return this.fModuleInterfaceParams;
    }
    setInterfaceParams(parameters: { [label: string]: string }): void {
        this.fModuleInterfaceParams = parameters;
    }
    addInterfaceParam(path: string, value: number): void {
        this.fModuleInterfaceParams[path] = value.toString();
    }
}

// A value typed for a widget: kept in its range, on the grid of its step from its minimum.
export function typedValue(item: { min: string | number; max: string | number; step: string | number }, value: number): number {
    var min = Number(item.min), max = Number(item.max), step = Number(item.step);
    var v = Math.min(max, Math.max(min, value));
    if (step > 0 && isFinite(step)) v = Math.min(max, min + Math.round((v - min) / step) * step);
    return v;
}
