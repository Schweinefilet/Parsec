// A tidal disruption event: a star that strays too close to a black hole is
// pulled apart by the difference between the hole's pull on its near and far
// sides, and smeared into a stream. Half the stream is bound and comes back;
// the other half is flung away for good.
//
// The star here is a white dwarf and the hole an intermediate-mass one of ten
// thousand suns: the pairing Rosswog, Ramirez-Ruiz & Hix (2009) simulated. A
// Sun-like star round a supermassive hole is the famous kind, but its debris
// swings out fifty times its closest approach and takes weeks to come back; a
// white dwarf round a hole this size is torn apart at 15 M, its debris returns
// within minutes and stays within a few hundred M, and close to the hole the
// relativistic precession of each return is large. All of it fits in one
// picture at its true size.
//
// The debris is a lattice of particles, each moving on its own exact
// Schwarzschild geodesic (timelike, in the hole's equatorial plane). The star
// holds together until it crosses the tidal radius and then lets go: the
// "frozen-in" approximation (Lacy, Townes & Hollenbach 1982; Rees 1988),
// which is what sets the spread of orbital energies. What the particles can't
// do on their own is collide, and that is modelled, not simulated:
//
//  - Debris coming back swings round the hole, and relativity turns its orbit
//    as it goes, so on its way out it runs into the debris still coming in: at
//    the radius where the orbit has swept half a turn past its closest
//    approach (`crossingOrbit`; Lu & Bonnerot 2020). What meets there gives up
//    most of its radial motion as heat, keeping its angular momentum
//    (`shockRadial`). That is the flash.
//  - What is left is a lopsided ring of gas on shorter orbits, which goes on
//    shocking each time round until it is all but circular.
//  - Then its mass joins a disk (utils/viscousDisk.js) that spreads under its
//    own friction and drains into the hole.
//
// Mass only ever moves between the stream, the disk, the hole and what flies
// off: `debrisBudget` adds up to one star all the way through, and a test
// says so.
//
// Units: G = c = M_hole = 1. Lengths in M, times in M (coordinate time, as a
// distant observer counts it).

import { createDisk, addToDisk, stepDisk, diskMass } from './viscousDisk';

/** The pair. Masses in suns, the white dwarf's radius in km. */
export const TDE = {
    holeMass: 1e4,
    starMass: 0.6,
    starRadiusKm: 8700,
    // A white dwarf's surface: hot, blue-white.
    starTemp: 25000,
};

const KM_PER_M_SUN = 1.4766; // GM☉/c² in km
const SECONDS_PER_M_SUN = 4.9255e-6; // GM☉/c³ in s

/** One M of length in km, and of time in seconds, for the hole. */
export const M_KM = KM_PER_M_SUN * TDE.holeMass;
export const M_SECONDS = SECONDS_PER_M_SUN * TDE.holeMass;

/** The star's radius in M. */
export const STAR_RADIUS = TDE.starRadiusKm / M_KM;

/**
 * The tidal radius, r_t = R* (M/M*)^⅓: inside it the hole's tidal pull on
 * the star beats the star's own gravity.
 */
export function tidalRadius(rStar = STAR_RADIUS, q = TDE.holeMass / TDE.starMass) {
    return rStar * Math.cbrt(q);
}

/**
 * Angular momentum per unit mass of a parabolic (E = 1) Schwarzschild orbit
 * whose closest approach is rp: L² = 2 rp² / (rp − 2).
 */
export function parabolicL(rp) {
    return Math.sqrt((2 * rp * rp) / (rp - 2));
}

/** A parabolic orbit with less angular momentum than 4M falls in: rp ≤ 4. */
export const CAPTURE_L = 4;

/** Angular momentum of a circular orbit at r: L² = r² / (r − 3). */
export function circularL(r) {
    return r / Math.sqrt(r - 3);
}

/** Energy per unit mass of a circular orbit at r: (1 − 2/r) / √(1 − 3/r). */
export function circularE(r) {
    return (1 - 2 / r) / Math.sqrt(1 - 3 / r);
}

/**
 * Energy and angular momentum per unit mass of a particle at (x, y) with
 * proper velocity (ux, uy) = d(x, y)/dτ, in the plane, Schwarzschild
 * coordinates read as if flat: E² = 1 + u² − 2/r − 2L²/r³.
 */
