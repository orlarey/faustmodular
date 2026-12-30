
/*				MODULEVIEW.JS
    HAND-MADE JAVASCRIPT CLASS CONTAINING A FAUST MODULE  INTERFACE

    Interface structure
    ===================
    DIV --> this.fModuleContainer
    H6 --> fTitle
    DIV --> fInterfaceContainer
    DIV --> fCloseButton
    DIV --> fEditImg (pencil in the title bar: edit the code in faustcode)
    ===================*/

import { HTMLInterfaceContainer, Utilitary } from "../Utilitary";
import { channelName, channelNames, MAX_MODULE_CHANNELS } from "../model/Channels";
import type { Signal } from "../model/Signals";

interface HTMLinterfaceElement extends HTMLElement {
    label: string;
}

export class ModuleView {
    fModuleContainer: HTMLElement;
    fName: string;
    fInterfaceContainer: HTMLInterfaceContainer;
    fEditImg: HTMLDivElement;
    fUpdate: HTMLDivElement;
    fDuplicate: HTMLDivElement;
    fOrbitToggle: HTMLDivElement;
    fTitle: HTMLElement;
    fInputPorts: HTMLElement[] = [];
    fOutputPorts: HTMLElement[] = [];
    fPortLabels: HTMLElement[] = [];
    private fChannelMarks: HTMLElement[] = [];
    private fChannels = 1;
    contentModule: HTMLElement;
    miniButton: HTMLDivElement;
    maxButton: HTMLDivElement;
    closeButton: HTMLDivElement;
    x: number;
    y: number;

    createModuleView(ID: number, x: number, y: number, name: string, htmlParent: HTMLElement): void {

        //------- GRAPHICAL ELEMENTS OF MODULE
        var fModuleContainer = document.createElement("div");
        fModuleContainer.className = "moduleFaust";
        fModuleContainer.style.left = "" + x + "px";
        fModuleContainer.style.top = "" + y + "px";

        var fTitle = document.createElement("h6");
        fTitle.className = "module-title";
        fTitle.textContent = "";
        fModuleContainer.appendChild(fTitle);

        var fInterfaceContainer = <HTMLInterfaceContainer>document.createElement("div");
        fInterfaceContainer.className = "content";
        fModuleContainer.appendChild(fInterfaceContainer);
        this.fInterfaceContainer = fInterfaceContainer;
        fModuleContainer.id = "module" + ID;

        var fCloseButton: HTMLDivElement = document.createElement("div");
        fCloseButton.draggable = false;
        fCloseButton.className = "close";
        this.closeButton = fCloseButton;

        var fMinButton: HTMLDivElement = document.createElement("div");
        fMinButton.draggable = false;
        fMinButton.className = "minus";
        this.miniButton = fMinButton;
        // − is not in the title bar any more: a module is minimized from its context menu (3.29.2);
        // the button that expands a minimized module stays
        fMinButton.style.display = "none";

        var fMaxButton: HTMLDivElement = document.createElement("div");
        fMaxButton.draggable = false;
        fMaxButton.className = "max";
        this.maxButton = fMaxButton;

        // ⧉ next to −: duplicates the module (the selection if it is part of it)
        var fDuplicate = document.createElement("div");
        fDuplicate.className = "duplicate";
        fDuplicate.draggable = false;
        fDuplicate.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5h-5a1.5 1.5 0 0 0-1.5 1.5v5a1.5 1.5 0 0 0 1.5 1.5h.5"/></svg>';
        this.fDuplicate = fDuplicate;

        fModuleContainer.appendChild(fCloseButton);
        fModuleContainer.appendChild(fMinButton);
        fModuleContainer.appendChild(fDuplicate);
        fModuleContainer.appendChild(fMaxButton);

        // the pencil, in the title bar: edits the code in faustcode
        var fEditImg = document.createElement("div");
        fEditImg.className = "edit";
        fEditImg.draggable = false;
        this.fEditImg = fEditImg;
        fModuleContainer.appendChild(fEditImg);

        // ↑ next to it, when a newer version of the module exists (documents)
        // ◎: the Orbit interface or the classic one (ModuleClass.setOrbit)
        var fOrbitToggle = document.createElement("div");
        fOrbitToggle.className = "orbit-toggle";
        fOrbitToggle.draggable = false;
        fOrbitToggle.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="1.6"/><circle cx="12.2" cy="3.8" r="1.4"/></svg>';
        this.fOrbitToggle = fOrbitToggle;
        fModuleContainer.appendChild(fOrbitToggle);

        var fUpdate = document.createElement("div");
        fUpdate.className = "update";
        fUpdate.draggable = false;
        fUpdate.textContent = "\u2191";
        fUpdate.style.display = "none";
        this.fUpdate = fUpdate;
        fModuleContainer.appendChild(fUpdate);

        htmlParent.appendChild(fModuleContainer);

        this.fName = name;
        this.fModuleContainer = fModuleContainer;
        this.fInterfaceContainer = fInterfaceContainer;
        this.fEditImg = fEditImg;
        this.fTitle = fTitle;
        this.x = x;
        this.y = y;
    }
    setUpdateAvailable(available: boolean): void {
        if (this.fUpdate) this.fUpdate.style.display = available ? "" : "none";
    }
    getModuleContainer(): HTMLElement {
        return this.fModuleContainer;
    }
    getInterfaceContainer(): HTMLInterfaceContainer {
        return this.fInterfaceContainer;
    }

