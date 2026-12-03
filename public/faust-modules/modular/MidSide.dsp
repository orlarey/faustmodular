declare name "Mid Side";
declare author "GRAME";
declare function "Mixer";
declare function2 "Panning";
declare summary "Mid/side encoder and decoder, with the width of the decoded stereo";
declare inlets "left; right; mid; side";
declare outlets "mid; side; left; right";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Encoder: left and right to mid = (left + right) / 2 and side = (left - right) / 2
- Decoder: mid and side to left = mid + width * side and right = mid - width * side
- Width: 0 gives mono, 1 the stereo as encoded, 2 a stereo twice as wide; the decoder undoes the encoder
  at width 1, so that a mid or a side can be processed apart in between

*/

process = vgroup("Mid Side", encode, decode);

encode(l, r) = (l + r) / 2, (l - r) / 2;
decode(m, s) = m + width * s, m - width * s;

width = hslider("Width", 1, 0, 2, 0.01);