export function constants(x, y, ux, uy) {
    const r = Math.hypot(x, y);
    const L = x * uy - y * ux;
    const u2 = ux * ux + uy * uy;
    return { E: Math.sqrt(Math.max(1 + u2 - 2 / r - (2 * L * L) / (r * r * r), 1e-12)), L };
}

/**
 * Advance one particle by dt of coordinate time, in place, with RK4 at a
 * step that shrinks with r^3/2 (the local orbital time). Returns false if it
 * crossed the horizon.
 *
 * What it integrates is the geodesic's d²x/dτ² = −x/r³ (1 + 3L²/r²), which is
 * the Schwarzschild radial equation exactly, taken to coordinate time with
 * dτ/dt = (1 − 2/r)/E. Plain numbers rather than arrays: this runs over a
 * thousand particles, several steps each, every frame.
 */
export function advance(s, E, dt, accuracy = 0.02) {
    let x = s[0], y = s[1], ux = s[2], uy = s[3];
    let left = dt;
    let alive = true;
    while (left > 0) {
        const r = Math.sqrt(x * x + y * y);
        if (r < 2.02) { alive = false; break; }
        const h = Math.min(left, accuracy * r * Math.sqrt(r) * Math.min(1, (r - 2) / 2 + 0.05));
        const h2 = 0.5 * h;
        // One stage: q is the stage's state, k = (dx, dy, dux, duy)/dt there.
        let r2 = x * x + y * y, ri = r;
        let L = x * uy - y * ux;
        let k = (1 - 2 / ri) / E;
        let a = (-(1 + (3 * L * L) / r2) / (r2 * ri)) * k;
        const ax = ux * k, ay = uy * k, au = a * x, av = a * y;

        let qx = x + h2 * ax, qy = y + h2 * ay, qu = ux + h2 * au, qv = uy + h2 * av;
        r2 = qx * qx + qy * qy; ri = Math.sqrt(r2);
        L = qx * qv - qy * qu;
        k = (1 - 2 / ri) / E;
        a = (-(1 + (3 * L * L) / r2) / (r2 * ri)) * k;
        const bx = qu * k, by = qv * k, bu = a * qx, bv = a * qy;

        qx = x + h2 * bx; qy = y + h2 * by; qu = ux + h2 * bu; qv = uy + h2 * bv;
        r2 = qx * qx + qy * qy; ri = Math.sqrt(r2);
        L = qx * qv - qy * qu;
        k = (1 - 2 / ri) / E;
        a = (-(1 + (3 * L * L) / r2) / (r2 * ri)) * k;
        const cx = qu * k, cy = qv * k, cu = a * qx, cv = a * qy;

        qx = x + h * cx; qy = y + h * cy; qu = ux + h * cu; qv = uy + h * cv;
        r2 = qx * qx + qy * qy; ri = Math.sqrt(r2);
        L = qx * qv - qy * qu;
        k = (1 - 2 / ri) / E;
        a = (-(1 + (3 * L * L) / r2) / (r2 * ri)) * k;

        const h6 = h / 6;
        x += h6 * (ax + 2 * bx + 2 * cx + qu * k);
        y += h6 * (ay + 2 * by + 2 * cy + qv * k);
        ux += h6 * (au + 2 * bu + 2 * cu + a * qx);
        uy += h6 * (av + 2 * bv + 2 * cv + a * qy);
        left -= h;
    }
    s[0] = x; s[1] = y; s[2] = ux; s[3] = uy;
    return alive && Math.sqrt(x * x + y * y) >= 2.02;
}

/**
 * The energy spread the tidal kick gives the debris, Newtonian: across the
 * star, ΔE = R* / r_t² either side of the centre's (Stone, Sari & Loeb 2013).
 * Half the star ends up bound, half not.
 */
export function energySpread(rStar = STAR_RADIUS, rt = tidalRadius(rStar)) {
    return rStar / (rt * rt);
}

/** Semi-major axis of the most bound debris: a = 1 / (2ΔE) = r_t² / 2R*. */
export function mostBoundA(rStar = STAR_RADIUS, rt = tidalRadius(rStar)) {
    return 1 / (2 * energySpread(rStar, rt));
}

