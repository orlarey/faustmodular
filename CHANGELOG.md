# Changelog

## 3.81.2 (2027-01-02)

- faustwasm 0.25.1-exp.8 (compiler `fe21d8250`): three conditions that the compiler took for constant keep their two branches: a comparison
  with zero of a value that may be the negative zero (`0 - abs(x) >= 0` on a silent input), a comparison in a clock region with a signal
  from outside, and a comparison that becomes true after hours only.

## 3.81.1 (2027-01-01)

- faustwasm 0.25.1-exp.7 (compiler `87b9145cb`): the modules whose loops go through clock regions (`ondemand`, `upsampling`...) or tables
  are compiled, and have their exact values; a loop that an operation bounds (`%`, `&`, `min`, `max`) is no longer refused.

## 3.81.0 (2026-12-31)

- **The modules have colours**: `declare panel "blue";` for the panel, `declare knobs "red";` for the knobs and the caps of the sliders,
  `[color:green]` for those of a group or of one setting, in a palette of eight names. The user chooses the two colours of a module in its
  menu (*Colours*). A module without any looks as before. The exported program keeps the colours of the caps
  (`src/model/ModuleColors.ts`).
- **The tooltip of a port that has cables tells how to unplug them**: from an output, a drag adds a cable, and Cmd (Ctrl) and a drag
  unplugs the last one; from an input, the reverse.

## 3.80.1 (2026-12-31)

- **An exported program tells the nature of the signals of its modulations** (`[signal:control]`, beside `[driven:Cutoff]`): a Qt application
  made from it shows the light of its modulated settings with the hue of the cable.
- Tests: the past versions of Scope and of MIDI to CV are in `tests/fixtures/past`, no longer read in the git history, that the CI does
  not have.

## 3.80.0 (2026-12-31)

- **The light of a modulated setting stays in place** (`Documentation/MODULATION-FEEDBACK-SPEC.md`): it goes from the last trough of the
  value to its last peak, for a slow signal as for a fast one, so that the smallest and the largest value can be read. The point is at the
  current value. It starts again when the setting, the depth or a cable is changed, and closes after 12 s without a movement.
- **One hidden bargraph per modulation**, instead of three: the interface finds the extremes (`src/model/ModulationLight.ts`). What the light
  of 20 settings adds to the computation goes from 2.1 to 0.4 ms per second of sound.
- **Scope is made by its program**, with the new primitive `graph("label", N, min, max)`: a tab for the waveform, a tab for the spectrum,
  in place of the View menu. An image starts exactly on the crossing of the threshold; a long one shows the extent of the signal, and
  stands still. The interface draws any `graph` of a module (`src/Modules/GraphDisplay.ts`): `[style:wave]` or `[style:spectrum]`, with
  the settings named by `[span:…]` (a duration in ms) and `[level:…]`. The scenes made with the former Scope work as before.
- **The audio starts with the first click, touch or key in the page** (`src/audio/StartOnGesture.ts`): with a mouse, it stayed silent in a
  browser that did not know the site yet.
- The Faust circuits of the modulations are documented one by one, with their bargraphs.
- faustwasm 0.25.1-exp.6: `graph`; the bargraphs are computed once per block, and reported with the range of their values.
- **A setting that acts neither on an output nor on a bargraph disappears** from the interface of a module (new rule of the compiler). A
  hidden bargraph observes those that the application reads itself (Scope, MIDI to CV), and the buttons and checkboxes driven by a cable.
  The documents are not changed: the past versions of Scope and MIDI to CV that they keep are completed when they are compiled
  (`src/model/ObservedSettings.ts`).

## 3.79.1 (2026-12-30)

- **The cables are stiffer** (`src/view/Cords.ts`): when a module moves, its cables follow it at once, late by some pixels only, and no
  longer bounce.

## 3.79.0 (2026-12-30)

- **The sliders and the knobs show what a modulation does of them** (`Documentation/MODULATION-FEEDBACK-SPEC.md`): a light goes from the
  setting to the value the signal gives it, in the slot of the slider or in a ring around the knob. A clearer point follows a slow
  signal; a fast one shows all it covers. The setting, its text and its place do not change.
- **A modulation has the hue of its cable**: its light, and its depth on the port, sign included (the direction of the arc). Amber: cables
  of several kinds on the same port. While the depth is set, the range the signal can reach is shown on the setting.
- The circuits of the modulations report the value by hidden bargraphs, beside the signal: the sound is the same.
- Tests: `tests/model/modulation-light.test.ts`, `tests/faust/modulation-feedback.test.ts`, `tests/library/feedback-*.test.ts`,
  `tests/e2e/modulation-light.test.ts`.

## 3.78.0 (2026-12-30)

- **A module may have several channels** (`Documentation/CHANNELS-SPEC.md`): a small **+** between the ports of a module with one input and
  one output (an echo, a filter, a VCA...) gives it a second channel, with the same settings, then up to eight; **−** removes the last
  one. Also in the menu of the module, and for the assistant (`set_channels`). A file with such a module has the version 7, a document
  the version 8: the older applications refuse them. The others do not change.
- **`[format:compact]`**: the bargraphs that declare it are on a line each, name, bargraph and value, over one scale (side by side in an
  `hgroup` when they are vertical). The meters of the library declare it: Level, StereoLevel, Value, RMS Level, Spectral Centroid, Zero
  Crossings.
- **The codes the assistant writes stay in the scene**: they are no longer added to *My modules*, even when the scene is opened again. A
  module of the assistant edited in faustcode enters *My modules*, as any other.

## 3.77.3 (2026-12-30)

- **`measure` begins when its connections are there**: now and then, on a loaded machine, the first block of a measure (128 samples)
  was computed before them and counted as zeros, which changed the minimum and the mean.

## 3.77.2 (2026-12-30)

- **A meter for each channel**: several bargraphs of the same name in the same group, on different signals (`par(i, 2, meter)`), are in a
  group of that name, where they are `1`, `2`... in the order of the inputs. They had the same address before, and the module showed the
  value of the last one, or could not be shown. It is the work of the compiler, in all the applications of Faust.
- The experimental faustwasm (`@orlarey/faustwasm` 0.25.1-exp.4, compiler `c46fecf75`).
- Tests: `tests/e2e/bargraph-groups.test.ts`.

## 3.77.1 (2026-12-29)

- **A rack stopped and started again in the middle of its fade no longer clicks**: for an instant, now and then, the sound jumped to
  another level. Tests: `tests/e2e/rack-power.test.ts`.

## 3.77.0 (2026-12-29)

- **An assistant can work in the open scene** (`Documentation/REMOTE-SPEC.md`): Claude Code, or another MCP client, reads the scene and
  the library, adds modules, connects, modulates and sets them, writes Faust code, puts them in racks. A change is made whole or not at
  all, and is one step of the history. It can measure the outputs, down to the instants of the gates, to check what it did.
- **The Assistant panel**, a plug in the toolbar: connect, disconnect, the last changes with their undo. The page connects to nothing
  before the click.
- **The bridge `faustmodular-mcp`** (`mcp/`), a program on the computer between the MCP client and the page. Several assistants can use it
  at once. It answers only the page of faustmodular.
- **WebMCP** (an origin trial of Chrome and Edge): the same commands for the agent of the browser, without the bridge.
- Tests: `tests/faust/scene-edit.test.ts`, `tests/e2e/assistant.test.ts`, `tests/e2e/assistant-bridge.test.ts`, `mcp/bridge_test.go`.

## 3.76.0 (2026-12-29)

- **A rack can be stopped and started** (`Documentation/RACK-SPEC.md`, "Arrêter un rack"): the button on the left of its name, green
  when it runs, or its context menu. Everything that leaves the rack fades in half a second, then its modules are frozen: they
  cost nothing any more, and go on where they were when it starts again, in time if they follow the shared clock. Meanwhile its
  settings, presets, cables and code can be changed.
- A stopped rack is saved stopped, in the scene and in its exported file: opened, it stays silent until it is started. It is left
  out of the Faust export, and does not ask for the microphone. Stopping and starting are steps of the history.
- Tests: `tests/e2e/rack-power.test.ts`.

## 3.75.0 (2026-12-28)

- **The audio inputs and outputs are modules as the others** (`Documentation/RACK-SPEC.md`): *Input* and *Output*, of the library,
  written in Faust. They go in racks, are duplicated and deleted, their level is kept by the presets and can be modulated (an
  envelope on the level of an Output is a fade). The Outputs of a scene add up; each chooses its pair of channels. A rack with its
  Output, exported, plays wherever it is opened.
- **Any module can send to the speakers or read the microphone**, with one line: `declare speakers "2";`, `declare microphone "2";`.
- **The volume of the scene is in the toolbar**, with its safety limiter: a slider, and a speaker that mutes with a click.
- *To the speakers* takes the Output of the rack of the module, or the nearest one, or adds one.
- The scenes saved before are converted when they are opened, and sound the same. A scene saved with this version is refused by the
  older ones.
- Tests: `tests/model/audio-modules.test.ts`, `tests/e2e/audio-modules.test.ts`.

## 3.74.0 (2026-12-28)

- **The colour of a cable tells its signal** (`src/model/Signals.ts`): yellow for a sound, red for a gate or a
  trigger, green for a clock, blue for a control (envelope, LFO, velocity), grey for a pitch: the colours of the book *Patch & Tweak*. It is that of the source: the name of the output
  (`declare outlets "pitch; gate";`), or what the module declares (`declare signals "control";`); a module that does not
  change the nature of a signal (an offset, a mixer) gives the colour of what comes in. The cables are opaque.
- **A cable can be unplugged at one end and plugged elsewhere.** A drag from an input that has a cable takes its plug; a drag from
  an output adds a cable, as before; with Cmd (Ctrl on Windows and Linux), the reverse. Of several cables, the last one plugged comes,
  thicker while the pointer is on the port; a right click on the port lists them all, to take another one in hand. Dropped on the
  empty stage, the cable is unplugged; on its port, or on a module without a port there, it stays as it was. On the port of a
  modulation, whose drag sets the depth, Cmd takes the cable.
- Nine modules of the library name their outputs or declare their signals (the *Modulation* family, Random Values, Shift Register,
  SampleHold).
- Tests: `tests/model/signals.test.ts`, `tests/e2e/cable-colours.test.ts`, `tests/e2e/replug.test.ts`.

## 3.73.0 (2026-12-28)

- **A module compiled once is not compiled again** (`src/compiler/FactoryCache.ts`): the browser keeps the compiled modules
  (IndexedDB, 100 MB, the last used), each with its modulated variants. Taking a modulation off and putting it back, or
  loading the page again, compiles nothing: a scene with `spectralFreeze` opens in a fraction of a second, instead of more
  than ten seconds. Another version of the compiler compiles everything again.
- **The racks have a title bar** (`src/view/RackBar.ts`): a name, changed by a double click; **presets**, the settings of all its
  modules recalled together, without compiling; buttons to unplug all its cables, to export it, to duplicate it, and to delete it
  with its modules.
- **A rack is exported to a file** (.jfaust): its modules, the cables between them, its name and its presets. Opened or
  dropped, the file adds the rack to the scene.
- **The modules of a rack are on one plane**: a loose module, or the one being moved, is over all of them; it could be over some
  and under others, by the order in which they were made.
- Tests: `tests/model/factory-cache.test.ts`, `tests/e2e/factory-cache.test.ts`, `tests/e2e/rack-bar.test.ts`.

## 3.72.0 (2026-12-28)

- **Racks** (`Documentation/RACK-SPEC.md`): Faust modules side by side in a frame, from left to right, moved and saved
  together. A rack is as high as its tallest module, 480 pixels at least; the others are extended downwards, their jacks on
  the same lines; none is reduced. A rack changes neither the sound nor the code of the modules.
  - *New rack* in the menu of the stage, *Put in a rack* in that of the modules. A module dropped over a rack takes the
    place the line shows; dropped out of it, it leaves it. A module added over a rack goes in it.
  - A rack is moved by its frame. *Delete* takes it apart, its modules stay; its menu also deletes it with its modules.
  - Duplicate, copy and paste apply to a rack; every gesture is undone.
- **The cables are heavy and elastic** (`src/view/Cords.ts`): each is a cord 1.12 times as long as the distance between its
  ends, plus 20 pixels, that hangs between them, audio or modulation, in a rack or not, in the hand too. When a module
  moves, its cables follow, swing, and are still within a second; nothing is computed then. No swing when the system asks for
  less motion.
- A scene with racks is saved in a new version of the formats (documents: 6, exported files: 5), which an older
  faustmodular refuses; a scene without racks is saved as before.
- Tests: `tests/model/racks.test.ts`, `tests/e2e/racks.test.ts`, `tests/model/cords.test.ts`, `tests/e2e/cords.test.ts`.

## 3.71.0 (2026-12-28)

- **The stage can always be moved, in every direction** (`src/view/StageScroll.ts`): two scrollbars that are always there; the
  four arrows of the keyboard (by most of a window with Shift); the hand, Space held or the middle button and a drag,
  over the modules too; Shift and the wheel, horizontally. In a slider that has the focus, the arrows still set it.
- The page itself no longer scrolls. Its scrollbars came and went with what was beyond the right and bottom edges of the
  window, so that the stage could often not be moved horizontally, and the toolbar left with the page.
- Tests: `tests/e2e/stage-scroll.test.ts`, `tests/model/stage-scroll.test.ts`.

## 3.70.0 (2026-12-28)

- **The page stays alive while a module is compiled**: libfaust runs in a worker (`src/compiler`), and what is compiled is
  shown with the time elapsed, "Compiling spectralFreeze… 4 s" (`src/view/CompileStatus.ts`). A large `spectral` still takes about fifteen
  seconds, but while the code of a module is recompiled the rest of the scene can be used. A program that the worker cannot
  compile is compiled in the page, as before.
- **The modules have a thickness**: the lower side of the panel is seen, and they cast a shadow on the stage, which is a
  lighter grey so that it shows (`--mod-relief`, `css/Modular.css`; `--fp-bg`, `css/Theme.css`).
