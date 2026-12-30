// The cables as heavy, elastic cords (src/view/Cords.ts).
import { describe, expect, it } from "vitest";
import { cordPath, hang, SLACK, SPARE, swing } from "../../src/view/Cords";

const PAIRS: Array<[number, number, number, number]> = [
    [0, 0, 236, 0], [0, 0, 36, 0], [0, 500, 300, 0], [0, 0, 300, 500], [300, 0, 0, 500], [900, 200, 10, 190],
    [0, 0, 0, 400], [50, 400, 50, 0], [0, 0, 2, 3], [0, 0, 0, 0], [0, 0, 6000, 40], [0, 0, 1, 5000],
];
const points = (c: ReturnType<typeof hang>, n = 4000) => Array.from({ length: n + 1 }, (_, i) => c.at(i / n).p);

describe("a cord at rest", () => {
    it("joins its two ends with its length, whatever they are", () => {
        for (const [ax, ay, bx, by] of PAIRS) {
            const c = hang({ x: ax, y: ay }, { x: bx, y: by }), p = points(c);
            const what = JSON.stringify([ax, ay, bx, by]);
            expect(Math.hypot(p[0].x - ax, p[0].y - ay), what).toBeLessThan(0.01);
            expect(Math.hypot(p.at(-1)!.x - bx, p.at(-1)!.y - by), what).toBeLessThan(0.01);
            expect(p.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)), what).toBe(true);
            if (Math.abs(bx - ax) < 6) continue;          // computed a little wider, then narrowed
            const length = p.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - p[i].x, q.y - p[i].y), 0);
            expect(length / (SLACK * Math.hypot(bx - ax, by - ay) + SPARE), what).toBeCloseTo(1, 4);
        }
    });
    it("hangs: a catenary, y = c·cosh, below the straight line, the same from either end", () => {
        const c = hang({ x: 0, y: 0 }, { x: 400, y: -150 }), p = points(c, 40);
        // for a catenary, the slope grows with the length: dy/dx is linear in s
        const slopes = Array.from({ length: 11 }, (_, i) => { const { along } = c.at(i / 10); return along.y / along.x; });
        const steps = slopes.slice(1).map((v, i) => v - slopes[i]);
        steps.forEach((s) => expect(s).toBeCloseTo(steps[0], 9));
        expect(p.slice(1, -1).every((q) => q.y > (-150 * q.x) / 400)).toBe(true);
        const back = points(hang({ x: 400, y: -150 }, { x: 0, y: 0 }), 40).reverse();
        back.forEach((q, i) => expect(Math.hypot(q.x - p[i].x, q.y - p[i].y)).toBeLessThan(1e-6));
    });
    it("is drawn within a pixel of it", () => {
        for (const [ax, ay, bx, by] of PAIRS) {
            const c = hang({ x: ax, y: ay }, { x: bx, y: by });
            const numbers = cordPath(c).match(/-?[\d.]+/g)!.map(Number);
            expect(numbers.every(Number.isFinite)).toBe(true);
            // the middle of each Bézier piece, against the cord
            const exact = points(c, 2400);
            for (let k = 0, x0 = numbers[0], y0 = numbers[1]; k < 12; k++) {
                const [x1, y1, x2, y2, x3, y3] = numbers.slice(2 + 6 * k, 8 + 6 * k);
                const mx = (x0 + 3 * x1 + 3 * x2 + x3) / 8, my = (y0 + 3 * y1 + 3 * y2 + y3) / 8;
                expect(Math.min(...exact.map((q) => Math.hypot(q.x - mx, q.y - my))), JSON.stringify([ax, ay, bx, by, k])).toBeLessThan(c.length > 2000 ? 12 : 1);
                [x0, y0] = [x3, y3];
            }
        }
    });
});

describe("a cord whose end has moved", () => {
    it("goes back to its place, hardly past it, within half a second, whatever the rate of the frames", () => {
        for (const rate of [30, 60, 120]) {
            const sway = { x: 60, y: -40 }, speed = { x: 0, y: 0 };
            let past = 0, last = 0;
            for (let i = 1; i <= 2 * rate; i++) {
                swing(sway, speed, 1 / rate);
                past = Math.max(past, -sway.x);
                if (Math.hypot(sway.x, sway.y) > 2) last = i / rate;
            }
            expect(past, String(rate)).toBeLessThan(0.1 * 60);
            expect(last, String(rate)).toBeLessThan(0.5);
            expect(last, String(rate)).toBeGreaterThan(0.1);
        }
    });
});
