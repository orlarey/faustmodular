/*				WEBMCP.TS
    The commands given to the agent of the browser (WebMCP: document.modelContext, an origin trial of Chrome and Edge in December
    2026), without any bridge. In the other browsers, nothing happens.

    The same contract, the same commands, the same answers as through the bridge. The browser asks the user before its agent acts.
*/

import { describeError } from "./Bridge";
import type { Commands } from "./Commands";
import { readContract } from "./Contract";

interface ModelContext {
    registerTool(tool: object, options?: { signal?: AbortSignal }): Promise<void> | void;
    waitForToolsUntil?(ready: Promise<unknown>): void;
}

// The number of commands registered.
export async function registerWebMcp(commands: Commands): Promise<number> {
    const context = (document as { modelContext?: ModelContext }).modelContext;
    if (!context?.registerTool) return 0;
    const registered = readContract().then(async ({ tools }) => {
        const done = await Promise.allSettled(tools.map(async (tool) => context.registerTool({
            name: tool.name, description: tool.description, inputSchema: tool.inputSchema,
            annotations: { readOnlyHint: !!tool.annotations?.readOnlyHint, untrustedContentHint: !!tool.annotations?.untrustedContentHint },
            execute: async (args: unknown) => {
                try {
                    return await commands.run(tool.name, args ?? {});
                } catch (e) {
                    // an answer: of an error thrown, the agent only learns that the tool failed (Chrome 159)
                    return { error: describeError(e) };
                }
            },
        })));
        done.forEach((d, i) => { if (d.status == "rejected") console.warn(`WebMCP: ${tools[i].name} not registered:`, d.reason); });
        return done.filter((d) => d.status == "fulfilled").length;
    });
    context.waitForToolsUntil?.(registered);
    return registered;
}