/** Its period, in M: Kepler's 2π a^3/2. */
export function mostBoundPeriod(rStar, rt) {
    return 2 * Math.PI * Math.pow(mostBoundA(rStar, rt), 1.5);
}

/**
 * The radius of the circular orbit with angular momentum L (the outer, stable
 * root of L² = r²/(r − 3)): where gas that keeps its angular momentum but
 * loses its eccentricity ends up. For a parabolic orbit it is about 2 r_p.
 * Below the ISCO's L = √12 there is none.
 */
export function circularisationRadius(L) {
    const L2 = L * L;
    const disc = L2 * L2 - 12 * L2;
    return disc > 0 ? (L2 + Math.sqrt(disc)) / 2 : 6;
}

/**
 * The returning stream running into itself: the particle keeps its
 * angular momentum and loses a fraction `kappa` of its radial velocity.
 * Returns the kinetic energy lost per unit mass, which becomes heat.
 */
export function shockRadial(s, kappa) {
    const [x, y, ux, uy] = s;
    const r = Math.hypot(x, y);
    const nx = x / r, ny = y / r;
    const ur = ux * nx + uy * ny;
    s[2] = ux - kappa * ur * nx;
    s[3] = uy - kappa * ur * ny;
    return 0.5 * ur * ur * (1 - (1 - kappa) * (1 - kappa));
}

/**
 * How far an orbit of energy E and angular momentum L turns between its
 * pericentre and radius r: ∫ dφ, exactly, for Schwarzschild. In w = 1/r the
 * orbit is w'² = 2(w − w₀)(w − w₁)(w − w₂), with 1/w₁ the pericentre and 1/w₀ the
 * apocentre.
 */
export function apsidalAngle(E, L, r) {
    // The cubic's roots: 2w³ − w² + (2/L²)w + (E² − 1)/L² = 0. The middle one is pericentre.
    const L2 = L * L;
    const p = 1 / L2 - 1 / 12, q = -1 / 108 + (1 / L2) / 6 + (E * E - 1) / (2 * L2);
    const rad = 2 * Math.sqrt(-p / 3);
    const th = Math.acos(Math.min(1, Math.max(-1, (3 * q) / (p * rad)))) / 3;
    const root = [0, 1, 2].map((k) => 1 / 6 + rad * Math.cos(th - (2 * Math.PI * k) / 3)).sort((a, b) => a - b);
    const [w0, w1, w2] = root;
    // w = the middle of w₀ and w₁ and half their gap times cos θ: that takes out the
    // square root at both turning points at once, leaving ∫ dθ / √(2(w₂ − w)).
    const mid = (w0 + w1) / 2, half = (w1 - w0) / 2;
    const to = Math.acos(Math.min(1, Math.max(-1, (1 / r - mid) / half)));
    const N = 200;
    let sum = 0;
    for (let i = 0; i < N; i++) sum += 1 / Math.sqrt(2 * (w2 - mid - half * Math.cos(((i + 0.5) / N) * to)));
    return (sum * to) / N;
}

/** Closest and furthest an orbit goes. */
export function apsides(E, L) {
    const f = (r) => (1 - 2 / r) * (1 + (L * L) / (r * r)) - E * E;
    const find = (a, b) => {
        // f(a) > 0 > f(b)
        for (let i = 0; i < 80; i++) { const m = (a + b) / 2; if (f(m) > 0) a = m; else b = m; }
        return (a + b) / 2;
    };
    const rc = circularisationRadius(L);
    let far = rc * 2;
    while (f(far) < 0 && far < 1e7) far *= 2;
    // The barrier's top, inside the circular orbit: the inner root of the same quadratic.
    const top = Math.max((L * L - Math.sqrt(Math.max(L ** 4 - 12 * L * L, 0))) / 2, 3);
    return { rp: find(top, rc), ra: E < 1 ? find(far, rc) : Infinity };
}

/**
 * Where a returning stream runs into itself: the radius at which its orbit has
 * turned by π since pericentre, so that the way out crosses the way in
 * (Lu & Bonnerot 2020's intersection radius). At most the apocentre, which is
 * where it would be if orbits closed.
 */
