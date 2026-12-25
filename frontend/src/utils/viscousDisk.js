// The disk a tidal disruption leaves behind, as a surface-density profile that
// spreads under its own friction (Lynden-Bell & Pringle 1974). Gas that has
// gone round (utils/tidalDisruption.js) hands its mass over to it, and from
// then on it is one body of gas: neighbouring rings rub, the inner ones lose
// angular momentum and sink, the outer ones gain it and move out, and what
// reaches the inner edge falls into the hole.
//
//   ∂Σ/∂t = (3/r) ∂/∂r [ √r ∂/∂r (ν Σ √r) ],   ν = ν₁ (r/r₁)
//
// Solved in flux form on rings evenly spaced in ln r, stepped implicitly, so
// any time step is stable and every gram that leaves one ring turns up in the
// next: mass is conserved to rounding, which the tests pin, along with the
// closed-form spreading ring.
//
// Units: G = c = M_hole = 1, like the rest of the event.

/** The innermost stable orbit of a hole that doesn't spin: nothing orbits inside it. */
export const DISK_INNER = 6;

/**
 * An empty disk. `spread` is the time (M) gas at `r1` takes to spread: the
 * similarity solution's t_s = r₁²/3ν₁.
 */
export function createDisk({ n = 160, rIn = DISK_INNER, rOut = 420, r1 = 20, spread = 9000 } = {}) {
    const lnIn = Math.log(rIn), dLn = (Math.log(rOut) - lnIn) / n;
    const r = new Float64Array(n), area = new Float64Array(n), nu = new Float64Array(n), edge = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) edge[i] = Math.exp(lnIn + i * dLn);
    for (let i = 0; i < n; i++) {
        r[i] = Math.exp(lnIn + (i + 0.5) * dLn);
        area[i] = Math.PI * (edge[i + 1] ** 2 - edge[i] ** 2);
        nu[i] = ((r1 * r1) / (3 * spread)) * (r[i] / r1);
    }
    // Outward flux through edge i, per unit of the masses either side:
    // F = −6π √r d(νΣ√r)/dr. No torque at the inner edge, nothing past the outer.
    const lo = new Float64Array(n + 1), hi = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
        const g = (k) => (nu[k] * Math.sqrt(r[k])) / area[k];
        const c = (6 * Math.PI * Math.sqrt(edge[i])) / (i ? r[i] - r[i - 1] : r[0] - edge[0]);
        if (i) lo[i] = c * g(i - 1);
        hi[i] = -c * g(i);
    }
    return {
        n, rIn, rOut, lnIn, dLn, r, area, nu, lo, hi,
        mass: new Float64Array(n),
        // Mass times eccentricity vector: which way each ring's orbits lean.
        ex: new Float64Array(n), ey: new Float64Array(n),
        drained: 0, // what has gone into the hole
        work: { a: new Float64Array(n), b: new Float64Array(n), c: new Float64Array(n) },
    };
}

/** Everything in the disk. */
export function diskMass(D) {
    let m = 0;
    for (let i = 0; i < D.n; i++) m += D.mass[i];
    return m;
}

/** Hand `m` over at radius `at`, on orbits of eccentricity vector (ex, ey), smeared by `sigma` in ln r. */
export function addToDisk(D, at, m, ex = 0, ey = 0, sigma = 0.1) {
    const x = (Math.log(Math.min(Math.max(at, D.rIn * 1.02), D.rOut * 0.98)) - D.lnIn) / D.dLn - 0.5;
    const s = sigma / D.dLn;
    const from = Math.max(0, Math.floor(x - 3 * s)), to = Math.min(D.n - 1, Math.ceil(x + 3 * s));
    let total = 0;
    for (let i = from; i <= to; i++) total += Math.exp(-0.5 * ((i - x) / s) ** 2);
    for (let i = from; i <= to; i++) {
        const w = (m * Math.exp(-0.5 * ((i - x) / s) ** 2)) / total;
        D.mass[i] += w;
        D.ex[i] += w * ex;
        D.ey[i] += w * ey;
    }
}

// One implicit step of (1 − dt·A) q' = q for the same transport `mass` has:
// Thomas's algorithm. The rings' lean goes along with the gas.
function transport(D, q, dt) {
    const { n, lo, hi, work: { b, c } } = D;
    for (let i = 0; i < n; i++) {
        const below = -dt * lo[i];
        const diag = 1 + dt * (lo[i + 1] - hi[i]);
        const above = dt * hi[i + 1];
        const m = diag - (i ? below * c[i - 1] : 0);
        c[i] = above / m;
        b[i] = (q[i] - (i ? below * b[i - 1] : 0)) / m;
    }
    q[n - 1] = b[n - 1];
    for (let i = n - 2; i >= 0; i--) q[i] = b[i] - c[i] * q[i + 1];
}

/**
 * Advance the disk by dt. Its orbits circularise over `round` (M) while each
 * ring's ellipse turns at the relativistic rate, 6πM/r an orbit: 3 r^−5/2.
 */
export function stepDisk(D, dt, { round = 7000 } = {}) {
    transport(D, D.mass, dt);
    transport(D, D.ex, dt);
    transport(D, D.ey, dt);
    D.drained -= dt * D.hi[0] * D.mass[0];
    const damp = Math.exp(-dt / round);
    for (let i = 0; i < D.n; i++) {
        const a = 3 * dt * Math.pow(D.r[i], -2.5);
        const c = Math.cos(a) * damp, s = Math.sin(a) * damp;
        const x = D.ex[i], y = D.ey[i];
        D.ex[i] = c * x - s * y;
        D.ey[i] = s * x + c * y;
    }
    return D;
}

/**
 * How hot ring i is, in units the caller scales: each face radiates the heat
 * friction makes there, ⁹⁄₈ν Σ Ω², so T ∝ (νΣ/r³)^¼. Fed steadily it settles to
 * the thin-disk profile, r^−¾ (1 − √(r_in/r))^¼.
 */
export function diskHeat(D, i) {
    return Math.pow((D.nu[i] * D.mass[i]) / (D.area[i] * D.r[i] ** 3), 0.25);
}

/** The similarity solution for ν ∝ r: a ring of mass m0 and scale r1, at time t = T − 1 in units of t_s. */
export function spreadingRing(r, T, m0, r1) {
    return (m0 / (2 * Math.PI * r1 * r1)) * (r1 / r) * Math.pow(T, -1.5) * Math.exp(-r / (r1 * T));
}
