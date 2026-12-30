/*				MEASURE.TS
    The measure of signals for the assistant (Documentation/REMOTE-SPEC.md, measure): the peak, the mean level, the bounds and the
    rising edges of up to eight outputs, during a time.

    Computed in the audio thread, sample by sample, by a processor connected to the outputs: exact in a hidden tab too, where the
    timers of the page are slowed down. Its output, silent, goes to the speakers, so that Web Audio computes what it listens to,
    even a module that leads nowhere.

    A rising edge is the first sample above 0.6 of a signal that was below 0.4 (public/faust-modules/modular: gate). A signal that
    is high from the start has not risen. The instants are in samples from the beginning of the measure, the same for all the
    outputs: two edges at the same instant are simultaneous.

    Now and then, the processor is called once before its connections take effect: the measure begins with the first block where
    all its inputs are there. An output that is not computed (a module stopped) has no input: it is waited for a short time only,
    and measured as zeros.
*/

export const MAX_OUTPUTS = 8;
export const MAX_RISES = 256;               // told for each output; all are counted

const MAX_WAIT = 16;                        // blocks waited for the inputs (about 45 ms)

const PROCESSOR = "faustmodular-measure";
const WORKLET = `
registerProcessor("${PROCESSOR}", class extends AudioWorkletProcessor {
    constructor(options) {
        super();
        const { outputs, frames } = options.processorOptions;
        this.frames = frames;
        this.time = 0;
        this.wait = ${MAX_WAIT};
        this.results = Array.from({ length: outputs }, () => ({ min: Infinity, max: -Infinity, sum: 0, squares: 0, invalid: 0, rises: [], count: 0, high: null }));
    }
    process(inputs) {
        if (this.time == 0 && this.wait > 0 && inputs.some((x) => x.length == 0)) { this.wait--; return true; }
        const length = Math.min(128, this.frames - this.time);
        for (let k = 0; k < this.results.length; k++) {
            const r = this.results[k], x = inputs[k][0];
            for (let i = 0; i < length; i++) {
                const v = x ? x[i] : 0;
                if (!Number.isFinite(v)) { r.invalid++; continue; }
                if (v < r.min) r.min = v;
                if (v > r.max) r.max = v;
                r.sum += v;
                r.squares += v * v;
                if (r.high === null) r.high = v > 0.6;
                else if (r.high) { if (v < 0.4) r.high = false; }
                else if (v > 0.6) { r.high = true; if (r.count++ < ${MAX_RISES}) r.rises.push(this.time + i); }
            }
        }
        this.time += length;
        if (this.time < this.frames) return true;
        this.port.postMessage(this.results);
        return false;
    }
});
`;

interface Raw { min: number; max: number; sum: number; squares: number; invalid: number; rises: number[]; count: number }

export interface Measured {
    peak: number;
    rms: number;
    min: number;
    max: number;
    mean: number;
    rises: { count: number; samples: number[] };
    invalid?: number;                       // samples that are not numbers (NaN, infinite)
}

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

function load(context: BaseAudioContext): Promise<void> {
    let task = loaded.get(context);
    if (!task) {
        const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
        task = context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
        loaded.set(context, task);
    }
    return task;
}

const round = (x: number) => Number(x.toPrecision(7));

// `taps`: connect each output to an input of a node, and return what disconnects it (AudioGraph.tap).
export async function measure(context: BaseAudioContext, taps: Array<(target: AudioNode, input: number) => (() => void) | null>, seconds: number): Promise<{ sampleRate: number; frames: number; outputs: Measured[] }> {
    await load(context);
    const frames = Math.max(1, Math.round(seconds * context.sampleRate));
    const node = new AudioWorkletNode(context, PROCESSOR, {
        numberOfInputs: taps.length, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: "explicit", processorOptions: { outputs: taps.length, frames },
    });
    const done = new Promise<Raw[]>((resolve, reject) => {
        node.port.onmessage = (e) => resolve(e.data);
        node.onprocessorerror = () => reject(new Error("the measure failed in the audio thread"));
        // the audio stopped meanwhile (a page put to sleep)
        setTimeout(() => reject(new Error("the audio does not run")), seconds * 1000 + 5000);
    });
    const undo: Array<() => void> = [];
    try {
        // all the outputs first, then the speakers: the measure starts with all of them
        taps.forEach((tap, k) => { const off = tap(node, k); if (off) undo.push(off); });
        node.connect(context.destination);
        const raw = await done;
        return {
            sampleRate: context.sampleRate, frames,
            outputs: raw.map((r) => {
                const n = frames - r.invalid, none = n == 0;
                return {
                    peak: none ? 0 : round(Math.max(Math.abs(r.min), Math.abs(r.max))), rms: none ? 0 : round(Math.sqrt(r.squares / n)),
                    min: none ? 0 : round(r.min), max: none ? 0 : round(r.max), mean: none ? 0 : round(r.sum / n),
                    rises: { count: r.count, samples: r.rises }, ...(r.invalid > 0 ? { invalid: r.invalid } : {}),
                };
            }),
        };
    } finally {
        undo.forEach((off) => off());
        node.disconnect();
        node.port.onmessage = null;
    }
}