export function crossingOrbit(E, L) {
    const { rp, ra } = apsides(E, L);
    let a = rp, b = Math.min(ra * 0.9999, 1e5);
    if (apsidalAngle(E, L, b) <= Math.PI) return b;
    for (let i = 0; i < 50; i++) {
        const m = (a + b) / 2;
        if (apsidalAngle(E, L, m) < Math.PI) a = m; else b = m;
    }
    return (a + b) / 2;
}

/** How eccentric an orbit is: 0 for the circular one with its angular momentum, 1 for one that just escapes. */
export function eccentricity(E, L) {
    const Ec = circularE(circularisationRadius(Math.abs(L)));
    return Math.sqrt(Math.max((E - Ec) / (1 - Ec), 0));
}

// ── the event ───────────────────────────────────────────────────────────────

/** How far out the star starts. */
export const START_R = 100;
/** The heat the debris starts with: utils/debrisRaster.js debrisTemperature() of it is the star's 25,000 K. */
export const RELEASE_HEAT = 0.057;
/** What a particle can be: swallowed, in the debris, flown off, or part of the disk. */
export const GONE = 0, FREE = 1, FLOWN = 2, IN_DISK = 3;

// Radial motion lost where the stream hits itself, and at each later crossing of
// the circle it is settling onto; how round an orbit must be to join the disk.
const CROSSING_LOSS = 0.84;
const SETTLING_LOSS = 0.3;
const ROUND = 0.42;
// Once there is a disk of this share of the star, gas that falls back runs into it
// and stays, however stretched its orbit was.
const DISK_CATCHES = 0.05;
// Heat from the stream being squeezed flat as it swings past the hole
// (Bonnerot & Lu 2021's nozzle shock): small next to the crossing's.
const NOZZLE_HEAT = 0.003;
// How far apart, across the stream, its threads' orbits are, as a share of the
// star's width. Left to the hole alone they would fan out in proportion to their
// distance; the stream's own gravity, the strongest pull across it once it is
// past the tidal radius, holds it to a thin line (Kochanek 1994; Coughlin &
// Nixon 2015). It isn't followed here, so the threads are let go already close.
const HELD = 0.3;
// The star is drawn its full width as it lets go, closing up to that over this long (M).
const GATHER = 260;
// The incoming stream's path is kept as an angle in each of these steps of ln r.
const IN_BINS = 72, IN_MIN = Math.log(4), IN_STEP = 0.07;
// How long (M) the flash takes to fade once the gas stops arriving.
const FLASH_FADE = 90;

/**
 * The whole event for a penetration factor β = r_t / r_p: the star coming in
 * on a parabolic orbit, held together until the tidal radius, then a
 * `nAlong` × `nAcross` lattice of debris, each particle on its own geodesic.
 * Chains run along the lattice's first axis (the star's radius towards the
 * hole when it let go, so ordered by energy): neighbours along a chain stay
 * neighbours along the stream, which is how it is drawn.
 */
export function createEvent(beta, { nAlong = 1401, nAcross = 5 } = {}) {
    const rt = tidalRadius();
    const rp = Math.max(rt / beta, 4.05);
    const L = parabolicL(rp);
    // Start inbound at START_R: u_φ = L/r, ṙ from E = 1.
    const r0 = START_R;
    const urad = -Math.sqrt(Math.max(1 - (1 - 2 / r0) * (1 + (L * L) / (r0 * r0)), 0));
    const ang = 2.2;
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const cm = [r0 * cos, r0 * sin, urad * cos - (L / r0) * sin, urad * sin + (L / r0) * cos];
    const n = nAlong * nAcross;
    return {
        beta, rt, rp, L,
        time: 0, // M since the start
        released: null, // time of the release
        cm,
        cmE: 1,
        n, nAlong, nAcross,
        state: new Float64Array(n * 4),
        E: new Float64Array(n),
        weight: new Float64Array(n),
        heat: new Float64Array(n), // from shocks
        spacing: new Float64Array(n), // to the next particle along, when it let go
        along: new Float64Array(nAlong), // where in the star each row was: 0 nearest the hole, 1 furthest
        passes: new Uint8Array(n),
        lastUr: new Float64Array(n),
        lastR: new Float64Array(n),
        // Which side of its circularisation radius it was on; whether it has
        // been out to apocentre and come back; whether it has hit the stream.
        side: new Int8Array(n),
        returning: new Uint8Array(n),
        shocked: new Uint8Array(n),
        alive: new Uint8Array(n),
        swallowed: 0,
        escaped: 0,
        disk: createDisk(),
        settled: 0, // the disk's mass
        // About where the stream will cross itself, once known; the way in, as
        // an angle for each ring of ln r (`wayIn`); gas that has come out to the
        // crossing with nothing yet to hit; each particle's angle ahead of the way in.
        crossR: Infinity,
        inbound: { angle: new Float64Array(IN_BINS), known: new Uint8Array(IN_BINS) },
        outbound: 0,
        ahead: new Float64Array(n),
        // The collision: energy released per M just now (faded over
        // FLASH_FADE), where, when it began, and all of it so far.
        flash: { power: 0, x: 0, y: 0, since: null, energy: 0 },
        firstBack: null,
    };
}

