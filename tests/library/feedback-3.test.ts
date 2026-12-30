// The value reported by the modulations of the library (tests/helpers/feedback.ts), part 3 of 4.
import { expect, it } from "vitest";
import { checkFeedback } from "../helpers/feedback";

it("the settings modulated report their value, the sound the same", async () => {
    const count = await checkFeedback(2, 4);
    console.log("feedback, part 3:", JSON.stringify(count));
    expect(count.settings).toBeGreaterThan(100);
    expect(count.rounded).toBeLessThanOrEqual(3);
}, 300_000);
