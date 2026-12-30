/*				DOCUMENTS.TS
    The scene is the open document (Documentation/DOCUMENT-SPEC.md):

    - every new state of the scene (a step of the history, an undo, a redo) is written to the
      document's working copy, or removes it when the scene is back to the committed copy;
    - Save makes the working copy the committed copy; Revert goes back to the committed copy;
    - opening another document, a patch file or an example never replaces a document: the open
      one keeps its copies, a file becomes a new document;
    - one document per tab (decision 10).

    User modules (phase 2): the status of an instance follows from its code. A code of the library
    (library-index.json) is a library module; any other code belongs to the user module that has it
    as a version, or a user module is created for it (a file dropped, an older version of a library
    module...). A code edited in faustcode becomes a new version of the user module of the previous
    code, or the first version of a new user module if the previous code was a library module. An
    instance pinned to an older version gets an update (the latest version, or the current library
    module for an older version of it).

    The operations are serialized; the pending step of the history is recorded first.
*/

import { PatchFileV2, PATCH_FORMAT, PATCH_VERSION_AUDIO } from "../model/PatchFormat";
import { OUTPUT_CODE, OUTPUT_ID } from "../model/AudioModules";
import { NO_PROVENANCE, Provenance } from "../model/Resources";
import { ResourceLink, ResourceLinkHost, ResourceMessage } from "./ResourceLink";
import { DocumentFormatError, DocumentV5, FaustEnvironment, documentContent, documentFromPatch, mergeResourceFiles, patchFromDocument, resourceTexts } from "./DocumentFormat";
import { DocumentEntry, DocumentStore, UserModule } from "./DocumentStore";
import { sha1 } from "./Sha1";
import { FileStore, openFileStore } from "./FileStore";

// What the documents need from the scene (Scenes/SceneClass.ts).
export interface DocumentsScene {
    sceneName: string;
    documents: unknown;
    history: { flush(): Promise<void> };
    describePatch(): PatchFileV2;
    replaceScene(json: string, options: { keepIds?: boolean }): Promise<boolean>;
    showUpdate?(id: string, available: boolean): void;              // an update for this instance
    updateModuleCode?(id: string, code: string): Promise<string | null>;   // as an edit in faustcode
    // a resource given a new code by faustcode: all its instances (R4); how many were updated, or why not
    applyResourceCode?(name: string, code: string): Promise<{ error: string | null; instances: number }>;
    // a resource added by faustcode, with an instance at the center of the view if `place`
    adoptResource?(name: string, code: string, place: boolean): Promise<string | null>;
    resourceNames?(): string[];
    instancesOf?(name: string): unknown[];
}

// public/faust-modules/library-index.json (scripts/build-library-index.mjs)
export interface LibraryIndex {
    modules: Record<string, string>;                                // path -> hash of its code
    history: Record<string, { path: string; until?: string }>;     // hash of a past version -> path
}

export interface DocumentsOptions {
    files?: FileStore;
    environment?: (store: DocumentStore) => Promise<FaustEnvironment>;    // of a new document
    legacyStorage?: Storage | null;                     // the localStorage of the scenes saved before 3.0
    untitled?: string;                                  // name of a new document
    notify?: (message: string) => void;
    library?: () => Promise<LibraryIndex>;              // the modules of the library
    blank?: (name: string) => PatchFileV2;              // a new document (an empty scene by default)
    starter?: () => string | null;                      // the patch of the first visit (documents/Starter.ts)
    libraryCode?: (path: string) => Promise<string>;    // the code of a module of the library
    // files of resources of the open document changed by someone else (faustcode): file -> text
    externalResources?: (files: Map<string, string>) => void;
    // the channel with faustcode (documents/ResourceLink.ts): none in the tests of Node
    link?: (host: ResourceLinkHost) => ResourceLink;
}

export const LEGACY_KEY = "FaustPlayground";
const DAY = 24 * 3600 * 1000;