    /******************** PORTS ********************/
    // One port per channel, jacks on the panel in a zone at the bottom of the module, under the
    // last widget: inputs along the left edge, outputs along the right one, numbered from the top. The
    // left side above the zone is kept for the modulation ports (PatchView). Each port carries
    // data-module, data-dir ("in" | "out") and data-port (0-based) for hit testing.

    // `channels`: those of the module (model/Channels.ts); `several`: whether it may have others, by its marks + and −.
    setPorts(moduleId: string, numInputs: number, numOutputs: number, channels: number = 1, several: boolean = false): void {
        this.clearPorts();
        this.fChannels = channels;
        var column = Math.max(ModuleView.columnHeight(numInputs), ModuleView.columnHeight(numOutputs));
        var zone = column > 0 ? column + ModuleView.PORT_INSET + ModuleView.PORT_BOTTOM : 0;
        this.fInputPorts = this.createPorts(moduleId, "in", numInputs, zone);
        this.fOutputPorts = this.createPorts(moduleId, "out", numOutputs, zone);
        this.showPortLabels();
        if (several) this.createChannelMarks(moduleId, zone);
        this.fModuleContainer.style.paddingBottom = zone > 0 ? zone + "px" : "";
        this.fModuleContainer.style.minWidth = "";
    }

    clearPorts(): void {
        this.fInputPorts.concat(this.fOutputPorts, this.fPortLabels, this.fChannelMarks).forEach((element) => element.remove());
        this.fChannelMarks = [];
        this.fPortLabels = [];
        this.fInputPorts = [];
        this.fOutputPorts = [];
    }

    getPort(dir: "in" | "out", index: number): HTMLElement | undefined {
        return (dir == "in" ? this.fInputPorts : this.fOutputPorts)[index];
    }

    // Margin above and below the columns of ports (px).
    static PORT_INSET = 8;
    static PORT_BOTTOM = 18;                        // clear of the screws
    static PORT_SIDE = 18;                          // from the edge of the module to the centre of its jacks, and of its screws

    private static columnHeight(count: number): number {
        return count > 0 ? count * ModuleView.portLayout(count).pitch : 0;
    }

    // Port size and spacing shrink when there are many ports.
    static portLayout(count: number): { size: number; pitch: number } {
        if (count <= 4) return { size: 30, pitch: 36 };
        if (count <= 8) return { size: 24, pitch: 28 };
        return { size: 18, pitch: 20 };
    }

    // Names of the ports, declared by the module (declare inlets "V/oct; FM"; declare outlets "...";).
    private fPortNames: { in: string[]; out: string[] } = { in: [], out: [] };
    // The nature of the outputs, when the module declares it (declare signals "pitch; gate";): the colour of their cables.
    signals: Array<Signal | null> = [];

    portName(dir: "in" | "out", port: number): string {
        return channelName(this.fPortNames[dir], this.fChannels, port) ?? "";
    }

    get outlets(): string[] {
        return channelNames(this.fPortNames.out, this.fChannels);
    }

    get inlets(): string[] {
        return channelNames(this.fPortNames.in, this.fChannels);
    }

    setPortNames(inlets: string[], outlets: string[]): void {
        this.fPortNames = { in: inlets, out: outlets };
        this.fInputPorts?.forEach((port, i) => { port.title = this.portTitle("in", i) });
        this.fOutputPorts?.forEach((port, i) => { port.title = this.portTitle("out", i) });
        this.showPortLabels();
    }

