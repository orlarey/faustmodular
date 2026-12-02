declare name "Logic";
declare author "GRAME";
declare function "Logic";
declare summary "Logic: and, or, exclusive or of two gates, and the inverse of the first";
declare inlets "A; B";
declare outlets "and; or; xor; not A";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Boolean operations on two gates: and, or, exclusive or, and the inverse of A, each 0 or 1
- An input is high above 0.6 and low below 0.4 (between the two, it keeps its state): a noisy gate
  does not chatter
- An input left unconnected is low: and is then 0, or follows the other input

*/

process = logic;

logic(a, b) = ga & gb, ga | gb, ga xor gb, 1 - ga with { ga = gate(a); gb = gate(b); };

gate(x) = loop ~ _ with { loop(p) = (x > 0.6) | ((x > 0.4) & p); };
