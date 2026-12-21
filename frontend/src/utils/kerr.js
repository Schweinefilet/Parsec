// The Kerr black hole, in the units the /gargantua shader works in (G = c = M = 1,
// so every length is in gravitational radii, GM/c²).
//
// The shader in utils/gargantuaShaders.js bends every pixel's ray through this
// spacetime on the GPU, by the separated equations in the second half of this
// file (traceMino). The first half steps the same rays by brute force in
// Cartesian coordinates: slower, simpler to trust, still what the neutron star
// runs, and what the tests hold the fast form to. This file is the same maths on the CPU, for two jobs:
// the page's readouts (horizon, ISCO, time dilation at the camera) and the
// tests, which trace rays here and check them against the closed-form results a
// renderer has to reproduce. A sign error in a geodesic integrator still draws a
// plausible black hole; only numbers catch it.
//
// Coordinates: Cartesian Kerr–Schild, spin along +z. The metric is
//   g_μν = η_μν + f l_μ l_ν,   f = 2r³ / (r⁴ + a²z²),
//   l_μ = (1, (rx + ay)/(r² + a²), (ry − ax)/(r² + a²), z/r)
// with r the Boyer–Lindquist radius, defined implicitly by
//   x² + y² + z² = r² + a²(1 − z²/r²).
// Unlike Boyer–Lindquist it has no singularity at the horizon, so a ray just
// keeps going in, and no pole on the spin axis, so nothing streaks there.
//
// Rays follow Hamilton's equations for H = ½ g^μν p_μ p_ν, which for this
// metric is ½(−E² + |p|² − f L²) with L = E + l·p. Both gradients are written
// out analytically (∂r/∂x and friends below) rather than by finite differences:
// three times cheaper on the GPU, and exact.

/** Thorne's 1974 limit: a disk's captured photons stop a hole spinning up past this. */
export const MAX_SPIN = 0.998;

/** The spin DNGR rendered Gargantua at for the film (James et al. 2015, §4). */
export const FILM_SPIN = 0.6;

/** Outer event horizon, r₊ = 1 + √(1 − a²). */
export function horizonRadius(a) {
    return 1 + Math.sqrt(Math.max(0, 1 - a * a));
}

/**
 * Innermost stable circular orbit for a prograde disk (Bardeen, Press &
 * Teukolsky 1972). 6 at a = 0, falling to 1 as a → 1. The disk's inner edge.
 */
export function iscoRadius(a) {
    const z1 = 1 + Math.cbrt(1 - a * a) * (Math.cbrt(1 + a) + Math.cbrt(1 - a));
    const z2 = Math.sqrt(3 * a * a + z1 * z1);
    return 3 + z2 - Math.sqrt((3 - z1) * (3 + z1 + 2 * z2));
}

/**
 * Critical impact parameters of equatorial light: a photon with |b| below
 * these is captured. Prograde (co-rotating) light gets closer, which is why a
 * spinning hole's shadow is flattened on one side.
 */
export function criticalImpact(a) {
    return {
        prograde: -a + 6 * Math.cos(Math.acos(-a) / 3),
        retrograde: a + 6 * Math.cos(Math.acos(a) / 3),
    };
}

/** Keplerian angular velocity of a prograde circular orbit, dφ/dt. */
export function keplerOmega(r, a) {
    return 1 / (Math.pow(r, 1.5) + a);
}

/**
 * dτ/dt for an observer hovering at radius r in the equatorial plane. 1 far
 * away, 0 at r = 2 (the edge of the ergosphere, past which nothing can hover).
 */
export function hoverTimeDilation(r) {
    return r <= 2 ? 0 : Math.sqrt(1 - 2 / r);
}

/**
 * dτ/dt for a circular orbit at r (the planet case: Miller's world orbits).
 * Null where no circular orbit exists.
 */
export function orbitTimeDilation(r, a) {
    const q = Math.pow(r, 1.5) - 3 * Math.sqrt(r) + 2 * a;
    if (q <= 0) return null;
    return Math.pow(r, 0.75) * Math.sqrt(q) / (Math.pow(r, 1.5) + a);
}

/** Boyer–Lindquist r and the metric pieces at a Kerr–Schild point. */
export function ksGeometry(x, y, z, a) {
    const w = x * x + y * y + z * z - a * a;
    const r2 = 0.5 * (w + Math.sqrt(w * w + 4 * a * a * z * z));
    const r = Math.sqrt(r2);
    const S = r2 + a * a;
    const Q = r2 * r2 + a * a * z * z;
    return {
        r, r2, S, Q,
        f: (2 * r2 * r) / Q,
        lx: (r * x + a * y) / S,
        ly: (r * y - a * x) / S,
        lz: z / r,
    };
}

