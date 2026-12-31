/*				GRAPHDISPLAY.TS
    What a module shows by graph("label", N, min, max), N consecutive values of a signal
    (« Le bargraphe à N valeurs », LE-BARGRAPHE-A-N-VALEURS.md of faust-migration):

    - [style:wave], the default: an image of N values, which the program starts (an oscilloscope); a long one is drawn
      while it fills;
    - [style:spectrum]: the spectrum of the signal, read as it comes.

    Two metadata name a setting of the program that the drawing follows:
    - [span:Time]: the duration shown, in ms; when it is shorter than the N values, the first ones only;
    - [level:Threshold]: a level, drawn as a dotted line.

    The program says what is captured; the size of the display and the axis of the frequencies (log, linear) only say how
    it is looked at: they are kept with the view of the module, not with its settings. A display that is not on the page (another
    tab, the Orbit, the tab of the browser hidden) reads nothing.
*/

import { SpectrumAnalysis } from "../model/SpectrumAnalysis";
import { metaValue, UIItem } from "../model/UILayout";
import { drawSpectrum, drawWave, peakText } from "./ScopeDraw";
import { Screen, SCREEN_SIZE } from "./Screen";

export interface GraphItem extends UIItem {
    size: number;
    min: number;
    max: number;
}

// How a graph is looked at; absent: the default.
export interface GraphLook { width?: number; height?: number; scale?: "linear" }

export type GraphReading = "image" | "stream";
export interface GraphNode {
    setGraphHandler(path: string, handler: ((values: Float32Array, lost: boolean) => void | Promise<unknown>) | null, reading?: GraphReading): boolean;
}

export interface GraphHost {
    // the value of the setting of the module with this label, the nearest one in the groups of the graph
    setting(label: string, near: string): number | undefined;
    look(address: string): GraphLook;
    setLook(address: string, look: GraphLook): void;
}

const FFT = 8192;

export const isGraph = (item: UIItem): item is GraphItem => item.type == "graph";

export class GraphDisplay {
    readonly screen: Screen;
    private fSpectrum: SpectrumAnalysis | null;
    private fImage: Float32Array | null = null;
    private fReading = false;
    private fWaiting: (() => void) | null = null;       // the handler of an image waits for it to be drawn
    private fLevels: Float32Array | null = null;
    private fFresh = false;
    private fButton: HTMLButtonElement | null = null;

    constructor(private fItem: GraphItem, private fNode: GraphNode, private fSampleRate: number, private fHost: GraphHost) {
        const spectrum = metaValue(fItem, "style")?.trim().toLowerCase() == "spectrum";
        this.fSpectrum = spectrum ? new SpectrumAnalysis(FFT) : null;
        this.screen = new Screen(spectrum ? "spectrum" : "scope", (width, height) => this.change({ width, height }));
        this.screen.frame.dataset.graph = fItem.address!;
        if (spectrum) this.addScale();
        this.applySize();
    }

    private get look(): GraphLook {
        return this.fHost.look(this.fItem.address!);
    }

    private change(changes: GraphLook): void {
        this.fHost.setLook(this.fItem.address!, { ...this.look, ...changes });
    }

    private applySize(): void {
        const { width, height } = this.look;
        this.screen.setSize(width ?? SCREEN_SIZE.width, height ?? SCREEN_SIZE.height);
    }

    // The axis of the frequencies: a word on the display, which changes it.
    private addScale(): void {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "display-scale";
        button.addEventListener("click", () => this.change({ scale: this.look.scale ? undefined : "linear" }));
        ["mousedown", "touchstart", "pointerdown"].forEach((type) => button.addEventListener(type, (e) => e.stopPropagation()));
        this.screen.frame.appendChild(button);
        this.fButton = button;
    }

    // At each frame of the page.
    draw(): void {
        this.applySize();
        const word = this.look.scale == "linear" ? "lin" : "log";
        if (this.fButton && this.fButton.textContent != word) this.fButton.textContent = word;
        if (this.screen.canvas.clientWidth == 0) {
            this.stop();
            return;
        }
        this.read();
        const c = this.screen.prepare()!;
        if (this.fSpectrum) this.drawLevels(c, this.fSpectrum); else this.drawImage(c);
        this.fWaiting?.();
        this.fWaiting = null;
    }

    private read(): void {
        if (this.fReading) return;
        this.fReading = true;
        const spectrum = this.fSpectrum;
        if (spectrum) {
            spectrum.cut();
            this.fNode.setGraphHandler(this.fItem.address!, (values, lost) => {
                if (lost) spectrum.cut();
                spectrum.push(values);
                this.fFresh = true;
            }, "stream");
        } else {
            this.fNode.setGraphHandler(this.fItem.address!, (values) => {
                this.fImage = values.slice();
                return new Promise<void>((drawn) => { this.fWaiting = drawn; });
            }, "image");
        }
    }

    private drawImage(c: { g: CanvasRenderingContext2D; width: number; height: number }): void {
        const { size, min, max, address } = this.fItem;
        const setting = (key: string) => {
            const label = metaValue(this.fItem, key);
            return label ? this.fHost.setting(label, address!) : undefined;
        };
        const span = setting("span");
        const shown = span === undefined ? size : Math.max(2, Math.min(size, Math.round((span / 1000) * this.fSampleRate)));
        // the axis of the values: min at the bottom, max at the top
        const scaled = (v: number) => (2 * (v - min)) / (max - min) - 1;
        const level = setting("level");
        const values = Float32Array.from(this.fImage?.subarray(0, shown) ?? [], scaled);
        drawWave(c.g, c.width, c.height, values, this.screen.colors(), level === undefined ? null : scaled(level), shown);
    }

    private drawLevels(c: { g: CanvasRenderingContext2D; width: number; height: number }, spectrum: SpectrumAnalysis): void {
        if (this.fFresh && spectrum.ready) {
            this.fLevels = spectrum.levels();
            this.fFresh = false;
        }
        const levels = this.fLevels ?? new Float32Array(FFT / 2).fill(-Infinity);
        const peak = drawSpectrum(c.g, c.width, c.height, levels, this.fSampleRate, this.look.scale != "linear", this.screen.colors());
        // the strongest peak, also as the tooltip of the display
        const { canvas } = this.screen, text = peak ? peakText(peak) : "";
        if (canvas.title != text) {
            canvas.title = text;
            canvas.dataset.peak = peak ? `${peak.freq} ${peak.db}` : "";
        }
    }

    // Reads nothing any more: the next draw() starts again.
    stop(): void {
        if (!this.fReading) return;
        this.fReading = false;
        try { this.fNode.setGraphHandler(this.fItem.address!, null); } catch { /* destroyed */ }
        this.fWaiting?.();
        this.fWaiting = null;
    }

    dispose(): void {
        this.stop();
        this.screen.frame.remove();
    }
}
