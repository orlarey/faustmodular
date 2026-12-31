/*				MAIN.JS
    Entry point of the Program
    intefaces used through the app
*/
import { newScene } from "./model/AudioModules";
import { STARTER_CENTERED, starterPatch, starterWanted } from "./documents/Starter";
import { Stores } from "./store/Stores";
import { StoreTokens, Publishing } from "./store/Publishing";
import { storedCode } from "./documents/DocumentFormat";
import { storeLink, withoutStoreLink } from "./store/StoreLink";
import type { ab2str, FaustCompiler, FaustMonoDspGenerator, FaustPolyDspGenerator, str2ab } from "@grame/faustwasm";
import type * as faustwasm from "@grame/faustwasm";

import jsURL from "@grame/faustwasm/libfaust-wasm/libfaust-wasm.js?url";
import dataURL from "@grame/faustwasm/libfaust-wasm/libfaust-wasm.data?url";
import wasmURL from "@grame/faustwasm/libfaust-wasm/libfaust-wasm.wasm?url";

import { AccelerometerHandler } from "./Accelerometer";
import { App } from "./App";
import { DriveAPI } from "./DriveAPI";
import { Resources } from "./Resources";
import { Utilitary } from "./Utilitary";
import { Message } from "./Messages";
import { APP_TITLE, APP_VERSION } from "./Version";
import { Documents } from "./documents/Documents";
import { ResourceLink } from "./documents/ResourceLink";
import { shippedEnvironment } from "./documents/Environment";
import { startOnGesture } from "./audio/StartOnGesture";
import { DspMeter } from "./audio/DspMeter";
import { AssistantPanel } from "./remote/AssistantPanel";
import { Bridge } from "./remote/Bridge";
import { Commands } from "./remote/Commands";
import { registerWebMcp } from "./remote/WebMcp";
import { Compiler } from "./compiler/Compiler";
import { FactoryCache, IndexedPrograms } from "./compiler/FactoryCache";
import faustwasmPackage from "@grame/faustwasm/package.json";

//@ts-ignore
declare const faust: never;

export let faustWasmEnv: {
    faustwasm: typeof faustwasm;
    faustCompiler: FaustCompiler;       // in the page: its version, its libraries
    compiler: Compiler;                 // compiles the modules, in a worker
    FaustMonoDspGenerator: typeof FaustMonoDspGenerator;
    FaustPolyDspGenerator: typeof FaustPolyDspGenerator;
    ab2str: typeof ab2str;
    str2ab: typeof str2ab;
};

//init is call by libfaust-wasm.js load end handler