    private portTitle(dir: "in" | "out", i: number): string {
        var name = this.portName(dir, i);
        var kind = dir == "in" ? Utilitary.messageResource?.portInput ?? "input" : Utilitary.messageResource?.portOutput ?? "output";
        return kind + " " + (i + 1) + (name ? " : " + name : "");
    }

    // The declared names written inside the module, on the row of their port: inputs from the left
    // edge, outputs from the right edge (the number of the port when it has no name),
    // each on at most half the width (ellipsis beyond, the full
    // name in the tooltip of the port). They let the pointer through (dragging the module).
    private showPortLabels(): void {
        this.fPortLabels.forEach((label) => label.remove());
        this.fPortLabels = [];
        (["in", "out"] as const).forEach((dir) => {
            var ports = dir == "in" ? this.fInputPorts : this.fOutputPorts;
            var size = ModuleView.portLayout(ports.length).size;
            ports.forEach((port, i) => {
                var name = this.portName(dir, i);
                var named = !!name && name != String(i + 1);
                if (!named && ports.length < 2) return;
                // without a name, the number of the port, printed beside its jack
                var label = document.createElement("div");
                label.className = (named ? "port-label port-label-" : "port-number port-label-") + dir;
                label.textContent = named ? name : String(i + 1);
                label.style.bottom = port.style.bottom;
                label.style.height = label.style.lineHeight = size + "px";
                label.style[dir == "in" ? "left" : "right"] = (ModuleView.PORT_SIDE + size / 2 + 4) + "px";
                this.fModuleContainer.appendChild(label);
                this.fPortLabels.push(label);
            });
        });
    }

    // The marks − and + of the channels, drawn as the graduations of a knob: between the columns of ports, on the row of the
    // first ones. The + keeps its place whatever the number of channels.
    static MARK_AREA = 24;                          // px around each mark that answer to the pointer
    static MARK_STEP = 23;                          // from one mark to the other: 9 px of drawing, 14 px between them

    private createChannelMarks(moduleId: string, zone: number): void {
        var t = Utilitary.messageResource, area = ModuleView.MARK_AREA;
        var bottom = zone - ModuleView.PORT_INSET - ModuleView.portLayout(1).pitch / 2 - area / 2;
        ([[-1, "M7.5 12h9", t?.channelRemove, this.fChannels > 1], [1, "M7.5 12h9M12 7.5v9", t?.channelAdd, this.fChannels < MAX_MODULE_CHANNELS]] as const).forEach(([by, path, title, shown]) => {
            if (!shown) return;
            var mark = document.createElement("button");
            mark.type = "button";
            mark.tabIndex = -1;
            mark.className = "channel-mark";
            mark.dataset.by = String(by);
            mark.title = title ?? "";
            mark.setAttribute("aria-label", mark.title);
            mark.innerHTML = `<svg viewBox="0 0 ${area} ${area}" aria-hidden="true"><path d="${path}"/></svg>`;
            mark.style.bottom = bottom + "px";
            mark.style.left = `calc(50% + ${by * ModuleView.MARK_STEP / 2 - area / 2}px)`;
            mark.onclick = () => { Utilitary.currentScene.stepChannels(moduleId, by); };
            this.fModuleContainer.appendChild(mark);
            this.fChannelMarks.push(mark);
        });
    }

    private createPorts(moduleId: string, dir: "in" | "out", count: number, zone: number): HTMLElement[] {
        var layout = ModuleView.portLayout(count);
        var ports: HTMLElement[] = [];
        for (var i = 0; i < count; i++) {
            var port = document.createElement("div");
            port.className = "port " + (dir == "in" ? "port-input" : "port-output");
            port.draggable = false;
            port.dataset.module = moduleId;
            port.dataset.dir = dir;
            port.dataset.port = String(i);
            port.title = this.portTitle(dir, i);
            port.style.width = port.style.height = layout.size + "px";
            // along the left (inputs) or right (outputs) edge, from the top of the zone down
            var center = zone - ModuleView.PORT_INSET - (i + 0.5) * layout.pitch;     // from the bottom
            port.style.bottom = (center - layout.size / 2) + "px";
            if (dir == "in") {
                port.style.left = (ModuleView.PORT_SIDE - layout.size / 2) + "px";
            } else {
                port.style.right = (ModuleView.PORT_SIDE - layout.size / 2) + "px";
            }
            var dot = document.createElement("span");
            dot.draggable = false;
            if (count > 1) {
                dot.textContent = String(i + 1);
            }
            port.appendChild(dot);
            this.fModuleContainer.appendChild(port);
            ports.push(port);
        }
        return ports;
    }
}
