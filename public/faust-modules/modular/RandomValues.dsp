declare name "Random Values";
declare author "GRAME";
declare function "Random";
declare summary "Four random values, held until the next Randomize";
declare outlets "1; 2; 3; 4";
declare signals "control";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Four constant random values, drawn at the start and again at each rising edge of Randomize
- Randomize: a button to draw by hand; a clock dropped on it draws at each step
- Range: bipolar, in [-1, 1]; unipolar, in [0, 1]

*/

process = vgroup("Random Values", values(button("[0]Randomize")));

values(b) = no.multinoise(4) : par(i, 4, ba.sAndH(draw) : range)
with {
    g = gate(b);
    draw = (g > g') | (1 - 1');
    range(v) = select2(unipolar, v, (v + 1) / 2);
};

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

unipolar = hslider("[1]Range[style:menu{'bipolar':0;'unipolar':1}]", 0, 0, 1, 1);