/**
 * Where along the star (−1 nearest the hole, 1 furthest) the lattice's row u of
 * [0, 1] is. Most rows go to the end that comes back while anyone is watching,
 * spaced evenly in when they come back, t ∝ |a|^−3/2: spaced evenly along the
 * star instead, the later debris came in as a string of separate dashes.
 */
export function alongStar(u) {
    const SHARE = 0.74, LAST = 0.3;
    if (u >= SHARE) return -LAST + ((1 + LAST) * (u - SHARE)) / (1 - SHARE);
    return -Math.pow(1 + (Math.pow(LAST, -1.5) - 1) * (u / SHARE), -2 / 3);
}

/** Let go: the star's gas becomes a lattice, in the shape the star was drawn in. */
function release(ev) {
    const [x, y, ux, uy] = ev.cm;
    const r = Math.hypot(x, y);
    const rx = x / r, ry = y / r;
    // In the plane, square to the radius.
    const tx = -ry, ty = rx;
    const R = STAR_RADIUS;
    // The tide has already drawn it out by this much; each piece still has
    // the energy the frozen-in picture gives it, that of the round star.
    const st = tidalStretch(r, ev.rt);
    const long = R * st, wide = R / Math.sqrt(st);
    const s = ev.state;
    let total = 0;
    for (let i = 0; i < ev.nAlong; i++) {
        const a = alongStar((i + 0.5) / ev.nAlong);
        ev.along[i] = (a + 1) / 2;
        const bMax = Math.sqrt(Math.max(1 - a * a, 0));
        // How much of the star's length this particle stands for.
        const share = alongStar((i + 1) / ev.nAlong) - alongStar(i / ev.nAlong);
        const lump = 80 * (a + 1);
        for (let j = 0; j < ev.nAcross; j++) {
            const k = j * ev.nAlong + i;
            const b = (-1 + (2 * j + 1) / ev.nAcross) * bMax;
            const c = b * HELD;
            const E = constants(x + R * (a * rx + c * tx), y + R * (a * ry + c * ty), ux, uy).E;
            const px = x + long * a * rx + wide * c * tx;
            const py = y + long * a * ry + wide * c * ty;
            const rr = Math.hypot(px, py);
            const L0 = px * uy - py * ux;
            const f = Math.sqrt((E * E - 1 + 2 / rr) / (ux * ux + uy * uy - (2 * L0 * L0) / (rr * rr * rr)));
            s[4 * k] = px; s[4 * k + 1] = py; s[4 * k + 2] = ux * f; s[4 * k + 3] = uy * f;
            ev.E[k] = E;
            // A uniform sphere seen face-on: column depth ∝ √(1 − a² − b²),
            // over the lattice's own spacing across (∝ bMax). Streams like
            // this one fragment under their own gravity into clumps
            // (Coughlin & Nixon 2015): a lumpiness fixed to each particle,
            // so the clumps travel with the gas. Out of step from one chain
            // to the next: in step, every lump was a bar straight across the
            // stream, and it came out striped.
            const clump = 1 + 0.45 * Math.sin(lump * 0.23 + j * 2.4 + 1.3) * Math.sin(lump * 0.083 + j * 1.7 + 0.4);
            const w = Math.sqrt(Math.max(1 - a * a - b * b, 0)) * bMax * clump * share;
            ev.weight[k] = w;
            total += w;
            ev.alive[k] = FREE;
            ev.lastUr[k] = -1;
            ev.lastR[k] = rr;
        }
    }
    for (let j = 0; j < ev.nAcross; j++) {
        for (let i = 0; i < ev.nAlong; i++) {
            const k = j * ev.nAlong + i, m = i < ev.nAlong - 1 ? k + 1 : k - 1;
            ev.spacing[k] = Math.max(Math.hypot(s[4 * k] - s[4 * m], s[4 * k + 1] - s[4 * m + 1]), 1e-4);
        }
    }
    for (let k = 0; k < ev.n; k++) ev.weight[k] /= total || 1;
    ev.released = ev.time;
    // The first debris back sets where the stream crosses itself. It is the star's
    // near side, on a tighter orbit than the star's own, with less angular momentum
    // too: a particle a tenth of the way in from that end.
    const k = Math.floor(ev.nAcross / 2) * ev.nAlong + ev.along.findIndex((u) => u > 0.05);
    const { E, L } = constants(s[4 * k], s[4 * k + 1], s[4 * k + 2], s[4 * k + 3]);
    // Below the capture edge nothing comes back out to be crossed.
    ev.crossR = Math.abs(L) > 4 ? crossingOrbit(E, Math.abs(L)) : 6;
}