export class Documents {
    private fCurrent: DocumentEntry | null = null;
    private fFaust: FaustEnvironment;                   // environment recorded by the open document
    private fCommitted = "";                            // content of its committed copy
    private fDirty = false;
    private fQueue: Promise<unknown> = Promise.resolve();
    private fSuspended = 0;                             // the scene is being replaced: its states are not saved
    private fLibrary = new Map<string, string>();       // hash -> path of the modules of the library
    private fLibraryPaths = new Map<string, string>();  // path -> hash
    private fLibraryHistory = new Map<string, string>(); // hash of a past version -> path
    private fUpdates = new Map<string, string>();       // instance id -> hash of its code
    private fFiles = new Map<string, string>();         // files of resources of the open document: file -> hash last read or written
    private fFileOf = new Map<string, string>();        // their resources: name -> file
    private fRejected = new Map<string, string>();      // file -> hash of a code of faustcode the scene could not compile
    private fRenames: Array<[string, string]> = [];     // resources renamed since the last write of the files
    private fLink: ResourceLink | null = null;

    private constructor(readonly store: DocumentStore, private fScene: DocumentsScene, private fEnvironment: FaustEnvironment, private fOptions: DocumentsOptions) {
        this.fFaust = fEnvironment;
    }

    // Opens the storage, migrates the scenes of the localStorage (once), and opens the last document.
    static async start(scene: DocumentsScene, options: DocumentsOptions = {}): Promise<Documents> {
        const store = await DocumentStore.open(options.files ?? await openFileStore());
        const environment = options.environment ? await options.environment(store).catch((e) => {
            console.warn("documents: environment of the libraries unknown", e);
            return { libfaust: "", libraries: null };
        }) : { libfaust: "", libraries: null };
        const documents = new Documents(store, scene, environment, options);
        documents.fLink = options.link?.({ receive: (message) => documents.onLink(message) }) ?? null;
        if (options.library) {
            try {
                documents.setLibrary(await options.library());
            } catch (e) {
                console.warn("documents: index of the library unavailable", e);
            }
        }
        await documents.migrate(options.legacyStorage ?? null);
        try {
            const removed = await store.collect();
            if (removed > 0) console.info(`documents: ${removed} unused codes removed`);
        } catch (e) {
            console.warn("documents: collection of the codes failed", e);
        }
        scene.documents = documents;
        const last = store.last && store.get(store.last) && store.get(store.last)!.trashed === undefined ? store.last : store.list()[0]?.id;
        if (last && await documents.open(last)) return documents;
        // the first visit (no document): the scene to start with, if any
        await documents.create(store.list().length == 0 ? options.starter?.() ?? undefined : undefined);
        return documents;
    }

    get current(): DocumentEntry | null {
        return this.fCurrent ? { ...this.fCurrent } : null;
    }

    get dirty(): boolean {
        return this.fDirty;
    }

    get storage(): FileStore["kind"] {
        return this.store.files.kind;
    }

    setLibrary(index: LibraryIndex): void {
        this.fLibrary = new Map(Object.entries(index.modules).map(([path, hash]) => [hash, path]));
        this.fLibraryPaths = new Map(Object.entries(index.modules));
        this.fLibraryHistory = new Map(Object.entries(index.history ?? {}).map(([hash, h]) => [hash, h.path]));
    }

    private serialized<T>(task: () => Promise<T>): Promise<T> {
        const run = this.fQueue.then(task, task);
        this.fQueue = run.catch((e) => console.error("documents:", e));
        return run;
    }

    private emit(): void {
        if (this.fCurrent) this.fScene.sceneName = this.fCurrent.name;
        if (typeof document != "undefined") document.dispatchEvent(new CustomEvent("documentchange"));
    }

    private async snapshot(name: string, faust = this.fFaust): Promise<{ document: DocumentV5; codes: Map<string, string> }> {
        return documentFromPatch(this.fScene.describePatch(), name, faust, (hash) => this.provenanceOf(hash));
    }

