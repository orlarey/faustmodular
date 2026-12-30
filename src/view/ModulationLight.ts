/*				VIEW/MODULATIONLIGHT.TS
    The light of a modulated slider or knob, drawn in its slot or in a ring around it (model/ModulationLight.ts,
    css/Modular.css). Its hue is that of the cable: the attribute data-light of the widget, set by PatchView.

    A light is drawn when a value comes, if it is seen and if it has changed, all of them together and at most 30 times per
    second, for a scene may have many. The module sends its
    values only while it is computed: without any for STALE_MS, the audio or its rack is stopped, and the light is off.
*/

import { Light, ModulationExtent } from "../model/ModulationLight";
import type { SliderRange } from "../model/SliderScale";

const STALE_MS = 250, PERIOD_MS = 1000 / 30;
const NS = "http://www.w3.org/2000/svg";
// the knob: the course goes from −150° to 150°, in a ring around its body (css/modular/knob-lit.svg)
const RING = 24.3;

const waiting = new Set<ModulationLight>();
const lit = new Set<ModulationLight>();
let drawing = false, drawnAt = 0, timer = 0;

function requestDraw(light: ModulationLight): void {
    waiting.add(light);
    if (drawing) return;
    drawing = true;
    const draw = () => requestAnimationFrame((time) => {
        drawing = false;
        drawnAt = time;
        const lights = [...waiting];
        waiting.clear();
        lights.forEach((l) => l.draw());
    });
    // half an image less, for the one that falls on its time
    const wait = drawnAt + PERIOD_MS - 8 - performance.now();
    if (wait > 0) setTimeout(draw, wait); else draw();
}

function watch(light: ModulationLight): void {
    lit.add(light);
    if (!timer) timer = window.setTimeout(expire, STALE_MS);
}

function expire(): void {
    timer = 0;
    const now = performance.now();
    lit.forEach((light) => { if (now - light.last > STALE_MS) { lit.delete(light); light.off(); } });
    if (lit.size > 0) timer = window.setTimeout(expire, STALE_MS);
}

const lightOfElement = new WeakMap<Element, ModulationLight>();
const seen = typeof IntersectionObserver == "undefined" ? null : new IntersectionObserver((entries) =>
    entries.forEach((e) => { const light = lightOfElement.get(e.target); if (light) light.visible = e.isIntersecting; }));

export class ModulationLight {
    last = -Infinity;                       // time of the last reading
    private fExtent: ModulationExtent;
    private fPlace = NaN;                   // the setting, and the sources of the signal, when the extent was started
    private fSources: string | null = null;
    private fReach: { from: number; to: number } | null = null;
    private fVisible = true;
    private fDrawn = "";
    private fRing: SVGElement[] | null = null;      // reach, band, point
    // the parts of the light of a slider, that alone have the places: its marks are not styled again at each image
    private fPlaces: HTMLElement[] = [];
    private fWritten = new Map<string, string>();

    // `fSurface`: the drawing of the slider (.fader), or the svg of the knob; `fSet`: the place of the setting
    constructor(private fGroup: HTMLElement, private fSurface: Element, private fRange: SliderRange, private fSet: () => number) {
        fGroup.classList.add("has-light");
        this.fExtent = new ModulationExtent(fRange);
        if (fSurface instanceof SVGElement) {
            const a = 150 * Math.PI / 180, x = RING * Math.sin(a), y = -RING * Math.cos(a);
            const course = `M${30 - x} ${30 + y}A${RING} ${RING} 0 1 1 ${30 + x} ${30 + y}`;
            this.fRing = ["light-reach", "light-band", "light-point"].map((name) => {
                const path = document.createElementNS(NS, "path");
                path.setAttribute("class", name);
                path.setAttribute("d", course);
                path.setAttribute("pathLength", "1");
                return path;
            });
            fSurface.prepend(...this.fRing);
        } else {
            fSurface.querySelector(".fader-cap")!.insertAdjacentHTML("beforebegin",
                '<i class="light-slot"></i><i class="light-places"><b class="light-reach"></b><b class="light-band"></b><b class="light-point"></b></i>');
            fSurface.insertAdjacentHTML("beforeend", '<i class="light-cap"><b class="at"></b><b class="end low"></b><b class="end high"></b></i>');
        }
        this.fPlaces = [...fSurface.querySelectorAll<HTMLElement>(".light-places, .light-cap")];
        lightOfElement.set(fGroup, this);
        seen?.observe(fGroup);
    }