/** Which way from the hole the crossing is, or will be: where the way in passes its radius. Null until something has. */
export function crossingAngle(ev) {
    if (ev.flash.since != null) return Math.atan2(ev.flash.y, ev.flash.x);
    const b = Math.floor((Math.log(ev.crossR) - IN_MIN) / IN_STEP);
    for (let i = Math.max(b, 0); i < Math.min(b + 4, IN_BINS); i++) if (ev.inbound.known[i]) return ev.inbound.angle[i];
    return null;
}

/** Radial velocity sign of particle k. */
function radialVelocity(s, k) {
    return s[4 * k] * s[4 * k + 2] + s[4 * k + 1] * s[4 * k + 3];
}

// Where the debris on its way in for the first time is: its angle at each r.
function wayIn(ev) {
    const { angle, known } = ev.inbound, s = ev.state;
    const x = new Float64Array(IN_BINS), y = new Float64Array(IN_BINS);
    for (let k = 0; k < ev.n; k++) {
        if (ev.alive[k] !== FREE || !ev.returning[k] || ev.shocked[k] || ev.lastUr[k] >= 0 || ev.passes[k] > 1) continue;
        const r = Math.hypot(s[4 * k], s[4 * k + 1]);
        const b = Math.floor((Math.log(r) - IN_MIN) / IN_STEP);
        if (b < 0 || b >= IN_BINS) continue;
        x[b] += s[4 * k] / r; y[b] += s[4 * k + 1] / r;
    }
    for (let b = 0; b < IN_BINS; b++) {
        if (x[b] || y[b]) { angle[b] = Math.atan2(y[b], x[b]); known[b] = 1; }
    }
}

