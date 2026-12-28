declare name "Output";
declare author "GRAME";
declare function "Output";
declare summary "Audio output: two signals to the speakers, with a level";
declare inlets "left; right";
declare speakers "8";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Two signals to the sound card; the Outputs of a scene add up
- Level: the gain is its square, as the volume of the scene; an envelope dropped on it makes a fade
- Channels: the pair of outputs of the sound card, 1 + 2 for the main speakers
- The last 8 outputs of the program are the channels of the sound card (declare speakers "8"): they have no jack

*/

process = vgroup("Output", left, right : pairs);

left = *(gain) : meter(hbargraph("[3]Left[unit:dB]", -60, 0));
right = *(gain) : meter(hbargraph("[4]Right[unit:dB]", -60, 0));
gain = (level / 100) ^ 2 * (1 - checkbox("[1]Mute"));
level = hslider("[0]Level[unit:%][mod:mul]", 100, 0, 100, 0.1);
meter(shown) = _ <: attach(_, an.amp_follower(0.15) : ba.linear2db : max(-60) : shown);

// the pair chosen, the others silent
pairs(l, r) = par(p, 4, (l * on(p), r * on(p)));
on(p) = channels == p;
channels = nentry("[2]Channels[channels:speakers][style:menu{'1 + 2':0;'3 + 4':1;'5 + 6':2;'7 + 8':3}]", 0, 0, 3, 1);
