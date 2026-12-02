declare name "Divider";
declare author "GRAME";
declare function "Frequency Divider";
declare function2 "Clock Modulator";
declare summary "Clock divider: every second, third, fourth and eighth gate of a clock";
declare inlets "clock";
declare outlets "/2; /3; /4; /8";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Each output lets through one gate of the clock out of 2, 3, 4 or 8, with its length; the first gate
  of the clock goes through on all of them
- Reset: the next gate of the clock counts as the first
- The input is high above 0.6 and low below 0.4

*/

process = vgroup("Divider", divider(button("[0]Reset")));

divider(reset, clock) = par(i, 4, g * ((count - 1) % ba.take(i + 1, (2, 3, 4, 8)) == 0) * (count > 0))
with {
    g = gate(clock);
    restart = gate(reset) <: _ > _';
    count = (+(g > g') : *(1 - restart)) ~ _ : int;
};

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };
