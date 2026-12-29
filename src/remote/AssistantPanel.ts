/*				ASSISTANTPANEL.TS
    The assistant in the toolbar (Documentation/REMOTE-SPEC.md, "Ce que l'on voit dans la page"): a plug, grey without a connection,
    green with a bridge, lit during a command; a click opens the panel: connect or disconnect, how to install the bridge, and the
    journal of the edits, the last one with its undo.
*/

import { Bridge, BridgeState, DEFAULT_PORT } from "./Bridge";
import type { Commands } from "./Commands";

export interface AssistantTexts {
    title: string;
    about: string;
    connect: string;
    disconnect: string;
    states: Record<BridgeState, string>;
    install: string;
    installText: string;
    guide: string;
    port: string;
    journal: string;
    journalEmpty: string;
    undo: string;
}

const GUIDE = "https://github.com/orlarey/faustmodular/blob/main/mcp/README.md";
const COMMAND = "claude mcp add faustmodular ~/bin/faustmodular-mcp";
const PLUG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/></svg>';
const SHOWN = 12;               // edits in the journal

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (className) e.className = className;
    e.textContent = text;
    return e;
}

export class AssistantPanel {
    readonly button = make("button", "");
    readonly element = make("div", "");
    private readonly fState = make("p", "assistant-state");
    private readonly fToggle = make("button", "assistant-toggle");
    private readonly fPort = make("input", "assistant-port");
    private readonly fJournal = make("ol", "assistant-journal");

    constructor(private readonly bridge: Bridge, private readonly commands: Commands, private readonly texts: AssistantTexts, private readonly undone: (error: string) => void) {
        const t = texts;
        this.button.type = "button";
        this.button.id = "assistantButton";
        this.button.innerHTML = PLUG;
        this.button.setAttribute("aria-haspopup", "dialog");
        this.button.addEventListener("click", () => { this.show(this.element.hidden === true); this.button.blur(); });
        this.element.id = "assistantPanel";
        this.element.setAttribute("role", "dialog");
        this.element.setAttribute("aria-label", t.title);
        this.element.hidden = true;
        this.fToggle.type = "button";
        this.fToggle.addEventListener("click", () => { if (this.active) bridge.disconnect(); else bridge.connect(); });
        this.fState.setAttribute("role", "status");
        const install = make("details", "assistant-install"), command = make("code", "", COMMAND), guide = make("a", "", t.guide), port = make("label", "", t.port + " ");
        guide.href = GUIDE;
        guide.target = "_blank";
        guide.rel = "noopener";
        this.fPort.type = "number";
        this.fPort.min = "1";
        this.fPort.max = "65535";
        this.fPort.placeholder = String(DEFAULT_PORT);
        this.fPort.addEventListener("change", () => { bridge.port = this.fPort.value == "" ? DEFAULT_PORT : this.fPort.valueAsNumber; this.update(); });
        port.append(this.fPort);
        install.append(make("summary", "", t.install), make("p", "", t.installText), command, guide, port);
        this.element.append(make("h2", "", t.title), make("p", "", t.about), this.fState, this.fToggle, install, make("h3", "", t.journal), this.fJournal);
        // the shortcuts of the scene stay out of it, and a click elsewhere closes it
        this.element.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key == "Escape") { this.show(false); this.button.focus(); } });
        document.addEventListener("pointerdown", (e) => {
            if (!this.element.hidden && !this.element.contains(e.target as Node) && !this.button.contains(e.target as Node)) this.show(false);
        }, true);
        bridge.onChange(() => this.update());
        commands.onChange(() => this.update());
        document.addEventListener("historychange", () => { if (!this.element.hidden) this.update(); });
        this.update();
    }

    private get active(): boolean { return this.bridge.state == "waiting" || this.bridge.state == "connected"; }

    show(shown: boolean): void {
        this.element.hidden = !shown;
        this.button.setAttribute("aria-expanded", String(shown));
        if (!shown) return;
        const at = this.button.getBoundingClientRect(), width = this.element.offsetWidth;
        this.element.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, at.left + at.width / 2 - width / 2)) + "px";
        this.element.style.top = at.bottom + 8 + "px";
        this.update();
    }

    private update(): void {
        const t = this.texts, { state, reason } = this.bridge, said = t.states[state] + (reason ? ` (${reason})` : "");
        this.button.dataset.state = state;
        this.button.classList.toggle("running", this.commands.running);
        this.button.title = `${t.title}\n${said}`;
        this.button.setAttribute("aria-label", `${t.title}: ${said}`);
        if (this.element.hidden) return;
        this.fState.textContent = said;
        this.fState.dataset.state = state;
        this.fToggle.textContent = this.active ? t.disconnect : t.connect;
        this.fPort.value = this.bridge.port == DEFAULT_PORT ? "" : String(this.bridge.port);
        const edits = this.commands.edits.slice(0, SHOWN);
        this.fJournal.replaceChildren(...edits.map((edit, i) => {
            const li = make("li", "", edit.label);
            if (i == 0 && this.commands.canUndo) {
                const undo = make("button", "", t.undo);
                undo.type = "button";
                undo.addEventListener("click", () => { undo.disabled = true; this.commands.run("undo_edit").catch((e) => this.undone(e.message)); });
                li.append(undo);
            }
            return li;
        }), ...(edits.length == 0 ? [make("li", "empty", t.journalEmpty)] : []));
    }
}