    // The files of resources of the open document follow the scene (`document`, its codes), conditionally:
    // those changed by someone else meanwhile (faustcode) are not overwritten. `force`: Revert.
    private async syncFiles(id: string, document: DocumentV5, codes: Map<string, string>, force = false): Promise<void> {
        const wanted = resourceTexts(document, codes);
        const previous = this.fFiles;
        const previousFileOf = this.fFileOf;
        const { written, external } = await this.store.writeResourceFiles(id, wanted, this.fFiles, force);
        const known = new Map(written);
        for (const file of external.keys()) {
            const before = this.fFiles.get(file);
            if (before !== undefined) known.set(file, before);
        }
        this.fFiles = known;
        this.fFileOf = new Map(document.resources.map((r) => [r.name, r.file]));
        if (id == this.fCurrent?.id) this.ring(id, previous, previousFileOf, written, external);
        // the files changed meanwhile by faustcode (a bell missed): applied as if it had rung; not those the scene
        // could not compile already
        for (const [file, text] of external) {
            if (this.fRejected.has(file) && this.fRejected.get(file) == await sha1(text)) external.delete(file);
        }
        if (external.size > 0) {
            this.fOptions.externalResources?.(external);
            if (id == this.fCurrent?.id && this.fScene.applyResourceCode) for (const file of external.keys()) setTimeout(() => void this.receiveFile(id, file, false), 0);
        }
    }

    // The bells of the files faustmodular wrote: changed, renamed, removed.
    private ring(id: string, previous: Map<string, string>, previousFileOf: Map<string, string>, written: Map<string, string>, external: Map<string, string>): void {
        const link = this.fLink;
        const renames = this.fRenames;
        this.fRenames = [];
        if (!link) return;
        const nameOf = new Map(Array.from(this.fFileOf, ([name, file]) => [file, name]));
        const handled = new Set<string>();
        for (const [from, to] of renames) {
            const before = previousFileOf.get(from), after = this.fFileOf.get(to);
            if (!before || !after) continue;
            handled.add(before);
            link.post({ type: "resource-renamed", document: id, from: before, to: after, name: to });
        }
        for (const [file, hash] of written) {
            if (previous.has(file) && previous.get(file) != hash) link.post({ type: "resource-changed", document: id, file, name: nameOf.get(file) ?? file.replace(/\.dsp$/, ""), sha1: hash });
        }
        const previousNameOf = new Map(Array.from(previousFileOf, ([name, file]) => [file, name]));
        for (const file of previous.keys()) {
            if (written.has(file) || external.has(file) || handled.has(file)) continue;
            link.post({ type: "resource-removed", document: id, file, name: previousNameOf.get(file) ?? file.replace(/\.dsp$/, "") });
        }
    }

    /******************** FAUSTCODE ********************/
    // Documentation/SCENE-RESOURCES-SPEC.md, "Le contrat avec faustcode".

    // A bell of faustcode: a file of the open document changed or added.
    private onLink(message: ResourceMessage): void {
        const id = this.fCurrent?.id;
        if (!id || (message.type != "resource-changed" && message.type != "resource-added") || message.document != id) return;
        void this.receiveFile(id, message.file, message.type == "resource-added" && !!message.place);
    }

    // A file of resource written by faustcode: its code applied to the scene (all the instances of its resource), or
    // a new resource; the answer `applied`.
    private async receiveFile(id: string, file: string, place: boolean): Promise<void> {
        await this.flush();
        if (this.fCurrent?.id != id) return;
        const text = await this.store.readResourceFile(id, file);
        if (text === null) return;
        const hash = await sha1(text);
        let name = Array.from(this.fFileOf).find(([, f]) => f == file)?.[0];
        const answer = (ok: boolean, instances: number, error?: string) =>
            this.fLink?.post({ type: "applied", document: id, file, name: name ?? file, sha1: hash, ok, instances, ...(error ? { error } : {}) });
        const before = this.fFiles.get(file);
        if (name !== undefined && before == hash) {
            answer(true, this.fScene.instancesOf?.(name).length ?? 0);
            return;
        }
        this.fFiles.set(file, hash);            // known: the autosave that follows does not take it for a change of faustcode
        if (name === undefined) {
            const base = file.replace(/\.dsp$/, "");
            name = (this.fScene.resourceNames?.() ?? []).includes(base) ? `${base}-${Date.now()}` : base;
            const error = this.fScene.adoptResource ? await this.fScene.adoptResource(name, text, place) : "faustmodular cannot add a resource";
            this.fFileOf.set(name, file);
            answer(error == null, error == null && place ? 1 : 0, error ?? undefined);
            return;
        }
        const result = await this.fScene.applyResourceCode?.(name, text) ?? { error: "faustmodular cannot apply it", instances: 0 };
        if (result.error) {
            // the file keeps the code of faustcode, the instances theirs: not written back, not applied again
            if (before !== undefined) this.fFiles.set(file, before); else this.fFiles.delete(file);
            this.fRejected.set(file, hash);
        } else {
            this.fRejected.delete(file);
        }
        answer(result.error == null, result.instances, result.error ?? undefined);
    }

