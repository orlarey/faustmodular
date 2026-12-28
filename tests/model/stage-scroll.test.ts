// What the scrollbars of the stage cover and show (src/view/StageScroll.ts).
import { describe, expect, it } from "vitest";
import { covered, thumb } from "../../src/view/StageScroll";

describe("the scrollbars of the stage", () => {
    it("cover the modules with half a window around them, and always the part shown", () => {
        expect(covered({ from: 100, to: 900 }, { from: 0, to: 1000 })).toEqual({ from: -400, to: 1400 });
        expect(covered({ from: 100, to: 900 }, { from: 5000, to: 6000 })).toEqual({ from: -400, to: 6000 });
        expect(covered(null, { from: 0, to: 1000 })).toEqual({ from: -500, to: 1500 });
    });
    it("have a thumb shorter than the bar, at its ends when the view is at those of the range", () => {
        const range = { from: -400, to: 1600 };
        expect(thumb(range, { from: -400, to: 600 }, 500)).toEqual({ at: 0, size: 250 });
        expect(thumb(range, { from: 600, to: 1600 }, 500)).toEqual({ at: 250, size: 250 });
        // never too small to be taken, and still at the end
        const far = thumb({ from: 0, to: 100000 }, { from: 99000, to: 100000 }, 500);
        expect(far.size).toBe(30);
        expect(far.at + far.size).toBeCloseTo(500);
    });
});
