# faustmodular

**A modular synthesizer in your browser, made of [Faust](https://faust.grame.fr) modules.**

### ▶ [Open faustmodular](https://orlarey.github.io/faustmodular/)

No installation, no account: it runs in Chrome, Edge, Firefox or Safari (Chrome or Edge recommended).

<p align="center"><img src="Documentation/screenshots/hero.png" alt="A sequenced voice in faustmodular: Clock, Sequencer, Quantizer, VCO, LFO, VCF, ADSR and VCA" width="100%"></p>

Each module is a small Faust program: oscillators, filters, envelopes, sequencers, effects, reverbs,
physical models… Connect them with cables, channel by channel, modulate any setting by any signal, and
open the code of a module to change it, or write your own. Everything is compiled in the browser.

---

- [First steps](#first-steps)
- [Modules](#modules)
- [Cables](#cables)
- [Modulation](#modulation)
- [The interface of a module](#the-interface-of-a-module)
- [Writing your own modules](#writing-your-own-modules)
- [Large patches](#large-patches)
- [Sound](#sound)
- [Scenes and files](#scenes-and-files)
- [Keyboard and mouse](#keyboard-and-mouse)
- [More](#more)

---

## First steps

The first time you open faustmodular, a sine oscillator is already connected to the speakers: press its
**gate** button to hear it. The speakers are the **Output** module, on the right.

<p align="center"><img src="Documentation/screenshots/start.png" alt="The first scene: a SineVCO connected to the speakers" width="720"></p>

Then open the **Modules** menu, add a few modules, and connect them.

## Modules

The **Modules** menu holds more than 200 modules, in families:

- **Modular**: the building blocks of a modular synthesizer (VCO, VCF, VCA, ADSR, LFO, Clock, Sequencer,
  Quantizer, Mixer, MIDI to CV…) and its utilities (Slew, Logic, Divider, sequential switches, Fade, Gates, Shift
  Register, Mid/Side, noises of five colors…), with common conventions: audio in [-1, 1], pitch 0.1 per octave,
  gates 0/1;
- **FaustPlayground**: harps, winds, bars and bowls, instruments with reverb, filters, echoes…;
- **Faust libraries**: reverbs (Zita, JPverb, Greyhole…), compressors, the Moog filter, equalizers, guitar
  pedals, saturation, delays, drums, physical models (flute, violin, bells…), analyzers;
- **My modules**: the modules you wrote or changed.

**Type to search**: the field is ready as soon as the menu opens. ↑ ↓ choose a module (its description is
shown on the right), **Enter** adds it. Double click or drag a module to add it too.

**Quicker**: double click on the empty stage (or press **Tab** with the pointer over it), type a few letters, **Enter**:
the module is added right there. Before you type, the field offers the modules you added last.

To play from a **MIDI keyboard**, add the **MIDI to CV** module (Chrome, Edge, Firefox): drop its *pitch* on the
Pitch of a VCO and its *gate* on the Gate of an ADSR. It also gives the velocity, the modulation wheel and the
aftertouch, and adds the pitch bend; one note at a time, on one channel or all. To play in time with a drum machine,
a hardware sequencer or a DAW, the **MIDI Clock** module follows its MIDI clock: a gate per sixteenth note (or
eighth, quarter, bar) for a Sequencer, a reset at Start, and the tempo it measures.

<p align="center"><img src="Documentation/screenshots/modules.png" alt="The Modules menu, searching for reverb" width="100%"></p>

## Cables

Each module has one jack per channel: inputs on the left, with a green light, outputs on the right, with a red one.
The light follows the signal.

- **Drag** from a port to a port of the other kind to connect them, or onto the **body** of a module to connect
  all the channels at once (stereo to stereo, mono to both sides…).
- **Click a cable** to delete it (on the stage, not over a module).
- **Click an output** (without dragging) to send it to the speakers, or to unplug it, without drawing a cable
  across the whole patch.

<p align="center"><img src="Documentation/screenshots/speakers.png" alt="The menu of an output: to the left and right speakers" width="560"></p>

Cables may form loops: a cable that closes a cycle is dashed, and delayed by a short buffer.

## Modulation

Drop a cable **on a slider, a knob or a button** instead of a port: the signal now drives that setting. A
small round port appears on the left of the setting, with a sign for the way the signal acts on it (± around
its value, + added, ~ frequency modulation, ⇐ drives it) and a ring for the depth: **drag it vertically** to
change the depth. Its cable runs over the panel, so that you see what drives each setting.

<p align="center"><img src="Documentation/screenshots/modulation.png" alt="An LFO modulating the cutoff of a VCF, with the ring of the depth" width="420"></p>

## The interface of a module

The settings of a module are laid out as its Faust code describes them: groups, rows, tabs, sliders, knobs,
buttons, checkboxes, menus and meters. They have the look and the places of the Qt applications of Faust: the same
program has the same interface.

- **Double click a value** to type it.
- Drag a knob vertically (Shift: finer).
- Right click a module for its menu: copy, duplicate, minimize, unplug, delete…

<p align="center"><img src="Documentation/screenshots/interface.png" alt="A compressor and a parametric equalizer: groups, knobs and sliders" width="100%"></p>

The **◎** button of the title bar shows the settings of a module as an **Orbit**
([faust-orbit-ui](https://github.com/orlarey/faust-orbit-ui)): each setting is a point around a centre, its value
set by its distance to the centre; moving the centre moves them all, and random variations or presets are one
click away.

<p align="center"><img src="Documentation/screenshots/orbit.png" alt="The Orbit interface of a VCO" width="300"></p>

## Writing your own modules

A module is defined once per scene: its copies share its code. The **✎** pencil of a module opens that code in
[faustcode](https://orlarey.github.io/faustcode/), the Faust editor in the browser. Each time you save there
(Ctrl/Cmd-S), every copy of the module is updated in place, with its settings, cables and modulations; reloading
either page breaks nothing. **Make unique**, in the menu of a module, gives it a code of its own; **Rename the
module** renames all its copies. The modules of the scene are listed in **This scene**, in the Modules menu. A
changed module is kept in **My modules**.

You can also:

- right click the stage and choose **New module**: an empty module, opened in faustcode to be written;
- send a program you edit in faustcode to faustmodular, with its **faustmodular** button;
- **import a Faust file** (.dsp) from the File menu, or drop it on the stage; dropped on a module, it replaces the
  code of all its copies.

## Large patches

- **Zoom** with Ctrl/Cmd + the wheel (or a pinch); **move** with the wheel (Shift: horizontally), the arrows, the scrollbars, or by
  hand: hold Space (or the middle button) and drag. ⤢ fits the whole patch in the window.
  Each scene opens again at the zoom and place you left it.
- The **ports glow softly** with their signal, so you see what plays (right click the stage: *Animate the ports*,
  to turn it off).
- Drag a module, a selection, a rectangle or a cable **to an edge of the window**: the stage scrolls, the faster
  the closer to the edge.
- **DSP n %**, in the toolbar, is the load of the audio thread by the Faust modules: amber from 70 %, red for 10 s
  after a dropout of the audio device; its tooltip gives the dropouts. Near 100 %, the sound breaks up.
- A browser tab runs **about 120 Faust modules** at most (a limit of the browser on WebAssembly memories): past it,
  a new module stays silent, outlined in red, and you are told; remove modules and they start again.
- Zoomed out, rest the pointer on a control: its module is **magnified** to its real size, and you can read and play it
  without zooming in. Elsewhere on a module, nothing changes: move and connect the modules as they are. With a cable in
  hand, rest on a control to aim at it.
- Modules snap to the **edges and centres** of the others while you move them (Alt: no snapping).
- Drag a rectangle on the empty stage, or Shift-click, to select several modules.
- **Racks**: right-click the stage for a new one, drop modules in it; they stand side by side at the same height, and move
  with its frame. Its title bar has its name, its **presets**, and buttons to unplug it, to export it to a file and to duplicate it.
  Its power button stops it: its sound fades out and its modules cost nothing any more; started again, it goes on where it was.
- **Undo** anything with Ctrl/Cmd-Z.

<table><tr>
<td><img src="Documentation/screenshots/magnifier.png" alt="Zoomed out at 42 %, the VCF under the pointer at its real size"></td>
<td width="150"><img width="140" src="Documentation/screenshots/align.png" alt="Two modules centred one above the other, with the alignment guides"></td>
</tr></table>

## Sound

The sound goes out through an **Output** module, and the microphone comes in through an **Input**: modules as the others,
with a level, a mute and meters. Use as many as you like, put them in your racks, open an Output with an envelope. On a sound
card with more than two channels, each chooses its pair.

The **volume** of the whole scene is in the toolbar; a click on the speaker mutes it. A safety limiter protects your ears and
speakers from a patch that runs wild (the speaker glows while it acts).

<p align="center"><img src="Documentation/screenshots/volume.png" alt="The volume of the scene in the toolbar, and an Output" width="560"></p>

The microphone is only requested when you use it: when a cable leaves an Input. It is closed when the last one is removed.

## Playing in time with other tabs

The **transport** of the toolbar (⏮, ▶ / ■, the tempo, *bar:beat*) drives a timeline shared by the Faust
applications open in the browser (faust-sync): open faustmodular in two tabs, press ▶ in either, and both play;
change the tempo in one, the other follows. The **Sync Clock** module (*Modular* library) turns that timeline into
gates for a Sequencer: a gate per sixteenth note (or eighth, quarter, bar), aligned on the bar, a reset when the
playing starts from the beginning, and *run*. On one sound card, the gates of the two tabs come out at the same
sample: the position is counted in audio samples, not with timers (see
[the specification](Documentation/FAUST-SYNC-SPEC.md)).

**● Record**, in the transport, records what you hear (the output, after the volume) into a FLAC file (24 bits,
lossless; or WAV): until you stop it, or a number of bars, always from the start of a bar, to the sample. With the
transport stopped, it starts it. The file is downloaded, named after the scene and the time; File ▸ *Publish the
scene and its recording* puts both in your store, in one commit, the recording linked to the scene it came from.
From a recording of a store (File ▸ *Open from a store* ▸ *Recordings*, or a link `?recording=`), *Open its scene*
gives back the scene exactly as it was recorded, to make variants (see
[recipes and materials](Documentation/MATERIALS-SPEC.md)).

## Scenes and files

Your scene is saved in the browser as you work, and opened again at your next visit. The **File** menu works as
in a desktop application: new scene, open, save (Ctrl/Cmd-S writes the same file again in Chrome and Edge), save
as, recent scenes and examples. Scenes are `.jfaust` files.

<p align="center"><img src="Documentation/screenshots/file.png" alt="The File menu" width="440"></p>

## Stores

A **store** is a GitHub repository of Faust modules and scenes, with a simple layout (`fauststore.json`,
`modules/<Name>/<Name>.dsp`, `scenes/<Name>/<Name>.jfaust`; a model in [`templates/fauststore`](templates/fauststore),
the specification in [`Documentation/STORE-SPEC.md`](Documentation/STORE-SPEC.md)). A public store is read without an
account:

- in the Modules menu, *Stores*, *Add a store…*: type `owner/repository`. Its modules are in the library, found by the
  search, added like the others; its scenes are in File ▸ Open from a store;
- a link opens a scene of a store as a new scene: put the address of its file on GitHub after `?scene=`,
  `https://orlarey.github.io/faustmodular/?scene=https://github.com/<owner>/<repository>/blob/main/scenes/<Name>/<Name>.jfaust`
  (or `?store=<owner>/<repository>&scene=scenes/<Name>/<Name>.jfaust`).

Each store shows whether it is in **read** only or in **write**. **Publishing** to a store: click its *read*
indicator, *Write to this store…*, and give it a token made on GitHub (a fine-grained token, for that repository
only, with the permission Contents read and write; it stays in your browser and is only sent to GitHub). Then File ▸
*Publish the scene to my store*, or *Publish to my store* in the context menu of a module (a submenu when several
stores are in write): one commit each, and the link to share the scene, at that version, is copied. A scene is published
with its modules (those not already public: the library of faustmodular, or already in the store), so that faustcode
can open them; a name taken by another code asks what to do.

## Working with an assistant

An assistant that speaks MCP, as Claude Code, can work in the scene you have open: read it, add modules, connect and set them, write
Faust code, and measure the signals to check what it did. You see and hear each change at once; *Undo* takes back a whole change, however
many modules it has.

1. Install the bridge, a small program on your computer: [mcp/README.md](mcp/README.md).
2. Click the plug in the toolbar, then *Connect*. Chrome and Edge ask once for the access to the local network. Safari does not allow this
   connection.
3. Ask: "add an echo to the selected module", "make a bass line on this clock", "why is there no sound?"

Nothing connects without this click. The assistant has no access to your other documents, to the tokens of your stores, to the volume, nor
to the start of the sound.

## Keyboard and mouse

| | |
|---|---|
| Add a module here | double click the empty stage, or Tab: type, ↑ ↓, Enter (empty: the modules added last) |
| Add a module | Modules menu: type, ↑ ↓, Enter; or double click, drag |
| Connect | drag from a port to a port, or onto a module |
| Modulate a setting | drag from an output onto the setting |
| To the speakers | click an output |
| Delete a cable | click it |
| Type a value | double click it |
| Depth of a modulation | drag its port vertically (Shift: finer; double click: default) |
| Volume / mute | the slider / the speaker of the toolbar |
| Zoom / move | Ctrl/Cmd + wheel, pinch / wheel, arrows, scrollbars, Space + drag; or drag to an edge |
| Select | rectangle on the stage, Shift-click |
| Move without snapping | Alt while dragging |
| Undo / redo | Ctrl/Cmd-Z / Ctrl/Cmd-Shift-Z |
| Copy, cut, paste, duplicate | Ctrl/Cmd-C, X, V, D |
| Delete the selection | Delete |
| Save / save as / open | Ctrl/Cmd-S / Ctrl/Cmd-Shift-S / Ctrl/Cmd-O |

## More

- The [reference manual](Documentation/REFERENCE.md): every feature in detail, and the development notes
  (`npm install`, `npm run dev`, `npm test`).
- The [modular library](Documentation/MODULAR-LIBRARY.md) and its conventions.
- What changed: the [changelog](CHANGELOG.md).
- The Faust language: [faust.grame.fr](https://faust.grame.fr), and its [documentation](https://faustdoc.grame.fr).

faustmodular was born as an extension of [FaustPlayground](https://faustplayground.grame.fr), a Web platform
designed by [GRAME](https://www.grame.fr) to teach audio programming to children. It is written by Yann Orlarey:
the λ seal in the corner of the application leads here.

The screenshots of this page are made by `npm run screenshots`.
