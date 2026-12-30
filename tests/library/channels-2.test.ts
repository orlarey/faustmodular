// A quarter of the library (tests/helpers/channels.ts), run beside the three others.
import { expect, it } from "vitest";
import { checkChannels } from "../helpers/channels";

it("the channels of a module are that module, each with its sound", async () => {
    const count = await checkChannels(1, 4);
    console.log("channels, part 2:", JSON.stringify(count));
    expect(count.modules).toBeGreaterThan(10);
    expect(count.modulated).toBeGreaterThan(5);
}, 300_000);
