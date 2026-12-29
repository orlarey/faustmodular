/*				REMOTEERROR.TS
    What a command of the assistant (Documentation/REMOTE-SPEC.md) answers when it cannot be done: a code, a sentence, and what
    is needed to correct the call (the ports of the module, the bounds of the setting…).
*/

export type ErrorCode = "invalid" | "unknown_module" | "unknown_rack" | "unknown_port" | "unknown_control" | "ambiguous_control" | "not_connected"
    | "out_of_range" | "compile_error" | "not_found" | "limit" | "failed";

export class RemoteError extends Error {
    constructor(readonly code: ErrorCode, message: string, readonly details: Record<string, unknown> = {}) {
        super(message);
    }
}
