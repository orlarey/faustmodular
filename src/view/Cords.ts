/*				CORDS.TS
    The cables as cords: each has a length, a little more than the distance between its two ends, and hangs under its own
    weight. The same rule for all of them, audio or modulation, in a rack or not, and for the one in the hand.

    - At rest, a cord has the shape of a heavy cord held by its two ends: a catenary (hang).
    - Its length follows the distance. When an end moves, it takes the cord with it: only a part of the way is left to the
      weight of its belly, a mass held to its place at rest by a damped spring (Cords). It is late by some pixels, passes its
      place by hardly anything, and is at rest within about a third of a second: a stiff cable, not a rubber band.
      Nothing is computed once the cords are at rest; none swings when the system asks for less motion.
*/

export interface Point {
    x: number;
    y: number;
}

export const SLACK = 1.12;              // the length of a cord, for a distance of 1
export const SPARE = 20;                // px more, so that a short cord hangs too

// A catenary, the y axis downwards.
export interface Hanging {
    a: Point;
    b: Point;
    length: number;
    at(t: number): { p: Point; along: Point };      // the point at the part t of its length, and the direction there
}

const NARROW = 6;                       // px: the ends of a cord are computed at least this far from each other, sideways

export function hang(a: Point, b: Point): Hanging {
    // from left to right
    const [l, r, reversed] = a.x <= b.x ? [a, b, false] : [b, a, true];
    const real = r.x - l.x, h = Math.max(NARROW, real), rise = l.y - r.y;
    const length = SLACK * Math.hypot(h, rise) + SPARE;
    // sinh(u) / u = √(length² − rise²) / h, with u = h / 2c
    const ratio = Math.sqrt(length * length - rise * rise) / h;
    let low = 1e-6, high = 40;
    for (let i = 0; i < 50; i++) {
        const u = (low + high) / 2;
        if (Math.sinh(u) / u < ratio) low = u; else high = u;
    }
    const c = h / (low + high);
    const bottom = h / 2 - c * Math.atanh(rise / length);       // its lowest point, from the left end
    const start = c * Math.sinh(-bottom / c);                   // the length from it to the left end
    const top = Math.hypot(c, start);
    return {
        a, b, length,
        at(t: number) {
            const s = start + (reversed ? 1 - t : t) * length, n = Math.hypot(c, s), way = reversed ? -1 : 1;
            return {
                p: { x: l.x + (bottom + c * Math.asinh(s / c)) * (real / h), y: l.y - (n - top) },
                along: { x: way * (c / n) * (real / h), y: -way * (s / n) },
            };
        },
    };
}

const PIECES = 12;

// The path of a cord whose belly is moved by `sway` from its place at rest; its ends do not move.
export function cordPath(cord: Hanging, sway: Point = { x: 0, y: 0 }): string {
    const third = cord.length / PIECES / 3;
    const node = (t: number) => {
        const { p, along } = cord.at(t);
        const w = 4 * t * (1 - t), slope = (4 - 8 * t) / cord.length;
        return { x: p.x + sway.x * w, y: p.y + sway.y * w, dx: along.x + sway.x * slope, dy: along.y + sway.y * slope };
    };
    const f = (v: number) => String(Math.round(v * 100) / 100);
    let before = node(0);
    let path = `M${f(cord.a.x)},${f(cord.a.y)}`;
    for (let i = 1; i <= PIECES; i++) {
        const next = node(i / PIECES), end = i == PIECES ? cord.b : next;
        path += ` C${f(before.x + before.dx * third)},${f(before.y + before.dy * third)} ${f(next.x - next.dx * third)},${f(next.y - next.dy * third)} ${f(end.x)},${f(end.y)}`;
        before = next;
    }
    return path;
}

const PULSE = 2 * Math.PI * 3;          // of the spring: 3 swings per second
const DAMPING = 0.7;                    // 1: no swing at all
const WEIGHT = 0.35;                    // the part of the way of the belly that is late
const REACH = 0.06;                     // the belly goes no further from its place than this part of the length
const STILL = 0.3;                      // px, and px in a tenth of a second: at rest

// One step of the belly of a cord, `dt` seconds.
export function swing(sway: Point, speed: Point, dt: number): void {
    for (const axis of ["x", "y"] as const) {
        speed[axis] += (-PULSE * PULSE * sway[axis] - 2 * DAMPING * PULSE * speed[axis]) * dt;
        sway[axis] += speed[axis] * dt;
    }
}

interface Cord {
    hanging: Hanging;
    belly: Point;               // at rest
    sway: Point;
    speed: Point;
    draw: (path: string) => void;
}

export class Cords {
    private fCords = new Map<string, Cord>();
    private fMoving = new Set<Cord>();
    private fFrame = 0;
    private fLast = 0;

    // A cord between two points, drawn at once; if one has moved, the cord swings. `from`: where its belly was, for a
    // new cord (the one that was in the hand).
    set(id: string, a: Point, b: Point, draw: (path: string) => void, from?: Point | null): void {
        const hanging = hang(a, b), belly = hanging.at(0.5).p;
        const known = this.fCords.get(id);
        const cord: Cord = known ?? { hanging, belly, sway: { x: 0, y: 0 }, speed: { x: 0, y: 0 }, draw };
        const was = known ? known.belly : from ?? belly;
        const dx = was.x - belly.x, dy = was.y - belly.y;
        Object.assign(cord, { hanging, belly, draw });
        this.fCords.set(id, cord);
        if (Math.hypot(dx, dy) > STILL && !Cords.still()) {
            // the cord that was in the hand goes on from where it was
            const part = known ? WEIGHT : 1;
            cord.sway.x += part * dx;
            cord.sway.y += part * dy;
            const far = Math.hypot(cord.sway.x, cord.sway.y), most = REACH * hanging.length;
            if (far > most) { cord.sway.x *= most / far; cord.sway.y *= most / far; }
            this.fMoving.add(cord);
            this.run();
        }
        draw(cordPath(hanging, cord.sway));
    }

    // Where the belly of a cord is.
    belly(id: string): Point | null {
        const cord = this.fCords.get(id);
        return cord ? { x: cord.belly.x + cord.sway.x, y: cord.belly.y + cord.sway.y } : null;
    }

    remove(id: string): void {
        const cord = this.fCords.get(id);
        if (!cord) return;
        this.fCords.delete(id);
        this.fMoving.delete(cord);
    }

    get moving(): boolean {
        return this.fMoving.size > 0;
    }

    private static still(): boolean {
        return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    }

    private run(): void {
        if (this.fFrame) return;
        this.fLast = performance.now();
        const step = (now: number) => {
            // a frame late does not make them jump
            const dt = Math.min(1 / 30, Math.max(0, now - this.fLast) / 1000);
            this.fLast = now;
            for (const cord of Array.from(this.fMoving)) {
                swing(cord.sway, cord.speed, dt);
                if (Math.hypot(cord.sway.x, cord.sway.y) < STILL && Math.hypot(cord.speed.x, cord.speed.y) < 10 * STILL) {
                    cord.sway = { x: 0, y: 0 };
                    cord.speed = { x: 0, y: 0 };
                    this.fMoving.delete(cord);
                }
                cord.draw(cordPath(cord.hanging, cord.sway));
            }
            this.fFrame = this.fMoving.size > 0 ? requestAnimationFrame(step) : 0;
        };
        this.fFrame = requestAnimationFrame(step);
    }
}
