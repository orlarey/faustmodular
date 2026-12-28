declare name "Input";
declare author "GRAME";
declare function "Input";
declare summary "Audio input: two channels of the microphone, with a gain";
declare outlets "left; right";
declare signals "audio; audio";
declare microphone "8";
import("stdfaust.lib");

/* =============== DESCRIPTION ================

- Two channels of the sound card; the browser asks for the microphone when a cable leaves the module
- Gain in dB; Mute
- Channels: the pair of inputs of the sound card; a microphone of one channel is on both 1 and 2
- The last 8 inputs of the program are the channels of the sound card (declare microphone "8"): they have no jack

*/

process = vgroup("Input", pairs : left, right);

left = *(gain) : meter(hbargraph("[3]Left[unit:dB]", -60, 0));
right = *(gain) : meter(hbargraph("[4]Right[unit:dB]", -60, 0));
gain = ba.db2linear(hslider("[0]Gain[unit:dB]", 0, -20, 40, 0.1)) * (1 - checkbox("[1]Mute"));
meter(shown) = _ <: attach(_, an.amp_follower(0.15) : ba.linear2db : max(-60) : shown);

// the pair chosen
pairs = par(p, 4, (*(on(p)), *(on(p)))) :> _, _;
on(p) = channels == p;
channels = nentry("[2]Channels[channels:microphone][style:menu{'1 + 2':0;'3 + 4':1;'5 + 6':2;'7 + 8':3}]", 0, 0, 3, 1);
