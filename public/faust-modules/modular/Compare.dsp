declare name "Compare";
declare author "GRAME";
declare function "Comparator";
declare summary "Compare two signals: the larger, the smaller, and which one is above";
declare inlets "A; B";
declare outlets "max; min; A>B; A<B";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- max and min: the larger and the smaller of A and B, at each sample
- A>B and A<B: gates, 1 while A is above B, or below it
- With B left unconnected (0): max is A rectified upward, min downward, A>B is 1 while A is positive

*/

process = compare;

compare(a, b) = max(a, b), min(a, b), a > b, a < b;
