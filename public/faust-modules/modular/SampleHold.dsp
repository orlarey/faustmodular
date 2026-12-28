declare name "SampleHold";
declare author "GRAME";
declare function "Sample and Hold";
declare function2 "Random";
declare summary "Sample and hold, or track and hold, of an input or of noise";
declare inlets "in";
declare outlets "out";
declare signals "control";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Samples a signal at each rising edge of the Trigger and holds it until the next one
- Trigger: a button to sample by hand; a clock dropped on it drives it
- Source: the input, or internal noise (random values in [-1, 1], with a clock: stepped random)
- Mode: sample (at each rising edge), or track (follows the source while the Trigger is high, holds it
  while it is low: a track and hold)

*/

process = vgroup("SampleHold", sh);

sh(x) = select2(source, x, no.noise) : ba.sAndH(select2(mode, g > g', g))
with {
    g = gate(button("[0]Trigger"));
};

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

source = hslider("[1]Source[style:menu{'input':0;'noise':1}]", 0, 0, 1, 1);
mode = hslider("[2]Mode[style:menu{'sample':0;'track':1}]", 0, 0, 1, 1);