//initialization af the app, create app and resource to get text with correct localization
//then resumeInit on callback when text is loaded
export async function init(): Promise<void> {
    console.log(APP_TITLE);
    //@ts-ignore
    const faustwasm = await import("@grame/faustwasm");
    console.log(faustwasm);
    const { instantiateFaustModuleFromFile, FaustCompiler, LibFaust, FaustMonoDspGenerator, FaustPolyDspGenerator, ab2str, str2ab } = faustwasm;
    const faustModule = await instantiateFaustModuleFromFile(jsURL, dataURL, wasmURL);
    const libFaust = new LibFaust(faustModule);
    const faustCompiler = new FaustCompiler(libFaust);
    const absolute = (address: string) => new URL(address, document.baseURI).href;
    faustWasmEnv = {
        faustwasm,
        faustCompiler,
        compiler: new Compiler({ js: absolute(jsURL), data: absolute(dataURL), wasm: absolute(wasmURL) }, faustCompiler,
            // the names of the files change with their content (vite), the libraries included
            new FactoryCache([faustwasmPackage.version, wasmURL, dataURL].map((s) => s.split("/").pop()).join(" "), "indexedDB" in globalThis ? new IndexedPrograms() : null)),
        FaustMonoDspGenerator,
        FaustPolyDspGenerator,
        ab2str,
        str2ab
    };

    var app: App = new App();
    Resources.getResources(app);
}
//callback when text is loaded. resume the initialization
export function resumeInit(app: App) {
    var dspMeterReady: Promise<DspMeter | null> = Promise.resolve(null);
    //create div which will contain all Messages and Confirm
    app.createDialogue();
    //create audiocontext if available, otherwise app can't work
    try {
        const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
        Utilitary.audioContext = new AudioContext({ latencyHint: 0.00001 });
        Utilitary.audioContext.destination.channelInterpretation = "discrete";
        Utilitary.audioContext.destination.channelCount = Utilitary.audioContext.destination.maxChannelCount;
        startOnGesture(Utilitary.audioContext);
        // the load meter wraps the processors registered after it: loaded first (audio/DspMeter.ts)
        dspMeterReady = DspMeter.install(Utilitary.audioContext);
    } catch (e) {
        new Message(Utilitary.messageResource.errorNoWebAudioAPI);
        Utilitary.hideFullPageLoading();
    }
    Utilitary.addFullPageLoading();

    app.createAllScenes();
    app.createMenu();

    var accHandler: AccelerometerHandler = new AccelerometerHandler();
    Utilitary.accHandler = accHandler;
    accHandler.getAccelerometerValue();

    Utilitary.driveApi = new DriveAPI();
    app.menu.setDriveApi(Utilitary.driveApi);
    Utilitary.driveApi.checkAuth();

    // Access point for debugging and end-to-end tests (browser console: faustmodular.scene.patch);
    // faustPlayground: its name before 2.10.0
    // the stores followed (Documentation/STORE-SPEC.md), read in the background
    var stores = new Stores();
    // the stores with a token: in read and write (the tokens: only sent to GitHub)
    var publishing = new Publishing(new StoreTokens(), stores);
    app.menu.fileMenu.publishing = publishing;
    app.menu.setStores(stores, publishing);
    stores.loadAll();
    // a store followed, or a token given, in another tab (faustmodular or faustcode, same origin): followed here too
    stores.watch(window);
    // a module published from its context menu, to a store: its code, without the group faustmodular wraps it in
    Utilitary.currentScene.publishMenuItem = (label, publish, enabled) => app.menu.fileMenu.publishItem(label, publish, enabled);
    document.addEventListener("storepublishmodule", (e: Event) => {
        var detail = (e as CustomEvent<{ module: string; store: string }>).detail;
        var module = Utilitary.currentScene.getModuleById(detail.module);
        if (!module) return;
        var name = module.moduleFaust.getName();
        var code = storedCode(name, module.moduleFaust.getSource()).code;
        app.menu.fileMenu.publishWith(detail.store, (p) => p.publishModule(detail.store, name, code));
    });
    // what an assistant can do in the scene (Documentation/REMOTE-SPEC.md)
    var commands = new Commands({
        scene: () => Utilitary.currentScene,
        library: () => app.menu.library,
        documentName: () => access.documents?.current?.name ?? null,
        context: Utilitary.audioContext,
        version: APP_VERSION,
    });
    var access: any = { app, documents: null, dspMeter: null, stores, publishing, commands, bridge: null, get scene() { return Utilitary.currentScene; } };
    (globalThis as any).faustmodular = (globalThis as any).faustPlayground = access;
    var bridge = access.bridge = new Bridge(commands, APP_VERSION), texts = Utilitary.messageResource;
    var assistant = new AssistantPanel(bridge, commands, {
        title: texts.assistant, about: texts.assistantAbout, connect: texts.assistantConnect, disconnect: texts.assistantDisconnect,
        states: { off: texts.assistantOff, waiting: texts.assistantWaiting, connected: texts.assistantConnected, superseded: texts.assistantSuperseded, refused: texts.assistantRefused, unsupported: texts.assistantUnsupported },
        install: texts.assistantInstall, installText: texts.assistantInstallText, guide: texts.assistantGuide, port: texts.assistantPort,
        journal: texts.assistantJournal, journalEmpty: texts.assistantJournalEmpty, undo: texts.assistantUndo,
    }, (error) => { new Message(error) });
    app.menu.menuView.volume.element.after(assistant.button);
    document.body.append(assistant.element);

    // The documents: the scene becomes the last open document (documents/Documents.ts), once the load meter is in
    // place (its modules are measured)
    dspMeterReady.then((meter) => {
        access.dspMeter = meter;
        if (meter) app.menu.menuView.dspMeter.attach(meter);
    }).then(() => Documents.start(Utilitary.currentScene, {
        environment: (store) => shippedEnvironment(faustWasmEnv.faustCompiler, store),
        legacyStorage: (() => { try { return localStorage; } catch { return null; } })(),
        untitled: Utilitary.messageResource.untitled,
        notify: (message) => { new Message(message) },
        library: async () => (await fetch("faust-modules/library-index.json")).json(),
        libraryCode: async (path) => (await fetch(path)).text(),
        // faustcode edits the resources of the scenes (documents/ResourceLink.ts)
        link: (host) => new ResourceLink(host),
        blank: (name) => newScene(name, Utilitary.currentScene.outputPlace()),
        // the first visit: a SineVCO to the Output, in the middle of the stage (not with ?starter=0)
        starter: () => starterWanted(location.search)
            ? JSON.stringify(starterPatch(newScene("", Utilitary.currentScene.outputPlace()), STARTER_CENTERED(Utilitary.currentScene.positionDblTapModule())))
            : null,
    })).then((documents) => {
        access.documents = documents;
        app.menu.setDocuments(documents);
        openStoreLink(app, stores);
        // the scene is there: the assistant may read it
        bridge.resume();
        registerWebMcp(commands).catch((e) => console.warn("WebMCP:", e));
    }).catch((e) => {
        console.error("documents unavailable", e);
        new Message(Utilitary.messageResource.documentsUnavailable + " : " + e);
        void Utilitary.currentScene.emptyScene();
    });
    // the pending step of the history recorded when the page is left
    window.addEventListener("pagehide", () => { Utilitary.currentScene.history.flush() });

    //error catcher
    window.addEventListener("error", (e: ErrorEvent) => {
        if (e.message == "Uncaught Error: workerError" || e.message == "Error: workerError") {
            new Message(Utilitary.messageResource.errorOccuredMessage + e.message)
            Utilitary.hideFullPageLoading();
        }
        if (e.message == "Uncaught Error: Upload2Error") {
            Utilitary.hideFullPageLoading();
            e.preventDefault();
        }
    });
}