- **The magnifier no longer comes in the way of moving and connecting modules**: zoomed out, a module is magnified only
  once the pointer has rested for 600 ms on one of its controls (a slider, a knob, a button, a menu, a value, a meter, the screen of a Scope,
  an Orbit), a cable in hand or not. Its panel, its title and its jacks never magnify it; it took 250 ms anywhere but on the
  title, the pointer moving or not. A control used at once does not magnify its module afterwards.
- **A module added whose code does not compile no longer leaves the page blocked** by the waiting page.
- The Scope no longer shows the settings of the waveform under those of the spectrum, nor the reverse (since 3.66.0).
- Tests: `tests/e2e/compile-status.test.ts`.

## 3.69.0 (2026-12-28)

- **An experimental compiler** (`@orlarey/faustwasm` 0.25.1-exp.3, libfaust 2.97.0, from the branch
  `master-dev-efficiency` of orlarey/faust), the same as in faustcode 0.33.0. A module can use the new primitives:
  `ondemand`, `upsampling`, `downsampling`, `interleaved`, `oneof`, `spectral` and `convolve`; examples in `examples/` of
  that branch. A module cannot hold the responses of `convolve` yet. A large `spectral` (N = 2048) takes about
  ten seconds to compile, and a very wide circuit exceeds the stack of the browser.
- The modules are compiled with `-ftz 1 -nocert`: a delay that the compiler cannot prove in range is accepted, and held in
  range at run time.

## 3.68.0 (2026-12-27)

- **The Orbit interface has the look of the panels** (faust-orbit-ui 0.5.1): it is printed on the front panel of the
  module, on a plate sunk in it, with its grid. The settings are flat dark discs, slightly transparent, each with a dot of
  its colour and an arc for its value; the keys, the displays and the slider are those of the modules.
- **The cables are over all the modules**, those that are only on their way included; they were over the two modules they
  connect and under the others. They still let the pointer through to the controls, and a cable is deleted by a click on
  the stage.
- **Zoomed out, the title bar of a module no longer magnifies it**: a module taken by its title is moved at its size on the
  stage, among the others, so that a patch can be reorganised however far it is zoomed out. The rest of the module
  magnifies it as before.
- In the Orbit, the menus and the radio buttons show their choices, in place of a slider; the map of the presets shows all
  of them at 100 %; with many settings, the discs are smaller.
- The ports of the modulations of an Orbit are on the vertical axis of the audio jacks, no longer astride the edge.

## 3.67.0 (2026-12-27)

- **A second series of utility modules** in the Modular family, after VCV Fundamental (`Documentation/MODULAR-LIBRARY.md`,
  "Les utilitaires", table of the series of 3.67.0): **Noise Colors** (white, pink, red, violet and blue noise: 0, −3,
  −6, +6 and +3 dB per octave, the last three at the RMS of the pink), **Shift Register** (four sample and holds in a
  chain, shifted at each clock, from the input or from noise), **Mid Side** (encoder and decoder, with the width of the
  decoded stereo) and **Range** (keeps a signal between a minimum and a maximum: clipped, folded or wrapped).
- **SampleHold has a track mode**: it follows its source while the Trigger is high and holds it while it is low. The
  sample mode, the default, is unchanged; the previous version of the module stays recognised (`library-index.json`).
- Tests (`tests/library/utilities.test.ts`): the spectral slopes of the noises (averaged periodograms, least squares
  over the octaves from 125 Hz to 4 kHz, within 0.6 dB), their RMS and peaks; the successive values of the register;
  the mid/side round trip and the width; the three modes of Range; tracking and holding.
- **A display with a bar shows its value at the end of a chain** (Value, Level, Stereo Level, and every module with a
  bargraph): it stayed dark until its own output was connected, since Web Audio computes only what leads to the speakers
  or to an analyser. Its ports are lit too.
- **The name of a module is no longer repeated above its settings** when the two differ by their spaces: Stereo Width,
  Random Values, Quad LFO, Switch 1 to 4…

## 3.66.0 (2026-12-26)

- **The modules have the look of the Qt applications of Faust**, their *Modular* style: light front panels with their
  screws, dark knobs, sliders with caps, buttons and keys that light up, amber displays, meters with LEDs and a scale in
  dB (`css/Modular.css`, `css/modular`, `src/view/Meter.ts`). The controls have the sizes of Qt: the same program has the
  same interface. The stage and the menus stay dark.
- **The settings are placed by the same rules as in Qt** (`src/model/Placement.ts`, `src/view/InterfaceLayout.ts`): in a row, the
  names, the axes of the controls and the values are on three lines, in the groups of the row too; grouping controls does
  not move them sideways; a column is filled from the top, on one vertical axis. A `vslider` is vertical, and takes the
  height of what is beside it. A row is not wrapped any more: a few modules are much wider (SpectralLevel, MoogVCF).
- **The ports are jack sockets**, on the panel and no longer astride its edge, with a light that follows the signal; their
  number is printed beside them. The screws, the ports of the modulations and the jacks of a side are on one vertical axis.
- **The cables of the modulations are over the panel**, down to their ports: several modulations of a row can be told apart.
  A cable is over the two modules it connects and under the others, and the one being drawn is over everything. A cable is
  deleted by a click on the stage: over a module, it lets the pointer through to the controls.
- A control without a label no longer shows `0x00`. The Orbit interface is a screen on the same panel.
- Tests: the placement compared with the places read in a Qt application for programs drawn at random
  (`tests/model/placement.test.ts`, 60 programs in the repository; `PLACEMENT_QT` compares other files), and each wrong
  constant seen; no port of a modulation covers a control; the cables on the panels (`tests/e2e/app.test.ts`).

## 3.65.0 (2026-12-02)

- **Modulating a widget labelled as one of its groups no longer modulates the whole group.** Faust's widget
  modulation `["X" -> e]` reaches every widget of a group labelled X, and the target of a modulation was the
  shortest path suffix that no other *widget* ends with: modulating the Offset slider of the Offset module (in the
  group Offset) also modulated its Gain and Transpose. The target is now the shortest suffix that no other widget
  and no group ends with (`widgetTarget`, `designatesGroup`, `src/model/Modulation.ts`): `Offset/Offset/Offset`
  (the group of the module, the group Offset, the slider). The addresses of the widgets do not change.
- **Scenes saved before**: a modulation whose saved target also designates a group is retargeted when the module
  is created, and the module recompiled; its depth is kept (its slider is renamed after the new target).
- Tests: a group and a widget with the same label, the second widget of the group untouched, with libfaust
  (`tests/model/modulation.test.ts`); Offset rendered offline, and every modulable widget of the library checked
  (`tests/library/utilities.test.ts`, which replaces the test listing Offset as known); a new modulation and a
  retargeted one in the application (`tests/e2e/modulation-group.test.ts`).

## 3.64.0 (2026-12-02)

- **Eleven utility modules** in the Modular family, after the functions of VCV Fundamental, rewritten in Faust in the
  conventions of the library (`Documentation/MODULAR-LIBRARY.md`, "Les utilitaires", with the table of what VCV
  Fundamental offers and what faustmodular has): **Slew** (glide, linear or exponential), **AD** (attack and decay
  from a trigger, with a curve and an end trigger), **Fade** (crossfade, linear or equal power), **Push** (a gate
  while held or latched, a trigger at each press), **Divider** (/2, /3, /4, /8 of a clock), **Switch 1 to 4** and
  **Switch 4 to 1** (sequential switches), **Logic** (and, or, xor, not), **Compare** (max, min, A>B, A<B),
  **Gates** (delays and lengthens a gate, triggers on its edges) and **Random Values** (four values held until the
  next Randomize). Their tests render them offline, their buttons driven by modulation
  (`tests/library/utilities.test.ts`).
- A test checks that no module of the library has a widget labelled as one of its groups: Faust's widget
  modulation `["X" -> e]` reaches every widget of a group labelled X. The Offset module has this defect (modulating
  its Offset also modulates its Gain and Transpose); it is listed as known, to be fixed in the application.

## 3.63.0 (2026-11-17)

- **DSP n %, the load of the audio thread** (`src/audio/DspMeter.ts`): in the toolbar, after the transport, the time
  the Faust modules take to compute a block over the duration of that block, smoothed over about a second; amber
  from 70 %, red for 10 s after a dropout of the audio device (`playbackStats`, Chrome); its tooltip gives the
  dropouts, recent and since the start. Measured although the worklet has only a clock at 1 ms: the processors are
  wrapped when they are registered, and the counts of contiguous blocks add up. Checked against an overload, where
  the truth is known (the inverse of the pace of the context): 93 to 96 % of the time of the thread is counted.

## 3.62.0 (2026-11-17)

- **The Scope triggers long durations too**: beyond 85 ms (half the buffer of its analyser), the waveform no longer
  scrolls; it is swept as on an oscilloscope (`Sweep`, `src/Modules/Displays.ts`). A crossing of the Threshold, with
  the Slope, starts an image, with a pre-trigger of a tenth of it (a dotted line marks the crossing); the image fills
  from left to right and stays until the next crossing; the columns start again on the crossing, so that the images
  of a periodic signal are the same. Trigger auto: without a crossing for a whole image, an image starts anyway;
  normal: the last image stays. An envelope fired at 60 bpm, seen over 900 ms with the threshold at 0.5, stands
  still. The description of the Scope says so (its former code is a past version of the library).

## 3.61.0 (2026-11-17)

- **The ports lit by their signal, discreetly** (`src/view/PortMeters.ts`): a glow inside a port follows its level,
  from −48 dB to 0 dB, rising at once and falling in about 150 ms; an input or a modulation port shows the strongest
  of its sources. Light: an analyser per output, only for the modules already computed (leading to the speakers or
  to a display), so that nothing more is computed; read 20 times a second, written only when it changes, for the
  modules in the window, not while the tab is hidden. *Animate the ports* in the menu of the stage turns it off.

## 3.60.0 (2026-11-17)

- **`[mod:mul]`, a slider multiplied by the signal** (×): w·(1 − D + D·m), bounded to the range of the slider, the
  amount D (−1 to 1, 1 by default) set on the port. With D = 1, the gain is the slider times the signal: an envelope
  on `hslider("Gain[mod:mul]", 1, 0, 1, 0.01)` gives the level of the slider shaped by the envelope; D = 0 leaves the
  slider alone, and in between the gain goes down to (1 − D)·w at most. It comes after `[mod:lin]` and before
  `[unit:pitch]` (`Documentation/widget-modulation/MODULATION.md`). The VCA of the library is unchanged.

## 3.59.0 (2026-11-16)

- **The resources of a scene** (`Documentation/SCENE-RESOURCES-SPEC.md`): a module is defined once per scene, and
  its copies are instances of it. Editing one (in faustcode, or by dropping a file on it) updates them all, in one
  step of the history. *Make unique* and *Rename the module* in the menu of a module; the family *This scene* of the
  Modules menu. A file holding two codes under one name opens as two resources. Documents of format 5 (format 4 is
  migrated), files of version 4.
- **Editing in faustcode through the storage of the browser**: the code of each resource is a file that faustcode
  edits (same origin, a lock, a conditional write), and a `BroadcastChannel` rings the changes both ways. Reloading
  faustcode or faustmodular breaks nothing; a save while the scene is closed is read when it opens. The link by
  windows (`?link=faustcode`, `FaustcodeLink`) and *Open in faustcode* of a module of a store are removed.
- A silent module started again after a removal tries again a little later if needed.

## 3.58.0 (2026-11-16)

- **The limit of modules is shown**: a browser tab runs about 120 Faust modules (each has a WebAssembly memory of
  its own; Chrome reserves about 8 GB of address space for each and at most about 1 TB for a tab: about 125
  memories, the same on Linux and macOS, whatever the machine). Past it, the audio of a new module could not start
  and the module was silent without a word (faustwasm threw the error where nobody saw it). It is now outlined in
  red, the failures of a moment are reported in one message (with the cause when the scene is large), and from
  110 modules a warning comes first. A module removed gives its memory back: a silent module starts again, one
  for each module removed (`src/audio/ModuleLimit.ts`).

## 3.57.1 (2026-11-16)

- **The audio input and output modules open again where they were left**, even out of the window: a large scene,
  zoomed out or moved, no longer gets them back at the edges of the window, under its modules. They were saved
  where they were, but brought back into the window when the scene was opened (a rule older than the zoom). A
  scene saved since then with them moved to the edges keeps them there: moved once, they stay.

## 3.57.0 (2026-11-15)

- **The stage scrolls by itself** while something is dragged near an edge of the window: a module or a selection
  moved, a selection rectangle drawn, a cable drawn. In a band of 40 px along each edge (under the toolbar), the
  faster as the pointer is deeper in it (up to 1000 px/s), not before the pointer has moved. What is dragged stays
  under the pointer; a magnified module moved stays magnified (`src/view/AutoScroll.ts`).

## 3.56.0 (2026-11-15)

- **The quick add**: a double click on the empty stage, or Tab with the pointer over it, opens a search field at that
  point; typing finds the modules as the Modules menu does, ↑ ↓ choose, Enter adds the module there (its top left
  corner at the point), Escape closes (`src/view/QuickAdd.ts`).
- **The modules added last**: before anything is typed, the field offers the eight modules added last, newest first,
  remembered by the browser (`localStorage`, `faustmodular:recent-modules`; `src/model/RecentModules.ts`): a module
  used again is a double click and Enter.

## 3.55.0 (2026-11-15)

- **The view of each document is remembered**: its zoom and position, written by the browser (`localStorage`,
  `faustmodular:view:<document>`, as the volume) once they stop changing, and shown again when the document is
  opened again (a reload, the Documents). A setting of the view, not of the scene: no history, not in the file.
- **A magnified module keeps its size when it is moved**, as when one of its widgets is used: zoomed out, a module
  magnified under the pointer is moved magnified (the point under the pointer staying under it), aligned at its
  size on the stage, and goes back when the pointer leaves it.

## 3.54.0 (2026-11-08)

- **The player**: a recording of a store becomes a module of the scene (File ▸ Open from a store ▸ a store ▸
  *Recordings* ▸ a recording ▸ *Add as a player*; `src/model/Player.ts`): the next layer
  (`Documentation/MATERIALS-SPEC.md`). Its Faust code plays the media by the primitive `soundfile` (faustwasm fetches
  it, the browser decodes the FLAC), **at a commit of the store** (always the same file), on the timeline shared by
  the Faust applications: it starts at the very sample where its bar begins, and plays its sample k at the k-th
  sample after. Its controls: *Bar* (where it starts; the bar of the recording by default), *Loop* (again every so
  many bars, its length), *Gain*. At the tempo of the recording, it is played as recorded: a material played and
  recorded again gives back its samples, to a step of 24 bits (tested on noise, where a sample off would show).
