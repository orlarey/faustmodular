/*				CONTRACT.TS
    The description of the commands (public/mcp/tools.json), published with the application: read by the bridge (mcp/), by the page
    for WebMCP (WebMcp.ts), and for the version the page tells the bridge.
*/

export interface Tool {
    name: string;
    description: string;
    inputSchema: object;
    outputSchema?: object;
    annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; untrustedContentHint?: boolean };
}

export interface Contract {
    application: string;
    contractVersion: string;
    instructions: string;
    tools: Tool[];
}

let contract: Promise<Contract> | null = null;

export function readContract(): Promise<Contract> {
    contract ??= fetch("mcp/tools.json").then((answer) => {
        if (!answer.ok) throw new Error(`mcp/tools.json: ${answer.status}`);
        return answer.json();
    }).catch((e) => { contract = null; throw e; });
    return contract;
}
