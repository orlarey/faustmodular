// The value reported by the modulations of the library (tests/helpers/feedback.ts), part 4 of 4.
import { expect, it } from "vitest";
import { checkFeedback } from "../helpers/feedback";

it("the settings modulated report their value, the sound the same", async () => {
    const count = await checkFeedback(3, 4);
    console.log("feedback, part 4:", JSON.stringify(count));
    expect(count.settings).toBeGreaterThan(100);
    expect(count.rounded).toBeLessThanOrEqual(3);
}, 300_000);
