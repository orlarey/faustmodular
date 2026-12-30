/*				OBSERVEDSETTINGS.TS
    Faust removes from the interface a setting that acts neither on an output nor on a bargraph. Some modules have settings
    that the application reads itself (the display of the Scope, the notes of MIDI to CV): a hidden bargraph observes them.

    A document keeps the version of its modules, and the versions of these two up to 3.79.1 attach their settings without a
    bargraph. Their code stays as it is in the document; the line is completed when the code is compiled. No line is
    added: the errors keep their positions.
*/

const COMPLETED: Array<[string, string]> = [
    // Scope, 3.17.0 to 3.79.1
    ["attach(_, view + time + trigger + slope + threshold + scale + width + height);",
        'attach(_, view + time + trigger + slope + threshold + scale + width + height : hbargraph("[8]Settings[hidden:1]", 0, 10000));'],
    // Scope, 3.5.0
    ['attach(_, hslider("Time[unit:ms][scale:log]", 20, 1, 5000, 1));',
        'attach(_, hslider("Time[unit:ms][scale:log]", 20, 1, 5000, 1) : hbargraph("[8]Settings[hidden:1]", 0, 10000));'],
    // MIDI to CV
    ['vgroup("MidiCV", attach(pitch, settings), ',
        'vgroup("MidiCV", attach(pitch, settings : hbargraph("[5]Settings[hidden:1]", 0, 19)), '],
];

export function withObservedSettings(code: string): string {
    return COMPLETED.reduce((c, [line, completed]) => c.split(line).join(completed), code);
}
