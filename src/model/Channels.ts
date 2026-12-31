/*				CHANNELS.TS
    The channels of a module (Documentation/CHANNELS-SPEC.md): a module whose program has one input and one output may be
    given n of them. Its code stays that of one channel; what is compiled is par(i, n, code), where Faust merges the
    settings of the copies, so that their addresses, values and modulations are those of the module of one channel.

    In the patch, the audio ports of the module are all its channels: numInputs = numOutputs = n.
*/

import { microphoneInputs, reservedInputs, speakerOutputs } from "./AudioModules";
import { ExportedModulation, modulatedCode } from "./Modulation";
import { syncInputs } from "../sync/SyncInputs";

export const MAX_MODULE_CHANNELS = 8;

const DISPLAY = /(?:^|[{;])[ \t]*declare\s+display\s/m;

// two graphs of the same name cannot be in a program, and which channel to look at is not decided
const GRAPH = /\bgraph\s*\(/;
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");

// Whether a program of this code, with these audio ports for one channel, may have several.
export function canHaveChannels(code: string, inputs: number, outputs: number): boolean {
    return inputs == 1 && outputs == 1 && syncInputs(code).length == 0 && microphoneInputs(code) == 0 && speakerOutputs(code) == 0 && !DISPLAY.test(code) && !GRAPH.test(withoutComments(code));
}

// The same of a module of a patch, whatever its channels.
export function mayHaveChannels(module: { code: string; numInputs: number; numOutputs: number; channels: number }): boolean {
    return canHaveChannels(module.code, module.numInputs / module.channels, module.numOutputs / module.channels);
}

// The program of n channels (the code itself for one).
export function channelCode(code: string, channels: number): string {
    return channels > 1 ? `process = par(c, ${channels}, environment{\n${code}\n}.process);\n` : code;
}

// What is compiled for a module: its code, its channels, then its modulations, that act on all of them.
// `numInputs`: the audio inputs of all the channels.
export function effectiveCode(code: string, channels: number, numInputs: number, modulations: ExportedModulation[]): string {
    return modulatedCode(channelCode(code, channels), numInputs, modulations, reservedInputs(code));
}

// The name of a port, from those the code declares for one channel: followed by the number of the channel if there are
// several ("audio 2"). None if the code gives none.
export function channelName(names: string[], channels: number, port: number): string | undefined {
    if (channels == 1) return names[port];
    return names[0] ? `${names[0]} ${port + 1}` : undefined;
}

// The names of the ports of a module, "" for those without one, when it has several channels.
export function channelNames(names: string[], channels: number): string[] {
    return channels == 1 ? names : Array.from({ length: channels }, (_, port) => channelName(names, channels, port) ?? "");
}

// Why a number of channels read from a file is not one, null if it is right.
export function channelsError(channels: unknown, inputs: unknown, outputs: unknown): string | null {
    if (!Number.isInteger(channels) || (channels as number) < 1 || (channels as number) > MAX_MODULE_CHANNELS) return `an integer between 1 and ${MAX_MODULE_CHANNELS} expected`;
    if ((channels as number) > 1 && (inputs != channels || outputs != channels)) return "one input and one output per channel expected";
    return null;
}