/** Advance the event by dt (M). */
export function stepEvent(ev, dt, { rMax = 1400 } = {}) {
    ev.time += dt;
    if (ev.released == null) {
        advance(ev.cm, ev.cmE, dt);
        const r = Math.hypot(ev.cm[0], ev.cm[1]);
        // It lets go at the tidal radius, or at pericentre if it only grazes it.
        const ur = radialVelocity(ev.cm, 0);
        if ((ur < 0 && r <= ev.rt) || (ur >= 0 && r <= ev.rt * 1.05)) release(ev);
        return ev;
    }
    const s = ev.state;
    const one = [0, 0, 0, 0];
    // Shock heat radiates away over a few orbits.
    const cooling = Math.exp(-dt / 2600);
    let hit = 0, hx = 0, hy = 0;
    if (ev.firstBack != null) wayIn(ev);
    const met = ev.flash.since == null ? 0 : Math.hypot(ev.flash.x, ev.flash.y);
    const shock = (k, kappa, bright) => {
        const lost = shockRadial(one, kappa);
        ev.heat[k] += lost;
        ev.E[k] = constants(one[0], one[1], one[2], one[3]).E;
        const e = lost * ev.weight[k];
        if (bright) { hit += e; hx += e * one[0]; hy += e * one[1]; }
    };
    for (let k = 0; k < ev.n; k++) {
        if (ev.alive[k] !== FREE) continue;
        for (let i = 0; i < 4; i++) one[i] = s[4 * k + i];
        if (!advance(one, ev.E[k], dt)) {
            ev.alive[k] = GONE;
            ev.swallowed += ev.weight[k];
            continue;
        }
        const r = Math.sqrt(one[0] * one[0] + one[1] * one[1]);
        // Only unbound debris leaves for good; bound debris swinging past
        // the edge of the picture is still coming back.
        if (r > rMax && ev.E[k] >= 1) {
            ev.alive[k] = FLOWN;
            ev.escaped += ev.weight[k];
            continue;
        }
        const ur = one[0] * one[2] + one[1] * one[3];
        // Pericentre: moving in a moment ago, out now. Apocentre: the other
        // way round, and from then on it is returning.
        if (ev.lastUr[k] < 0 && ur >= 0) {
            ev.passes[k] = Math.min(ev.passes[k] + 1, 250);
            if (ev.returning[k]) ev.heat[k] += NOZZLE_HEAT;
        }
        if (ev.lastUr[k] > 0 && ur <= 0) ev.returning[k] = 1;
        const L = Math.abs(one[0] * one[3] - one[1] * one[2]);
        const back = ev.returning[k] && ev.E[k] < 1;
        // Later debris, once it has swung round the hole, comes up in the disk that is
        // there by then, and never gets as far as the crossing.
        if (back && !ev.shocked[k] && ur > 0 && ev.settled > DISK_CATCHES) {
            shock(k, CROSSING_LOSS, false);
            ev.shocked[k] = 1;
        }
        if (back && !ev.shocked[k]) {
            if (ev.firstBack == null && r < Math.max(1.8 * ev.crossR, 40)) ev.firstBack = ev.time;
            // Out through the crossing, into what is still coming in; and in
            // through it, if there is gas on its way out to be hit by. Two
            // streams that meet lose their opposite radial motions, weight for
            // weight, so each outgoing parcel stops one incoming.
            let out = false;
            const bin = Math.floor((Math.log(r) - IN_MIN) / IN_STEP);
            if (ur > 0 && ev.passes[k] >= 2 && bin >= 0 && bin < IN_BINS && ev.inbound.known[bin]) {
                // How far round it is from the way in at this radius: it has
                // crossed when that changes sign.
                const d = Math.atan2(one[1], one[0]) - ev.inbound.angle[bin];
                const ahead = Math.atan2(Math.sin(d), Math.cos(d));
                out = ev.ahead[k] !== 0 && ahead * ev.ahead[k] <= 0 && Math.abs(ahead - ev.ahead[k]) < 1.5;
                ev.ahead[k] = ahead;
            }
            const inn = ur < 0 && met > 0 && ev.lastR[k] > met && r <= met && ev.outbound >= ev.weight[k];
            if (out || inn) {
                ev.outbound += out ? ev.weight[k] : -ev.weight[k];
                shock(k, CROSSING_LOSS, true);
                ev.shocked[k] = 1;
            }
        }
        // Settling: gas already shocked runs into the rest of the ring each
        // time it crosses the circle its angular momentum allows.
        const rc = circularisationRadius(L);
        const side = r > rc ? 1 : -1;
        if (back && ev.shocked[k]) {
            if (side !== ev.side[k] && ev.side[k] !== 0) shock(k, SETTLING_LOSS, false);
            const e = eccentricity(ev.E[k], L);
            if (e < ROUND + (1 - ROUND) * Math.min(ev.settled / DISK_CATCHES, 1)) {
                // Round enough: its mass is the disk's now, on orbits leaning
                // the way its own did (the Laplace–Runge–Lenz vector).
                const ex = L * one[3] - one[0] / r, ey = -L * one[2] - one[1] / r;
                const el = Math.hypot(ex, ey) || 1;
                const lean = Math.min(e, ROUND);
                addToDisk(ev.disk, rc, ev.weight[k], (lean * ex) / el, (lean * ey) / el);
                ev.alive[k] = IN_DISK;
                continue;
            }
        }
        ev.side[k] = side;
        ev.lastUr[k] = ur;
        ev.lastR[k] = r;
        ev.heat[k] *= cooling;
        for (let i = 0; i < 4; i++) s[4 * k + i] = one[i];
    }
    stepDisk(ev.disk, dt);
    ev.settled = diskMass(ev.disk);
    // The flash: the power released at the crossing, fading over a moment.
    const f = ev.flash;
    if (hit > 0) {
        if (f.since == null) { f.since = ev.time; f.x = hx / hit; f.y = hy / hit; }
        const pull = hit / (hit + f.power * FLASH_FADE);
        f.x += pull * (hx / hit - f.x);
        f.y += pull * (hy / hit - f.y);
        f.energy += hit;
    }
    f.power = f.power * Math.exp(-dt / FLASH_FADE) + hit / FLASH_FADE;
    return ev;
}