/**
 * d/dλ of the state [x, y, z, px, py, pz] (E = 1). Mirrors `rayDeriv` in the
 * shader line for line — change one, change the other.
 */
export function rayDerivative(s, a) {
    const [x, y, z, px, py, pz] = s;
    const { r, r2, S, Q, f, lx, ly, lz } = ksGeometry(x, y, z, a);
    const L = 1 + lx * px + ly * py + lz * pz;

    // ∂r/∂xᵢ, from differentiating the implicit definition of r.
    const rx = (r2 * r * x) / Q;
    const ry = (r2 * r * y) / Q;
    const rz = (r * z * (r2 + a * a)) / Q;

    // ∂f/∂xᵢ, f = 2r³/Q.
    const c = 2 / (Q * Q);
    const r3 = r2 * r;
    const dfx = c * (3 * r2 * rx * Q - r3 * 4 * r3 * rx);
    const dfy = c * (3 * r2 * ry * Q - r3 * 4 * r3 * ry);
    const dfz = c * (3 * r2 * rz * Q - r3 * (4 * r3 * rz + 2 * a * a * z));

    // ∂L/∂xᵢ, with the momentum held fixed.
    const B = x * px + y * py;
    const A = r * B + a * (y * px - x * py);
    const S2 = S * S;
    const dLx = ((rx * B + r * px - a * py) * S - A * 2 * r * rx) / S2 - (pz * z * rx) / r2;
    const dLy = ((ry * B + r * py + a * px) * S - A * 2 * r * ry) / S2 - (pz * z * ry) / r2;
    const dLz = (rz * B * S - A * 2 * r * rz) / S2 + (pz * (r - z * rz)) / r2;

    const hL2 = 0.5 * L * L;
    const fL = f * L;
    return [
        px - fL * lx, py - fL * ly, pz - fL * lz,
        hL2 * dfx + fL * dLx, hL2 * dfy + fL * dLy, hL2 * dfz + fL * dLz,
    ];
}

/** H for a state — zero on a light ray; its drift measures integration error. */
export function hamiltonian(s, a) {
    const { f, lx, ly, lz } = ksGeometry(s[0], s[1], s[2], a);
    const L = 1 + lx * s[3] + ly * s[4] + lz * s[5];
    return 0.5 * (-1 + s[3] * s[3] + s[4] * s[4] + s[5] * s[5] - f * L * L);
}

/**
 * A light ray leaving `pos` along the unit vector `dir`: picks |p| so the
 * state is null (H = 0). Positive root of
 *   k²(1 − f(l·n)²) − 2fk(l·n) − (1 + f) = 0.
 */
export function launchRay(pos, dir, a) {
    const { f, lx, ly, lz } = ksGeometry(pos[0], pos[1], pos[2], a);
    const ln = lx * dir[0] + ly * dir[1] + lz * dir[2];
    const A = 1 - f * ln * ln;
    const B = -2 * f * ln;
    const C = -(1 + f);
    const k = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
    return [pos[0], pos[1], pos[2], k * dir[0], k * dir[1], k * dir[2]];
}

/**
 * Affine step for a ray at radius r. Small near the hole, where the bending
 * happens, large far out, where nothing does. `scale` is the quality knob.
 * The neutron star's `stepSize` is the same rule.
 */
export function stepSize(r, rh, scale) {
    return scale * Math.max(r - 0.9 * rh, 0.06) * Math.min(Math.max(r / 3, 1), 6);
}

/** One classical Runge–Kutta step. */
export function rk4Step(s, a, h) {
    const add = (u, k, m) => u.map((v, i) => v + m * k[i]);
    const k1 = rayDerivative(s, a);
    const k2 = rayDerivative(add(s, k1, h / 2), a);
    const k3 = rayDerivative(add(s, k2, h / 2), a);
    const k4 = rayDerivative(add(s, k3, h), a);
    return s.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
}

/**
 * Follow a ray until it falls in or gets past `escape`. Returns its fate, the
 * final state, the step count, and every crossing of the equatorial plane
 * (where the shader looks for the disk).
 */
export function traceRay(pos, dir, a, { escape = 1.01 * Math.hypot(...pos), scale = 0.04, maxSteps = 20000 } = {}) {
    const rh = horizonRadius(a);
    let s = launchRay(pos, dir, a);
    const crossings = [];
    for (let n = 0; n < maxSteps; n++) {
        const { r } = ksGeometry(s[0], s[1], s[2], a);
        if (r < 0.98 * rh) return { fate: 'captured', state: s, steps: n, crossings };
        if (r > escape && s[0] * s[3] + s[1] * s[4] + s[2] * s[5] > 0) {
            return { fate: 'escaped', state: s, steps: n, crossings };
        }
        const next = rk4Step(s, a, Math.min(stepSize(r, rh, scale), 0.1 * r + 1));
        if (Math.sign(next[2]) !== Math.sign(s[2]) && next[2] !== 0) {
            const t = s[2] / (s[2] - next[2]);
            const cx = s[0] + t * (next[0] - s[0]);
            const cy = s[1] + t * (next[1] - s[1]);
            crossings.push({ x: cx, y: cy, r: ksGeometry(cx, cy, 0, a).r });
        }
        s = next;
    }
    return { fate: 'unfinished', state: s, steps: maxSteps, crossings };
}

