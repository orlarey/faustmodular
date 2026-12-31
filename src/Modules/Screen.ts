/*				SCREEN.TS
    The canvas of a display (an oscilloscope, a spectrum), in its frame, with a grip at its bottom right corner that
    resizes it, and the module with it.
*/

import { Colors } from "./ScopeDraw";

export const SCREEN_SIZE = { width: 320, height: 140, minWidth: 160, minHeight: 80, maxWidth: 1600, maxHeight: 1000 };

export interface Drawing { g: CanvasRenderingContext2D; width: number; height: number }

export class Screen {
    readonly frame = document.createElement("div");
    readonly canvas = document.createElement("canvas");
    private fResizing = false;

    // resized: the size given by the corner, null: no corner
    constructor(kind: string, resized: ((width: number, height: number) => void) | null) {
        this.frame.className = "display-frame";
        this.canvas.className = "display-canvas display-" + kind;
        this.frame.appendChild(this.canvas);
        if (resized) this.attachGrip(resized);
    }

    // The size of the canvas (unless it is being resized).
    setSize(width: number, height: number): void {
        if (this.fResizing) return;
        const { style } = this.canvas, w = width + "px", h = height + "px";
        if (style.width != w) style.width = w;
        if (style.height != h) style.height = h;
    }

    get size(): string {
        return `${this.canvas.style.width} ${this.canvas.style.height}`;
    }

    // The canvas at the pixels of the screen (zoom and device pixel ratio), the context in CSS pixels; null if it is not
    // shown (another tab, the Orbit).
    prepare(): Drawing | null {
        const { canvas } = this;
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

    colors(): Colors {
        const style = getComputedStyle(this.canvas);
        return { line: style.getPropertyValue("--fp-accent").trim() || "#7af0c0", grid: "rgba(255, 255, 255, 0.08)", text: "rgba(255, 255, 255, 0.45)" };
    }

    private attachGrip(resized: (width: number, height: number) => void): void {
        const { frame, canvas } = this;
        const grip = document.createElement("div");
        grip.className = "display-grip";
        frame.appendChild(grip);
        grip.addEventListener("pointerdown", (e) => {
            e.stopPropagation();
            e.preventDefault();
            grip.setPointerCapture(e.pointerId);
            // the stage is zoomed: screen pixels per CSS pixel
            const scale = frame.getBoundingClientRect().width / Math.max(1, frame.offsetWidth);
            const start = { x: e.clientX, y: e.clientY, width: canvas.offsetWidth, height: canvas.offsetHeight };
            this.fResizing = true;
            const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
            const move = (m: PointerEvent) => {
                canvas.style.width = clamp(start.width + (m.clientX - start.x) / scale, SCREEN_SIZE.minWidth, SCREEN_SIZE.maxWidth) + "px";
                canvas.style.height = clamp(start.height + (m.clientY - start.y) / scale, SCREEN_SIZE.minHeight, SCREEN_SIZE.maxHeight) + "px";
            };
            const end = () => {
                grip.removeEventListener("pointermove", move);
                grip.removeEventListener("pointerup", end);
                grip.removeEventListener("pointercancel", end);
                this.fResizing = false;
                resized(canvas.offsetWidth, canvas.offsetHeight);
            };
            grip.addEventListener("pointermove", move);
            grip.addEventListener("pointerup", end);
            grip.addEventListener("pointercancel", end);
        });
    }
}
