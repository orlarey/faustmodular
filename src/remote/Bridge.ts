/*				BRIDGE.TS
    The connection of the page to the bridge (mcp/: faustmodular-mcp), by which an assistant calls the commands (Commands.ts).

    - The page connects when the user asks for it, never by itself, never by a link (Documentation/REMOTE-SPEC.md, S1). The choice is
      that of the tab: it holds when the page is loaded again, until Disconnect.
    - Only to this machine: ws://127.0.0.1, at the port of the bridge.
    - The bridge may be started after the page, or leave: the page tries again until it is there.
    - One page at a time: the last one connected has the seat, the other one is told (4001) and does not try again.
*/

import { APP_NAME } from "../Version";
import type { Commands } from "./Commands";
import { readContract } from "./Contract";
import { RemoteError } from "./RemoteError";

export const DEFAULT_PORT = 7778;
const SUPERSEDED = 4001, REFUSED = 4002;                // the close codes of the bridge (mcp/link.go)
const DELAYS = [500, 1000, 2000, 4000];                 // ms before each new try; then every four seconds
const ON = "faustmodular:assistant", PORT = "faustmodular:assistant-port";

// off: not asked for; waiting: no bridge yet; connected; superseded: another tab has the seat; refused: another version of the
// bridge; unsupported: the browser does not let the page connect
export type BridgeState = "off" | "waiting" | "connected" | "superseded" | "refused" | "unsupported";

// Safari, and every browser of an iPhone, takes ws://127.0.0.1 for an insecure content of a page in https, and blocks it (seen in
// WebKit 26.4); Chrome, Edge and Firefox do not. The page in http, in development, is not concerned.
export function blocksLocal(protocol: string, userAgent: string): boolean {
    return protocol == "https:" && /AppleWebKit/.test(userAgent) && !/Chrome|Chromium/.test(userAgent);
}

const read = (storage: () => Storage, key: string): string | null => { try { return storage().getItem(key); } catch { return null; } };
const write = (storage: () => Storage, key: string, value: string | null): void => {
    try { if (value === null) storage().removeItem(key); else storage().setItem(key, value); } catch { /* not kept */ }
};
const tab = () => sessionStorage, browser = () => localStorage;

export class Bridge {
    private fState: BridgeState = "off";
    private fReason = "";
    private fSocket: WebSocket | null = null;
    private fTimer = 0;
    private fTries = 0;
    private readonly fListeners = new Set<() => void>();

    constructor(private readonly commands: Commands, private readonly version: string) { }

    // The tab was connected before it was loaded again.
    resume(): void {
        if (read(tab, ON) == "1") this.connect();
    }

    get state(): BridgeState { return this.fState; }
    get reason(): string { return this.fReason; }

    get port(): number {
        const port = Number(read(browser, PORT));
        return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT;
    }

    set port(port: number) {
        if (!Number.isInteger(port) || port < 1 || port > 65535 || port == this.port) return;
        write(browser, PORT, port == DEFAULT_PORT ? null : String(port));
        if (this.fState != "off") this.connect();
        this.emit();
    }

    onChange(listener: () => void): () => void {
        this.fListeners.add(listener);
        return () => { this.fListeners.delete(listener); };
    }

    private emit(): void { this.fListeners.forEach((l) => l()); }

    private setState(state: BridgeState, reason = ""): void {
        this.fState = state;
        this.fReason = reason;
        this.emit();
    }

    connect(): void {
        if (blocksLocal(location.protocol, navigator.userAgent)) {
            this.stop("unsupported");
            return;
        }
        this.leave();
        write(tab, ON, "1");
        this.fTries = 0;
        this.setState("waiting");
        void this.dial();
    }

    disconnect(): void {
        this.stop("off");
    }

    private stop(state: BridgeState, reason = ""): void {
        write(tab, ON, null);
        this.leave();
        this.setState(state, reason);
    }

    private leave(): void {
        window.clearTimeout(this.fTimer);
        const socket = this.fSocket;
        this.fSocket = null;            // what it says no longer counts
        socket?.close();
    }

    private async dial(): Promise<void> {
        let contract: string;
        try {
            contract = (await readContract()).contractVersion;
        } catch (e) {
            if (this.fState == "waiting") this.again();
            return;
        }
        if (this.fState != "waiting" || this.fSocket) return;
        const socket = this.fSocket = new WebSocket(`ws://127.0.0.1:${this.port}/page`);
        const send = (message: object) => { if (socket.readyState == WebSocket.OPEN) socket.send(JSON.stringify(message)); };
        socket.onmessage = async (e) => {
            if (socket !== this.fSocket) return;
            let m: any;
            try { m = JSON.parse(e.data); } catch { return; }
            if (m.kind == "hello") {
                send({ kind: "ready", application: APP_NAME, version: this.version, contractVersion: contract });
                this.fTries = 0;
                this.setState("connected");
            } else if (m.kind == "ping") {
                send({ kind: "pong" });
            } else if (m.kind == "req") {
                try {
                    send({ kind: "resp", id: m.id, result: await this.commands.run(m.command, m.arguments ?? {}) });
                } catch (error) {
                    send({ kind: "resp", id: m.id, error: describeError(error) });
                }
            }
        };
        socket.onclose = (e) => {
            if (socket !== this.fSocket) return;
            this.fSocket = null;
            if (e.code == SUPERSEDED) this.stop("superseded");
            else if (e.code == REFUSED) this.stop("refused", e.reason);
            else { this.setState("waiting"); this.again(); }
        };
    }

    private again(): void {
        window.clearTimeout(this.fTimer);
        this.fTimer = window.setTimeout(() => { void this.dial(); }, DELAYS[Math.min(this.fTries++, DELAYS.length - 1)]);
    }
}

export function describeError(error: unknown): Record<string, unknown> {
    return error instanceof RemoteError ? { code: error.code, message: error.message, ...error.details } : { code: "failed", message: String((error as Error)?.message ?? error) };
}
