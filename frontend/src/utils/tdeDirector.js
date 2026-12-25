// How the tidal disruption is shown: how fast its clock runs, and where the
// camera goes. The physics (utils/tidalDisruption.js) doesn't know about any
// of it. Plain arithmetic, so it can be tested without a GPU.
//
// The event takes a quarter of an hour and its interesting moments a few
// seconds each, so the clock is a time-lapse that changes speed by beat:
//
//   approach   the star falls in, seen from just behind it
//   tear       slow motion as it is pulled into a stream
//   flight     out with the stream, fast
//   collision  slow again as the first debris back runs into the rest
//   build      fast, while the disk fills
//   disk       slow enough to watch it turn

import { START_R, FREE, tidalRadius, mostBoundPeriod, crossingAngle } from './tidalDisruption';

export const BEATS = ['approach', 'tear', 'flight', 'collision', 'build', 'disk'];
/** What the readout calls where it has got to. */
export const PHASES = ['approach', 'torn', 'returning', 'colliding', 'disk'];

/** Real seconds from the start to the tear, about: the star covers a fixed fraction of its distance each second. */
export const APPROACH_SECONDS = 5.6;
/** Real seconds the finished disk is held for before the next run. */
export const HOLD_SECONDS = 16;
const PERIOD = mostBoundPeriod();
const PLUNGE = Math.log(START_R / tidalRadius()) / (Math.SQRT2 * APPROACH_SECONDS);

/** Which beat the event is in. */
export function beatOf(ev) {
    if (ev.released == null) return 'approach';
    const t = ev.time - ev.released;
    if (t < 62) return 'tear';
    if (ev.firstBack == null) return t < 2.4 * PERIOD ? 'flight' : 'disk';
    // A star that came too close has no collision to wait for: what comes back falls straight in.
    if (ev.flash.since == null ? t < 2.4 * PERIOD : ev.time - ev.flash.since < 2600) return 'collision';
    return t < 4 * PERIOD ? 'build' : 'disk';
}

const SWING = 0.9, GROW = 1.05;
// A deeper dive throws the debris out along a tighter curve, and brings it back to
// a closer crossing: both the clock and the camera go slower for that. 1 is as set.
const calmFor = (ev) => Math.min(1, Math.max(0.75, Math.sqrt((ev.crossR || 0) / 73)));

/** M of the event's time per real second, for its beat. */
export function clockRate(ev, beat = beatOf(ev)) {
    if (beat === 'approach') return PLUNGE * Math.pow(Math.hypot(ev.cm[0], ev.cm[1]), 1.5);
    // Until it happens, hurried along by how far out it will be.
    if (beat === 'collision' && ev.flash.since == null) return 420 * Math.max(1, Math.pow(Math.min(ev.crossR, 300) / 109, 1.5));
    if (beat === 'flight') {
        // As fast as the eye can stay with it: the debris swings round the hole by
        // no more than SWING radians a second (it turns at L/r²), and its distance
        // grows by no more than GROW e-folds (it leaves at √(2/r)).
        const r = Math.max(debrisExtent(ev).centre, ev.rt);
        const calm = calmFor(ev);
        return Math.min(3400, (calm * SWING * r * r) / ev.L, (calm * GROW * Math.pow(r, 1.5)) / Math.SQRT2);
    }
    return { tear: 15, collision: 420, build: 4200, disk: 170 }[beat];
}

/** How fast the clock changes speed, e-folds a second: gently out of the tear, briskly into the collision. */
export function clockEase(beat) {
    return { approach: 8, tear: 8, flight: 4, collision: 3, build: 0.9, disk: 1.6 }[beat];
}

/** The readout's phase, never going back: `last` is the one shown before. */
export function phaseOf(ev, last = 'approach') {
    let now = 'approach';
    if (ev.released != null) now = 'torn';
    if (ev.firstBack != null) now = 'returning';
    if (ev.flash.since != null) now = 'colliding';
    if (ev.flash.since != null && ev.time - ev.released > 2 * PERIOD) now = 'disk';
    return PHASES[Math.max(PHASES.indexOf(now), PHASES.indexOf(last))];
}

/**
 * Where the debris that will come back is: its centre of mass (counting what
 * is already in the disk as at the hole) and how far from there, and from the
 * hole, nine tenths of it lies.
 */
