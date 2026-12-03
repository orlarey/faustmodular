declare name "Noise Colors";
declare author "GRAME";
declare function "Noise";
declare summary "Five colors of noise: white, pink, red, violet, blue";
declare outlets "white; pink; red; violet; blue";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Five noises, by the slope of their power spectrum: white (flat), pink (-3 dB per octave), red or
  brown (-6 dB per octave, from 5 Hz), violet (+6 dB per octave), blue (+3 dB per octave)
- White and pink as in the Noise module; red, violet and blue have the loudness of the pink (its RMS)
- Level: the level of the five outputs

*/

process = vgroup("Noise Colors", no.noise <: white, pink, red, violet, blue : par(i, 5, *(level)));

white = _;
pink = no.pink_filter * 4;
// a leaky integrator (one pole at 5 Hz), normalized by its noise bandwidth: the RMS of the pink
red = fi.lowpass(1, 5) * sqrt(ma.SR / (ma.PI * 5)) * rms / white_rms;
// the difference of the white: x - x' has a variance twice that of x
violet = (_ - _') * rms / (sqrt(2) * white_rms);
// the difference of the pink (0.0318: the RMS of the difference of no.pink_filter, measured; the
// derivative of a 1/f spectrum has a power that does not depend on the sampling rate)
blue = no.pink_filter <: _ - _' : *(rms / 0.0318);

white_rms = 1 / sqrt(3);            // a uniform noise in [-1, 1]
rms = 0.2;                          // the RMS of the pink output (no.pink_filter * 4), measured

level = hslider("Level", 0.5, 0, 1, 0.01);
