// The spectrum of a graph (src/model/SpectrumAnalysis.ts): the analyser of Web Audio, by its definition.
import { describe, expect, it } from "vitest";
import { SpectrumAnalysis } from "../../src/model/SpectrumAnalysis";
import { parseView } from "../../src/model/PatchFormat";

const N = 256;
const noise = Array.from({ length: 1000 }, (_, i) => Math.sin(i * i * 0.37) * 0.3);

// the definition: a window, a DFT, the magnitudes divided by N, a smoothing, dB
function direct(window: number[], previous: number[]): number[] {
    return Array.from({ length: N / 2 }, (_, k) => {
        let re = 0, im = 0;
        window.forEach((x, n) => {
            const w = x * (0.42 - 0.5 * Math.cos((2 * Math.PI * n) / N) + 0.08 * Math.cos((4 * Math.PI * n) / N));
            re += w * Math.cos((2 * Math.PI * k * n) / N);
            im -= w * Math.sin((2 * Math.PI * k * n) / N);
        });
        return 0.5 * previous[k] + 0.5 * Math.hypot(re, im) / N;
    });
}

describe("SpectrumAnalysis", () => {
    it("is the spectrum of the last values, whatever the pieces they came in", () => {
        const s = new SpectrumAnalysis(N);
        let at = 0;
        for (const piece of [100, 3, 200, 97]) { s.push(noise.slice(at, at + piece)); at += piece; }
        const first = direct(noise.slice(at - N, at), new Array(N / 2).fill(0));
        const got = s.levels();
        first.forEach((v, k) => expect(got[k]).toBeCloseTo(20 * Math.log10(v), 3));
        s.push(noise.slice(at, at + 300));
        const second = direct(noise.slice(at + 300 - N, at + 300), first), next = s.levels();
        second.forEach((v, k) => expect(next[k]).toBeCloseTo(20 * Math.log10(v), 3));
    });

    it("waits for a whole window after a cut", () => {
        const s = new SpectrumAnalysis(N);
        s.push(noise.slice(0, N - 1));
        expect(s.ready).toBe(false);
        s.push([0]);
        expect(s.ready).toBe(true);
        s.cut();
        expect(s.ready).toBe(false);
    });
});

describe("the view of a module in a document", () => {
    it("has the looks of its graphs and its tabs", () => {
        const view = { orbit: { width: 10, height: 20 }, graphs: { "/a": { width: 1, height: 2, scale: "linear" }, "/b": {} }, tabs: { "/View": 1 } };
        expect(parseView(view, "v")).toEqual(view);
        expect(parseView({}, "v")).toEqual({});
        expect(() => parseView({ graphs: { "/a": { width: "x" } } }, "v")).toThrow();
        expect(() => parseView({ tabs: { "/a": "x" } }, "v")).toThrow();
    });
});