    // A resource renamed (Scene.renameResource): told to faustcode at the next write of the files.
    resourceRenamed(from: string, to: string): void {
        this.fRenames.push([from, to]);
    }

    // The pencil: the resource opened in faustcode, its file written first.
    async openInFaustcode(name: string): Promise<"tab" | "window" | "blocked" | "unavailable"> {
        const link = this.fLink;
        const current = this.fCurrent;
        if (!link || !current) return "unavailable";
        await this.flush();
        const file = this.fFileOf.get(name);
        if (!file) return "unavailable";
        return link.open(current.id, file, name);
    }

    // The pending step of the history recorded, and the saves written.
    async flush(): Promise<void> {
        await this.fScene.history.flush();
        await this.serialized(async () => undefined);
    }

    // A new state of the scene: the working copy follows it.
    changed(): void {
        if (this.fSuspended > 0) return;
        this.serialized(async () => {
            const current = this.fCurrent;
            if (!current || this.fSuspended > 0) return;
            const { document, codes } = await this.snapshot(current.name);
            const dirty = documentContent(document) != this.fCommitted;
            await this.store.putCodes(codes);
            await this.syncFiles(current.id, document, codes);
            await this.resolve(document);
            if (dirty) {
                await this.store.writeWorking(current.id, document);
            } else if (this.fDirty) {
                await this.store.writeWorking(current.id, null);
            }
            if (dirty != this.fDirty) {
                this.fDirty = dirty;
                this.emit();
            }
        });
    }

    // Replaces the scene, without saving its states meanwhile.
    private async replace(json: string, keepIds: boolean): Promise<boolean> {
        this.fSuspended++;
        try {
            return await this.fScene.replaceScene(json, { keepIds });
        } finally {
            this.fSuspended--;
        }
    }

    private notify(message: string): void {
        if (this.fOptions.notify) this.fOptions.notify(message); else console.warn(message);
    }

    /******************** OPERATIONS ********************/

    // Opens a document (its working copy if any). false if it cannot be read.
    async open(id: string): Promise<boolean> {
        await this.flush();
        return this.serialized(async () => {
            const entry = this.store.get(id);
            if (!entry) return false;
            let copies: { committed: DocumentV5; working: DocumentV5 | null };
            try {
                copies = await this.store.read(id);
            } catch (e) {
                this.notify(`${entry.name}: ${(e as Error).message}`);
                return false;
            }
            const { committed, working } = copies;
            if (committed.legacy !== undefined) {
                // a scene of the localStorage, converted the first time it is opened
                if (!(await this.replace(committed.legacy, false))) return false;
                this.fFaust = this.fEnvironment;
                const { document, codes } = await this.snapshot(entry.name);
                await this.store.putCodes(codes);
                await this.store.commit(id, document);
                this.fFiles = new Map();
                await this.syncFiles(id, document, codes);
                await this.resolve(document);
                this.fCommitted = documentContent(document);
                this.fDirty = false;
            } else {
                // the files of resources are the working state: faustcode may have changed or added some
                const files = await this.store.readResourceFiles(id);
                const codes = await this.store.codesOf(working ?? committed);
                const merged = await mergeResourceFiles(working ?? committed, files, codes);
                const shown = merged.document;
                this.fFiles = new Map();
                for (const [name, text] of files) this.fFiles.set(name, await sha1(text));
                let file: PatchFileV2;
                try {
                    file = patchFromDocument(shown, (hash) => codes.get(hash));
                } catch (e) {
                    if (!(e instanceof DocumentFormatError)) throw e;
                    this.notify(`${entry.name}: ${e.message}`);
                    return false;
                }
                if (!(await this.replace(JSON.stringify(file), true))) return false;
                this.fFaust = shown.faust;
                const snapshot = await this.snapshot(entry.name);
                const loaded = snapshot.document;
                await this.store.putCodes(snapshot.codes);
                await this.syncFiles(id, loaded, snapshot.codes);      // the files missing (a document of format 4)
                await this.resolve(loaded);
                if (merged.changed) await this.store.writeWorking(id, loaded);
                if (working || merged.changed) {
                    this.fCommitted = documentContent(committed);
                    this.fDirty = true;
                } else {
                    // as the scene gives it back (modules that no longer compile are not there)
                    this.fCommitted = documentContent(loaded);
                    this.fDirty = false;
                }
            }
            this.fCurrent = this.store.get(id)!;
            await this.store.setLast(id);
            this.emit();
            return true;
        });
    }

