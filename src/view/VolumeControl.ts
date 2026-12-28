/*				VOLUMECONTROL.TS
    The volume of the scene (audio/MasterVolume.ts) in the toolbar: a speaker and a slider.

    - the slider goes from 0 to 100 % (1 % per step of the wheel or of the arrows, 0.1 % with Shift);
    - a click on the speaker mutes the scene, or gives its sound back; muted, or at 0 %, the speaker is crossed;
    - the speaker glows while the safety limiter acts.
*/

import type { MasterVolume } from "../audio/MasterVolume";

export interface VolumeTexts {
    volume: string;
    volumeMuted: string;
    volumeHint: string;
}

const FINE = 0.1;
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="waves" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/><path class="cross" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>';

export class VolumeControl {
    readonly element = document.createElement("div");
    private readonly fSpeaker = document.createElement("button");
    private readonly fSlider = document.createElement("input");
    private readonly fValue = document.createElement("span");
    private fVolume: MasterVolume | null = null;

    constructor(private fTexts: () => VolumeTexts) {
        this.element.id = "volume";
        this.fSpeaker.type = "button";
        this.fSpeaker.className = "volume-speaker";
        this.fSpeaker.innerHTML = SPEAKER;
        this.fSlider.type = "range";
        this.fSlider.min = "0";
        this.fSlider.max = "100";
        this.fSlider.step = String(FINE);
        this.fSlider.className = "volume-slider";
        this.fValue.className = "volume-value";
        this.element.append(this.fSpeaker, this.fSlider, this.fValue);
        this.fSpeaker.addEventListener("click", () => {
            this.fVolume?.setMuted(!this.fVolume.muted);
            this.fSpeaker.blur();           // the keyboard shortcuts of the scene
        });
        this.fSlider.addEventListener("input", () => this.fVolume?.setVolume(Math.round(this.fSlider.valueAsNumber)));
        this.fSlider.addEventListener("pointerup", () => this.fSlider.blur());
        const step = (up: boolean, fine: boolean) => this.fVolume?.setVolume(this.fVolume.volume + (up ? 1 : -1) * (fine ? FINE : 1));
        this.fSlider.addEventListener("keydown", (e) => {
            const up = e.key == "ArrowUp" || e.key == "ArrowRight";
            if (!up && e.key != "ArrowDown" && e.key != "ArrowLeft") return;
            e.preventDefault();
            e.stopPropagation();            // not the scroll of the stage
            step(up, e.shiftKey);
        });
        this.element.addEventListener("wheel", (e) => {
            e.preventDefault();
            e.stopPropagation();
            // Shift turns the wheel sideways in some browsers
            const turn = e.deltaY || e.deltaX;
            if (turn) step(turn < 0, e.shiftKey);
        }, { passive: false });
    }

    attach(volume: MasterVolume): void {
        this.fVolume = volume;
        volume.onChange(() => this.show());
        let timer = 0;
        volume.onLimit(() => {
            this.fSpeaker.classList.add("limiting");
            window.clearTimeout(timer);
            timer = window.setTimeout(() => this.fSpeaker.classList.remove("limiting"), 300);
        });
        this.show();
    }

    private show(): void {
        const { volume, muted } = this.fVolume!, t = this.fTexts();
        const text = (Number.isInteger(volume) ? String(volume) : volume.toFixed(1)) + " %";
        this.element.classList.toggle("muted", muted || volume == 0);
        this.fSpeaker.setAttribute("aria-pressed", String(muted));
        this.fSlider.value = String(volume);
        this.fSlider.style.setProperty("--volume", volume + "%");
        this.fValue.textContent = text;
        this.element.title = `${t.volume} ${text}${muted ? ` (${t.volumeMuted})` : ""}\n${t.volumeHint}`;
    }
}
