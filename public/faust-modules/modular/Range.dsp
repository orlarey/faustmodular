declare name "Range";
declare author "GRAME";
declare function "Waveshaper";
declare function2 "Attenuator";
declare summary "Keeps a signal between a minimum and a maximum: clipped, folded or wrapped";
declare inlets "in";
declare outlets "out";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Keeps the input between Min and Max (exchanged if Min is above Max)
- Mode: clip (held at the bound), fold (reflected at the bound, as a wavefolder), wrap (back to the
  other bound, as a phase)
- With a CV: a range for a modulation; with audio: a clipper, a wavefolder or a wrapper

*/

process = vgroup("Range", range);

range(x) = select3(mode, min(hi, max(lo, x)), lo + fold, lo + wrap)
with {
    lo = min(low, high);
    hi = max(low, high);
    w = hi - lo;
    pmod(y, p) = y - p * floor(y / max(p, 1e-6));     // in [0, p)
    m = pmod(x - lo, 2 * w);
    fold = select2(w > 0, 0, select2(m > w, m, 2 * w - m));
    wrap = select2(w > 0, 0, pmod(x - lo, w));
};

low = hslider("[0]Min", -1, -1, 1, 0.01);
high = hslider("[1]Max", 1, -1, 1, 0.01);
mode = hslider("[2]Mode[style:menu{'clip':0;'fold':1;'wrap':2}]", 0, 0, 2, 1);
