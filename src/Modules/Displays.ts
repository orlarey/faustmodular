/*				DISPLAYS.TS
    What a module shows of its signals:

    - its bargraphs (hbargraph, vbargraph): a bar and the value, refreshed at each frame from the values
      the DSP reports (setOutputParamHandler of faustwasm). Any Faust module can measure what it wants:
      attach(_, an.rms_envelope_rect(0.05) : ba.linear2db : hbargraph("RMS[unit:dB]", -70, 0));
      They are alive at the end of a chain too, the output of the module free (tapOutput);
    - an oscilloscope or a spectrum of its output, for a module that declares it:
      declare display "scope";   or   declare display "spectrum";
      Drawn as faustcode draws them (ScopeDraw.ts). The display reads the widgets of the module by their
      label: View (waveform 0, spectrum 1; without it, the declared display), Time (ms, 20 without
      one: up to half the buffer of the analyser the waveform is triggered on a window of it, beyond it
      as the sweep of an oscilloscope (Sweep), each column of pixels showing the minimum and maximum of
      its samples), Trigger (auto, normal), Slope
      (rising, falling), Threshold, Scale (log, linear), and Width and Height (the size of the display,
      set by the grip at its bottom right corner, so saved and undone with the module). The widgets
      of the other view are hidden. The Scope module of the library (display/Scope.dsp) has them all;
      a pass-through module (process = _;) can be put anywhere in a patch.

    The displays are rebuilt with the interface of the module (recompilation), and stop when it is
    removed.
*/

import { isCompact, shortValue } from "../model/CompactBars";
import { Meter, meters } from "../view/Meter";
import { Colors, drawScopeGrid, drawSpectrum, drawWave, peakText, triggerIndex, yOfSample } from "./ScopeDraw";

interface UIItem {
    type: string;
    label: string;
    address: string;
    min?: number;
    max?: number;
    items?: UIItem[];
    meta?: Array<Record<string, string>>;
}

// The smallest and the largest value of a bargraph since the last one reported.
export interface ValueRange { min: number; max: number }

interface OutputNode extends AudioNode {
    getJSON(): string;
    setOutputParamHandler?(handler: ((path: string, value: number, range?: ValueRange) => void) | null): void;
}

interface Bar {
    item: UIItem;
    meter: Meter;
    value: HTMLElement;
    unit: string;
    short: boolean;                             // the value of a compact vertical one
}

export type DisplayKind = "scope" | "spectrum";

// The display declared by a module (declare display "scope";).
export function declaredDisplay(json: { meta?: Array<Record<string, string>> }): DisplayKind | null {
    for (const m of json.meta ?? []) {
        const v = (m.display ?? "").trim().toLowerCase();
        if (v == "scope" || v == "spectrum") return v;
    }
    return null;
}

// A slider by its label (case ignored).
function findSlider(ui: UIItem[], label: string): UIItem | undefined {
    for (const item of ui) {
        if (item.items) {
            const found = findSlider(item.items, label);
            if (found) return found;
        } else if ((item.type == "hslider" || item.type == "vslider" || item.type == "nentry") && item.label.trim().toLowerCase() == label) {
            return item;
        }
    }
    return undefined;
}

// The bargraphs shown: not those marked [hidden:1] (the values a "drive" modulation gives to a widget).
export function bargraphsOf(ui: UIItem[]): UIItem[] {
    return allBargraphs(ui).filter((i) => !(i.meta ?? []).some((m) => "hidden" in m && m.hidden != "0"));
}

function allBargraphs(ui: UIItem[]): UIItem[] {
    const found: UIItem[] = [];
    const walk = (items: UIItem[]) => items.forEach((i) => {
        if (i.items) walk(i.items);
        else if (i.type == "hbargraph" || i.type == "vbargraph") found.push(i);
    });
    walk(ui);
    return found;
}

