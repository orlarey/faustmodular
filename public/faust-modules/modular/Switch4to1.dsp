declare name "Switch 4 to 1";
declare author "GRAME";
declare function "Switch";
declare summary "Sequential switch: passes one of four inputs, the next at each clock";
declare inlets "1; 2; 3; 4";
declare outlets "out";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Passes one of the inputs to the output; each rising edge of the Clock moves to the next of the Steps
  inputs, then back to the first
- Clock: a button to step by hand; a clock dropped on it drives the switch
- Reset: back to the first input

*/

process = vgroup("Switch 4 to 1", switch(button("[0]Clock"), button("[1]Reset")));

switch(clock, reset) = ba.selectn(4, step)
with {
    advance = gate(clock) <: _ > _';
    restart = gate(reset) <: _ > _';
    step = (+(advance) : int : %(int(steps)) : *(1 - restart)) ~ _;
};

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

steps = hslider("[2]Steps", 4, 2, 4, 1);
