declare name "Switch 1 to 4";
declare author "GRAME";
declare function "Switch";
declare summary "Sequential switch: sends its input to one of four outputs, the next at each clock";
declare inlets "in";
declare outlets "1; 2; 3; 4";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Sends the input to one output, the others silent; each rising edge of the Clock moves to the next
  of the Steps outputs, then back to the first
- Clock: a button to step by hand; a clock dropped on it drives the switch
- Reset: back to the first output

*/

process = vgroup("Switch 1 to 4", switch(button("[0]Clock"), button("[1]Reset")));

switch(clock, reset, x) = par(i, 4, x * (step == i))
with {
    advance = gate(clock) <: _ > _';
    restart = gate(reset) <: _ > _';
    step = (+(advance) : int : %(int(steps)) : *(1 - restart)) ~ _;
};

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

steps = hslider("[2]Steps", 4, 2, 4, 1);
