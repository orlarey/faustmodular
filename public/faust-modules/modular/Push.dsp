declare name "Push";
declare author "GRAME";
declare function "Switch";
declare summary "Push button: a gate while held, and a trigger when pressed";
declare outlets "gate; trigger";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- gate: 1 while Press is held; with Latch, each press turns it on or off
- trigger: 1 for 1 ms at each press
- To start an envelope, step a sequencer or reset a clock by hand, from anywhere in the patch

*/

process = vgroup("Push", push(button("[0]Press")));

push(b) = select2(latch, g, toggled), trigger(pressed)
with {
    g = gate(b);
    pressed = g > g';
    toggled = (+(pressed) : %(2)) ~ _;
};

// 1 for 1 ms from each rising edge
trigger(edge) = (n < int(0.001 * ma.SR)) & started with { n = (+(1) : *(1 - edge)) ~ _; started = max(edge) ~ _; };

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

latch = checkbox("[1]Latch");