    // A new, empty document; or, from a starter patch (the first visit), a document that is replaced, as an
    // empty one, as long as it is not modified.
    async create(starter?: string): Promise<DocumentEntry> {
        await this.flush();
        return this.serialized(async () => {
            const name = this.store.uniqueName(this.fOptions.untitled ?? "Untitled");
            const empty: PatchFileV2 = this.fOptions.blank?.(name) ?? { format: PATCH_FORMAT, version: PATCH_VERSION_AUDIO, sceneName: name, modules: [], connections: [] };
            await this.dropIfBlank();
            let started = false;
            if (starter) {
                try {
                    const patch = JSON.parse(starter) as PatchFileV2;
                    started = await this.replace(JSON.stringify({ ...patch, sceneName: name }), false);
                } catch (e) {
                    console.warn("documents: starter scene ignored", e);
                }
            }
            if (!started) await this.replace(JSON.stringify(empty), false);
            this.fFaust = this.fEnvironment;
            const entry = await this.adopt(name);
            this.fStarter = started ? entry.id : null;
            return entry;
        });
    }

    // The document of the first visit (create), replaced as an empty one while it is not modified.
    private fStarter: string | null = null;

    // The open document is blank: clean, with nothing but the Output of a new scene (a new document nobody used). It is replaced, rather
    // than kept, by a new document or a file opened.
    private async dropIfBlank(): Promise<void> {
        const current = this.fCurrent;
        if (!current || this.fDirty) return;
        const { committed, working } = await this.store.read(current.id);
        const starter = current.id == this.fStarter;
        this.fStarter = null;
        if (working || committed.legacy !== undefined) return;
        const output = await sha1(OUTPUT_CODE);
        const isNew = (i: { id: string; resource: string }) => i.id == OUTPUT_ID && committed.resources.some((r) => r.name == i.resource && r.code == output);
        if (!starter && (committed.connections.length > 0 || committed.instances.some((i) => !isNew(i)))) return;
        await this.store.setTrashed(current.id, true);
        await this.store.emptyTrashOf(current.id);
        this.fCurrent = null;
    }

    // The scene, as it stands, becomes a new clean document and the open one.
    private async adopt(name: string): Promise<DocumentEntry> {
        const { document, codes } = await this.snapshot(this.store.uniqueName(name));
        await this.store.putCodes(codes);
        await this.resolve(document);
        const entry = await this.store.create(document.name, document);
        this.fFiles = new Map();
        await this.syncFiles(entry.id, document, codes);
        this.fCurrent = entry;
        this.fCommitted = documentContent(document);
        this.fDirty = false;
        await this.store.setLast(entry.id);
        this.emit();
        return { ...entry };
    }

    // A patch file (file, example, Google Drive) opened: it becomes a new document.
    async importPatch(json: string): Promise<boolean> {
        await this.flush();
        return this.serialized(async () => {
            if (!(await this.replace(json, false))) return false;
            await this.dropIfBlank();
            this.fFaust = this.fEnvironment;
            await this.adopt(this.fScene.sceneName || this.fOptions.untitled || "Untitled");
            return true;
        });
    }

    // The working copy becomes the committed copy.
    async save(): Promise<void> {
        await this.flush();
        await this.serialized(async () => {
            const current = this.fCurrent;
            if (!current) return;
            const { document, codes } = await this.snapshot(current.name);
            await this.store.putCodes(codes);
            await this.store.commit(current.id, document);
            await this.syncFiles(current.id, document, codes);
            this.fCommitted = documentContent(document);
            this.fDirty = false;
            this.emit();
        });
    }