export function debrisExtent(ev) {
    if (ev.extent?.time === ev.time) return ev.extent;
    let m = 0, x = 0, y = 0;
    const s = ev.state;
    for (let k = 0; k < ev.n; k++) {
        if (ev.alive[k] !== FREE || ev.E[k] >= 1) continue;
        const w = ev.weight[k];
        m += w; x += w * s[4 * k]; y += w * s[4 * k + 1];
    }
    const settled = ev.disk.mass.reduce((a, b) => a + b, 0);
    const all = m + 6 * settled || 1;
    x /= all; y /= all;
    // Weighted RMS size: smooth from frame to frame, where a percentile jumps.
    let q = 0;
    for (let k = 0; k < ev.n; k++) {
        if (ev.alive[k] !== FREE || ev.E[k] >= 1) continue;
        q += ev.weight[k] * ((s[4 * k] - x) ** 2 + (s[4 * k + 1] - y) ** 2);
    }
    q += 6 * settled * (x * x + y * y + 900);
    ev.extent = { time: ev.time, x, y, size: Math.sqrt(q / all), centre: Math.hypot(x, y) };
    return ev.extent;
}

const smooth = (t) => { const x = Math.min(Math.max(t, 0), 1); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;
const near = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Between two camera poses: distances by ratio, angles the short way round. */
export function mixPose(a, b, t, turn = near) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    return {
        look: a.look.map((v, i) => mix(v, b.look[i], t)),
        dist: Math.exp(mix(Math.log(a.dist), Math.log(b.dist), t)),
        az: mix(a.az, turn(a.az, b.az), t),
        el: mix(a.el, b.el, t),
        fov: mix(a.fov, b.fov, t),
    };
}

/** The pose of a camera at `from` looking along `dir`, turning about a point `dist` ahead. */
function poseFrom(from, dir, dist, fov) {
    const l = Math.hypot(...dir), d = dir.map((v) => v / l);
    return {
        look: from.map((v, i) => v + dist * d[i]), dist,
        az: Math.atan2(-d[1], -d[0]), el: Math.asin(-d[2]), fov,
    };
}

const DEG = Math.PI / 180;
/** The way round the hole the disk is watched from: the Milky Way passes behind it there (exoticScenes.js `sky`). */
export const DISK_AZIMUTH = 2.75;

/** The camera of one beat of "Follow it". `t` is real seconds into the disk beat; `cross` the way the crossing is from the hole. */
export function beatPose(ev, beat, star, t = 0, drift = 0, cross = 0) {
    const r = Math.hypot(star.x, star.y), a = Math.atan2(star.y, star.x);
    if (beat === 'approach') {
        // Behind the star and off to one side, a few of its radii away; the
        // hole ahead of it, growing. Look between the two.
        const back = 5.2 + 1.6 * smooth((60 - r) / 45);
        const el = 13 * DEG, az = a + 0.5;
        const from = [
            star.x + back * Math.cos(el) * Math.cos(az), star.y + back * Math.cos(el) * Math.sin(az), back * Math.sin(el),
        ];
        const toStar = [star.x - from[0], star.y - from[1], -from[2]].map((v) => v / back);
        const h = Math.hypot(...from), toHole = from.map((v) => -v / h);
        return poseFrom(from, toStar.map((v, i) => v + 0.9 * toHole[i]), back, 50 * DEG);
    }
    if (beat === 'tear') {
        // Beside the pair, both filling the frame.
        return {
            look: [star.x * 0.55, star.y * 0.55, 0], dist: 15 + 1.0 * r, az: a + 0.95, el: 30 * DEG, fov: 50 * DEG,
        };
    }
    const ext = debrisExtent(ev);
    if (beat === 'flight') {
        const ca = Math.atan2(ext.y, ext.x);
        return {
            look: [ext.x * 0.72, ext.y * 0.72, 0],
            dist: Math.max(1.15 * ext.centre + 1.9 * ext.size, 34), az: ca + 1.15, el: 32 * DEG, fov: 50 * DEG,
        };
    }
    const settle = {
        look: [0, 0, 0], dist: 74, az: DISK_AZIMUTH + drift, el: 9.5 * DEG, fov: 50 * DEG,
    };
    if (beat === 'collision') {
        const cr = Math.min(ev.crossR, 130);
        return {
            look: [0.7 * cr * Math.cos(cross), 0.7 * cr * Math.sin(cross), 0],
            dist: 42 + 1.4 * cr, az: cross + 0.9, el: 17 * DEG, fov: 50 * DEG,
        };
    }
    // From the same side as the crossing: the stream comes in along DISK_AZIMUTH,
    // so the way round to there waits until it has faded.
    if (beat === 'build') return { ...settle, dist: 122, az: cross + 0.9, el: 24 * DEG };
    return { ...settle, dist: 74 - 10 * smooth(t / HOLD_SECONDS) };
}

/** Real seconds to cross from the beat before into this one. */
const CROSS = { approach: 0.01, tear: 2.4, flight: 4, collision: 3, build: 4.5, disk: 9 };

/**
 * The camera for a shot. "Follow it" is directed beat by beat; the others keep
 * their own elevation, distance and lens, and only pull back, and look
 * away from the hole, as far as it takes to keep the action in the frame. It
 * remembers the beat it is coming from, so the change is a move, not a cut.
 */