// ── the same rays, separated ────────────────────────────────────────────────
//
// What the shader integrates. Kerr's light rays have a third constant (Carter
// 1968), and in Mino time (dλ_affine = Σ dλ, Σ = r² + a²u²) the radial and
// polar motions come apart into polynomials. With w = 1/r and a unit vector s:
//
//   w'' = ½ d/dw [ (1 + (a² − aLz) w²)² − K w² (1 − 2w + a²w²) ]
//   s'' = a² s_z ẑ − (J² + 2a² s_z²) s
//
// (J² = Q + Lz², K = J² + a² − 2aLz.) s is the direction from the hole with
// the frame dragging taken out; the dragging is a turn χ about the spin axis,
//
//   χ' = a (2w − aLz w² − w') / (1 − 2w + a²w²)
//
// and a point's place in Kerr–Schild coordinates is
//   (x + iy, z) = ((r + ia)(s_x + i s_y) e^{iχ}, r s_z).
//
// It is the same ray as rayDerivative's, exactly, for a fraction of the work:
// each evaluation is a few multiplies rather than a few hundred; neither
// force depends on velocity, so a Runge–Kutta–Nyström step gets fourth order
// from three of them; and far from the hole w and s are almost harmonic, so a
// few dozen steps do for a whole ray. Infinity is just w = 0, so an escaping
// ray's direction on the sky is exact instead of wherever it was at a cutoff
// radius. Writing the direction as a vector and not as angles keeps the spin
// axis from being a pole.

/** The innermost photon orbit (equatorial, prograde): a ray heading in from there never turns back. */
export function photonOrbit(a) {
    return 2 * (1 + Math.cos((2 / 3) * Math.acos(-a)));
}

/**
 * A ray leaving `pos` along the unit vector `dir`, as Mino-time state: w, w',
 * s, s', χ, and its constants. The shader's `launchMino`.
 */
export function launchMino(pos, dir, a) {
    const g = ksGeometry(pos[0], pos[1], pos[2], a);
    const [x, y, z, px, py, pz] = launchRay(pos, dir, a);
    const { r, r2, S, Q, f, lx, ly, lz } = g;
    const fL = f * (1 + lx * px + ly * py + lz * pz);
    const sigma = Q / r2;
    // The velocity in Mino time, and its radial part along ∇r.
    const v = [px - fL * lx, py - fL * ly, pz - fL * lz].map((q) => q * sigma);
    const dr = (r * (r2 * (x * v[0] + y * v[1]) + S * z * v[2])) / Q;
    const ex = v[0] - dr * lx, ey = v[1] - dr * ly;
    const Lz = x * py - y * px;
    const w = 1 / r;
    const dw = -dr * w * w;
    const k = { a, Lz };
    const dchi = twistRate(w, dw, { ...k, K: NaN });
    const ds = [
        (r * ex + a * ey) / S + dchi * ly,
        (r * ey - a * ex) / S - dchi * lx,
        (v[2] - dr * lz) / r,
    ];
    k.J2 = ds[0] ** 2 + ds[1] ** 2 + ds[2] ** 2 - a * a * lz * lz;
    k.K = k.J2 + a * a - 2 * a * Lz;
    return { w, dw, s: [lx, ly, lz], ds, chi: 0, k };
}

/** χ', in whichever of its two equal forms isn't 0/0 at the horizon. */
export function twistRate(w, dw, { a, Lz, K }) {
    const n = 2 * w - a * Lz * w * w;
    const D = 1 - 2 * w + a * a * w * w;
    // K is NaN only at launch, before it is known.
    if (dw > 0 && n > 0 && K === K) return (a * (K * w * w - 2 * n - D)) / (n + dw);
    return (a * (n - dw)) / D;
}

/** [w'', s''] at w, s. The shader's `minoForce`. */
export function minoForce(w, s, { a, Lz, J2, K }) {
    const a2 = a * a;
    const m = a2 - a * Lz;
    const c = J2 + 2 * a2 * s[2] * s[2];
    return [
        w * (2 * m - K + w * (3 * K + 2 * w * (m * m - a2 * K))),
        -c * s[0], -c * s[1], (a2 - c) * s[2],
    ];
}