    // The scene becomes a new document; the original goes back to its committed copy.
    async saveAs(name: string): Promise<DocumentEntry | null> {
        await this.flush();
        return this.serialized(async () => {
            const original = this.fCurrent;
            if (original) {
                await this.store.writeWorking(original.id, null);
                await this.resetFiles(original.id);
            }
            return this.adopt(name);
        });
    }

    // Back to the committed copy: the working copy is dropped.
    async revert(): Promise<void> {
        await this.flush();
        const current = this.fCurrent;
        if (!current || !this.fDirty) return;
        await this.serialized(async () => {
            await this.store.writeWorking(current.id, null);
            await this.resetFiles(current.id);
        });
        await this.open(current.id);
    }

    // The files of resources of a document written again from its committed copy (Revert, Save as).
    private async resetFiles(id: string): Promise<void> {
        const { committed } = await this.store.read(id);
        if (committed.legacy !== undefined) return;
        const codes = await this.store.codesOf(committed);
        const saved = this.fFiles;
        this.fFiles = new Map();
        await this.syncFiles(id, committed, codes, true);
        if (this.fCurrent?.id != id) this.fFiles = saved;
    }

    async rename(name: string, id = this.fCurrent?.id): Promise<string | null> {
        if (!id) return null;
        await this.flush();
        return this.serialized(async () => {
            const given = await this.store.rename(id, name);
            if (this.fCurrent?.id == id) {
                this.fCurrent = this.store.get(id)!;
                this.emit();
            } else if (typeof document != "undefined") {
                document.dispatchEvent(new CustomEvent("documentchange"));
            }
            return given;
        });
    }

    // A copy of a document (as it stands), not opened.
    async duplicate(id: string): Promise<DocumentEntry> {
        await this.flush();
        const entry = await this.serialized(() => this.store.duplicate(id));
        if (typeof document != "undefined") document.dispatchEvent(new CustomEvent("documentchange"));
        return entry;
    }

    // To the trash. The open document is replaced by the most recent other one (or a new one).
    async trash(id: string): Promise<void> {
        await this.flush();
        await this.serialized(() => this.store.setTrashed(id, true));
        if (this.fCurrent?.id == id) {
            this.fCurrent = null;
            const next = this.store.list()[0];
            if (!next || !(await this.open(next.id))) await this.create();
        } else if (typeof document != "undefined") {
            document.dispatchEvent(new CustomEvent("documentchange"));
        }
    }

    async restore(id: string): Promise<void> {
        await this.serialized(() => this.store.setTrashed(id, false));
        if (typeof document != "undefined") document.dispatchEvent(new CustomEvent("documentchange"));
    }

    async emptyTrash(): Promise<void> {
        await this.serialized(async () => {
            await this.store.emptyTrash();
            await this.store.collect();
        });
        this.emitLibrary();
        if (typeof document != "undefined") document.dispatchEvent(new CustomEvent("documentchange"));
    }

    /******************** USER MODULES ********************/

    // "library" for a code of the library, the user module having it, or undefined.
    statusOf(hash: string): "library" | UserModule | undefined {
        if (this.fLibrary.has(hash)) return "library";
        return this.store.moduleOf(hash);
    }

    // The provenance of a code: the library module that has it, or the user module that has it as a version.
    provenanceOf(hash: string): Provenance {
        const path = this.fLibrary.get(hash);
        if (path !== undefined) return { kind: "builtin", path };
        const module = this.store.moduleOf(hash);
        return module ? { kind: "user", module: module.id, version: hash } : NO_PROVENANCE;
    }

    // Each resource of a library module or of a user module: a user module is created for the codes
    // that are neither (named after the resource), but for those that stay in their scenes. The instances whose resource can be updated are shown.
    private async resolve(document: DocumentV5): Promise<void> {
        let created = false;
        for (const resource of document.resources) {
            if (this.statusOf(resource.code) !== undefined || this.store.isSceneCode(resource.code)) continue;
            await this.store.createModule(resource.name, resource.code, this.fLibraryHistory.get(resource.code));
            created = true;
        }
        if (created) this.emitLibrary();
        const codeOf = new Map(document.resources.map((r) => [r.name, r.code]));
        this.fUpdates = new Map(document.instances.map((i) => [i.id, codeOf.get(i.resource)!]));
        for (const instance of document.instances) this.fScene.showUpdate?.(instance.id, this.updateOf(codeOf.get(instance.resource)!) !== null);
    }

