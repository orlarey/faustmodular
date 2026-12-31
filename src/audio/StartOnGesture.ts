/*				STARTONGESTURE.TS
    A browser lets a page make sound only once the user has acted in it, and it does not start the audio by itself: the
    first click, touch or key does. The listeners stay: a phone also interrupts the audio (a call, the screen locked).
*/

// The events that a browser takes as an action of the user, before the page handles them.
const GESTURES = ["pointerdown", "mousedown", "pointerup", "touchend", "keydown"];

export function startOnGesture(context: AudioContext): void {
    const start = () => {
        if (context.state != "running" && context.state != "closed") context.resume().catch(() => { /* not taken as an action: the next one */ });
    };
    for (const type of GESTURES) window.addEventListener(type, start, { capture: true, passive: true });
}
