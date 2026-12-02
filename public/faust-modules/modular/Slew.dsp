declare name "Slew";
declare author "GRAME";
declare function "Slew Limiter";
declare summary "Slew limiter and glide: limits how fast a signal rises and falls";
declare inlets "in";
declare outlets "out";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Limits how fast the input rises and falls: a glide (portamento) on a pitch, a smoothed CV, a rounded square
- Rise and Fall in seconds; Shape linear: the time to travel a whole unit (from 0 to 1: ten octaves of pitch),
  the output moving at a constant rate; Shape exponential: a time constant, the output approaching the input
  ever more slowly
- A pitch dropped through it glides to its next note

*/

process = vgroup("Slew", slew);

slew(x) = select2(shape, linear(x), exponential(x));

linear(x) = loop ~ _ with { loop(y) = y + max(0 - 1 / (fall * ma.SR), min(1 / (rise * ma.SR), x - y)); };

exponential(x) = loop ~ _ with {
    loop(y) = y + (x - y) * select2(x > y, k(fall), k(rise));
    k(t) = 1 - exp(-1 / (t * ma.SR));
};

rise = hslider("[0]Rise[unit:s][scale:log]", 0.1, 0.0001, 10, 0.0001);
fall = hslider("[1]Fall[unit:s][scale:log]", 0.1, 0.0001, 10, 0.0001);
shape = hslider("[2]Shape[style:menu{'linear':0;'exponential':1}]", 0, 0, 1, 1);
