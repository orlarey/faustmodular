declare name "AD";
declare author "GRAME";
declare function "Envelope Generator";
declare function2 "Function Generator";
declare summary "Attack and decay envelope, started by a trigger, with a trigger at its end";
declare outlets "envelope; end";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Envelope in [0, 1]: rises in Attack seconds, then falls back to 0 in Decay seconds, whatever the
  length of the trigger; a new trigger starts it again from 0
- Curve: 1 for straight segments; above 1, a sharper attack and a faster fall (percussive); below 1,
  rounder
- end: a trigger (1 for 1 ms) when the envelope is back to 0, to start something else

*/

process = vgroup("AD", ad(button("[0]Trigger")));

ad(t) = pow(lin, curve), trigger(done)
with {
    g = gate(t);
    start = g > g';
    n = (+(1) : *(1 - start)) ~ _;
    started = max(start) ~ _;
    a = max(1, attack * ma.SR);
    d = max(1, decay * ma.SR);
    lin = select2(n < a, max(0, 1 - (n - a) / d), n / a) * started;
    done = (n >= a + d) & (n' < a + d) & started;
};

// 1 for 1 ms from each rising edge
trigger(edge) = (n < int(0.001 * ma.SR)) & started with { n = (+(1) : *(1 - edge)) ~ _; started = max(edge) ~ _; };

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };

attack = hslider("[1]Attack[unit:s][scale:log]", 0.01, 0.001, 10, 0.001);
decay = hslider("[2]Decay[unit:s][scale:log]", 0.3, 0.001, 10, 0.001);
curve = hslider("[3]Curve", 1, 0.25, 4, 0.01);