// A link to a store (?store=…&scene=…): the scene opened as a new document, or the library on the store.
function openStoreLink(app: App, stores: Stores) {
    // ?recording=<the address of its description or of its media on GitHub>: its scene recalled (MATERIALS-SPEC.md)
    var recording = storeLink(location.search, "recording");
    if (recording?.scene) {
        history.replaceState(history.state, "", withoutStoreLink(location.href, "recording"));
        app.menu.fileMenu.openRecording(recording.store, recording.scene);
        return;
    }
    var link = storeLink(location.search);
    if (!link) return;
    history.replaceState(history.state, "", withoutStoreLink(location.href));
    var t = Utilitary.messageResource;
    if (link.scene) {
        app.menu.fileMenu.openFromStore(link.store, link.scene);
        return;
    }
    stores.follow(link.store)
        .then((state) => app.menu.showLibrary("store:" + state.key))
        .catch((e) => { new Message(t.storeUnreadable.replace("%s", link!.store) + " " + (e?.reason == "notAStore" ? t.storeNotAStore : e?.reason == "notFound" ? t.storeNotFound : t.storeUnreachable)) });
}

//event listener to activate web audio on IOS devices, touchstart for iOS 8
//touchend for iOS 9

window.addEventListener('touchend', IosInit, false);
window.addEventListener('touchstart', IosInit2, false);

function IosInit() {
    var buffer = Utilitary.audioContext.createBuffer(1, 1, 22050);
    var source = Utilitary.audioContext.createBufferSource();
    source.buffer = buffer;

    // connect to output (your speakers)
    source.connect(Utilitary.audioContext.destination);

    // play the file
    if (source.noteOn) {
        source.noteOn(0);
    } else if (source.start) {
        source.start();
    }
    window.removeEventListener('touchend', IosInit, false)
}

function IosInit2() {
    var buffer = Utilitary.audioContext.createBuffer(1, 1, 22050);
    var source = Utilitary.audioContext.createBufferSource();
    source.buffer = buffer;

    // connect to output (your speakers)
    source.connect(Utilitary.audioContext.destination);

    // play the file
    if (source.noteOn) {
        source.noteOn(0);
    } else if (source.start) {
        source.start();
    }
    window.removeEventListener('touchstart', IosInit2, false)
}
