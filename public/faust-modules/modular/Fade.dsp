declare name "Fade";
declare author "GRAME";
declare function "Mixer";
declare summary "Crossfade between two signals";
declare inlets "A; B";
declare outlets "out";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Crossfade: A alone at 0, B alone at 1; an LFO dropped on Crossfade sweeps from one to the other
- Law linear: the gains add up to 1, for CVs and signals that are alike; equal power: their squares add
  up to 1, for two different sounds, with no dip in loudness halfway

*/

process = vgroup("Fade", fade);

fade(a, b) = a * ga + b * gb
with {
    ga = select2(law, 1 - f, cos(f * ma.PI / 2));
    gb = select2(law, f, sin(f * ma.PI / 2));
    f = max(0, min(1, position));
};

position = hslider("[0]Crossfade", 0.5, 0, 1, 0.001);
law = hslider("[1]Law[style:menu{'linear':0;'equal power':1}]", 0, 0, 1, 1);
