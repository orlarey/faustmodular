/*				RACKBAR.TS
    The title bar of a rack (Documentation/RACK-SPEC.md): its power, stopped or not; its name, changed by a double click;
    its presets; its commands.
    It is over the cables under the modules, so that it can be used; a press elsewhere on it reaches the stage, which moves
    the rack (PatchView.pressRack).
*/

import type { RackState } from "../model/Racks";

export interface RackBarHost {
    power(rack: string, on: boolean): void;
    rename(rack: string, name: string): void;
    presetStep(rack: string, step: 1 | -1): void;
    presetNew(rack: string): void;
    presetMenu(rack: string, clientX: number, clientY: number): void;
    unplug(rack: string): void;
    export(rack: string): void;
    duplicate(rack: string): void;
    remove(rack: string): void;
    modified(rack: RackState): boolean;                 // the settings are no longer those of the current preset
    texts(): Record<"start" | "stop" | "rename" | "presets" | "previous" | "next" | "add" | "unplug" | "export" | "duplicate" | "remove", string>;
}

const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const ICONS = {
    power: icon('<path d="M12 4v8M7.5 7a7 7 0 1 0 9 0"/>'),
    previous: icon('<path d="M14 6l-6 6 6 6"/>'),
    next: icon('<path d="M10 6l6 6-6 6"/>'),
    add: icon('<path d="M12 5v14M5 12h14"/>'),
    unplug: icon('<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5M4 3l16 18"/>'),
    export: icon('<path d="M12 15V4M8 8l4-4 4 4M5 14v5h14v-5"/>'),
    duplicate: icon('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
    remove: icon('<path d="M6 6l12 12M18 6L6 18"/>'),
};

export class RackBar {
    readonly element = document.createElement("div");
    private readonly fPower: HTMLButtonElement;
    private readonly fName = document.createElement("span");
    private readonly fPreset = document.createElement("button");
    private readonly fArrows: HTMLButtonElement[];
    private fRack: RackState;

    constructor(rack: RackState, private readonly host: RackBarHost) {
        this.fRack = rack;
        const texts = host.texts();
        this.element.className = "rack-bar";
        this.fName.className = "rack-name";
        this.fName.title = texts.rename;
        this.fPreset.type = "button";
        this.fPreset.className = "rack-preset";
        this.fPreset.title = texts.presets;
        this.fPower = this.button("power", texts.stop, () => host.power(this.fRack.id, this.fRack.on === false));
        const previous = this.button("previous", texts.previous, () => host.presetStep(this.fRack.id, -1));
        const next = this.button("next", texts.next, () => host.presetStep(this.fRack.id, 1));
        this.fArrows = [previous, next];
        const presets = document.createElement("div");
        presets.className = "rack-presets";
        presets.append(previous, this.fPreset, next, this.button("add", texts.add, () => host.presetNew(this.fRack.id)));
        const commands = document.createElement("div");
        commands.className = "rack-commands";
        commands.append(
            this.button("unplug", texts.unplug, () => host.unplug(this.fRack.id)),
            this.button("export", texts.export, () => host.export(this.fRack.id)),
            this.button("duplicate", texts.duplicate, () => host.duplicate(this.fRack.id)),
            this.button("remove", texts.remove, () => host.remove(this.fRack.id)),
        );
        this.element.append(this.fPower, this.fName, presets, commands);
        this.fPreset.addEventListener("click", () => {
            const r = this.fPreset.getBoundingClientRect();
            this.fPreset.blur();
            host.presetMenu(this.fRack.id, r.left, r.bottom + 4);
        });
        this.element.addEventListener("pointerdown", (e) => { if ((e.target as Element).closest("button, input")) e.stopPropagation(); });
        this.element.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (!(e.target as Element).closest("button, .rack-presets")) this.edit();
        });
        this.update(rack);
    }

    update(rack: RackState): void {
        this.fRack = rack;
        if (!this.fName.querySelector("input")) this.fName.textContent = rack.name;
        const on = rack.on !== false, texts = this.host.texts();
        this.element.classList.toggle("stopped", !on);
        this.fPower.title = on ? texts.stop : texts.start;
        this.fPower.setAttribute("aria-label", this.fPower.title);
        this.fPower.setAttribute("aria-pressed", String(on));
        const some = (rack.presets?.length ?? 0) > 0;
        this.element.classList.toggle("has-presets", some);
        this.fPreset.textContent = rack.preset ?? texts.presets;
        this.fArrows.forEach((b) => { b.disabled = !some; });
        this.check();
    }

    // The mark of a preset whose settings were changed since.
    check(): void {
        this.fPreset.classList.toggle("modified", this.fRack.preset !== undefined && this.host.modified(this.fRack));
    }

    private button(kind: keyof typeof ICONS, title: string, action: () => void): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rack-" + kind;
        button.title = title;
        button.setAttribute("aria-label", title);
        button.innerHTML = ICONS[kind];
        button.addEventListener("click", (e) => {
            if (e.detail > 0) button.blur();        // the keys go back to the stage
            action();
        });
        return button;
    }

    // The name in a field: Enter or a click elsewhere keeps it, Escape does not.
    edit(): void {
        if (this.fName.querySelector("input")) return;
        const input = document.createElement("input");
        input.type = "text";
        input.value = this.fRack.name;
        input.maxLength = 60;
        this.fName.replaceChildren(input);
        let ended = false;
        const end = (keep: boolean) => {
            if (ended) return;
            ended = true;                                   // the field leaves: its blur does nothing more
            const name = input.value;
            this.fName.textContent = this.fRack.name;
            if (keep) this.host.rename(this.fRack.id, name);
        };
        input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key == "Enter") end(true); else if (e.key == "Escape") end(false);
        });
        input.addEventListener("blur", () => end(true));
        input.focus();
        input.select();
    }
}