- **A new channel of the timeline, `bar`**: the bar from the start of the song, an integer, changing at the very
  sample where a bar begins (`declare sync "bar; …"`; `Documentation/FAUST-SYNC-SPEC.md`).
- **The relation `uses`**: a player declares the material it plays (`declare uses "<store>:<path>"`); the index lists
  the materials each scene plays (`uses`) and the scenes that play each material (`usedBy`); a recording notes the
  materials its scene played: the layers below.
- `fauststore` 1.3.0.

## 3.53.0 (2026-11-08)

- **Recipes and materials**, a specification (`Documentation/MATERIALS-SPEC.md`): a recording is the materialization
  of a scene; both kept, linked, form a graph of provenance (`recordingOf`, `uses`, `derivedFrom`) checked by
  content hashes; the recall of a scene, a player module (Faust `soundfile`, on the shared timeline), the offline
  rendering (reproducibility), the environment pinned; phases and criteria.
- **Recalling the scene of a recording**: File ▸ Open from a store ▸ a store ▸ *Recordings* ▸ a recording ▸ *Open its
  scene*, *Listen*, *Download*. Its scene opens **as it was when it was recorded**, even if published again since:
  found by the SHA-1 of its content (`from.sha1`), at the head of the branch, else at the commit of the recording,
  else in the versions of the scene (`src/store/Recall.ts`); said if that version cannot be found, and if libfaust
  is another version than the one of the recording.
- **`?recording=<the address of a recording on GitHub>`** (its description or its media) recalls its scene; the link
  copied after publishing a recording is this one.
- The description of a recording notes the version of libfaust (`faust.libfaust`).
- `fauststore` 1.2.0: `recallScene`, `StoreReader.commitsOf` (the versions of a file), `StoreReader.bytes`.

## 3.52.0 (2026-11-08)

- **FLAC**: ● Record writes FLAC 24 bits by default (lossless, about half the size of the WAV; *File: WAV* in the menu
  of ● for a WAV). The encoder is ours, without dependency (`src/audio/Flac.ts`, RFC 9639): fixed predictors of order
  0 to 4, partitioned Rice codes, the best of the four stereo decorrelations, frames of 4096 samples with their CRCs;
  about 2 s for a minute of stereo, without freezing the page. Tested bit for bit by a decoder written from the RFC
  and by ffmpeg (its CRC checks on), from 1 to 8 channels, in 16 and 24 bits.