    set visible(visible: boolean) {
        this.fVisible = visible;
        if (visible) requestDraw(this);
    }

    // A value of the circuit, and the smallest and the largest since the last one.
    report(value: number, span?: { min: number; max: number }): void {
        this.last = performance.now();
        this.fExtent.report(value, span, this.last);
        watch(this);
        requestDraw(this);
    }

    // The depth has been set.
    touch(): void {
        this.fExtent.touch(performance.now());
    }

    // The cables of the modulation, as a text: another one when a cable is added or removed.
    sources(cables: string): void {
        if (this.fSources !== null && cables != this.fSources) this.touch();
        this.fSources = cables;
    }

    // The range the signal can reach, while the depth is set.
    reach(range: { from: number; to: number } | null): void {
        this.fReach = range;
        requestDraw(this);
    }

    // The setting is shown again, moved or not.
    refresh(): void {
        const place = this.fSet();
        if (place != this.fPlace) this.touch();
        this.fPlace = place;
        requestDraw(this);
    }

    off(): void {
        this.fExtent.clear();
        requestDraw(this);
    }

    draw(): void {
        if (!this.fVisible) return;
        const light = this.fExtent.light(this.fSet()), reach = this.fReach;
        // a thousandth of the course: less than a pixel
        const p = (x: number) => x.toFixed(3);
        const drawn = (light ? [light.from, light.to, light.low, light.high, light.at, light.point].map(p).join(" ") : "") + "/" + (reach ? p(reach.from) + " " + p(reach.to) : "");
        if (drawn == this.fDrawn) return;
        this.fDrawn = drawn;
        this.fGroup.classList.toggle("lighting", light !== null);
        this.fGroup.classList.toggle("reaching", reach !== null);
        if (this.fRing) this.drawRing(this.fRing, light, reach);
        else this.drawSlot(light, reach);
    }

    private drawSlot(light: Light | null, reach: { from: number; to: number } | null): void {
        const write = (name: string, text: string) => {
            if (this.fWritten.get(name) == text) return;
            this.fWritten.set(name, text);
            this.fPlaces.forEach((element) => element.style.setProperty(name, text));
        };
        if (light) {
            write("--from", light.from.toFixed(3));
            write("--to", light.to.toFixed(3));
            write("--low", light.low.toFixed(3));
            write("--high", light.high.toFixed(3));
            write("--now", light.at.toFixed(3));
            write("--point", light.point.toFixed(2));
        }
        if (reach) {
            write("--reach-from", reach.from.toFixed(3));
            write("--reach-to", reach.to.toFixed(3));
        }
    }

    private drawRing([reachPath, band, point]: SVGElement[], light: Light | null, reach: { from: number; to: number } | null): void {
        // a dash from a to b, the next one beyond the end
        const dash = (path: SVGElement, a: number, b: number) => {
            path.setAttribute("stroke-dasharray", `${(b - a).toFixed(4)} 9`);
            path.setAttribute("stroke-dashoffset", (-a).toFixed(4));
        };
        if (light) {
            dash(band, light.from, light.to);
            dash(point, light.at, light.at);
            point.style.opacity = light.point.toFixed(2);
        }
        if (reach) dash(reachPath, reach.from, reach.to);
    }

    dispose(): void {
        seen?.unobserve(this.fGroup);
        waiting.delete(this);
        lit.delete(this);
    }
}