// The part of the bar filled for a value: (value − min)/(max − min), in [0, 1].
export function barFraction(value: number, min: number, max: number): number {
    if (!(max > min) || !Number.isFinite(value)) return 0;
    return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

// What the displays need from their module: where a bar goes, the values of its widgets (those of the
// interface, set at once), and how to set one (saved with the module, undone).
export interface DisplayHost {
    place?(address: string): HTMLElement | undefined;
    // the value of a hidden bargraph (the value a modulation drives a widget to)
    output?(address: string, value: number, range?: ValueRange): void;
    param?(address: string): number | undefined;
    setParam?(address: string, value: number): void;
    // what is shown (the view, the size of the canvas), at each frame: the interface is laid out again when it changes
    shown?(state: string): void;
}

// The widgets of the Scope module read by the display (by label, case ignored).
const SCOPE_WIDGETS = ["view", "time", "trigger", "slope", "threshold", "scale", "width", "height"] as const;
type ScopeWidget = typeof SCOPE_WIDGETS[number];
// The widgets that only matter in a view: hidden in the other one.
const WAVE_ONLY: ScopeWidget[] = ["time", "trigger", "slope", "threshold"];
const SPECTRUM_ONLY: ScopeWidget[] = ["scale"];

const SIZE = { width: 320, height: 140, minWidth: 160, minHeight: 80, maxWidth: 1600, maxHeight: 1000 };
const HOLD_MS = 20;            // a new triggered image at most every HOLD_MS (faustcode: holdoff)
const FFT = 8192;              // the analyser: the spectrum, and the triggered waveform up to half of it
const TAP_FFT = 32;             // the least size: the samples of this analyser are not read
const ROLL_FFT = 32768;        // the scrolling waveform: 0.68 s at 48 kHz between two frames before a sample is lost

// A long duration, triggered (as the sweep of an oscilloscope): the samples are reduced to columns of `perColumn` samples
// ([min, max] each) as they arrive; a crossing of the threshold, with the slope, starts an image of `width` columns,
// whose first `pre` columns are those before the crossing (the pre-trigger); the image fills from left to right, then
// stays until the next crossing. Auto: without a crossing for a whole image, an image starts anyway (free run). A
// crossing is detected sample by sample (rising: from at or below the threshold to above it), its image starting at the
// column it falls in. Samples lost between two frames make a gap (null columns) and cannot trigger.
export class Sweep {
    image: Array<[number, number] | null> = [];         // the image shown: the sweep being filled, or the last one
    private fHistory: Array<[number, number] | null> = [];  // the columns before a crossing (the pre-trigger)
    private fSweeping = false;
    private fWaited = 0;                                  // columns since the last image ended (auto: free run)
    private fPrevious = NaN;
    private fColumn = { lo: Infinity, hi: -Infinity, filled: 0, real: 0 };

    constructor(public width: number, public perColumn: number, public pre: number = Math.round(width / 10)) { }

    // The same image size and duration: kept; else started again.
    configure(width: number, perColumn: number): void {
        if (width == this.width && Math.abs(perColumn - this.perColumn) < 1e-9) return;
        this.width = width;
        this.perColumn = perColumn;
        this.pre = Math.round(width / 10);
        this.image = [];
        this.fHistory = [];
        this.fSweeping = false;
        this.fWaited = 0;
        this.fColumn = { lo: Infinity, hi: -Infinity, filled: 0, real: 0 };
    }

    get sweeping(): boolean {
        return this.fSweeping;
    }

    // `lost` samples missed (a gap), then the samples of `data` from `from`.
    push(lost: number, data: ArrayLike<number>, from: number, threshold: number, slope: "rising" | "falling", auto: boolean): void {
        const column = this.fColumn;
        while (lost > 0) {
            const take = Math.min(lost, Math.max(1, Math.ceil(this.perColumn - column.filled)));
            column.filled += take;
            lost -= take;
            this.fPrevious = NaN;
            if (column.filled >= this.perColumn) this.close(auto);
        }
        for (let i = from; i < data.length; i++) {
            const x = data[i], a = this.fPrevious;
            this.fPrevious = x;
            if (!this.fSweeping && (slope == "rising" ? a <= threshold && x > threshold : a >= threshold && x < threshold)) this.start();
            column.lo = Math.min(column.lo, x);
            column.hi = Math.max(column.hi, x);
            column.real += 1;
            column.filled += 1;
            if (column.filled >= this.perColumn) this.close(auto);
        }
    }

    // A sweep starts: the pre-trigger, then the columns to come, from the crossing (the columns start again on it, so
    // that the images of a periodic signal are the same, without a jitter of a column).
    private start(): void {
        const c = this.fColumn;
        if (c.real > 0 && c.lo <= c.hi) {
            this.fHistory.push([c.lo, c.hi]);
            if (this.fHistory.length > this.pre) this.fHistory.splice(0, this.fHistory.length - this.pre);
        }
        c.lo = Infinity; c.hi = -Infinity; c.real = 0; c.filled = 0;
        this.fSweeping = true;
        this.image = this.fHistory.slice(-this.pre);
    }

    private close(auto: boolean): void {
        const c = this.fColumn;
        const value: [number, number] | null = c.real > 0 && c.lo <= c.hi ? [c.lo, c.hi] : null;
        c.lo = Infinity; c.hi = -Infinity; c.real = 0;
        c.filled -= this.perColumn;
        if (this.fSweeping) {
            this.image.push(value);
            if (this.image.length >= this.width) {
                this.fSweeping = false;
                this.fWaited = 0;
                this.fHistory = [];
            }
            return;
        }
        this.fHistory.push(value);
        if (this.fHistory.length > this.pre) this.fHistory.splice(0, this.fHistory.length - this.pre);
        this.fWaited += 1;
        if (auto && this.fWaited >= this.width) this.start();
    }
}

export class ModuleDisplays {
    private fBars: Bar[] = [];
    private fValues = new Map<string, number>();
    private fCanvas: HTMLCanvasElement | null = null;
    private fFrameBox: HTMLElement | null = null;
    private fAnalyser: AnalyserNode | null = null;

    // The module shows a signal, by a canvas or by its bars (an analyser on its output): Web Audio computes
    // it, and what feeds it (view/PortMeters.ts).
    get analysing(): boolean {
        return this.fAnalyser !== null;
    }
    private fKind: DisplayKind | null = null;
    private fFrame = 0;
    private fTime: Float32Array<ArrayBuffer> | null = null;
    private fFreq: Float32Array<ArrayBuffer> | null = null;
    private fElements: HTMLElement[] = [];
    private fAddress = new Map<ScopeWidget, string>();
    // scrolling oscilloscope: [min, max] per column, null for samples lost (frames too far apart)
    private fSweep: Sweep | null = null;                // a long duration: the sweep, triggered
    private fLastFrame = 0;
    private fLastWindow: Float32Array | null = null;    // the last triggered image (normal mode)
    private fLastTrigger = 0;
    private fView: "wave" | "spectrum" | null = null;
    private fResizing = false;

    constructor(private fContainer: HTMLElement, private fNode: OutputNode, context: BaseAudioContext, private fHost: DisplayHost = {}) {
        const json = JSON.parse(fNode.getJSON());
        for (const item of bargraphsOf(json.ui ?? [])) this.addBar(item);
        this.fKind = declaredDisplay(json);
        for (const name of SCOPE_WIDGETS) {
            const address = findSlider(json.ui ?? [], name)?.address;
            if (address) this.fAddress.set(name, address);
        }
        if (this.fKind) this.addCanvas(context);
        else if (this.fBars.length > 0) this.tapOutput(context, TAP_FFT);
        const hidden = allBargraphs(json.ui ?? []).length > this.fBars.length;
        if (this.fBars.length > 0 || (hidden && fHost.output)) {
            fNode.setOutputParamHandler?.((path, value, range) => {
                this.fValues.set(path, value);
                fHost.output?.(path, value, range);
            });
        }
        if (this.fBars.length > 0 || this.fKind) this.fFrame = requestAnimationFrame(() => this.draw());
    }

    get empty(): boolean {
        return this.fBars.length == 0 && !this.fKind;
    }

    private addBar(item: UIItem): void {
        const unit = (item.meta ?? []).find((m) => m.unit)?.unit ?? "";
        const group = document.createElement("div");
        group.className = "control-group display-bar " + item.type;
        group.dataset.display = item.address;
        const info = document.createElement("div");
        info.className = "slider-info";
        const label = document.createElement("span");
        label.className = "label";
        label.textContent = item.label;
        const value = document.createElement("span");
        value.className = "value";
        value.textContent = "–";
        info.append(label, value);
        const meter = new Meter(item.min ?? 0, item.max ?? 1, unit.trim().toLowerCase() == "db", item.type == "vbargraph");
        meters.set(group, meter);
        group.append(info, meter.element);
        (this.fHost.place?.(item.address) ?? this.fContainer).appendChild(group);
        this.fElements.push(group);
        this.fBars.push({ item, meter, value, unit, short: item.type == "vbargraph" && isCompact(item) });
    }

    // The value of a widget of the display: from the interface (set at once), else from the node.
    private param(name: ScopeWidget, fallback: number): number {
        const address = this.fAddress.get(name);
        if (!address) return fallback;
        const v = this.fHost.param?.(address) ?? (this.fNode as any).getParamValue?.(address);
        return typeof v == "number" && !isNaN(v) ? v : fallback;
    }

    // The canvas in a frame with a grip at its bottom right corner: dragging it resizes the display
    // (and the module), the size is kept in the Width and Height widgets of the module (hidden).
    private addCanvas(context: BaseAudioContext): void {
        const frame = document.createElement("div");
        frame.className = "display-frame";
        const canvas = document.createElement("canvas");
        canvas.className = "display-canvas display-" + this.fKind;
        frame.appendChild(canvas);
        if (this.fAddress.has("width") && this.fAddress.has("height")) {
            const grip = document.createElement("div");
            grip.className = "display-grip";
            frame.appendChild(grip);
            this.attachGrip(grip, frame);
        }
        this.fContainer.appendChild(frame);
        this.fElements.push(frame);
        this.fCanvas = canvas;
        this.fFrameBox = frame;
        this.applySize();
        const analyser = this.tapOutput(context, FFT);
        analyser.smoothingTimeConstant = 0.5;
        this.fTime = new Float32Array(analyser.fftSize);
        this.fFreq = new Float32Array(analyser.frequencyBinCount);
    }

    // An analyser on the output of the module. Web Audio computes a module only if it leads to the speakers or to
    // an analyser: without it, the bars of a module whose output is free would show nothing.
    private tapOutput(context: BaseAudioContext, fftSize: number): AnalyserNode {
        const analyser = context.createAnalyser();
        analyser.fftSize = fftSize;
        try {
            this.fNode.connect(analyser);
        } catch (e) {
            console.warn("display: the module has no output", e);
        }
        this.fAnalyser = analyser;
        return analyser;
    }

    private size(): { width: number; height: number } {
        return { width: this.param("width", SIZE.width), height: this.param("height", SIZE.height) };
    }

    // The size of the widgets on the canvas (unless it is being resized).
    private applySize(): void {
        if (!this.fCanvas || this.fResizing) return;
        const { width, height } = this.size();
        const w = width + "px", h = height + "px";
        if (this.fCanvas.style.width != w) this.fCanvas.style.width = w;
        if (this.fCanvas.style.height != h) this.fCanvas.style.height = h;
    }

    private attachGrip(grip: HTMLElement, frame: HTMLElement): void {
        grip.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            e.preventDefault();
            grip.setPointerCapture(e.pointerId);
            const canvas = this.fCanvas!;
            // the stage is zoomed: screen pixels per CSS pixel
            const scale = frame.getBoundingClientRect().width / Math.max(1, frame.offsetWidth);
            const start = { x: e.clientX, y: e.clientY, width: canvas.offsetWidth, height: canvas.offsetHeight };
            this.fResizing = true;
            const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
            const move = (m: PointerEvent) => {
                canvas.style.width = clamp(start.width + (m.clientX - start.x) / scale, SIZE.minWidth, SIZE.maxWidth) + "px";
                canvas.style.height = clamp(start.height + (m.clientY - start.y) / scale, SIZE.minHeight, SIZE.maxHeight) + "px";
            };
            const end = () => {
                grip.removeEventListener("pointermove", move);
                grip.removeEventListener("pointerup", end);
                grip.removeEventListener("pointercancel", end);
                this.fResizing = false;
                this.fHost.setParam?.(this.fAddress.get("width")!, canvas.offsetWidth);
                this.fHost.setParam?.(this.fAddress.get("height")!, canvas.offsetHeight);
            };
            grip.addEventListener("pointermove", move);
            grip.addEventListener("pointerup", end);
            grip.addEventListener("pointercancel", end);
        });
    }

    // The view: the View widget (waveform 0, spectrum 1) if any, else the declared display. The widgets
    // of the other view are hidden.
    private view(): "wave" | "spectrum" {
        const view = this.fAddress.has("view") ? (this.param("view", 0) >= 0.5 ? "spectrum" : "wave") : this.fKind == "spectrum" ? "spectrum" : "wave";
        if (view != this.fView) {
            this.fView = view;
            const hide = new Set(view == "spectrum" ? WAVE_ONLY : SPECTRUM_ONLY);
            for (const name of [...WAVE_ONLY, ...SPECTRUM_ONLY]) {
                const address = this.fAddress.get(name);
                if (!address) continue;
                this.fContainer.querySelector(`[data-widget="${CSS.escape(address)}"]`)?.classList.toggle("display-off", hide.has(name));
            }
            this.fCanvas?.classList.toggle("display-spectrum", view == "spectrum");
            this.fSweep = null;
            this.fLastWindow = null;
        }
        return view;
    }

    private draw(): void {
        if (!this.fContainer.isConnected) {
            this.dispose();
            return;
        }
        const stopped = this.fBars.length > 0 && this.fContainer.closest(".moduleFaust.stopped") !== null;      // its rack is
        for (const bar of this.fBars) {
            const v = this.fValues.get(bar.item.address);
            if (stopped) {
                bar.meter.set(bar.item.min ?? 0);
                bar.value.textContent = "–";
                continue;
            }
            if (v === undefined) continue;
            bar.meter.set(v);
            bar.value.textContent = bar.short ? shortValue(v) : (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)) + (bar.unit ? " " + bar.unit : "");
        }
        if (this.fCanvas && this.fAnalyser) {
            this.applySize();
            const g = this.prepare();
            if (g) {
                if (this.view() == "spectrum") this.drawSpectrumView(g); else this.drawScope(g);
            }
            this.fHost.shown?.(`${this.fView} ${this.fCanvas.style.width} ${this.fCanvas.style.height}`);
        }
        this.fFrame = requestAnimationFrame(() => this.draw());
    }

    // The canvas at the pixels of the screen (zoom and device pixel ratio), the context in CSS pixels.
    private prepare(): { g: CanvasRenderingContext2D; width: number; height: number } | null {
        const canvas = this.fCanvas!;
        // the drawing inside the border
        const width = canvas.clientWidth, height = canvas.clientHeight;
        if (width == 0 || height == 0) return null;
        const scale = (canvas.getBoundingClientRect().width / Math.max(1, canvas.offsetWidth)) * (window.devicePixelRatio || 1);
        const w = Math.round(width * scale), h = Math.round(height * scale);
        if (canvas.width != w || canvas.height != h) {
            canvas.width = w;
            canvas.height = h;
        }
        const g = canvas.getContext("2d")!;
        g.setTransform(w / width, 0, 0, h / height, 0, 0);
        g.clearRect(0, 0, width, height);
        return { g, width, height };
    }

    private colors(): Colors {
        const style = getComputedStyle(this.fCanvas!);
        return { line: style.getPropertyValue("--fp-accent").trim() || "#7af0c0", grid: "rgba(255, 255, 255, 0.08)", text: "rgba(255, 255, 255, 0.45)" };
    }

    private drawScope(c: { g: CanvasRenderingContext2D; width: number; height: number }): void {
        const analyser = this.fAnalyser!;
        const samples = Math.max(16, Math.round((this.param("time", 20) / 1000) * analyser.context.sampleRate));
        if (samples <= FFT / 2) this.drawTriggered(c, samples); else this.drawSweep(c, samples);
    }

    // The analyser at the size of the view (the scrolling waveform keeps more samples between two frames).
    private analyserSize(fftSize: number): void {
        const analyser = this.fAnalyser!;
        if (analyser.fftSize == fftSize) return;
        analyser.fftSize = fftSize;
        this.fTime = new Float32Array(fftSize);
        this.fFreq = new Float32Array(analyser.frequencyBinCount);
    }

    // A window of the signal starting on a crossing of the threshold (Trigger auto: the last samples
    // when there is none; normal: the last image stays).
    private drawTriggered(c: { g: CanvasRenderingContext2D; width: number; height: number }, shown: number): void {
        this.analyserSize(FFT);
        const data = this.fTime!;
        this.fAnalyser!.getFloatTimeDomainData(data);
        this.fSweep = null;
        this.fLastFrame = 0;
        const threshold = this.param("threshold", 0);
        const normal = this.param("trigger", 0) >= 0.5;
        const slope = this.param("slope", 0) >= 0.5 ? "falling" : "rising";
        const now = performance.now();
        let window = this.fLastWindow;
        if (!window || now - this.fLastTrigger >= HOLD_MS) {
            const start = triggerIndex(data, shown, threshold, slope);
            if (start >= 0) {
                window = data.slice(start, start + shown);
                this.fLastTrigger = now;
            } else if (!normal || !window || window.length != shown) {
                window = data.slice(data.length - shown);
            }
            this.fLastWindow = window;
        }
        drawWave(c.g, c.width, c.height, window!, this.colors(), threshold);
    }

    // A long duration is triggered as the sweep of an oscilloscope (Sweep): the samples that arrived since the last frame
    // are reduced to columns of pixels (the minimum and maximum of each); a crossing of the threshold starts an image,
    // with a pre-trigger of a tenth of it, which fills from left to right and stays until the next crossing (auto: an
    // image starts anyway after a whole image without one). Samples older than the buffer of the analyser (frames
    // further apart than 0.68 s) are lost: a gap of their duration, so that the time stays right.
    private drawSweep(c: { g: CanvasRenderingContext2D; width: number; height: number }, duration: number): void {
        const { g, width, height } = c;
        this.analyserSize(ROLL_FFT);
        const data = this.fTime!;
        const analyser = this.fAnalyser!;
        analyser.getFloatTimeDomainData(data);
        const now = analyser.context.currentTime;
        const elapsed = this.fLastFrame > 0 ? Math.max(0, now - this.fLastFrame) : 0;
        this.fLastFrame = now;
        const columns = Math.max(1, Math.round(width));
        const sweep = this.fSweep ??= new Sweep(columns, duration / columns);
        sweep.configure(columns, duration / columns);
        const fresh = Math.round(elapsed * analyser.context.sampleRate);
        const available = Math.min(data.length, fresh);
        const threshold = this.param("threshold", 0);
        const normal = this.param("trigger", 0) >= 0.5;
        const slope = this.param("slope", 0) >= 0.5 ? "falling" : "rising";
        sweep.push(Math.min(fresh - available, duration), data, data.length - available, threshold, slope, !normal);
        const colors = this.colors();
        drawScopeGrid(g, width, height, colors);
        // the threshold, and the instant of the crossing (after the pre-trigger)
        g.strokeStyle = "rgba(255, 255, 255, 0.2)";
        g.setLineDash([3, 3]);
        g.beginPath();
        g.moveTo(0, yOfSample(threshold, height));
        g.lineTo(width, yOfSample(threshold, height));
        const xTrigger = (sweep.pre / columns) * width;
        g.moveTo(xTrigger, 0);
        g.lineTo(xTrigger, height);
        g.stroke();
        g.setLineDash([]);
        g.strokeStyle = colors.line;
        g.lineWidth = 1.5;
        g.beginPath();
        // one line, through the extent of each column, broken where samples were lost
        let broken = true;
        sweep.image.forEach((column, i) => {
            if (!column) { broken = true; return; }
            const [lo, hi] = column;
            const x = ((i + 0.5) / columns) * width;
            if (broken) g.moveTo(x, yOfSample(hi, height)); else g.lineTo(x, yOfSample(hi, height));
            g.lineTo(x, yOfSample(lo, height));
            broken = false;
        });
        g.stroke();
    }

    private drawSpectrumView(c: { g: CanvasRenderingContext2D; width: number; height: number }): void {
        this.analyserSize(FFT);
        const analyser = this.fAnalyser!;
        analyser.getFloatFrequencyData(this.fFreq!);
        const peak = drawSpectrum(c.g, c.width, c.height, this.fFreq!, analyser.context.sampleRate, this.param("scale", 0) < 0.5, this.colors());
        // the strongest peak, also as the tooltip of the display
        const text = peak ? peakText(peak) : "";
        if (this.fCanvas!.title != text) {
            this.fCanvas!.title = text;
            this.fCanvas!.dataset.peak = peak ? `${peak.freq} ${peak.db}` : "";
        }
    }

    dispose(): void {
        cancelAnimationFrame(this.fFrame);
        try { this.fNode.setOutputParamHandler?.(null); } catch { /* destroyed */ }
        if (this.fAnalyser) {
            try { this.fNode.disconnect(this.fAnalyser); } catch { /* destroyed */ }
            this.fAnalyser = null;
        }
        this.fElements.forEach((e) => e.remove());
        this.fElements = [];
    }
}