export function createDirector() {
    let beat = 'approach', from = null, since = 0, held = 0, wide = null, drift = 0, cross = null;
    let azFrom = null, azTo = null, last = null, slip = null, lasts = null;
    return {
        reset() { beat = 'approach'; from = null; since = 0; held = 0; wide = null; drift = 0; cross = null; azFrom = null; azTo = null; last = null; slip = null; lasts = null; },
        /**
         * `where` is where the star is, while it is whole; `shot` is exoticScenes.js data. Returns a pose, with no
         * `az` where the shot leaves it alone.
         */
        update(ev, where, shot, dt, drifting = true) {
            const now = beatOf(ev);
            if (now !== beat) { from = beat; beat = now; since = 0; azFrom = azTo; azTo = null; lasts = null; }
            since += dt;
            // Once it is torn, the star is the debris that will come back.
            // Its middle isn't quite where the star's was: the difference is let go gently.
            let star = where;
            if (ev.released == null) last = where;
            else {
                star = debrisExtent(ev);
                if (last) slip = { x: last.x - star.x, y: last.y - star.y, k: 1 };
                last = null;
                if (slip) star = { ...star, x: star.x + slip.k * slip.x, y: star.y + slip.k * slip.y };
                if (slip) slip.k *= Math.exp(-2 * dt);
            }
            // Turned towards the crossing in good time, and never all at once.
            const goalAt = crossingAngle(ev) ?? Math.atan2(star.y, star.x);
            cross = cross == null || now === 'approach' || now === 'tear' ? goalAt : cross + Math.max(-1.2 * calmFor(ev) * dt, Math.min(1.2 * calmFor(ev) * dt, (near(cross, goalAt) - cross) * (1 - Math.exp(-1.6 * dt))));
            if (now === 'disk') held += dt;
            if (drifting && (now === 'disk' || now === 'build')) drift += 0.028 * dt;
            if (shot.follow) {
                const to = beatPose(ev, now, star, held, drift, cross);
                // Both ends' angles are followed round without a break, so the way from one to
                // the other never flips to the other side half way through.
                if (from && since < (lasts ?? CROSS[now])) {
                    const was = beatPose(ev, from, star, held, drift, cross);
                    azFrom = was.az = azFrom == null ? was.az : near(azFrom, was.az);
                    azTo = to.az = near(azTo ?? azFrom, to.az);
                    // Longer over a longer way: turn, closing in and moving across together.
                    lasts ??= Math.max(CROSS[now], (0.8 / calmFor(ev) ** 2) * (Math.abs(to.az - was.az) + Math.abs(Math.log(to.dist / was.dist))
                        + Math.hypot(...to.look.map((v, i) => v - was.look[i])) / Math.max(to.dist, was.dist)));
                    const pose = mixPose(was, to, smooth(since / lasts), (a, b) => b);
                    // What it looks at slides across in step with the distance: at an even
                    // pace, the last of a long way in went by in a blur.
                    const part = (pose.dist - was.dist) / (to.dist - was.dist);
                    if (to.dist < 0.95 * was.dist) pose.look = was.look.map((v, i) => mix(v, to.look[i], part));
                    return pose;
                }
                azTo = to.az = azTo == null ? to.az : near(azTo, to.az);
                return to;
            }
            const goal = framing(ev, star, shot);
            if (!wide) wide = goal;
            const k = 1 - Math.exp(-({ approach: 6, tear: 4, flight: 7 }[now] ?? 1.3) * dt);
            wide = {
                look: wide.look.map((v, i) => mix(v, goal.look[i], k)),
                dist: Math.exp(mix(Math.log(wide.dist), Math.log(goal.dist), k)),
            };
            return wide;
        },
        get held() { return held; },
    };
}

/** The distance and target that keep the hole and what is happening round it inside a shot's frame. */
export function framing(ev, star, shot) {
    const tan = Math.tan(shot.fov / 2);
    const beat = beatOf(ev);
    if (beat === 'approach' || beat === 'tear') {
        const need = (0.8 * Math.hypot(star.x, star.y)) / tan;
        return { look: [star.x / 2, star.y / 2, 0], dist: Math.max(need, Math.min(shot.dist, 40)) };
    }
    if (beat === 'flight') {
        // Hole and stream both: from the one to the far side of the other.
        const ext = debrisExtent(ev);
        const half = 0.5 * (ext.centre + 0.8 * ext.size) || 1;
        const k = half / Math.max(ext.centre, 1);
        return { look: [k * ext.x, k * ext.y, 0], dist: Math.max((1.35 * half) / tan, shot.dist) };
    }
    // The shot's own frame, wide enough at first for the crossing.
    const cr = beat === 'collision' ? Math.min(ev.crossR, 130) : 0;
    return { look: [0, 0, 0], dist: Math.max((1.25 * cr) / tan, shot.dist) };
}
