/*				SPECTRUMANALYSIS.TS
    The spectrum of a signal received in pieces, as the analyser of Web Audio defines it: the last SIZE values under a
    Blackman window, the magnitudes divided by SIZE, smoothed from an image to the next one, in dB.
*/

export class SpectrumAnalysis {
    private fRing: Float32Array;
    private fAt = 0;                    // where the next value goes, the oldest one
    private fCount = 0;
    private fWindow: Float64Array;
    private fSmoothed: Float64Array;
    private fRe: Float64Array;
    private fIm: Float64Array;
    private fCos: Float64Array;
    private fSin: Float64Array;
    private fReversed: Uint32Array;

    // size: a power of 2
    constructor(readonly size: number, private readonly fSmoothing: number = 0.5) {
        this.fRing = new Float32Array(size);
        this.fWindow = Float64Array.from({ length: size }, (_, i) => 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / size) + 0.08 * Math.cos((4 * Math.PI * i) / size));
        this.fSmoothed = new Float64Array(size / 2);
        this.fRe = new Float64Array(size);
        this.fIm = new Float64Array(size);
        this.fCos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
        this.fSin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / size));
        const bits = Math.log2(size);
        this.fReversed = Uint32Array.from({ length: size }, (_, i) => {
            let r = 0;
            for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
            return r;
        });
    }

    // The values that follow those already there.
    push(values: ArrayLike<number>): void {
        for (let i = 0; i < values.length; i++) {
            this.fRing[this.fAt] = values[i];
            this.fAt = (this.fAt + 1) % this.size;
        }
        this.fCount = Math.min(this.size, this.fCount + values.length);
    }

    // Values are missing after those already there: a window over the gap would show frequencies that are not there.
    cut(): void {
        this.fCount = 0;
    }

    // A whole window is there.
    get ready(): boolean {
        return this.fCount == this.size;
    }

    // The levels of the bins 0 to SIZE/2 - 1, in dB; to be called once per image (the smoothing).
    levels(): Float32Array {
        const { size, fRe: re, fIm: im, fReversed: reversed, fCos: cos, fSin: sin } = this;
        for (let i = 0; i < size; i++) {
            re[reversed[i]] = this.fRing[(this.fAt + i) % size] * this.fWindow[i];
            im[i] = 0;
        }
        for (let half = 1; half < size; half *= 2) {
            const step = size / (2 * half);
            for (let start = 0; start < size; start += 2 * half) {
                for (let k = 0; k < half; k++) {
                    const a = start + k, b = a + half, c = cos[k * step], s = sin[k * step];
                    const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
                    re[b] = re[a] - x; im[b] = im[a] - y;
                    re[a] += x; im[a] += y;
                }
            }
        }
        const out = new Float32Array(size / 2);
        for (let k = 0; k < size / 2; k++) {
            const magnitude = Math.hypot(re[k], im[k]) / size;
            const previous = this.fSmoothed[k];
            const v = this.fSmoothing * (Number.isFinite(previous) ? previous : 0) + (1 - this.fSmoothing) * magnitude;
            this.fSmoothed[k] = v;
            out[k] = 20 * Math.log10(v);
        }
        return out;
    }
}