/**
 * The Mino-time step: a fixed fraction of a radian of the ray's sweep round
 * the hole, less close in where the higher powers of w bite, and never so long
 * that a ray aimed straight at the hole skips it.
 */
export function minoStep(w, { J2, K }, scale) {
    return scale / Math.sqrt(Math.max(J2, K) * (1 + 6 * w) + 1);
}

/** One Runge–Kutta–Nyström step of length h: fourth order, three forces. */
export function minoAdvance(q, h) {
    const { w, dw, s, ds, k } = q;
    const [f1, ...g1] = minoForce(w, s, k);
    const wm = w + 0.5 * h * dw + 0.125 * h * h * f1;
    const [f2, ...g2] = minoForce(wm, s.map((v, i) => v + 0.5 * h * ds[i] + 0.125 * h * h * g1[i]), k);
    const [f3, ...g3] = minoForce(w + h * dw + 0.5 * h * h * f2, s.map((v, i) => v + h * ds[i] + 0.5 * h * h * g2[i]), k);
    const out = {
        w: w + h * dw + (h * h / 6) * (f1 + 2 * f2),
        dw: dw + (h / 6) * (f1 + 4 * f2 + f3),
        s: s.map((v, i) => v + h * ds[i] + (h * h / 6) * (g1[i] + 2 * g2[i])),
        ds: ds.map((v, i) => v + (h / 6) * (g1[i] + 4 * g2[i] + g3[i])),
        k,
    };
    // The twist is an integral along the way: Simpson's rule.
    out.chi = q.chi + (h / 6) * (twistRate(w, dw, k)
        + 4 * twistRate(wm, dw + 0.25 * h * (f1 + f2), k) + twistRate(out.w, out.dw, k));
    return out;
}

/** The Kerr–Schild point of a Mino-time state. */
export function minoPosition({ w, s, chi, k: { a } }) {
    const r = 1 / w;
    const x = r * s[0] - a * s[1], y = r * s[1] + a * s[0];
    const c = Math.cos(chi), sn = Math.sin(chi);
    return [c * x - sn * y, sn * x + c * y, r * s[2]];
}

/** traceRay, in Mino time: `dir` is where an escaped ray ends up on the sky. */
export function traceMino(pos, dir, a, { scale = 0.12, maxSteps = 2000 } = {}) {
    const wIn = 1 / photonOrbit(a);
    let q = launchMino(pos, dir, a);
    const crossings = [];
    for (let n = 0; n < maxSteps; n++) {
        if (q.w > wIn && q.dw > 0) return { fate: 'captured', state: q, steps: n, crossings };
        const h = minoStep(q.w, q.k, scale);
        const next = minoAdvance(q, h);
        const out = next.w <= 0;
        if (out) {
            // Past infinity: back up to it. Near w = 0 the motion is harmonic.
            const om = Math.sqrt(Math.max(q.k.K, 1e-6));
            const t = h + Math.atan((om * next.w) / -next.dw) / om;
            const end = minoAdvance(q, t);
            if (end.s[2] * q.s[2] < 0) crossings.push(crossing(q, end, t));
            const c = Math.cos(end.chi), s = Math.sin(end.chi);
            return {
                fate: 'escaped', state: end, steps: n + 1, crossings,
                dir: [c * end.s[0] - s * end.s[1], s * end.s[0] + c * end.s[1], end.s[2]],
            };
        }
        if (next.s[2] * q.s[2] < 0) crossings.push(crossing(q, next, h));
        q = next;
    }
    return { fate: 'unfinished', state: q, steps: maxSteps, crossings };
}

/** Where a step of length h crosses the equatorial plane. The shader's `crossing`. */
function crossing(q, next, h) {
    const t = hermiteRoot(q.s[2], next.s[2], h * q.ds[2], h * next.ds[2]);
    const at = minoAdvance(q, t * h);
    const [x, y] = minoPosition(at);
    return { x, y, r: 1 / at.w };
}

/** Where the cubic with end values p0, p1 and end slopes m0, m1 is zero, p0 and p1 being of opposite sign. */
export function hermiteRoot(p0, p1, m0, m1) {
    const c2 = 3 * (p1 - p0) - 2 * m0 - m1;
    const c3 = m0 + m1 - 2 * (p1 - p0);
    let t = p0 / (p0 - p1);
    for (let i = 0; i < 2; i++) {
        const f = p0 + t * (m0 + t * (c2 + t * c3));
        const d = m0 + t * (2 * c2 + t * 3 * c3);
        if (Math.abs(d) > 1e-12) t = Math.min(Math.max(t - f / d, 0), 1);
    }
    return t;
}