    private emitLibrary(): void {
        if (typeof document != "undefined") document.dispatchEvent(new CustomEvent("librarychange"));
    }

    // The code an instance with this code can be updated to: the latest version of its user module,
    // or the current library module for an older version of it (null: none).
    private updateOf(hash: string): { hash?: string; path?: string } | null {
        const status = this.statusOf(hash);
        if (status === undefined || status == "library") return null;
        const latest = status.versions[status.versions.length - 1];
        if (latest != hash) return { hash: latest };
        if (status.basedOn && status.versions.length == 1 && this.fLibraryPaths.has(status.basedOn)) return { path: status.basedOn };
        return null;
    }

    // A code edited in faustcode (Scene.editModuleCode): a new version of the user module of the
    // previous code, or the first version of a new user module.
    codeEdited(previous: string, code: string, name: string): void {
        this.serialized(async () => {
            const hash = await sha1(code);
            await this.store.putCodes(new Map([[hash, code]]));
            if (this.statusOf(hash) !== undefined) return;
            const before = this.statusOf(await sha1(previous));
            if (before !== undefined && before != "library") {
                await this.store.addVersion(before.id, hash);
            } else {
                await this.store.createModule(name, hash);
            }
            this.emitLibrary();
        });
    }

    // Codes about to come in the scene that make no user module (the assistant's, remote/Commands.ts).
    async keepInScene(codes: string[]): Promise<void> {
        await this.store.keepInScenes(await Promise.all(codes.map((code) => sha1(code))));
    }

    // Updates an instance to the latest version of its module (an edit: undone by Ctrl-Z).
    async updateInstance(id: string): Promise<string | null> {
        await this.flush();
        const hash = this.fUpdates.get(id);
        const target = hash ? this.updateOf(hash) : null;
        if (!target || !this.fScene.updateModuleCode) return "no update";
        const code = target.hash ? await this.store.getCode(target.hash) : await this.fOptions.libraryCode?.(target.path!);
        if (code == null) return "code not found";
        return this.fScene.updateModuleCode(id, code);
    }

    // The latest code of a user module (to add an instance of it).
    async moduleCode(id: string): Promise<{ name: string; code: string } | null> {
        const m = this.store.getModule(id);
        if (!m) return null;
        const code = await this.store.getCode(m.versions[m.versions.length - 1]);
        return code == null ? null : { name: m.name, code };
    }

    async renameModule(id: string, name: string): Promise<void> {
        await this.serialized(() => this.store.renameModule(id, name));
        this.emitLibrary();
    }

    async trashModule(id: string, trashed = true): Promise<void> {
        await this.serialized(() => this.store.setModuleTrashed(id, trashed));
        this.emitLibrary();
        if (typeof document != "undefined") document.dispatchEvent(new CustomEvent("documentchange"));
    }

    /******************** MIGRATION ********************/

    // The scenes saved in the localStorage (key "FaustPlayground": [[name, json], ...]) become
    // documents, converted when first opened. The key is kept, then removed after 7 days and 2 starts.
    private async migrate(storage: Storage | null): Promise<void> {
        if (!storage) return;
        const state = this.store.migration;
        if (!state) {
            let scenes: Array<[string, string]> = [];
            try {
                const value = JSON.parse(storage.getItem(LEGACY_KEY) ?? "[]");
                if (Array.isArray(value)) scenes = value.filter((s) => Array.isArray(s) && typeof s[0] == "string" && typeof s[1] == "string");
            } catch (e) {
                console.warn("documents: scenes of the localStorage unreadable", e);
            }
            for (const [name, json] of scenes) {
                await this.store.create(name, { format: "faustmodular-document", version: 5, name, legacy: json } as unknown as DocumentV5);
            }
            await this.store.setMigration({ done: Date.now(), starts: 0 });
            if (scenes.length > 0) console.info(`documents: ${scenes.length} scenes of the localStorage migrated`);
            return;
        }
        const starts = state.starts + 1;
        const clear = !state.cleared && starts >= 2 && Date.now() - state.done >= 7 * DAY;
        if (clear) storage.removeItem(LEGACY_KEY);
        await this.store.setMigration({ ...state, starts, cleared: state.cleared || clear });
    }
}
