import { describe, it, expect } from 'vitest';
import {
    APPROACH_SECONDS, BEATS, PHASES, HOLD_SECONDS, beatOf, clockRate, clockEase, phaseOf, createDirector, framing, mixPose,
} from './tdeDirector';
import { createEvent, stepEvent, debrisShape } from './tidalDisruption';
import { EXOTIC } from './exoticScenes';

// The whole show at a frame rate, the way components/exoticSceneSetup.js runs it.
function play(beta, onFrame, { fps = 30, shot = EXOTIC.tde.shots.follow, max = 90 } = {}) {
    const ev = createEvent(beta, { nAlong: 201, nAcross: 3 });
    const director = createDirector();
    let rate = clockRate(ev), phase = 'approach', t = 0;
    for (; t < max && director.held < HOLD_SECONDS; t += 1 / fps) {
        const beat = beatOf(ev), goal = clockRate(ev, beat);
        rate = goal * Math.exp(Math.log(rate / goal) * Math.exp(-clockEase(beat) / fps));
        for (let left = rate / fps; left > 0; left -= 40) stepEvent(ev, Math.min(left, ev.released == null ? 4 : 40));
        phase = phaseOf(ev, phase);
        const star = ev.released == null ? { x: ev.cm[0], y: ev.cm[1] }
            : ev.time - ev.released < 400 ? debrisShape(ev) : null;
        onFrame({ t, ev, beat, phase, star, pose: director.update(ev, star, shot, 1 / fps, true) });
    }
    return { ev, t };
}

// Whole runs of the event: seconds each.
describe('how the disruption is shown', { timeout: 60000 }, () => {
    it('gives the star at least six seconds to fall in, then runs the beats and phases in order', () => {
        const beats = [], phases = [];
        let tear = null;
        const { t } = play(1.5, (f) => {
            if (beats.at(-1) !== f.beat) beats.push(f.beat);
            if (phases.at(-1) !== f.phase) phases.push(f.phase);
            if (tear == null && f.ev.released != null) tear = f.t;
        });
        expect(tear).toBeGreaterThan(6);
        expect(tear).toBeLessThan(APPROACH_SECONDS * 1.6);
        expect(beats).toEqual(BEATS);
        expect(phases).toEqual(PHASES);
        expect(t).toBeLessThan(80);
    });

    it('never takes the readout back a step, however deep the dive', () => {
        for (const beta of [1, 2.2, 3.4]) {
            let last = 0;
            const { t } = play(beta, ({ phase }) => {
                const i = PHASES.indexOf(phase);
                expect(i).toBeGreaterThanOrEqual(last);
                last = i;
            }, { fps: 20 });
            // Too deep, and what would have come back goes straight in with the first pass.
            expect(last, `β = ${beta}`).toBeGreaterThanOrEqual(PHASES.indexOf(beta > 3 ? 'torn' : 'disk'));
            // Every run ends, a star swallowed too soon for a disk included.
            expect(t).toBeLessThan(89);
        }
    });

    it('moves the camera without a jump, and keeps it out of the hole', () => {
        const eye = (p) => p.look.map((v, i) => v + p.dist * [Math.cos(p.el) * Math.cos(p.az), Math.cos(p.el) * Math.sin(p.az), Math.sin(p.el)][i]);
        for (const beta of [1, 1.5, 2.5]) {
            let was = null, worst = [0, ''];
            play(beta, ({ pose, t, beat, star }) => {
                const at = eye(pose);
                expect(at.every(Number.isFinite)).toBe(true);
                expect(Math.hypot(...at)).toBeGreaterThan(8);
                // Riding along with the star, what counts is where it is from the star.
                const on = beat === 'approach' ? [star.x, star.y, 0] : [0, 0, 0];
                const from = at.map((v, i) => v - on[i]);
                if (was && was.beat === beat) {
                    const moved = Math.hypot(...from.map((v, i) => v - was.from[i])) / pose.dist;
                    if (moved > worst[0]) worst = [moved, `${beat} at ${t.toFixed(2)} s, β ${beta}`];
                }
                was = { from, beat };
            }, { fps: 60 });
            // Of its distance from what it looks at, a sixtieth of a second.
            expect(worst[0], worst[1]).toBeLessThan(0.04);
        }
    });

    it('keeps star and hole inside every fixed shot as the star falls in', () => {
        for (const id of ['above', 'tilted', 'close']) {
            const shot = EXOTIC.tde.shots[id];
            const ev = createEvent(1.5, { nAlong: 101, nAcross: 3 });
            while (ev.released == null) {
                stepEvent(ev, 8);
                const star = { x: ev.cm[0], y: ev.cm[1] };
                const { look, dist } = framing(ev, star, shot);
                const tan = Math.tan(shot.fov / 2);
                expect(Math.hypot(star.x - look[0], star.y - look[1])).toBeLessThan(dist * tan);
                expect(Math.hypot(...look)).toBeLessThan(dist * tan);
            }
        }
    });

    it('crosses between poses the short way round', () => {
        const a = { look: [0, 0, 0], dist: 10, az: 3, el: 0, fov: 1 }, b = { look: [2, 0, 0], dist: 1000, az: -3, el: 1, fov: 1 };
        const m = mixPose(a, b, 0.5);
        expect(m.dist).toBeCloseTo(100, 9);
        expect(Math.cos(m.az)).toBeCloseTo(-1, 2);
        expect(mixPose(a, b, 0)).toBe(a);
        expect(mixPose(a, b, 1)).toBe(b);
    });
});
