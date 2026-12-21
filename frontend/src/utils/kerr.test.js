import { describe, it, expect } from 'vitest';
import {
    horizonRadius, iscoRadius, criticalImpact, keplerOmega, hoverTimeDilation,
    orbitTimeDilation, ksGeometry, launchRay, hamiltonian, traceRay, rayDerivative,
    photonOrbit, launchMino, minoPosition, minoAdvance, traceMino,
    MAX_SPIN, FILM_SPIN,
} from './kerr';
import { blackbodyRGB, blackbodyCoord, blackbodyTable, BLACKBODY_MIN_K, BLACKBODY_MAX_K } from './blackbody';

// Equatorial ray coming in from far down -x with impact parameter b along y.
const fromFar = (b, a, opts) => traceRay([-400, b, 0], [1, 0, 0], a, opts);

// Bisect the largest |b| that still falls in, on one side.
function captureEdge(a, sign) {
    let lo = 0.5, hi = 9;
    for (let i = 0; i < 22; i++) {
        const m = (lo + hi) / 2;
        if (fromFar(sign * m, a).fate === 'captured') lo = m; else hi = m;
    }
    return lo;
}

describe('closed-form Kerr quantities', () => {
    it('puts the horizon at 2M without spin and at M when maximal', () => {
        expect(horizonRadius(0)).toBe(2);
        expect(horizonRadius(1)).toBe(1);
    });

    it('has the textbook ISCO radii', () => {
        expect(iscoRadius(0)).toBeCloseTo(6, 6);
        expect(iscoRadius(1)).toBeCloseTo(1, 3);
        // The film's spin: the disk reaches in to about 3.8M.
        expect(iscoRadius(FILM_SPIN)).toBeCloseTo(3.829, 2);
        expect(iscoRadius(MAX_SPIN)).toBeGreaterThan(horizonRadius(MAX_SPIN));
    });

    it('slows time near the hole and not far away', () => {
        expect(hoverTimeDilation(1e9)).toBeCloseTo(1, 6);
        expect(hoverTimeDilation(2)).toBe(0);
        expect(hoverTimeDilation(8)).toBeCloseTo(Math.sqrt(0.75), 9);
        expect(orbitTimeDilation(1e9, 0)).toBeCloseTo(1, 4);
        // No circular orbit inside the photon orbit.
        expect(orbitTimeDilation(2.9, 0)).toBeNull();
        expect(keplerOmega(4, 0)).toBeCloseTo(1 / 8, 12);
    });

    it('reduces Kerr–Schild r to the plain radius without spin', () => {
        const g = ksGeometry(3, 4, 12, 0);
        expect(g.r).toBeCloseTo(13, 12);
        expect(g.f).toBeCloseTo(2 / 13, 12);
    });
});

describe('ray integration', () => {
    it('launches null rays', () => {
        for (const a of [0, 0.6, MAX_SPIN]) {
            const s = launchRay([12, -5, 3], [-0.6, 0.64, 0.48], a);
            expect(Math.abs(hamiltonian(s, a))).toBeLessThan(1e-12);
        }
    });

    it('matches the analytic gradient against finite differences', () => {
        // The force term is where a sign slip would hide: check every component.
        const a = 0.8;
        const s = [3.1, -2.2, 1.7, 0.3, 0.9, -0.4];
        const d = rayDerivative(s, a);
        const e = 1e-6;
        for (let i = 0; i < 3; i++) {
            const up = [...s]; up[i] += e;
            const dn = [...s]; dn[i] -= e;
            const fd = -(hamiltonian(up, a) - hamiltonian(dn, a)) / (2 * e);
            expect(d[3 + i]).toBeCloseTo(fd, 6);
        }
    });

    it('keeps rays null over a whole flight', () => {
        const a = 0.9;
        const { fate, state } = fromFar(8, a);
        expect(fate).toBe('escaped');
        expect(Math.abs(hamiltonian(state, a))).toBeLessThan(1e-4);
    });

    it('casts a shadow of radius 3√3 M without spin', () => {
        expect(captureEdge(0, 1)).toBeCloseTo(3 * Math.sqrt(3), 2);
        expect(captureEdge(0, -1)).toBeCloseTo(3 * Math.sqrt(3), 2);
    });

    it('flattens the shadow on the prograde side when spinning', () => {
        // Rays moving +x at +y circle the z axis clockwise, against the spin:
        // they are the retrograde ones and are caught from further out.
        const a = 0.9;
        const { prograde, retrograde } = criticalImpact(a);
        expect(captureEdge(a, 1)).toBeCloseTo(retrograde, 2);
        expect(captureEdge(a, -1)).toBeCloseTo(prograde, 2);
    });

    it('bends a distant ray by about 4M/b', () => {
        const b = 60;
        const { fate, state } = traceRay([-3000, b, 0], [1, 0, 0], 0, { escape: 3000, scale: 0.02 });
        expect(fate).toBe('escaped');
        const bend = Math.atan2(-state[4], state[3]);
        // Weak-field value, plus the first correction and the finite start.
        expect(bend).toBeGreaterThan(4 / b);
        expect(bend).toBeLessThan((4 / b) * 1.12);
    });

    it('sees the far side of the disk over the top of the hole', () => {
        // The Interstellar picture: a ray aimed just over the hole from near
        // the disk plane is bent down onto the disk behind it.
        const a = FILM_SPIN;
        const n = Math.hypot(1, 0.15);
        const { crossings } = traceRay([-30, 0, 1.5], [1 / n, 0, 0.15 / n], a);
        expect(crossings.length).toBeGreaterThan(0);
        // Aimed upward, yet it lands on the disk behind the hole, inside
        // where the film's disk reaches.
        expect(crossings[0].x).toBeGreaterThan(0);
        expect(crossings[0].r).toBeLessThan(15);
    });
});

