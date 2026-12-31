declare name "Scope";
declare author "GRAME";

/* =============== DESCRIPTION ================

- Oscilloscope and spectrum analyser, inserted anywhere: the signal goes through unchanged
- Waveform: Time is the duration shown (1 ms to 5 s, in [-1, 1]). An image starts on a crossing of the
  Threshold (Slope: rising or falling; Trigger auto: also without a crossing, normal: the last image
  stays); beyond 1024 samples it starts a tenth before the crossing and shows the extent of the signal,
  and it stays until the next one: an envelope at 60 bpm, seen over 900 ms, stands still
- Spectrum: in dB of a sine (0 dB: a sine at full scale), on a logarithmic axis with a line per
  semitone, or a linear one (log, lin); the strongest peak is written (frequency, note, level)
- The corner at the bottom right resizes the display

*/

import("stdfaust.lib");

process = _ <: attach(_, tgroup("View", (wave, spectrum) :> _));

// 4096: a host that reads the values after each audio block misses none of them, up to blocks of 4096 samples
spectrum = vgroup("[1]Spectrum", (1, _) : graph("[9]Spectrum[style:spectrum]", 4096, -1, 1));

wave = vgroup("[0]Waveform", capture)
with {
    N = 1024;               // the values of an image
    BEFORE = 102;           // those before the crossing, in a long image
    samples = max(1, time * ma.SR / 1000);
    long = samples > N;

    // An image is made of consecutive samples or, when it is long, of two values for each of N/2 groups of
    // samples: the smallest and the largest, in the order they came.
    capture(x) = (tick, value, crossed, BEFORE * long, trigger == 0) : ondemand(image)
    with {
        rate = min(1, N / samples);
        phase = (+(rate) : ma.frac) ~ _;
        tick = phase < rate;
        odd = (+(tick) : %(2)) ~ _;
        end = tick & (odd | (long == 0));       // the last sample of a group
        begin = 1 - (1 - end)';                 // the first one

        group = groups(x, begin);
        first = group : \(lo, hi, up).(select2(up, hi, lo));
        last = group : \(lo, hi, up).(select2(up, lo, hi));
        value = select2(end, last : hold(end), first);
        crossed = end & (crossing : since(begin));
        crossing = (above >= 0) & (above' < 0);
        above = (x - threshold) * (1 - 2 * slope);
    };
    // the extent of the samples since the beginning of the group; up: the largest came after the smallest
    groups(x, begin) = lo, hi, up
    letrec {
        'lo = select2(begin, min(lo, x), x);
        'hi = select2(begin, max(hi, x), x);
        'up = select2((begin == 0) & (x > hi), up & ((begin == 0) & (x < lo) == 0), 1);
    };
    hold(h, x) = select2(h, _, x) ~ _;
    since(begin, c) = (*(1 - begin) : max(c)) ~ _;

    image(x, crossed, before, auto) = (start, x@(before)) : graph("[9]Waveform[style:wave][span:Time][level:Threshold]", N, -1, 1)
    with {
        // auto: an image after the last crossing, and the time of another one without a crossing
        start = crossed | (auto & (waited > 2 * N));
        waited = (+(1) : *(1 - crossed)) ~ _;
    };

    time = hslider("[1]Time[unit:ms][scale:log]", 20, 1, 5000, 1);
    trigger = hslider("[2]Trigger[style:menu{'auto':0;'normal':1}]", 0, 0, 1, 1);
    slope = hslider("[3]Slope[style:menu{'rising':0;'falling':1}]", 0, 0, 1, 1);
    threshold = hslider("[4]Threshold", 0, -1, 1, 0.01);
};