- **Publish the scene and its recording** (File menu): the last recording, and the scene **as it was when the
  recording started** (its file and its modules, as for a scene: ScenePlan), to a store, **in one commit**:
  `materials/<Name>/<Name>.flac` and its description `<Name>.json` (`fauststore-material`: the media with its SHA-1
  and size, the rate, the channels, the samples, its place in the timeline in ticks, what the recipe does not replay,
  `recordingOf` the scene by its path and the SHA-1 of its content). The index lists the materials, and each scene
  its recordings (the relation read both ways). A media above 50 MB is refused (GitHub's advice).
- The library of the stores, `fauststore` 1.1.0: the materials in the index, the bytes of a media published as a
  blob of the Git API (base64).

## 3.51.0 (2026-11-08)

- **● Record**, in the transport (`src/audio/Recorder.ts`): the main output of the scene, after the volume and the
  limiter (what one hears), sample by sample, by an AudioWorklet in parallel of the device. Its menu: *Record until
  stopped*, or *Record 1, 2, 4, 8, 16, 32 bars* (the last choice is remembered).
  - It starts **at the start of a bar**, to the sample: the next one while the transport plays; when it is stopped,
    the transport starts and the recording with it. The sample is computed exactly, in big integers, from the rule of
    the shared timeline (`src/audio/Recording.ts`): the very sample where the Sync Clocks see the bar begin.
  - It lasts its bars exactly (one bar of 4/4 at 120 BPM: 2 s, to the sample; a change of tempo while recording moves
    its end), or until stopped: ● again, or ■ of the transport, here or in another application.
  - ● blinks while it waits for its bar, is red while it records; the position shows the bar recorded (`●2/4`).
  - The file, **WAV PCM 24 bits** (as faustcode), is downloaded: `<scene>-YYYYMMDD-HHMMSS.wav`. Its description is
    kept, as a material of a store (`Documentation/STORE-SPEC.md`, "Les matériaux"): rate, channels, frames, its
    place in the timeline in ticks (tempo, meter, start, length), what the recipe does not replay (`microphone`,
    `sync`), for publishing it with its scene later.

## 3.50.1 (2026-11-08)

- **faustwasm 0.20.1** (from 0.19.6), with faustcode 0.18.1: the same libfaust (2.90.19) and the same Faust libraries
  (their files are identical), so a scene sounds the same. What changes is in the MIDI of faustwasm: a DSP can
  receive one MIDI channel only (`declare options "[midichannel:N]"`), a polyphonic voice ends on the channel of its
  note, All Notes Off and All Sound Off (CC 123, 120) act on their channel only, and a polyphonic DSP tells its
  number of active voices.

## 3.50.0 (2026-11-07)

- **faustcode reads the stores** (faustcode 0.17.0): the code of the stores is now also a library,
  `fauststore` 1.0.0 (`src/store/fauststore.ts`, built by `npm run build:fauststore` into `lib/fauststore.js`, one ES
  module without dependency), that faustcode keeps a copy of: both read and write the stores the same way.
- **The stores followed and the tokens are shared with faustcode** (same origin, `faustmodular:stores`,
  `faustmodular:store-tokens`), and **followed live**: a store followed, no longer followed, or a token given in
  another tab (faustmodular or faustcode) is taken here without reloading (`Stores.watch`, the `storage` event).
- **Open in faustcode**: the menu of a module of a store (right click in the library) opens it in faustcode, as a
  file linked to the store (`?file=<the address of its file on GitHub>`).
- The links of faustcode (`?file=`, `?store=…&file=…&ref=…`) are read by the same function as those of faustmodular
  (`storeLink(search, "file")`); `StoreReader.commitOf` gives the commit of a branch (one call of the API).

## 3.49.0 (2026-11-07)

- **Publishing a scene publishes its modules**, in the same commit, as files of the store
  (`modules/<Name>/<Name>.dsp`): faustcode can open them, the library of the store shows them
  (`src/store/ScenePlan.ts`). Not published: the modules of the library of faustmodular (now or before), those already
  in the store with the same code, or an earlier version of the one in the store. A name taken by another code (in the
  store: a new version is proposed; or in the scene: another name, `Name-2`) asks what to do, in a dialog that shows
  what will be published and whether the scene replaces one already published. The scene keeps the codes of its
  modules: it sounds the same whatever is chosen.

## 3.48.1 (2026-11-06)

- **A scene of a store keeps its name**: published, it is named in the index as in its file (`sceneName`, "synctest 2"),
  not as its file in the store (`synctest-2`, simplified); at each publication, a scene named only by its file
  (added by hand, or by an index of 3.47/3.48.0) gets its name. Opened from a store or by a link, a scene takes the
  name in its file.

## 3.48.0 (2026-11-06)

- **Stores first** in the library, each with an indicator: *read* (no token), *write* (a token checked: one can
  publish to it), or ⚠ (it cannot be read, why on hovering). A click on the indicator opens its menu: *Write to this
  store…* (a token), or *Change the token…* and *Read only again*; *Read again*; *Open on GitHub*; *Follow no more*.
- **A token per store**: several stores can be in write (one's own, one for a course…). *Publish…* (the scene, a
  module) publishes to the only store in write, or offers a submenu to choose; with none, it says how to get one.
  File ▸ *My store…* is gone; the store of 3.47.0 and its token are taken as they were.

## 3.47.0 (2026-11-06)

- **Publishing to one's store** (`Documentation/STORE-SPEC.md`, phase 2). File ▸ *My store…*: the repository and a
  fine-grained token (for that repository only, Contents read and write), checked, kept in the browser, only sent to
  api.github.com. File ▸ *Publish the scene to my store* (asked first if it is there already), and *Publish to my store*
  in the context menu of a module (its code, without the group faustmodular wraps it in).
- One commit per publication, through the Git API of GitHub: the branch, a tree on its tree, a commit, the branch moved
  without forcing; made again on the new commit if someone published meanwhile. The index is made again in the same
  commit: a module published again keeps its code before in its versions, with the commit that contains it.
- The link to share what was published, at its commit (`?scene=https://github.com/<store>/blob/<commit>/<path>`), is
  copied; the store is read again at once, fresh (through the API, with the token).
- Reading: the index is a cache checked by the git blob of each file (one call of the API gives them): an entry is kept
  while its file is the same, the others are read; a module added on GitHub by hand is never hidden by an index late.
  Without the API (its limit reached), the index alone.

## 3.46.0 (2026-11-06)

- **Stores, read** (`Documentation/STORE-SPEC.md`, phase 1): a store is a GitHub repository of Faust modules and scenes
  (`fauststore.json`, `modules/<Name>/<Name>.dsp`, `scenes/<Name>/<Name>.jfaust`). A public store is read without an
  account, from raw.githubusercontent.com; without an index, its contents are listed in one call of the API and its
  modules described from their code (their `declare` and DESCRIPTION comment).
- In the library, the group *Stores*: *Add a store…* (`owner/repository`, or its address on GitHub), a family per store
  followed (kept in the browser, read again at each visit), its modules added like the others and found by the
  search, its description; a store can be followed no more.
- File ▸ Open from a store ▸ a store ▸ a scene: opened as a new scene.
- Links: `?store=<owner>/<repository>&scene=<path>[&ref=<commit>]` opens a scene of a store; `?store=<owner>/<repository>`
  follows it and opens the library on it. The link is then taken off the address.
- **Share a scene by its address**: `?scene=<the address of its file on GitHub>`, as GitHub shows it
  (`github.com/<owner>/<repository>/blob/<ref>/<path>`) or raw, encoded or not: the store, the version and the path
  are taken from it.
- A model of a store in `templates/fauststore` (a manifest, a module, a scene, a README).

## 3.45.1 (2026-11-06)

- **The microphone is closed when the last cable from the input module is removed** (a second later: a cable drawn
  again, an undo, keep it), or by a click on the module when no cable leaves it. It stayed open until the page was
  closed: an open microphone may change the output of the browser (its latency: the clocks of faust-sync jump; on a
  Mac, its quality), and the change remained after the cable was removed.

## 3.45.0 (2026-11-06)

- **faust-sync 0.4: the position in integers** (`Documentation/FAUST-SYNC-SPEC.md`, § 4, 7.3). The position is
  counted in ticks, 960 per quarter note, the tempo in hundredths of BPM. The Timeline node keeps an integer tick and
  an integer phase, adding Tc · 960 to the phase at every sample and counting a tick every time it reaches
  6000 · sampleRate (as Bresenham's algorithm): exact, without drift (one hour counted block by block gives the same
  tick and phase as computed from the start), and the same samples in every application. After a new rule or a block
  that does not follow the one before, the position is computed again exactly, with big integers.
- The anchor of the timeline is at a sample of its clock (an integer), with a tick and its phase; an operation
  anchors at the exact position its author plays. Protocol version 3.
- Two new channels of the Timeline node: `index` (the tick in the bar, an integer) and `tick` (1 at the sample of each
  tick); `beat` stays, continuous.
- **Sync Clock** in integers: a step of 240, 480, 960 ticks or a bar, high for its `round(Width · step)` first ticks,
  from the tick that enters the step: its gates are defined by the tick, not detected from a position in floats by
  comparing two successive values. No gate when the playing is taken up in the middle of a step, nor for a small step
  back of the position. Scenes saved with the previous Sync Clock offer to update it.

## 3.44.2 (2026-11-06)

- **Sync Clock: no gate too many for a step back of the position.** On a Mac, with two windows playing, a gate
  appeared now and then in the middle of a period, in a window that had made no correction: its edge reacted to any
  step back of the position (`beat < beat'`, `step != step'`). It now gives a gate only when the position crosses a
  division forwards, or wraps at the bar (falls by more than half a bar). A scene saved with the previous Sync Clock
  offers to update it (the badge of the module).
- **Diagnosis of the gates**: every module that reads the timeline (Sync Clock) is watched by a probe on the audio
  thread: the period and the width of its gates, at the sample; one that differs from the one before by more than 2
  samples is reported (a tempo change, a stop and a start also are). The Timeline node reports the blocks that do not
  start where the one before ended. Both in the tooltip of the transport, with the corrections of the position: on a
  Mac, two gates merged in a window that had made no correction.
- While the difference with another clock is provisional, the position is corrected only when it moves by more than
  2 ms (it was 0.1 ms): the first values move by a few ms while the clocks settle, and the frozen value comes within
  about 10 s.

## 3.44.1 (2026-11-06)

- **A gate too many on a correction of the position**: while the difference with the clock of another application
  is provisional (the first ten seconds), and when it is frozen, the position is corrected; a correction backwards,
  even by a fraction of a millisecond, crossed a division again, and the Sync Clock gave an extra gate (its edge
  reacts to any step back). The Timeline node no longer goes back for a small correction (less than 50 ms): the
  position waits for the new rule to reach it.
- The difference with another clock is frozen anyway after 10 s of measures without 2.5 s of calm (a loaded machine,
  a noisy clock), at the median of the last 5 s: in Chromium under load, it never froze, and the position was
  corrected every 500 ms. A clock counts the 5 s in which it follows its jumps from its start, not from its last jump
  (jumps again and again never let it settle).
- The tooltip of the transport shows the other applications, the differences frozen, and the corrections of the
  position (how many, the last one: by how much, when, why), to diagnose a perturbation of the gates.
- **Scope, scrolling**: when two frames were further apart than the buffer of the analyser (170 ms; two windows
  busy), the samples in between were lost and the trace was squeezed, the gates seemingly perturbed. The buffer is
  now 0.68 s when scrolling, and lost samples show as a gap of their duration: the time stays right.

## 3.44.0 (2026-11-06)

- **faust-sync 0.3** (`Documentation/FAUST-SYNC-SPEC.md`): measured on a Mac with the lab, the sound card and the
  clock of the system drift apart (−38 ppm), while the audio clocks of two windows keep a constant difference (within
  half a sample); 3.43 counted the musical time in samples but realigned each window on the clock of the system,
  hence jumps of 1 ms every few seconds, at different moments in each window.
- The anchor of the timeline is now on the audio clock of the application that made the last change (the time of its
  context that comes out of the speaker); each other application translates it by the difference δ between their two
  clocks, measured once both are settled and **frozen** (`src/sync/ClockOffset.ts`). No reference, no realignment.
- The clock of an application (`src/sync/ClockLine.ts`): its drift over 30 s, its offset from the median of the last
  second; a jump of the latency announced by the system (opening a microphone, for one) is followed while the clock
  settles, then compensated: the sound of an application does not move in a system that works, only the latency it
  announces. A context that resumes after a suspension measures again (its time stopped).
- The protocol is version 2 (`clock` messages every 500 ms; the anchor of `state` on a clock): a window of 3.43 and one
  of 3.44 ignore each other.

## 3.43.1 (2026-11-05)

- **The transport stayed greyed out in the published application**: the Timeline node did not load. Its script is
  made from the source of the TimelineCore class, which the production build turns into an anonymous class
  (`var TimelineCore = class {…}`); `class {…}` at the head of a script is a syntax error. The class is now bound to
  its name by an expression, whatever its form; a test runs the script with both forms.

## 3.43.0 (2026-11-05)

- **faust-sync**: a timeline shared by the Faust applications open in the browser (`Documentation/FAUST-SYNC-SPEC.md`,
  `src/sync/`): a tempo, a meter, a transport, exchanged over a `BroadcastChannel`; no master, the most recent
  change wins; an operation takes effect 20 ms after it is decided, so that every tab switches at the same instant.
  A tab that opens asks the others for the timeline, answered with the position at that moment.
- The position is counted in **audio samples**: an AudioWorklet (the Timeline node) gives, at every sample, the
  position in the bar, run, start, the tempo and the meter, from rules translated into samples of the context by
  `getOutputTimestamp` (the instant that comes out of the speaker). Two tabs on one sound card count their samples
  together, without drift. Measured in Chromium without a sound card, the second tab opened during the playing: the
  gates of the two tabs within 0.8 ms of each other.
- A **transport** in the toolbar: ⏮ (to the beginning), ▶ / ■, the tempo, *bar:beat*.
- **Sync Clock**, a module of the *Modular* library: the outputs of the MIDI Clock (*clock* per sixteenth, eighth,
  quarter note or bar, aligned on the bar; *reset* when the playing starts from the beginning; *run*), from the shared
  timeline, at the sample.
- **Reserved inputs**: a module that declares `declare sync "beat; run; start; tempo; meter";` (any subset, in any
  order) receives these channels of the Timeline node on its last inputs, after its audio and modulation inputs;
  they are not ports of the patch. An exported patch feeds them with 0.

## 3.42.0 (2026-11-04)

- **MIDI Clock**, a module of the *Modular* library: follows the MIDI clock of a device (a drum machine, a hardware
  sequencer, a DAW; 24 clock messages per quarter note, Start, Continue, Stop, Song Position Pointer), so that a
  Sequencer plays in time with it. Outputs: *clock*, a gate per sixteenth note, eighth note, quarter note or bar
  (*Division*), the first one on the downbeat after Start, high for *Width* of its period at the tempo measured;
  *reset*, a gate of 2 ms at Start; *run*, 1 between Start (or Continue) and Stop. *Tempo* shows the tempo measured
  over a quarter note. Without a clock it plays nothing; when the clock stops for two beats, it stops and its tempo
  goes back to 0. The application counts the clock messages (`src/midi/ClockFollower.ts`) and gives each module a
  step at the positions that are multiples of its division.

## 3.41.0 (2026-11-04)

- **MIDI to CV**, a module of the *Modular* library (*Control*): plays the modules from a MIDI keyboard (Web MIDI:
  Chrome, Edge, Firefox; not Safari), one note at a time. Outputs: *pitch* (0.1 per octave from C4, the pitch bend
  added, *Bend* its range in semitones), *gate* (falls for one sample at each new attack, so that an envelope starts
  again even within a block, unless *Legato*), *velocity*, *mod* (the modulation wheel, CC 1), *aftertouch*, from 0
  to 1. Settings: *Channel* (omni, 1 to 16), *Priority* (the last note, the lowest, the highest); *Note* shows the
  note that sounds. A note released hands over to a note still held; all notes off releases everything.
- The MIDI devices are asked for when the first MIDI to CV module is added, not when the application opens; a
  browser without Web MIDI, or a refusal, is said. The hidden widgets of the module (`[midicv:…]`) are set from the
  messages in the DSP only: not saved with the scene, nor steps of the history (`src/midi/`).

## 3.40.1 (2026-11-04)

- **"-ftz 1" kept, after a comparison with "-ftz 2"** (now that libfaust fixed grame-cncm/faust#1371): on the 217
  library modules, both give the same signals as no flushing, and both remove the cost of the denormals (52
  modules at least twice as slow without, up to 73 times); "-ftz 2" is 4.6 % faster (geometric mean), but keeps the
  NaN of the recursions: a single NaN silences a module for ever, where "-ftz 1" flushes it to 0 (one sample).
  The reasons and the numbers are in `src/FaustOptions.ts`; a test checks that a NaN does not stay in a module.
- **Pitch Tracker and Spectral Centroid**: a frequency not yet measured (at the start of a note, in silence) gave a
  pitch of −∞ (the log of 0), which would lose a VCO it drives; the pitch is now taken from 20 Hz. A test checks
  that no library module outputs a non-finite value, fed with sines or with silence.

## 3.40.0 (2026-11-03)

- **A README for the users**: a tour of the application with screenshots (first steps, modules and their search,
  cables and the speakers, modulation, the interface of a module and its Orbit, writing modules with faustcode,
  large patches, sound, scenes and files, keyboard and mouse), and a link to open the application at its top. The
  former README, with every feature in detail and the development notes, is the reference manual
  (`Documentation/REFERENCE.md`).
- The screenshots (`Documentation/screenshots/`) are made by `npm run screenshots` (`scripts/readme-screenshots.mjs`):
  the application served by Vite and driven by Playwright, in English, at twice the resolution of the screen.
- The λ seal in the bottom left corner is a link to the repository on GitHub (its README), in a new tab; lit when
  pointed at. It is above the stage (a module moved over it passes under it).

## 3.39.1 (2026-11-03)

- On the speaker of the output module, the first direction of a drag decides: mostly vertical, the volume; mostly
  horizontal, a move of the module (from where the press started). Undecided until the pointer has moved 4 px.
  The edge of the module still moves it. The cursor on the speaker is a move cursor.

## 3.39.0 (2026-11-03)

- **The menu of an output port**: a click on an output (without a drag) or a right click opens it, to send the
  output to the speakers or unplug it at once, without drawing a cable to the output module (often far): left +
  right speakers, left, right (other channels in a submenu on a device of more than two), with a check mark where
  it goes (a checked line unplugs it); unplug this output (all its cables). For a module of several outputs: all
  its outputs to the speakers (the bus rule: 1 → left, 2 → right) or none; the module menu has these two commands
  too. The microphone is not sent to the speakers (it would ring). Each command is one step of the history.
- The context menus show states with check marks.

## 3.38.0 (2026-11-03)

- **The magnifier of the modules**, as the Dock of macOS: when the stage is zoomed out under 75 %, the module
  under the pointer is shown at its real size (100 % on the screen) after 250 ms, above the others, without
  moving them; the point under the pointer stays in place, and the module is kept inside the window (made
  smaller if it does not fit). It is the module itself: its sliders, knobs, value fields and Orbit work, its
  ports and cables follow it; it goes back when the pointer leaves it (not while a slider is moved).
- While a cable is drawn, the module under it is magnified: a widget can be aimed at to modulate it, zoomed out.
- Moving a module ends the magnification at once (it is moved at its size on the stage), as zooming or moving the
  stage. The modulation ports are placed with the real scale of the module.

## 3.37.0 (2026-11-03)

- **The alignment of the centres**: while modules are dragged, the horizontal centre of a module is pulled onto
  the horizontal centres of the others (centred one above the other) and its vertical centre onto theirs (centred
  side by side), within 4 pixels as the edges. A centre meets only a centre; its guide is dashed.

## 3.36.0 (2026-11-03)

- **The scene of the first visit**: a SineVCO connected to the left and right outputs (on a mono device, to the
  only one), in the middle of the stage, in place of an empty stage. Its *gate* plays it, smoothed (*freq* 440 Hz,
  *gain* 0.5, *volume* 0.25: the first program of faustcode, with a sine). The document is clean, without an undo
  step; not modified, it is replaced by a new scene or a file opened, as an empty one; it is not made again at the
  next visits. Not when faustcode opens faustmodular (its code comes then); `?starter=0` in the address opens on an
  empty scene (the end-to-end tests use it).

## 3.35.0 (2026-11-03)

- **Search in the modules**: a field at the top of the Modules column, ready to type when the Modules menu
  opens. Every word of the query must be found, ignoring case and accents, in the name of a module, its Faust
  functions, its family or its description; the results come from all the families (and My modules), each with
  its family, the modules named after the words first. The families show their numbers of matches (dimmed
  without). ↑ ↓ choose a result (described on the right), Enter adds it, Escape clears the search; a click on a
  family leaves it.

## 3.34.0 (2026-11-03)

- **The microphone on demand**: it is no longer asked for when the application opens, but when a cable leaves
  the input module (drawn, undone, in a scene opened) or on a click on it (not on a move of it). The input module
  is dim until then, crossed if the microphone is refused or missing (a click asks again); its tooltip says so.
- **No request to another site at load**: the script of the Google API (the Drive saving of FaustPlayground, not
  shown) is no longer loaded, and the export service is asked for its targets only when the Export menu is
  opened (not shown either).
- **A safety limiter after the volume**: a peak limiter linked across the channels (an AudioWorklet), transparent
  under −1 dBFS (its gain is exactly 1 there), bringing the peaks down to −1 dBFS at once, its gain coming back in
  about 100 ms; NaN and infinite samples are silenced. The speaker of the output module glows coral while it acts.

## 3.33.0 (2026-11-03)

- **The volume of the scene, on the speaker of the output module**, as the depth of a modulation port: a
  vertical drag on the speaker sets it (1 % per pixel, 0.1 % with Shift), a label shows the value while it is
  set, and the brightness of the speaker shows it at rest (its tooltip gives the value). The gain, between the
  output module and the audio device, is (v / 100)², as in faustcode (about −12 dB at 50 %, 1 at 100 %), and
  glides over 20 ms. The volume is remembered by the browser, not by the scene (no history, no document).
- A double click on the output module mutes the scene by this gain: the audio keeps running (analyzers,
  modulations) and comes back at once, in place of a suspended audio context resumed after 500 ms. Muted, or at
  0 %, the speaker is crossed.
- The output module is moved by its edge, around the speaker.

## 3.32.0 (2026-11-03)

- The signature of the author in the bottom left corner of the stage, as the GRAME logo of FaustPlayground: a
  seal with a lambda (the lambda calculus) whose branch carries a small o (Yo), darker than the stage, as
  engraved; under the modules, it takes no click.

## 3.31.3 (2026-11-03)

- The knobs have a body: an almost black disc inside their arc, its edge barely lit; the pointer is drawn on it.

## 3.31.2 (2026-11-03)

- A wait no longer shows the animated GRAME logo of FaustPlayground (`logoAnim.gif`, 185 kB, removed) but a ring
  in the accent colour with the word *Loading*, on a lighter veil; they appear after 300 ms, so that a short wait
  does not flash (the veil takes the clicks at once).

## 3.31.1 (2026-11-03)

- The icons of the Orbit interface come from a font served with the application, not from Google Fonts: a
  subset of Material Symbols Outlined (Apache License 2.0) with the 10 icons faust-orbit-ui shows (6.5 kB,
  `css/fonts/`). `npm run icon-font` makes it again after an update of faust-orbit-ui; a test checks that it
  holds every icon of faust-orbit-ui and that no page loads Google Fonts.
- Publishing: every push to `main` builds the application and publishes it on GitHub Pages
  (https://orlarey.github.io/faustmodular/).

## 3.31.0 (2026-11-03)

- **The labels of the groups set apart from those of the widgets**: centred above their widgets, between two
  lines, in capitals, bold and in the accent colour; the label of a group inside a group is smaller, lighter,
  between two short lines. A group of a row (`hgroup`) keeps its label on one line (the column is widened) and
  the labels of the columns are at the same height. The left border of the groups inside a group is removed.
- The LED of a checkbox is yellow: dim when off, bright with a glow when on.

## 3.30.0 (2026-11-03)

- **The File menu of a desktop application**: a dropdown, New scene, Open a scene… (Ctrl/Cmd-O), Save (Ctrl/Cmd-S),
  Save as… (Shift-Ctrl/Cmd-S), Import a Faust file (.dsp)…, Recent scenes ▸ (the 8 last ones), Examples ▸. The panel
  of the documents (their list, the trash, Revert, Duplicate, the precompiled option) is no longer shown; its code
  is kept.
  - With the File System Access API (Chrome, Edge), the file a scene was opened from or saved to is remembered
    for its document (its handle, in IndexedDB): Save writes it again without asking, Save as… chooses another
    one, and the scene takes the name of its file. Without it (Firefox, Safari), Open reads a file chosen and
    Save downloads the scene.
  - Opening a scene replaces the one shown: it stays in Recent scenes, the scenes being saved automatically in
    the browser (the documents, underneath). A scene saved to its file is not modified any more (its dot goes).
  - The name of the scene, at the top right, is renamed by a click (Enter, or a click elsewhere; Escape gives up).
  - Chromium reserves Ctrl/Cmd-N (a new window): New scene has no shortcut.
- The context menus have submenus (a command with items, opened on hover or click).
- Tested with a disk in memory (Playwright cannot drive the pickers of the browser): Save as names the scene
  after its file, Save writes the same file without a picker, Open replaces the scene and remembers its file;
  without the API, Save downloads and Open reads a file chosen.

## 3.29.2 (2026-11-03)

- The − button of the title bar of a module is removed: a module is minimized from its context menu
  (*Minimize*); a minimized module keeps the button that expands it, left of ⧉, which takes the place of −.

## 3.29.1 (2026-11-03)

- The accelerometer button of the toolbar is hidden for now, as the Edit menu that maps the sliders to the motion
  of a phone (its code is kept).

## 3.29.0 (2026-11-03)

- **A value typed in place of the value shown**, as in faustcode: a double click on the value of a slider or a knob
  turns it into a text field; Enter, or a click elsewhere, sets the value typed (a decimal comma is accepted), kept
  in the range of the widget and on the grid of its step from its minimum; Escape, or a text that is not a number,
  gives up. The value is set exactly, not through the position of the slider (on a logarithmic scale, 440 Hz is
  then 440 Hz), and as a value recalled: sound, saving, undo, and the Orbit when it is shown.

## 3.28.0 (2026-11-03)

- **The Orbit interface for a module** ([faust-orbit-ui](https://github.com/orlarey/faust-orbit-ui) 0.4.1, as in
  faustcode): ◎ in the title bar, or *Orbit interface* in the context menu of a selection, shows the settings of
  the module as points around a centre, in place of the classic interface; ◎ again gives it back. Not offered for
  a module without settings.
  - One source of truth: a gesture in the Orbit sets the values as a slider does (sound, saving, undo); an undo,
    a redo or a recall pushes them back into the Orbit.
  - Its size (a grip) and the layout of its points are saved with the document (a field `view` of the instance,
    of the patch file); showing it and its size are undone, the layout is not.
  - Its modulation ports are in a column under the title; a cable dropped on one of its points modulates that
    setting. The keys typed in it (L, Delete of its presets, Esc) are its own; Cmd/Ctrl-Z there undoes its
    library of presets when that is open.
  - It shows the input widgets of the user: not the depths of the modulations, the driven or hidden widgets, the
    bargraphs.
- **Two workarounds of faust-orbit-ui 0.4.1**, until the library handles a zoomed host: the stage of faustmodular is
  zoomed by a CSS transform, and the library reads the pointer in screen pixels while it draws in CSS pixels (the
  five methods that read the pointer are wrapped), and places its dropdowns (fixed elements) in screen pixels
  inside the zoomed stage (they are moved to its coordinates). Tested: a point follows the pointer exactly at
  zooms of 0.75, 1 and 1.5; without the workarounds, the gesture misses the point at 0.75 and a dropdown opens
  394 px away from its button at 1.5.
- The icons of the toolbar of the Orbit come from the Material Symbols font (Google Fonts).

## 3.27.0 (2026-11-03)

- **From faustcode to faustmodular**: the *faustmodular* button of faustcode (0.15.0) opens its session here, as a
  module of the open document, linked to the session: each save that compiles in faustcode updates the module, and
  its pencil edits it in that faustcode. faustcode opens faustmodular with `?link=faustcode` if needed (or uses the
  faustmodular that opened it). New messages of the link: `faustcode-link-hello` (faustmodular, opened by faustcode,
  ready), `faustcode-link-import` (a code to add as a module), `faustcode-link-imported` (its id, or why not).
  faustmodular takes code this way only from its opener, with the origin of the official faustcode (a
  `?faustcode=<url>` is accepted here only on localhost: a page of another site could otherwise add modules to the
  open document).
- **The context menu of the stage**: *Modules…* opens the Modules menu; *New module (in faustcode)* makes a
  pass-through module where it was opened and opens it in faustcode to be written.
- Tested with a stub of faustcode (hello, import, update, the pencil to the faustcode that opened faustmodular, a code
  with errors, a page of another site refused), and with the real faustcode (`FAUSTCODE_DIR`): its button adds the
  session as a module, a Ctrl-S updates it, the button again updates the same module.

## 3.26.0 (2026-11-03)

- **Two menus**: *File* and *Modules* (the library, formerly *Library*). Load and Save are in File; Edit and
  Export are hidden for now (their code is kept).
- **File** gathers the open document (New, Save, Save as, Revert, Rename), the documents, the trash, and a
  column *Files*: open a file (a patch, .json or .jfaust, opens as a new document; a Faust file, .dsp, becomes
  a module of the scene), download the scene as a .jfaust (precompiled or not), the examples (small, big,
  multichannel, modulation). Google Drive and the scenes of the former local storage are no longer offered.
- **The context menu of the stage** imports a Faust file (.dsp) as a module where it was opened.

## 3.25.0 (2026-11-03)

- **Saturation and folding** (`aanl.lib`), a family of the group *Faust libraries*, with the Cubic Distortion
  and the Transformer of `demos.lib`:
  - *Waveshaper*: nine curves (hard clip, cubic, tanh, arctan, sin arctan, hyperbolic, parabolic, quadratic,
    asinh), computed by the antiderivative method (ADAA) of the first or second order, each kept within
    [-1, 1] but asinh; Drive (dB), Bias (asymmetry: the value of the curve at Bias removed after it, a high pass
    overshot by 53% on the flat tops of a clipped 100 Hz), Mix, Level.
  - *Wavefolder*: triangle or sine, first or second order, with Damping.
  - Measured: the slopes at 0 (1; 1.5 cubic, 2/pi arctan, 2 quadratic) within 0.05 dB; the aliases of a hard
    clip of a sine at 4987 Hz driven by 24 dB, -11.1 dB of the power through the curve, -18.1 dB at the first
    order, -22.3 dB at the second; the folds of a sine of amplitude 3 (6 zero crossings a period).
  - Measured in the library, in single precision: the antiderivative of `aa.tanh1`, log(cosh(x)), overflows
    beyond |x| = 89 (driven by 48 dB, a 5 kHz sine came out at 0.58): Drive stops at 36 dB. The second order
    overshoots at low frequencies when driven hard (at 50 Hz: 1% at 24 dB, 6% at 30 dB, 44% at 36 dB for
    arctan); the first order stays within [-1, 1].
- **Delays and modulation**, a family with the Flanger Stereo, the Phaser Stereo and the Tape Stop of
  `demos.lib`: *Echo* (`ef.echo`), *Delay* (`de.fdelay` with feedback: fractional, it glides when Time moves),
  *Flanger*, *Phaser* (2, 4 or 8 notches), *Vibrato* (a delay swept so that the pitch rises by Depth cents:
  D = (2^(c/1200) - 1)/(2 pi f)), *Pitch Shifter*, *Granular*, *Dimension Expander* (stereo).
  - Measured: the echoes at k Time, Mix x Feedback^k; the fractional delay shared between two samples; the
    notches of the flanger at odd multiples of 1/(2 Delay) (multiples of 1/Delay inverted); the notches of the
    phaser (2, 4, 8); the vibrato within 5% of its depth in cents, up and down (2 - 2^(c/1200)); the pitch
    shifter at its interval within 2 cents, the original more than 120 dB down; the granulator as the delay of
    Position within 1e-3; the dry sound of each at Mix 0.
  - Measured in the library: `ef.transpose_windowed` with four taps cancels for good the frequencies at odd
    multiples of 2 SR / w (with a window of 50 ms, every 80 Hz from 40 Hz: a sine at 440 Hz came out at
    -119 dB). With two taps none is lost (-3 dB at worst, on average): the Pitch Shifter uses two, the
    Granular three (its shifted grains are offset in the same way).
- The family *Effects* keeps the Vocoder.

## 3.24.0 (2026-11-02)

- **Drums and voices of `synths.lib`**, a family *Drums and voices* of the group *Faust libraries*: Kick, Clap,
  Hi-Hat, Pop Drum, Additive Drum (the modes of a membrane or of a bar), Comb String, Dub Synth, Saw Trombone.
  - A *Gate* button: a clock or a sequencer drops its gate on it (⇐ drive) and plays it.
  - *Freq* in Hz, transposed by *Pitch* (0.1 per octave): a sequencer dropped on Pitch plays the notes from
    the frequency set.
  - Times in ms on a log scale.
  - Measured: each sound silent before its gate and after its release; the kick, the pop drum, the string,
    the dub synth and the trombone at their frequency within 5 cents, transposed by Pitch; the kick from up
    to five times its frequency, its linear envelope silent at Attack + Decay; the modes of the additive
    drum; the decay of the string within 10% of the Decay asked; the clap and the hi-hat brighter with Tone.
  - The string's Decay is its time to -60 dB: `sy.combString` takes a time constant per period in ms (its doc
    says a T60 in seconds), which the module computes, 1000·Decay·f/(6.91·SR). The pop drum's level, which
    grows with its frequency (0.014 at 50 Hz, 0.3 at 1 kHz), is evened by 1500/f; the hi-hat (1.29 at its top,
    from the resonance of its filter) is scaled by 0.75.
- **Analyzers of `analyzers.lib`: a sound turned into control signals**, in the family *Analysis*:
  - *Pitch Tracker*: the pitch of the sound (0.1 per octave from C4) and a gate. `an.pitchTracker` ripples at
    the frequency of the sound (100 cents at 220 Hz with 20 ms); smoothed twice more in Hz, before the
    logarithm, its pitch is within 1 cent from 110 to 880 Hz, sine or sawtooth, with a ripple under 2 cents.
    The gate closes when the level falls below the threshold or the sound stops (1.5 periods without a zero
    crossing), and the pitch is held at its value two periods before: a stopped sound would otherwise leave
    the tracker falling for as long as the level takes to fall (measured: a pitch held 6060 cents off).
    End to end: a sine at 440 Hz tracked plays a VCO at 440 Hz within 5 cents.
  - *Spectral Centroid*: the brightness, as a pitch (a sine at its frequency within 10 cents, a white noise
    at SR/4); *Zero Crossings*: 2f/SR for a sine, 0.5 for a white noise; *RMS Level*: the level in dB, from the
    floor (0) to 0 dB (1), within 0.002.
- The fourth order of `an.pitchTracker` loses a sawtooth from 440 Hz (it falls to about 38 Hz): the module
  uses the second order.

## 3.23.1 (2026-11-02)

- **The Diode Ladder at -3 dB at its cutoff, whatever the resonance.** `ve.diodeLadder` placed its -3 dB
  frequency at 0.075 of the frequency asked for Q = 0.707, 0.45 for Q = 5, 1.0 for Q = 20: turning the
  resonance moved the cutoff by almost four octaves. Its analog model, read in its code, is
  H(s) = 1/(D(s) + k), D(s) = 8s⁴ + 32s³ + 40s² + 16s + 1 (the four stages coupled; self oscillation at
  k = 17 and 0.707 of the frequency of the stages, as the code says). The module solves |D(jω) + k|² = 2(1 + k)²
  (a quartic in ω², one positive root, by bisection) and tunes the stages so that the -3 dB frequency is the
  cutoff (bilinear transform: tan(πf/SR) scaled by 1/ω). Measured: within 4 cents from 50 Hz to 15 kHz, Q from
  0.707 to 20; the peak of the resonance at 0.674 of the cutoff for Q = 20, 17.7 dB above the gain at 0 Hz.
- **A typo of the library corrected in the module**: the feedback through the second stage of
  `ve.diodeLadder` uses `SG3` where the derivation has `SG2` (defined in the function, never used); it detunes
  the filter as the feedback rises (up to 280 cents at 10 kHz). Corrected, the filter is the bilinear transform
  of its analog model within 4 cents. The feedback of the module depends on Q alone (the library lowers it
  above 5 kHz, by (17 - nf¹⁰·9.7)): a bilinear transform keeps the filter stable below k = 17 (k = 13.5 for
  Q = 20); tested at 20 Hz, 1 kHz and 20 kHz, and with a cutoff swept over 8 octaves at 50 Hz.

## 3.23.0 (2026-11-02)

- **22 filters, equalizers and pedals of the Faust libraries** (`filters.lib`, `vaeffects.lib`) as modules, in
  three families of the group *Faust libraries*:
  - *Filters*: SVF (nine responses: low pass, band pass, high pass, notch, peak, all pass, bell, low and high
    shelves), Resonant, Butterworth (orders 1, 2, 4, 8), Elliptic (3rd and 6th order), Moog Ladder, Diode
    Ladder, Korg 35, Oberheim, Sallen-Key, Notch, DC Blocker;
  - *Equalizers and crossovers*: Low Shelf, High Shelf, Peak EQ (constant Q), Linkwitz-Riley crossovers 2, 3
    and 4 ways (outputs named low, mid, high), Spectral Tilt (in dB per octave);
  - *Pedals*: Klon Centaur, Fulltone OCD, MXR Phase 90, Auto Wah.
  The demos of these libraries join them (Moog VCF, TF2 Filter; Parametric EQ, Filter Bank; Crybaby, Wah4):
  the family *Filters and EQ* is replaced by the three.
- **An interface made for music**: *Cutoff* in Hz on a log scale (an LFO or an envelope moves it in octaves);
  a *Pitch* slider on each filter (0.1 per octave) for the keyboard tracking, as on the VCF; *Q* on a log
  scale; gains in dB; the responses and orders in menus; no smoothing (a modulation passes as is). The
  filters of `vaeffects.lib` take a normalized frequency: the cutoff is converted, `log10(fc/20)/3`.
- **Frequency responses measured offline** (impulse responses, `tests/library/filters.test.ts`): -3.01 dB at
  the cutoff (SVF, Butterworth at every order, |H|² = 1/(1+Ω^2N) within 0.05 dB), Q at the cutoff of the
  resonant low pass, -0.2 dB at the edge of the elliptic passband, -12.04 dB at the cutoff of the Moog ladder
  without feedback (the conversion to the normalized frequency), -6.02 dB at each crossover of the
  Linkwitz-Riley bands and their sum flat within 0.01 dB, the slope of the spectral tilt within 0.1 dB per
  octave, the cutoff following the pitch (the same impulse response).
- Measured on the way, in the libraries: the Moog ladder at Q = 20 resonates at 942 Hz for a cutoff of 1000 Hz;
  the diode ladder amplifies a small signal by 43 dB (the saturation of its input) and its cutoff lies well
  below the frequency asked (-30 dB at fc relative to its passband, a resonance at 590 Hz for 1000 Hz); the
  high pass of the Korg 35 falls by 6 dB per octave only far below its cutoff.

## 3.22.0 (2026-11-02)

- **52 modules taken from the Faust libraries**, in a group *Faust libraries* of the library: the functions of
  `demos.lib` and `physmodels.lib` that are complete processes with their interface. Reverbs (9: Dattorro,
  Freeverb, Greyhole, JPverb, KB ROM, Reverb Tank, Spring, Vital, Zita Light), dynamics (3), filters and EQ (6),
  effects (6), oscillators and noises (7), physical models (20: flute, clarinet, brass, violin, guitars,
  Karplus-Strong, marimba, djembe, formant voice, six bells, Pink Trombone, blower), analysis (1). Of the 78
  candidates, 72 compile; left out: those that need constant parameters or overflow the compiler (6), the
  demos of sensors (5) and of tests (2), the duplicates.
- **A MIDI instrument plays as the VCO**: its `freq` widget (Hz) is replaced, by Faust's widget modulation,
  by a *Pitch* slider, 0.1 per octave from C4; a sequencer drops its pitch on it (+ add) and its gate on the
  `gate` button. Tested: the module gives the signal of the instrument set at that frequency (identical for 8
  instruments, within 6e-6 for the others); end to end, a guitar played by a sequencer sounds as a guitar whose
  Pitch is set by hand.
- Measured on the way, in the libraries themselves: with their default settings the flute overblows, the brass
  sticks at 1959 Hz, the violin plays an octave up at C4; the guitar model is in tune at 48 kHz but 12 to 23
  cents low at 44.1 kHz.
- **Pitch sliders: a step of 0.0001** (1.2 cent; it was 0.001, 12 cents) on the VCO, the VCF and the
  instruments.
- Generated by `npm run faustlib-modules` (`scripts/build-faust-library-modules.mjs`, from
  `scripts/faust-library-modules.mjs`, with the summaries of the documentation of the libraries); a test checks
  that they are up to date.

## 3.21.0 (2026-11-02)

- **Knobs** for `[style:knob]` (170 widgets of the library declare it): the label above, the knob, the value below.
  A vertical drag turns it, 200 px for the whole range (2000 with Shift); a double click sets it back to its
  initial value. The slider, hidden, stays the state (saving, undo, modulation, accelerometer); its positions,
  a logarithmic scale included, are the angles of the knob, from −135° to 135°.
- **Rows and tabs**: an `hgroup` lays out its children as a row, wrapped when the module would be wider than
  520 px; a `tgroup` as tabs, one per child, titled with its label. The tab chosen is kept when the interface is
  rebuilt (a recompilation); not saved.
- **Modulation ports of the widgets in a row**: on the top left corner of their widget (on the edge of the
  module, the ports of a row would be on top of one another); a widget in a hidden tab has its port on the title.

## 3.20.0 (2026-11-02)

- **The library in one view**, as the modular library was: the families, grouped (*Modular*, then *FaustPlayground*,
  then *My modules*), the modules of the family chosen, the description of the module pointed at. The selector
  Modular / FaustPlayground and the columns of the FaustPlayground library are gone. The FaustPlayground modules
  are in eleven families: harps (8), winds (13), bars and bowls (8), noises and oscillators (11), instruments with
  reverb (26), filters (7), echoes and reverbs (6), modulations (7), level and dynamics (3), spatialization and
  multichannel (9), modulation sources (6). *My modules* is a family, with its renaming and trash in place. The
  family chosen is remembered.
- The catalog (`public/faust-modules/library-catalog.json`, was `modular-catalog.json`) holds all the modules; the
  FaustPlayground ones are put in their families by a table (`scripts/library-families.mjs`), without changing
  their code: their hash, and so the status of the modules the documents use, stays. A test checks that every
  module of the library is in one family exactly.
- The descriptions leave out their lines of punctuation alone (the ":" of the FaustPlayground comments).

## 3.19.1 (2026-11-02)

- **Random: the same *Unipolar* checkbox** as the LFOs: its values in [0, 1] instead of [-1, 1] (the slider of
  the widget it modulates is then the minimum).

## 3.19.0 (2026-11-02)

- **LFOs: a *Unipolar* checkbox** (a button with a LED) on the LFO and the Quad LFO of the modulation sources,
  and on the LFO of the modular library (in place of its Polarity menu): the output in [0, 1] instead of
  [-1, 1]. Dropped on a widget (± modulate), a unipolar source moves the value from the slider up: the value set
  on the slider is the minimum of the modulation. Tested from the LFO to the widget: a unipolar square on a
  slider at 0.2 with depth 1 gives [0.2, 1], a bipolar one [0, 1].

## 3.18.0 (2026-11-02)

- **Checkboxes are buttons with a LED**, as on hardware synthesizers: a button without LED is momentary
  (`button`), a button with a LED latches (`checkbox`). Same form as the buttons (centered, half the width of
  the module); a click toggles the LED; the checkbox, hidden in the button, keeps the state (saved, undone).
- **Lit buttons**: a button is lit while it is held down, and while a modulation holds it at 1 (a gate
  driven by a sequencer or a clock lights in rhythm). The LED of a driven checkbox follows the signal.
  A driven button or checkbox keeps its light at full brightness, its label dimmed.
- To know the value a modulation gives a widget, the "drive" circuit adds a hidden bargraph
  (`[driven:<target>][hidden:1]`) that reports it to the interface; bargraphs marked `[hidden:1]` are not
  shown.

## 3.17.1 (2026-11-02)

- **Buttons**: centered on their own row, half the width of the module (at least 96 px), with the same visible
  gaps above and below as between two sliders (about 12 px; they stuck to the next widget). A button driven
  by a modulation is now greyed out, as the other driven widgets (it was not wrapped, so the style missed it).
- **Fix: checkboxes did nothing.** Their label was built but not shown, a click was not listened to, and
  their value was not set in the DSP. A checkbox now shows its label and box on a row, as a slider its label
  and value; a click sets the DSP; its value is saved with the document, restored when it is opened, and
  undone.

## 3.17.0 (2026-11-02)

- **One Scope module, drawn after faustcode's display**, in place of the Scope and Spectrum modules (the
  documents keep the code of the modules they use). Its *View* widget shows the waveform or the spectrum:
  - **waveform**: triggered on a crossing of a *Threshold*, rising or falling (*Slope*), *Trigger* auto (the
    signal is shown even without a crossing) or normal (the last image stays); a grid of 4 × 5 divisions and
    the threshold drawn. The duration shown (*Time*, 1 ms to 5 s) stays: long durations scroll;
  - **spectrum**: an analyser of 8192 points (5.9 Hz at 48 kHz, was 2048); a logarithmic axis with a line per
    semitone and the octaves named (C1…C10), or a linear one (*Scale*); the frequencies written along the axis,
    the levels every 20 dB. **Calibrated**: 0 dB is a sine at full scale (the analyser's Blackman window, of
    coherent gain 0.42, read 20·log10(0.21) = −13.6 dB for it). The **strongest peak** is written (frequency
    refined between bins, note and deviation in cents, level). Each column of pixels shows the maximum of the
    bins it covers, so that a peak keeps its height (faustcode's average of 5 bins in dB lowered it by
    about 10 dB).
- **A grip resizes the display** (and the module), from 160 × 80 to 1600 × 1000; the size is kept in two
  hidden widgets of the module: saved with the document, undone. The canvas is drawn at the pixels of the
  screen (zoom, device pixel ratio): sharp.
- Only the widgets of the view shown are visible.
- The computations are pure functions (`src/Modules/ScopeDraw.ts`), tested apart; end to end, a sine of 0.5 at
  1 kHz reads 1000 Hz, B5 +21¢, −6.0 dB.

## 3.16.0 (2026-11-02)

- **The groups of the code as sections in the interface of a module**: each `vgroup`, `hgroup` or `tgroup` is
  shown with its label above its widgets, a section inside a section set in by a line. No label for the root
  group (the module is wrapped in a group named after it), for a group named as the module (case ignored:
  the library modules repeat it), for the groups Faust generates without label (`0x00`), nor for a group
  whose widgets are all hidden. The layout is computed apart (`src/model/UILayout.ts`, tested); a later step
  will lay out `hgroup` as rows and `tgroup` as tabs.
- **Fix: number entries (`nentry`) were not shown at all**: they are number fields now, the value typed kept
  in the range of the widget; a hidden slider stays their state, as for menus (saving, undo, modulation).
- `vslider` is shown horizontal, as `hslider`: the modules are a column of widgets.
- `[tooltip:...]` is the tooltip of a widget or a section; `[hidden:1]` hides a widget, which keeps its value.
- Bargraphs stay in their group, at their place among the widgets.

## 3.15.0 (2026-11-02)

- **Alignment guides**, as in Faust DAW (for its clips, on the time axis), in two dimensions: while modules
  are dragged, their left and right edges are compared with the left and right edges of the other modules
  (the physical input and output included), their tops and bottoms with the tops and bottoms. Within 4
  screen pixels (whatever the zoom), the dragged group is pulled onto the nearest coincidence, on each axis
  independently; every coincidence reached is shown as a thin line from the dragged module to the aligned
  one, slightly beyond both. A left edge may meet a right edge: two modules then sit side by side. With a
  selection, each dragged module counts, and the group moves as a block. Alt while dragging: no magnetism.
- The computation is a pure function (`src/view/Alignment.ts`), tested apart; end to end, a real drag.

## 3.14.0 (2026-11-02)

- **A context menu on the modules**: a right click acts on the selection (the module alone if it is not
  part of it): copy, cut, paste, duplicate, duplicate without the incoming cables, **unplug** (remove all the
  cables of the modules, audio and modulation: their modulations go with their sources), minimize or
  expand, delete. On the physical input or output, unplug only. On the empty stage: paste there, select all.
- **Copy, cut and paste**: Ctrl/Cmd-C, X, V, and from the menu. The copied modules keep their code, settings
  and modulations, with the connections between them (not those to other modules: a modulation whose source
  was not copied is left out). They are put in the system clipboard as a patch file, so that they can be
  pasted in another document or another tab; pasted at the pointer (Ctrl/Cmd-V) or where the stage was
  right-clicked, they become the selection. One undo removes a paste.
- **Shortcuts**: Ctrl/Cmd-A selects all the modules, Delete (or Backspace) deletes the selection.

## 3.13.0 (2026-11-02)

- **Duplicate modules**: ⧉ in the title bar of a module (the selection, if the module is part of it), or
  Ctrl/Cmd-D on the selection. The copies keep the code, the settings (modulation depths included) and the
  modulations of their originals, 40 px down and to the right, and become the selection (Ctrl/Cmd-D again
  makes another copy). The connections between the duplicated modules are duplicated, and the cables coming
  from other modules too (audio inputs, modulation sources), so that a copy is fed as its original; the
  cables going out are not (the copy would double their signal). Ctrl/Cmd-Shift-D leaves out the cables from
  outside; a modulation left without a source is then not duplicated. One undo removes the whole duplication.

## 3.12.1 (2026-11-02)

- **Fix: the deviation of a ~ port (linear FM) and the amount of a + port (pitch) could not be set.** The
  vertical drag was only taken on the ports of ± modulations, while the cursor and the tooltip of the
  ~ and + ports offered it. It is now taken on every port whose mode has a depth (±, +, ~).

## 3.12.0 (2026-11-02)

- **Crossfade when the DSP of a module is replaced**, as in Faust Live: new code, a modulation added or
  removed. The new node is fed by the same inputs and feeds the same outputs through its own gain; after
  20 ms (the parameters recalled on the new DSP reach its processor), the old one fades out and the new one
  fades in, linearly, in 50 ms; the old DSP is then disconnected and destroyed. The wires do not change: the
  other modules do not notice. A second replacement during a crossfade fades from where it is.
- **Fix: a modulation added to a module could cut its sound downstream for one render quantum** (128
  samples, about one time in six). The audio graph rebuilt both the inputs and the outputs of the module,
  rewiring the modules downstream, and Web Audio could render between the removal of a wire and its
  replacement. Only the side that changes is now rebuilt.
- Tests: the crossfade rendered by Web Audio (a linear ramp without a step, the inputs kept, a second
  replacement, the old node retired); end to end, a probe downstream of a module that gets a modulation
  sees every sample (30 runs out of 30, against about one failure in six before the fix).

## 3.11.1 (2026-11-02)

- **Adding a module no longer cuts the sound.** Inherited from FaustPlayground, each compilation suspended
  the AudioContext and resumed it 500 ms after the end of the compilation (a workaround for an old Firefox
  bug), so adding a module from the library, a file or a drop, or recompiling a module, silenced the whole
  scene for the compilation time plus half a second. With AudioWorklet nodes the compilation (main thread)
  does not block the audio (AudioWorklet thread): the context is no longer suspended. A compilation no
  longer unmutes a scene muted by the user either.
- Test: a probe after a constant module checks that adding a module and a modulation leaves the context
  running, and that not a sample is lost or changed.

## 3.11.0 (2026-11-02)

- **SineVCO**, the simplest oscillator of the modular library: a frequency in Hz (log scale) and a gain.
  Two of them make **classic FM**: the output of one dropped on the *Freq* of the other.
- **A new modulation mode, "~ linear FM"**, for the sliders declaring `[mod:lin]`: w·(1 + D·m), the deviation
  D from −10 to 10, 1 by default, bounded to [−max, max]. With a sine modulator of gain g at fm, the index is
  I = D·g·fc/fm, the mean frequency stays fc, and the frequency goes through zero (the phase turns
  backwards) instead of being clipped. The exponential ± of the frequency sliders could not do classic FM:
  the pitch drifted up with the depth (+92 cents for an excursion of 0.1 at 440 Hz), the excursion
  depended on the position of the slider, and the frequency stopped at the minimum of the slider.
- **`[mod:...]`**: a slider declares its modulation mode, `lin` or `add` (as `[unit:pitch]`).
- The depth of a modulation port covers the range of its mode (±10 for the deviation, the same drag).
- Tests: the spectrum of two SineVCO against Chowning's, fc ± k·fm with the amplitudes |J_k(I)|, within
  5·10⁻⁴ for an amplitude of 0.5, through zero included; end to end, the sidebands in the application.

## 3.10.0 (2026-11-02)

- **Port names on the scene**: the names a module declares (`declare inlets "audio";`,
  `declare outlets "sine; triangle; saw; square";`) are written inside the module, on the row of their port:
  inputs from the left edge, outputs from the right edge, each on at most half the width (ellipsis beyond,
  the full name in the tooltip). A name that is only the number of its port (the inputs "1; 2; 3; 4" of the
  Mixer) is not repeated. The labels let the pointer through, and stay when the module is minimized.
- The tooltips of the ports are translated ("entrée 3 : saw").

## 3.9.0 (2026-11-01)

- **The modular library is driven by widget modulation**: a port for the signal a module transforms, a
  setting for everything that controls it. The modules get a complete interface, played by hand and driven
  by the cables released on their settings:
  - **VCO**: no input; *Pitch* (0.1 per octave), *Octave*, *Tune*, *FM* (octaves), *Width*;
  - **VCF**: an audio input; *Pitch* moves the cutoff (keyboard tracking);
  - **VCA**: an audio input; an envelope released on *Gain* opens it;
  - **ADSR**: a *Gate* button; **LFO** and **Clock**: a *Reset* button;
  - **Sequencer**: *Clock* and *Reset* buttons (a press advances one step);
  - **SampleHold**: a *Trigger* button.
- **A new modulation mode, "+ add"**, for the pitch sliders (`[unit:pitch]`): w + A·m, the amount A from
  −1 to 1, 1 by default. The slider transposes, the signal is a pitch added to it, in tune whatever the
  position of the slider, as the knob and the 1 V/oct input of an oscillator; the amount is the keyboard
  tracking of a filter. The ± mode could not do it: its excursion depends on the position of the slider.
- **No smoothing** on the settings of the modular library: a modulation replaces the widget, and `si.smoo`
  after it (a 7 Hz low-pass) removed audio-rate FM and made the notes of a sequencer glide.
- Widgets ordered by two-digit prefixes in the Sequencer (Faust compares the `[n]` prefixes as strings).
- The tests render the modulations through the effective code of the application: pitch added within
  1 cent, audio-rate FM (sidebands), driven gates, clocks and triggers; the sequenced voice of the
  end-to-end test is patched with modulations.

## 3.8.0 (2026-11-01)

- **A modular library** (`Documentation/MODULAR-LIBRARY.md`), organized as [ModularGrid](https://modulargrid.net)
  organizes Eurorack modules, by function. A first voice of twelve modules: **VCO** (four waveforms, V/oct
  and FM inputs), **Noise** (white, pink), **VCF** (low, band or high pass, cutoff following a pitch),
  **VCA** (linear or exponential), **ADSR**, **LFO** (four shapes, bipolar or unipolar, reset), **Mixer**,
  **Offset** (attenuverter, offset, transposition in semitones), **Clock** (tempo, division, reset),
  **Sequencer** (eight steps of pitch, rests, length, reset), **Quantizer** (five scales, tonic),
  **SampleHold** (input or noise).
- **Common signal conventions**, the voltages of a rack divided by 10: audio and bipolar CV in [-1, 1],
  unipolar CV in [0, 1], **pitch 0.1 per octave, 0 = C4 (261.63 Hz)**, gates and triggers 0/1 (high
  above 0.6, low below 0.4, triggers on the rising edge). The parameters are not CV inputs: any widget is
  modulated by releasing a cable on it.
- **Library menu**: a selector, *Modular* or *FaustPlayground*. The modular library shows families of
  functions, their modules, and the description of the module pointed at (its functions, ports and
  description); *My modules* stays next to either. The catalog (`public/faust-modules/modular-catalog.json`)
  is built from the declarations of the modules by `npm run library-index`, and checked by a test.
- **Port names**: a module declaring `declare inlets "V/oct; FM";` and `declare outlets "...";` names its
  ports in their tooltips.
- **Fix: a module whose inputs were not connected computed nothing** (an oscillator without pitch input, a
  clock without reset input stayed silent): Web Audio then gives the Faust node an empty input, which
  faustwasm skips. Every module input now also receives a shared silent source.
- Sliders with an integer step show integers ("8", not "8.0").

## 3.7.0 (2026-11-01)

- **Menus and radio buttons in the library**, where a slider chose among named options:
  - LFO, Shape: a menu (sine, triangle, square, saw);
  - SNoiseS, Noise Type: a menu (mute, pink, white), as the code reads it (the tooltip of Pink Noise
    Volume said the opposite and is removed);
  - Modulations (effect), Modulation Type: a menu named after `instruments.lib` (by the input, by the
    averaged input, by the squared input, by a sine at the modulating frequency, by a sine at the
    frequency), instead of radio buttons labelled 0 to 4;
  - TibetanBowl, TibetanBowlMulti, STibetanBowl, STinkle, Play: radio buttons (bow, strike).
  The accelerometer mappings of these sliders are kept. The ON/OFF sliders and the Instrument Hand
  sliders stay sliders (a switch and a position, not choices).
- The descriptions of LFO, ADSR and Clock no longer mention the palette (removed in 2.9.0).
- The examples are built again with the current library (and the positions of the physical modules).
  In the documents made before, the instances of the modules changed become user modules that keep their
  code, with an update (↑) to the new library module.

## 3.6.0 (2026-11-01)

- **Zoom and move the stage**, for large scenes: Ctrl/Cmd + wheel (or pinching a trackpad) zooms around
  the pointer, from 20% to 300%; the wheel alone moves the stage; in the header, − and + zoom around the
  center, the percentage goes back to 100%, ⤢ fits the scene in the window (at most 100%). The cables,
  the physical and the Faust modules are in one stage, zoomed and moved together (`#stage`,
  `Scene.setView`, `zoomAt`, `fit`, `toStage`); the background grid follows. The coordinates of the
  cables, of the dragged modules, of the modulation ports and of the modules dropped from the library
  take the zoom into account. The view is not a change of the scene: no step of the history, not saved
  with the document.

## 3.5.0 (2026-11-01)

- **Displays of signals.** The bargraphs of a module (`hbargraph`, `vbargraph`) are shown, refreshed at
  each frame from the values the DSP reports: any Faust module can measure what it wants. A module that
  declares `declare display "scope";` or `declare display "spectrum";` shows an oscilloscope or a spectrum
  of its output. `src/Modules/Displays.ts`.
- **Display**, a new column of the library, with pass-through modules to insert anywhere: **Level**
  (RMS and peak in dB), **StereoLevel**, **Value** (the value of a control signal), **Scope** (its
  **Time** slider sets the duration shown, from 1 ms to 5 s: triggered on a rising zero crossing for
  short durations, scrolling for long ones), **Spectrum** (dB on a logarithmic frequency axis).
- The menu of a `[style:menu{...}]` widget keeps its look once a choice is made (the generic style of
  the focused selects of the menus repainted it), and gives the focus back to the stage.

## 3.4.0 (2026-11-01)

- **Logarithmic sliders** (`[scale:log]`), as in faustcode and the Faust UIs: equal moves of the slider
  give equal ratios of the value (the middle of 0.01..20 Hz is √(0.01·20) ≈ 0.45 Hz, not 10 Hz). Only for
  positive ranges (0 < min < max): the values are then always > 0, rounded to the step of the widget and
  kept in [min, max]; with min ≤ 0 the logarithm is undefined and the slider stays linear.
- The conversions between the position of a slider and its value are in one place
  (`src/model/SliderScale.ts`): the display, the callback of the slider, menus and radio buttons, and
  the accelerometer use it. A value set by the program (recall, undo and redo, the depth of a
  modulation) is applied as it is and the position only shows it, so that a logarithmic slider keeps
  exact values (`setControlerValue`).
- Modulating a `[scale:log]` widget was already exponential (in octaves), like `[unit:Hz]`.

## 3.3.0 (2026-11-01)

- **Menus and radio buttons**: a slider with `[style:menu{'sine':0;'triangle':1}]` is shown as a menu,
  and one with `[style:radio{'off':0;'on':1}]` as radio buttons, as in faustcode and the Faust UIs. The
  slider stays, hidden, as the state of the widget: saving, recall, undo and redo, modulation and the
  accelerometer work as for any slider, and the menu or the buttons follow its value (the nearest
  choice). The labels are read as the compiled JSON gives them (`menu{-sine-:0;...}`).
  `src/model/WidgetStyle.ts` (`choicesOf`), `FaustInterfaceView.addChoices`; tests
  `tests/model/widget-style.test.ts` and "widget styles" in `tests/e2e/app.test.ts`.

## 3.2.1 (2026-11-01)

- **faustcode and faustmodular use the same compiler and Faust libraries**: faustcode 0.14.0 moves from
  libfaust 2.84.3 to 2.90.19 (faustwasm 0.19.6), the version of faustmodular; 47 of the 53 `.lib` files
  differed. faustcode now announces its version of libfaust in its ready message, and faustmodular warns
  (once) when it differs from its own (`FaustcodeLink`, `faustcodeLibfaustMismatch`).
- faustcode 0.14.0 also drops its signals and tasks views: libfaust 2.88 to 2.90 fails on an assertion
  (`sigtyperules.cpp:209`) when drawing the signals graph of any recursive program
  (`process = _ : + ~ *(0.5);`).

## 3.2.0 (2026-11-01)

Phase 2 of the documents: **user modules** (`Documentation/DOCUMENT-SPEC.md`).

- **My modules**, a sixth column of the library, lists the user modules: double click (or drag) adds an
  instance of the latest version; ✎ renames in place; ✕ moves to the trash (the Documents menu restores
  them; the documents using a module do not change).
- **The status of a module follows from its code.** The index of the library
  (`public/faust-modules/library-index.json`, rebuilt by `npm run library-index` and checked by a test)
  gives the hash of each library module and of its past versions found in the git history. An instance
  whose code is in the library is a library module; any other code belongs to the user module that has it
  as a version, or a user module is created for it, named after the instance: a `.dsp` file dropped on the
  stage, a module of an older patch, an older version of a library module.
- **An edit in faustcode is a version**: editing a library module creates a user module (named like it)
  whose first version is the new code; editing a user module adds a version to it.
- **Instances are pinned to a version.** An instance of an older version shows **↑** in its title bar:
  a click updates it to the latest version (or, for an older version of a library module, to the current
  library module), as an edit, undone by Ctrl/Cmd-Z.
- The codes of the user modules' versions are never collected. User modules live in
  `modules/<id>.json` of the documents' storage, shared by all the documents.
- `src/documents/DocumentStore.ts` (user modules), `Documents.statusOf`, `codeEdited`, `updateInstance`,
  `moduleCode`; `DocumentFormat.storedCode`; `scripts/build-library-index.mjs`. Tests:
  `tests/documents/documents.test.ts` (user modules), `tests/library/library-index.test.ts`,
  `tests/e2e/documents.test.ts`.

## 3.1.1 (2026-11-01)

- **Fix: undo moved the microphone and speakers modules to the top left corner.** Their position was not
  recorded in the patch model when they were created (it stayed at (0, 0) until they were dragged), and
  undo, redo and the reopening of a document put them back there. They are now recorded where the page
  shows them. A position (0, 0) in a document or a patch file (saved before this fix) is ignored, and a
  restored position is kept inside the window.

## 3.1.0 (2026-11-01)

- **Default depth of a ± modulation: 0.5** (half the way from the slider to its bounds), instead of 1. A
  double click on the modulation port sets it back to 0.5.
- **A widget remembers its depth**: when its modulation is removed (its last cable) and the widget is
  modulated again, by the same source or another, the depth chosen before is used again. The remembered
  depth is saved with the module's parameters (documents, patch files), unless it is the default one, so
  that a modulation made and undone leaves the module as it was. `Modulation.DEFAULT_DEPTH`,
  `isDepthAddress`, `Scene.moduleParams`.

## 3.0.0 (2026-11-01)

Phase 1 of the documents (`Documentation/DOCUMENT-SPEC.md`).

- **The scene is a document, persistent in the browser.** It is saved in the Origin Private File System
  (OPFS; the localStorage when the browser cannot write OPFS files from the page). Every step of the
  history (and every undo or redo) writes the document's **working copy**; **Save** (Cmd/Ctrl-S) makes it
  the **committed copy**. A dot ● after the name in the header marks a document that differs from its
  committed copy; a change undone back to it removes the dot. Closing the tab loses nothing: the next
  start reopens the last document as it was, working copy included.
- **Documents menu**: the open document (name, New, Save, Save as, Revert to saved, Rename), the list of
  the documents (a click opens one; Duplicate, Delete), and the trash (Restore, Empty the trash). Names
  are unique (`Name 2`, `Name 3`...). One document per tab. A click on the name in the header opens
  the menu.
- **Opening never replaces a document**: a file, an example or a Google Drive scene opened becomes a new
  document; the open one keeps its copies. The question "replace the modified scene?" is gone. A new
  blank document nobody used is replaced rather than kept.
- **Document format 4** (`src/documents/DocumentFormat.ts`): the codes are replaced by the SHA-1 of the
  user's code (without the group faustmodular wraps it in), kept once in a store of codes shared by all
  the documents; the codes no document references are collected at start. A document also records the
  version of libfaust, the environment of the Faust libraries it was written with (the `.lib` files,
  stored once by hash), and the version of the code generator, so that it can be preserved
  (phase 4). The positions of the physical input and output are restored.
- **Migration**: the scenes saved in the localStorage (key `FaustPlayground`) become documents at the
  first start, converted when first opened; the old key is removed after at least 7 days and 2 starts.
  The local sections of the Load and Save menus are removed (the documents replace them).
- `src/documents/`: `FileStore` (OPFS, localStorage, memory), `DocumentStore` (index, copies, trash, codes,
  environments, collection), `Documents` (the scene as the open document), `Environment`;
  `src/Menu/DocumentsPanel.ts`; `Scene.describePatch`, `Scene.replaceScene`; the history announces each
  state reached (`settled`). Tests: `tests/documents/` (store and controller with a simulated scene),
  `tests/e2e/documents.test.ts` (reload, Cmd-S, undo, revert, save as, menu, migration).

## 2.11.0 (2026-11-01)

- **Undo and redo of every change**: modules added, removed, moved or recompiled (code edited in
  faustcode), connections and disconnections, modulations and their depth, parameter values. Ctrl/Cmd-Z
  undoes, Ctrl/Cmd-Shift-Z (or Ctrl-Y) redoes; two buttons ↶ ↷ in the header do the same. The history
  records a state of the scene once it is quiet (400 ms): a slider dragged or a group of modules moved is
  a single step. Undo and redo change only what differs (a parameter value recompiles nothing; a module
  is recompiled when its code or its modulations differ; a removed module is created again with its id,
  parameters and connections). Opening a patch starts a new history. `src/Scenes/History.ts`,
  `Scene.captureSnapshot`, `Scene.restoreSnapshot`.
- **Selection of several modules**, moved together: Shift (or Ctrl, Cmd) and click adds a module to the
  selection or removes it; dragging on the empty stage draws a rectangle that selects the modules it
  touches; a click on the stage clears the selection. Selected modules have a mint outline.
- The microphone and speaker icons are centered in their modules.
- Cables are thicker (5 px, modulation cables 4 px): easier to click to delete them.

## 2.10.1 (2026-11-01)

- The coloured bar to the left of a modulated slider is removed: its modulation port already shows it.
- The ports of the physical input (microphone) and output (speakers) modules are centered vertically;
  these modules grow only when their ports need more room than their icon.

## 2.10.0 (2026-11-01)

- **FaustPlayground (extended) is renamed faustmodular**, in lower case like faustcode. The header shows
  the name followed by the version, `faustmodular 2.10.0`, read from `package.json` (`src/Version.ts`),
  as are the page title, the console and the comment heading the exported Faust code.
- faustcode is opened with `?link=modular` in a window named `faustcode-modular` (faustcode 0.13.1,
  which still accepts `?link=playground`). faustcode 0.13.2 fixes two races found by the end-to-end test:
  clicking ENTER while its welcome page still prepared the showcase replaced the linked session.
- Kept for compatibility: the patch format identifier `faustplayground-patch`, the local storage key
  and the Google Drive folder `FaustPlayground` (the scenes already saved stay listed), and the console
  access point `faustPlayground` (now also `faustmodular`).

## 2.9.0 (2026-11-01)

- **Audio ports on the sides again**, in a zone at the bottom of the module, under its last widget:
  inputs astride the left edge, outputs astride the right edge, numbered from the top. The modulation
  ports keep the left edge above, at the height of their widgets. Cables leave the outputs to the right
  and reach the inputs from the left.
- **The pencil is in the title bar** of the module, and opens the code in faustcode. The integrated
  editor (`</>`) is removed: faustcode is the only editor.
- **The modulation palette is removed**: a single mode per kind of widget (2.8.0) left nothing to choose.
- The GRAME logo and the credit line at the bottom left are removed.

## 2.8.0 (2026-10-31)

- **One modulation mode per kind of widget, no palette.** Releasing a cable on a slider modulates it
  with ± (from the slider value, 2.7.0); on a button or a checkbox, the signal drives it. The effect of
  the former "× scale" is obtained with the slider at its minimum and a unipolar signal (the depth sets
  the level, like a VCA), the effect of "→ drive" with the slider at its minimum and a depth of 1 (a
  signal from 0 to 1 covers the whole range). To be evaluated in use.
- Patches saved with "scale" or "drive" on a slider still load and play as before; these modes are no
  longer offered.
- The modulation example uses ± on the volume: slider at 0, depth 0.75, the ADSR envelope opens it.
  The precompiled examples are rebuilt with libfaust 2.90.19.
- Test of the export with modulations: the tolerance accounts for the phase drift of an oscillator whose
  frequency is modulated (float32 rounding of its frequency, integrated over time).

## 2.7.0 (2026-10-31)

- **± modulate now starts from the slider value.** With u = depth · signal, bounded to [−1, 1]: u = 0
  leaves the slider value, u = 1 reaches the maximum of the widget, u = −1 its minimum, linearly in
  between (w + u·(max − w) going up, w + u·(w − min) going down). The depth sets the excursion around
  the current value; negative, it inverts it. Frequencies follow the same rule in octaves
  (w·(max/w)^u, w·(w/min)^u). Before, ± added depth · signal · (max − min)/2 and clipped, which lost
  part of the excursion when the slider was near a bound.

## 2.6.1 (2026-10-31)

- Dependencies updated (`npm audit`: 0 vulnerabilities): Vite 8.3.5 (several advisories of its dev
  server and of launch-editor), source-map-js 1.2.2 (denial of service), faustwasm 0.19.6 with
  libfaust 2.90.19.
- libfaust 2.90.19 fixes the `-ftz 2` defect found in phase 4 (a recursion driven by a constant gave
  zeros): `tests/faust/ftz.test.ts` is now a regression test, and all the 90 library modules render the
  same signal with `-ftz 2` as without. The application keeps `-ftz 1`.
- Not updated: Playwright stays at 1.63 (its Chromium is the one installed in the development
  environment), TypeScript 7
  and `@types/node` 26 are major versions, left for a separate step.

## 2.6.0 (2026-10-31)

- **Confirmation before replacing a modified scene.** The scene keeps track of its changes since it was
  opened or saved: modules, connections, positions, code, modulations (patch events) and slider values.
  Opening another patch then asks "The current scene has been modified since it was last saved. Replace
  it anyway?"; cancelling leaves the scene as it is. Saving (download, local storage, Google Drive)
  clears the mark; an empty scene never asks.
- Theme: dialogues above the open menu, menu buttons, fields and file chooser in the dark look.

## 2.5.0 (2026-10-31)

- **New look, close to faustcode** (`css/Theme.css`, loaded last): charcoal stage with a faint grid,
  night-blue module panels with 8 px corners, titles in small letter-spaced capitals, mint accent, pills
  for the menu buttons and the patch name, values in monospace chips. Audio inputs are mint, outputs
  coral, everything about widget modulation amber. The colours are CSS variables (`--fp-…`).
- **Opening a patch replaces the scene**, as opening a document replaces another (it used to add the
  patch to the scene). The file is read whole first: a file that cannot be read leaves the scene as it
  is. `Scene.clearScene` empties the scene, connections between the physical input and output included.

## 2.4.0 (2026-10-31)

- **Editing in faustcode**: the pencil of a module opens its code in
  [faustcode](https://github.com/orlarey/faustcode) (syntax highlighting, completion, errors at their line,
  block diagram, scope and spectrum, documentation, MCP), in a window reused for all the modules. Each save
  that compiles (Cmd/Ctrl-S) recompiles the module in place: the sound goes on, the slider values, the
  modulations and the connections whose ports still exist are kept. A code with errors stays in faustcode
  and the module keeps playing its last valid version. The windows talk with `postMessage`
  (`src/FaustcodeLink.ts`); the faustcode URL can be changed with `?faustcode=<url>`. This needs a faustcode
  with the playground link (webapp 0.13.0).
- **Integrated editor** (`</>` button), fixed and improved:
  - it shows the user's code only, without the `vgroup`/`environment` wrapping of the module;
  - a code with errors no longer empties the module: its DSP and interface are kept, the editor stays
    open with the text and the errors, numbered as the lines of the user's code;
  - Ctrl/Cmd-Enter or Ctrl/Cmd-S compiles, Escape closes without compiling, Tab indents; monospace font;
  - the scene keeps playing during the compilation.
- Module codes are wrapped with line breaks around the user's code: a final line comment no longer
  comments out the closing brace (`src/model/ModuleCode.ts`).

## 2.3.0 (2026-10-31)

- **Audio ports at the bottom of the modules**, as on modular synthesizers: inputs (green) from the left,
  outputs (red) from the right, astride the bottom edge. The module widens to hold them (up to 32 ports
  per side: their size and pitch decrease beyond 4 and 8 ports). Cables leave and reach these ports
  vertically and hang between modules.
- **Modulation ports astride the left edge**, at the height of their widget: the left edge is now free,
  so the module no longer widens its left margin for them. Modulation cables reach them horizontally.
- **Fine depth adjustment**: drag a modulation port with Shift held for 0.001 per pixel (0.01 without);
  the change is incremental, so Shift can be pressed or released during a drag. The depth slider has a
  step of 0.001.
- The modulation and multichannel examples are laid out for the new ports.
- Fix: loading a patch reset the classes of the controls (accelerometer state), so the hidden depth rows
  of the modulations reappeared under their widget.

## 2.2.0 (2026-10-31)

- **Modulation ports**: each modulation now has its own port, inside the module next to its widget, clear
  of the audio input ports. An icon shows its type (± modulate, × scale, → drive) and, for "modulate", a
  ring shows its depth: the arc length is |depth|, clockwise and orange when positive, counterclockwise
  and blue when negative. Drag the port vertically to set the depth live (no recompilation, 0.01 per
  pixel), double click to set it back to 1. Modulation cables end on these ports; dropping a cable on one
  adds a source. The "depth" control row under the widget is gone.
- The depth of a modulation is named after its widget (`depth_<widget>`) instead of its rank: removing
  another modulation of the module no longer shifts the depths.
- Saved parameter values are those shown by the interface. The values read back from an AudioWorklet node
  (`getParamValue`) may lag behind, e.g. for a value set while the audio context is suspended.

## 2.1.0 (2026-10-30)

Widget modulation: an audio output can now be connected to a widget (slider, button, checkbox) of a
module, as in modular synthesizers. See
[Documentation/widget-modulation/PLAN.md](Documentation/widget-modulation/PLAN.md).

- Drag a cable from an output onto a widget: after a short hover, a palette shows the modulation types;
  release the cable on the one you want:
  - **± modulate** (default): `w + depth · m · (max − min)/2`, kept within the range of the widget; an LFO
    in [−1, 1] at depth 1 sweeps the whole range around the slider. Frequency widgets (`[unit:Hz]`,
    `[scale:log]`) are modulated exponentially, `w · 2^(depth · m · N)`, N being half their range in
    octaves. The depth (−1 to 1) is a small control under the widget, adjusted live;
  - **× scale**: `w · m` (VCA-like);
  - **⇐ drive**: the signal replaces the widget (greyed); the only type for buttons and checkboxes.
- One type per widget; several sources reaching a widget are summed. Deleting the last cable removes
  the modulation.
- The module is recompiled on the fly with Faust's widget modulation (`["label" : circuit -> e]`); the
  sound keeps playing, the parameter values are kept, and the exported program includes the modulations.
- New "Modulation" library category: LFO (sine, triangle, square, sawtooth), Quad LFO, Random (sample and
  hold), Clock (gates), ADSR, Envelope Follower; bipolar sources in [−1, 1], unipolar ones in [0, 1].
- New "Modulation example" in the Load menu.
- Patch files with modulations are saved in format version 3 (still 2 otherwise).
- Fix: after editing the code of a module, its parameter values were applied to the old DSP; they are
  now given back to the new one.
- Fix: loading a patch containing a module with a button or a checkbox failed (the accelerometer
  settings of these controls were restored as if they were sliders).

## 2.0.0 (2026-10-30)

FaustPlayground becomes multichannel: a module has as many ports as its Faust program has inputs
and outputs, and cables connect one channel to one channel. The design, the decisions and the
measurements behind this version are in [Documentation/multi-io/PLAN.md](Documentation/multi-io/PLAN.md).

### Patching

- One port per channel on every module: inputs on the left (green), outputs on the right (red),
  numbered when there are several, up to 32 of each.
- Physical input and output modules have as many ports as the audio devices have channels.
- Drag from a port to a port of the other kind to connect two channels; release on the body of a
  module to connect all the channels at once: output `k mod n` goes to input `k mod m`, which is
  Faust's `<:` or `:>` when one number of channels divides the other.
- Several cables reaching an input are summed; an output can feed any number of inputs from a
  single instance of its module. Cables closing a cycle are dashed: they are delayed by one render
  quantum (128 samples) in the browser and by one sample in the exported program.
- Mouse, touch, pen and multi-touch through Pointer Events (several cables can be drawn at once).
- When a module is recompiled, the connections whose ports still exist are kept; the others are
  removed and reported.

### Export

- The exported Faust program is equivalent to the patch, channel by channel, cycles included, with
  one instance and one set of controls per module. Only the modules that reach the output are
  exported. The application has the physical inputs that are used and all the physical outputs, or
  2 inputs and 2 outputs with the new "force stereo" option.
- Exporting no longer adds connections to the patch.

### Files

- Patches are saved in format version 2 (`"format": "faustplayground-patch", "version": 2`), with
  port-to-port connections. Patches of FaustPlayground 1.x still load: each 1.x connection becomes a
  bus connection.
- **Level change**: a 1.x connection from a stereo output to a mono input used to average the two
  channels; it now sums them, as Faust's `:>` does (+6 dB).
- Parameter values saved with older Faust paths (`1_(Note_48)`) are restored again.
- The examples of the Load menu are version 2 files; a multichannel example is added.

### Library

- New "Multichannel" category: oscillator bank (0×8), panner (1×2), stereo width (2×2), mixer
  4 to 2, multi delay (4×4), quad and octo spatializers (1×4, 1×8), ambisonic encoder and decoder
  of order 3 (1×7, 7×8).
- VibratoEnvelope had an unintended second input; it is now 1×1.

### Fixes

- Modules are compiled with `-ftz 1` instead of `-ftz 2`: with libfaust 2.90.17, `-ftz 2` zeroes the
  recursions driven by a constant, which silenced or altered 9 library modules (SBird, Birds and
  other modules based on noise).
- Two instances of the same module no longer share their controls in the exported program.
- Saving precompiled patches with large modules no longer overflows the call stack.
- Module positions are saved exactly, also when the scene is scrolled.
- Dropping several files at once no longer mixes the names and positions of the new modules.
- Touch dragging no longer adds the input and output modules to the module list.

### Development

- Type checking (`npm run typecheck`) and tests (`npm test`): unit tests under Node.js with libfaust,
  Web Audio tests in Chromium, end-to-end tests of the application with Playwright, among which a
  differential test showing that the browser and the exported program render the same signals.
- Continuous integration on every push; the GitHub Pages deployment only runs on demand.