describe('the separated form the shader runs', () => {
    // A camera at 30 M looking at the hole from `el`, over a grid of pixels.
    const rays = [0.07, 0.6, 1.2].flatMap((el) => {
        const pos = [30 * Math.cos(el), 0, 30 * Math.sin(el)];
        return [-0.33, -0.21, -0.12, 0.05, 0.17, 0.29].flatMap((X) => [-0.23, -0.02, 0.19].map((Y) => {
            const d = [-Math.cos(el) - Y * Math.sin(el), X, -Math.sin(el) + Y * Math.cos(el)];
            const n = Math.hypot(...d);
            return { pos, dir: d.map((v) => v / n) };
        }));
    });

    it('starts where the ray does, going the way it goes', () => {
        for (const a of [0, FILM_SPIN, MAX_SPIN]) {
            const pos = [12, -5, 3], dir = [-0.6, 0.64, 0.48];
            const q = launchMino(pos, dir, a);
            minoPosition(q).forEach((v, i) => expect(v).toBeCloseTo(pos[i], 10));
            // Its velocity is rayDerivative's, up to the change of clock.
            const e = 1e-5;
            const p1 = minoPosition(minoAdvance(q, e)), p0 = minoPosition(minoAdvance(q, -e));
            const v = p1.map((x, i) => x - p0[i]);
            const w = rayDerivative(launchRay(pos, dir, a), a).slice(0, 3);
            const nv = Math.hypot(...v), nw = Math.hypot(...w);
            v.forEach((x, i) => expect(x / nv).toBeCloseTo(w[i] / nw, 6));
        }
    });

    it('follows the same rays as the Kerr–Schild integrator', () => {
        for (const a of [0, FILM_SPIN, MAX_SPIN]) {
            for (const { pos, dir } of rays) {
                // The step the shader takes at "high", against a fine one.
                const fast = traceMino(pos, dir, a, { scale: 0.17 });
                const slow = traceRay(pos, dir, a, { scale: 0.01, escape: 4000 });
                expect(fast.fate).toBe(slow.fate);
                expect(fast.steps).toBeLessThan(120);
                const inDisk = (c) => c.r > iscoRadius(a) && c.r < 15;
                const c1 = fast.crossings.filter(inDisk)[0], c2 = slow.crossings.filter(inDisk)[0];
                if (c1 && c2) expect(Math.hypot(c1.x - c2.x, c1.y - c2.y)).toBeLessThan(0.03);
                if (fast.fate === 'escaped') {
                    const v = rayDerivative(slow.state, a).slice(0, 3);
                    const n = Math.hypot(...v);
                    // Within a pixel or so of the same place on the sky.
                    expect(Math.hypot(...v.map((x, i) => x / n - fast.dir[i]))).toBeLessThan(3e-3);
                }
            }
        }
    });

    it('has the closed-form shadow edges', () => {
        const edge = (a, sign) => {
            let lo = 0.5, hi = 9;
            for (let i = 0; i < 26; i++) {
                const m = (lo + hi) / 2;
                if (traceMino([-4000, sign * m, 0], [1, 0, 0], a, { scale: 0.05 }).fate === 'captured') lo = m; else hi = m;
            }
            return lo;
        };
        expect(edge(0, 1)).toBeCloseTo(3 * Math.sqrt(3), 2);
        const { prograde, retrograde } = criticalImpact(0.9);
        expect(edge(0.9, 1)).toBeCloseTo(retrograde, 2);
        expect(edge(0.9, -1)).toBeCloseTo(prograde, 2);
    });

    it('has the textbook photon orbits', () => {
        expect(photonOrbit(0)).toBeCloseTo(3, 12);
        expect(photonOrbit(1)).toBeCloseTo(1, 6);
        // Between the horizon and the disk, so stopping there loses nothing.
        for (const a of [0, FILM_SPIN, MAX_SPIN]) {
            expect(photonOrbit(a)).toBeGreaterThan(horizonRadius(a));
            expect(photonOrbit(a)).toBeLessThan(iscoRadius(a));
        }
    });
});

describe('blackbody colour', () => {
    it('is about white near the sRGB white point and neutral in luminance', () => {
        const [r, g, b] = blackbodyRGB(6504);
        expect(r).toBeCloseTo(1, 1);
        expect(g).toBeCloseTo(1, 1);
        expect(b).toBeCloseTo(1, 1);
        const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        expect(lum(blackbodyRGB(3000))).toBeCloseTo(1, 1);
    });

    it('runs from red to blue with temperature', () => {
        const [r1, g1, b1] = blackbodyRGB(2500);
        expect(r1).toBeGreaterThan(g1);
        expect(g1).toBeGreaterThan(b1);
        const [r2, , b2] = blackbodyRGB(25000);
        expect(b2).toBeGreaterThan(r2);
    });

    it('fills a lookup across its whole range', () => {
        const t = blackbodyTable(64);
        expect(t.length).toBe(256);
        expect(blackbodyCoord(BLACKBODY_MIN_K)).toBe(0);
        expect(blackbodyCoord(BLACKBODY_MAX_K)).toBe(1);
        expect(t.every(Number.isFinite)).toBe(true);
    });
});
