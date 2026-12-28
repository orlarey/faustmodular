/*				SOUNDCARD.TS
    What the reserved inputs and outputs of the modules are connected to (model/AudioModules.ts):

    - speakers: a node with one input per channel, where all the modules that declare speakers add up; then the volume of the
      scene and its limiter (MasterVolume.ts), then the device;
    - microphone: a node with one output per channel, silent while the microphone is closed. It stays in place when the
      microphone opens or closes: the modules are not rewired. A microphone of one channel is on both 1 and 2.

    The microphone is asked for on demand, not at load: want(true) opens it, want(false) closes it after a moment (a cable
    drawn again, an undo): an open microphone may change the output of the browser, its latency, its quality. Refused, it is
    asked for again when it is wanted anew, or by retry().
*/

import { MAX_CHANNELS } from "../model/Patch";
import { MasterVolume } from "./MasterVolume";

export type MicrophoneState = "idle" | "pending" | "on" | "refused";

const CLOSE_DELAY = 1000;       // ms

export class SoundCard {
    readonly outputs: number;                           // the channels of the device
    readonly volume: MasterVolume;
    readonly speakers: ChannelMergerNode;
    readonly microphone: ChannelSplitterNode;
    readonly silence: AudioNode;                        // for a reserved input whose source is not there yet
    state: MicrophoneState = "idle";
    inputs: number | null = null;                       // the channels of the microphone, while it is open
    private fBus: ChannelMergerNode;
    private fStream: { stream: MediaStream; nodes: AudioNode[] } | null = null;
    private fWanted = false;
    private fTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(private fContext: AudioContext, private fChanged: (state: MicrophoneState) => void) {
        this.outputs = Math.min(Math.max(fContext.destination.maxChannelCount || 2, 1), MAX_CHANNELS);
        this.volume = new MasterVolume(fContext, this.outputs);
        this.speakers = fContext.createChannelMerger(MAX_CHANNELS);
        this.speakers.connect(this.volume.node);
        this.fBus = fContext.createChannelMerger(MAX_CHANNELS);
        this.microphone = fContext.createChannelSplitter(MAX_CHANNELS);
        this.fBus.connect(this.microphone);
        this.silence = fContext.createGain();
    }

    want(wanted: boolean): void {
        this.fWanted = wanted;
        if (this.fTimer !== null) clearTimeout(this.fTimer);
        this.fTimer = null;
        if (wanted) {
            if (this.state == "idle") void this.open();
        } else if (this.state == "refused") {
            this.set("idle");
        } else if (this.state == "on") {
            this.fTimer = setTimeout(() => { if (!this.fWanted) this.close(); }, CLOSE_DELAY);
        }
    }

    retry(): void {
        if (this.state == "refused") void this.open();
    }

    private set(state: MicrophoneState): void {
        this.state = state;
        this.fChanged(state);
    }

    private async open(): Promise<void> {
        this.set("pending");
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false } });
            const track = stream.getAudioTracks()[0];
            const channels = Math.min(Math.max(track?.getSettings()?.channelCount || 2, 1), MAX_CHANNELS);
            const source = this.fContext.createMediaStreamSource(stream);
            const nodes: AudioNode[] = [source];
            if (channels == 1) {
                source.connect(this.fBus, 0, 0);
                source.connect(this.fBus, 0, 1);
            } else {
                const splitter = this.fContext.createChannelSplitter(channels);
                source.connect(splitter);
                for (let i = 0; i < channels; i++) splitter.connect(this.fBus, i, i);
                nodes.push(splitter);
            }
            this.fStream = { stream, nodes };
            this.inputs = Math.max(2, channels);
            this.set("on");
            this.want(this.fWanted);            // no longer wanted meanwhile
        } catch (e) {
            console.warn("microphone:", e);
            this.set(this.fWanted ? "refused" : "idle");
        }
    }

    private close(): void {
        this.fStream?.stream.getTracks().forEach((t) => t.stop());
        this.fStream?.nodes.forEach((node) => node.disconnect());
        this.fStream = null;
        this.inputs = null;
        this.set("idle");
    }
}
