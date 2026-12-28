declare name "Shift Register";
declare author "GRAME";
declare function "Shift Register";
declare function2 "Sample and Hold";
declare summary "Shift register: four sample and holds in a chain, shifted at each clock";
declare inlets "in";
declare outlets "1; 2; 3; 4";
declare signals "control";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- At each rising edge of the Clock, output 1 samples the source, and each other output takes the value
  the previous one held: four successive values of the source, the most recent on 1
- Clock: a button to shift by hand; a clock dropped on it drives the register
- Source: the input, or internal noise (random values in [-1, 1]: four related random voltages)

*/

process = vgroup("Shift Register", register(button("[0]Clock")));

register(clock, x) = select2(source, x, no.noise) : stage : (_, stage) : (_, _, stage) : (_, _, _, stage) : (_, _, _, _, !)
with {
    shift = gate(clock) <: _ > _';
    // the value held, and (a second copy of it) the input of the next stage
    stage(v) = (v : ba.sAndH(shift)) <: _, _';
};

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

source = hslider("[1]Source[style:menu{'input':0;'noise':1}]", 0, 0, 1, 1);
