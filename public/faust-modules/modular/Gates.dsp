declare name "Gates";
declare author "GRAME";
declare function "Clock Modulator";
declare function2 "Logic";
declare summary "Gate processor: delays and lengthens a gate, and triggers on its edges";
declare inlets "in";
declare outlets "gate; rise; fall";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- gate: the input gate, delayed by Delay; with a Length, a gate of that length at each rising edge,
  whatever the length of the input (0: the length of the input)
- rise and fall: a trigger (1 for 1 ms) at each rising and falling edge of the gate output
- The input is high above 0.6 and low below 0.4; Delay up to 2 seconds

*/

process = vgroup("Gates", gates);

gates(x) = out, trigger(out > out'), trigger(out < out')
with {
    delayed = gate(x) : de.delay(262144, int(delay * ma.SR));
    rising = delayed > delayed';
    n = (+(1) : *(1 - rising)) ~ _;
    started = max(rising) ~ _;
    out = select2(length > 0, delayed, (n < length * ma.SR) & started);
};

// 1 for 1 ms from each rising edge
trigger(edge) = (n < int(0.001 * ma.SR)) & started with { n = (+(1) : *(1 - edge)) ~ _; started = max(edge) ~ _; };

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

delay = hslider("[0]Delay[unit:s]", 0, 0, 2, 0.001);
length = hslider("[1]Length[unit:s]", 0, 0, 10, 0.001);