/** Fractions of the star bound (in the stream or the disk), swallowed and flown off. */
export function debrisBudget(ev) {
    let bound = diskMass(ev.disk), leaving = 0;
    const disk = bound;
    for (let k = 0; k < ev.n; k++) {
        if (ev.alive[k] !== FREE) continue;
        if (ev.E[k] < 1) bound += ev.weight[k];
        else leaving += ev.weight[k];
    }
    return { bound, leaving: leaving + ev.escaped, swallowed: ev.swallowed + ev.disk.drained, disk };
}

/**
 * Where to draw each particle: its own place, but that for the first moments the
 * rows are opened out to the width the star had, and close up from there.
 */
export function drawnAt(ev, out = new Float64Array(ev.n * 2)) {
    const { nAlong, nAcross, state: s } = ev;
    for (let k = 0; k < ev.n; k++) { out[2 * k] = s[4 * k]; out[2 * k + 1] = s[4 * k + 1]; }
    const t = Math.min((ev.time - ev.released) / GATHER, 1);
    if (t >= 1) return out;
    const f = 1 + (1 / HELD - 1) * (1 - t * t * (3 - 2 * t));
    const mid = ((nAcross - 1) / 2) * nAlong;
    for (let k = 0; k < ev.n; k++) {
        const c = mid + (k % nAlong);
        out[2 * k] = s[4 * c] + f * (s[4 * k] - s[4 * c]);
        out[2 * k + 1] = s[4 * c + 1] + f * (s[4 * k + 1] - s[4 * c + 1]);
    }
    return out;
}

/**
 * The debris's own shape while it is still more star than stream: its centre
 * and the half-lengths of the ellipse that covers it, from its second moments
 * (a uniform ellipsoid's are a fifth of its axes squared). What the star is
 * drawn as while it comes apart, so the two are one body.
 */
export function debrisShape(ev) {
    let m = 0, x = 0, y = 0, xx = 0, xy = 0, yy = 0;
    const at = drawnAt(ev);
    for (let k = 0; k < ev.n; k++) {
        const w = ev.weight[k];
        if (!w) continue;
        m += w; x += w * at[2 * k]; y += w * at[2 * k + 1];
    }
    x /= m; y /= m;
    for (let k = 0; k < ev.n; k++) {
        const w = ev.weight[k] / m, dx = at[2 * k] - x, dy = at[2 * k + 1] - y;
        xx += w * dx * dx; xy += w * dx * dy; yy += w * dy * dy;
    }
    const mid = (xx + yy) / 2, d = Math.hypot((xx - yy) / 2, xy);
    const ang = 0.5 * Math.atan2(2 * xy, xx - yy);
    return { x, y, ang, long: Math.sqrt(5 * (mid + d)), wide: Math.sqrt(5 * Math.max(mid - d, 0)) };
}

/**
 * The star's shape while it holds together: stretched along the line to the
 * hole by the tide, (r_t/r)³ of the way to breaking, squeezed the other two
 * ways to keep its volume. Returns the stretch factor along the radius.
 */
export function tidalStretch(r, rt) {
    const x = Math.min(Math.pow(rt / r, 3), 1);
    return 1 + 0.8 * x;
}
