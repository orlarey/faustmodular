// The browsers in which the page cannot reach the bridge (src/remote/Bridge.ts).
import { describe, expect, it } from "vitest";
import { blocksLocal } from "../../src/remote/Bridge";

describe("the browsers", () => {
    it("tells Safari apart, in https only", () => {
        const safari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Safari/605.1.15";
        const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0 Mobile/15E148 Safari/604.1";
        const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
        const firefox = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0";
        expect([safari, iphone, chrome, chrome + " Edg/159.0.0.0", firefox].map((ua) => blocksLocal("https:", ua))).toEqual([true, true, false, false, false]);
        expect(blocksLocal("http:", safari)).toBe(false);
    });
});
