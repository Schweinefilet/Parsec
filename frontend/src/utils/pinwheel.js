// WR 104: a Wolf–Rayet star and an O/B star orbiting each other every 241.5
// days, throwing out a spiral of hot dust that keeps its shape as it
// expands: the "pinwheel" Tuthill et al. imaged with Keck (1999, 2008).
//
// The two stars' winds collide. The weaker one (the O/B star's) pushes a
// hollow cone into the stronger, wrapped round the O/B star and pointing
// away from the Wolf–Rayet star, and dust condenses in the compressed gas on
// the cone's surface once it is far enough out to be cool. The cone turns
// with the orbit; the dust on it flies straight out at the wind's speed. So
// every parcel of dust at distance r left the stars r/v ago, when the cone
// pointed wherever the orbit had it then: an Archimedean spiral, one turn per
// orbit, its turns v·P apart.
//
// Units are AU and days. The /exotic shader (exoticShaders.js PINWHEEL_FRAG)
// mirrors shockHalfAngle's output (as a uniform), coneAxis, dustDensity, marchDust
// and shockBow; midInfrared goes to it as a table.

/** The dust's clumps repeat after this many orbits (utils/exoticBake.js paints them), so the clock wraps there. */
export const CLUMP_PERIODS = 8;

/** Measured: Tuthill et al. (2008) unless noted. */
export const WR104 = {
    periodDays: 241.5,
    // How fast the spiral expands on the sky.
    masPerDay: 0.28,
    distancePc: 2580,
    // The dust-free hole in the middle before the plume starts.
    cavityMas: 13.3,
    // Dust condenses at about this temperature.
    formationTemp: 1500,
    // The orbit's tilt from Hill et al. (2024): spectra put it at about
    // 30–45°, though the spiral looks nearly face-on from Earth.
    orbitTiltDeg: 45,
};

const KM_PER_AU = 1.495978707e8;
const SECONDS_PER_DAY = 86400;

/** AU per day the dust flies out at: an angular rate times a distance. */
export function outflowAuPerDay(masPerDay = WR104.masPerDay, pc = WR104.distancePc) {
    // 1 mas at 1 pc is 1e-3 AU.
    return masPerDay * 1e-3 * pc;
}

/** The same, in km/s. */
export function outflowKmPerS(masPerDay, pc) {
    return (outflowAuPerDay(masPerDay, pc) * KM_PER_AU) / SECONDS_PER_DAY;
}

/** Distance between successive turns of the spiral: the wind's speed times the period. */
export function armSpacing(v = outflowAuPerDay(), P = WR104.periodDays) {
    return v * P;
}

/** Where the dust begins, in AU. */
export function dustOnset() {
    return WR104.cavityMas * 1e-3 * WR104.distancePc;
}

/**
 * Half the opening angle of the cone where the winds meet, in radians, for a
 * wind momentum ratio η = (Ṁv)_O / (Ṁv)_WR < 1: Eichler & Usov (1993)'s fit,
 * θ ≈ 2.1 (1 − η^⅖/4) η^⅓.
 */
export function shockHalfAngle(eta) {
    return 2.1 * (1 - Math.pow(eta, 0.4) / 4) * Math.cbrt(eta);
}

/**
 * Dust temperature at r: an optically thin grain in equilibrium with
 * starlight, T ∝ r^(−2/(4+β)) with emissivity index β = 1, from the
 * formation temperature at the onset radius.
 */
export function dustTemperature(r, r0 = dustOnset()) {
    return WR104.formationTemp * Math.pow(Math.max(r, 1e-3) / r0, -0.4);
}

/** Relative 2.2 µm brightness of a grain at T (Planck's law, Wien factor hc/λk = 6540 K). */
export function kBandPlanck(T) {
    return 1 / Math.expm1(6540 / T);
}

/** The three wavelengths JWST imaged a cousin of this star at (WR 140; Lau et al. 2022), in µm: shown as blue, green and red. */
export const MID_BANDS = [7.7, 15, 21];

/** Planck's law at `um` µm, up to a constant: hc/λk = 14388 K·µm / λ. */
export function planckAt(um, T) {
    return 1 / Math.expm1(14388 / um / T);
}

/**
 * How bright dust at r is at `um` µm, against dust at the inner edge: it
 * has thinned as 1/r² and cooled.
 */
export function bandGlow(r, um, r0 = dustOnset()) {
    return ((r0 / r) ** 2 * planckAt(um, dustTemperature(r))) / planckAt(um, WR104.formationTemp);
}

// How much of the real fall in brightness with distance the mid-infrared
// picture keeps: over sixteen turns the dust dims three-hundred-thousandfold,
// and no screen could show both ends. A power of the 15 µm fall evens it out,
// the same for all three bands so that the colours stay as the bands make them.
const KEEP_FALL = 0.48;
/**
 * The mid-infrared picture's red, green and blue for a unit column of dust at
 * r: 21, 15 and 7.7 µm, each against its glow at the temperature that comes
 * out white, evened out with distance.
 */
export function midInfrared(r, r0 = dustOnset()) {
    const T = dustTemperature(r, r0);
    const WHITE = 800;
    const even = Math.pow(bandGlow(Math.max(r, r0), 15), KEEP_FALL) / bandGlow(Math.max(r, r0), 15);
    const level = planckAt(15, T) / planckAt(15, WR104.formationTemp);
    const rgb = [...MID_BANDS].reverse().map((um) => planckAt(um, T) / planckAt(um, WHITE));
    const g = rgb[1];
    return rgb.map((v) => (v / g) * level * even);
}

/** The orbital phase angle at time t days: counter-clockwise seen from +z. */
export function orbitAngle(t, P = WR104.periodDays) {
    return (2 * Math.PI * t) / P;
}

/** The cone's axis at time t: in the orbital plane, from the WR star past the O/B star. */
export function coneAxis(t, P = WR104.periodDays) {
    const a = orbitAngle(t, P);
    return [Math.cos(a), Math.sin(a), 0];
}

/** Half-thickness of the dust's shell, in radians round the cone. */
export const SHELL_WIDTH = 0.05;
/** Optical depth at 7.7 µm per unit of ∫ dustDensity ds: assumed, so that the first turn hides what is behind it and the third doesn't. */
export const DUST_OPACITY = 260;

/**
 * Dust density at point x (AU) at time t (days), up to a constant: the gas
 * left the stars r/v ago on the cone's surface, a shell `width` radians thick
 * round half-angle `theta`, and has thinned as 1/r² since. Zero inside the
 * dust-free cavity.
 *
 * `drift(tau, beta)` is how much further out (AU, and per AU flown) than the rest
 * a parcel is that left at time tau, at angle beta round the cone: some are
 * thrown a little faster. It is fixed for the parcel, so it still flies
 * straight out at a steady speed. `skew` is how far the cone trails the orbit.
 */
export function dustDensity(x, t, {
    theta, width, v = outflowAuPerDay(), P = WR104.periodDays, r0 = dustOnset(), skew = 0, drift = null,
}) {
    const r = Math.hypot(x[0], x[1], x[2]);
    if (r < r0) return 0;
    let tau = t - r / v;
    let a = orbitAngle(tau, P) - skew;
    if (drift) {
        const beta = Math.atan2(x[2], Math.cos(a) * x[1] - Math.sin(a) * x[0]);
        const [ahead, faster] = drift(tau, beta);
        tau += (ahead + faster * r) / v;
        a = orbitAngle(tau, P) - skew;
    }
    const c = (x[0] * Math.cos(a) + x[1] * Math.sin(a)) / r;
    const psi = Math.acos(Math.min(1, Math.max(-1, c)));
    const d = (psi - theta) / width;
    return Math.exp(-d * d) / (r * r);
}

/**
 * Light and optical depth along a ray from `ro` towards `rd`: composited front
 * to back, each stretch dimmed by the dust before it, at opacity `kappa` per
 * unit column. `source(r)` is what a unit column at r shines with. With kappa
 * at 0 it is the plain sum. Even steps: this is the reference the shader's
 * long exact ones are checked against, and what dims the two stars.
 */
export function marchDust(ro, rd, t, { rMax, to = Infinity, step = 0.5, kappa = DUST_OPACITY, source = () => 1, ...dust }) {
    const b = ro[0] * rd[0] + ro[1] * rd[1] + ro[2] * rd[2];
    const disc = b * b - (ro[0] ** 2 + ro[1] ** 2 + ro[2] ** 2 - rMax * rMax);
    let light = 0, tau = 0;
    if (disc <= 0) return { light, tau };
    const from = Math.max(-b - Math.sqrt(disc), 0), end = Math.min(-b + Math.sqrt(disc), to);
    if (end <= from) return { light, tau };
    const n = Math.max(Math.ceil((end - from) / step), 1), h = (end - from) / n;
    for (let i = 0; i < n; i++) {
        const s = from + (i + 0.5) * h;
        const x = [ro[0] + s * rd[0], ro[1] + s * rd[1], ro[2] + s * rd[2]];
        const rho = dustDensity(x, t, dust);
        if (!rho) continue;
        const dtau = kappa * rho * h;
        const lit = dtau > 1e-6 ? (1 - Math.exp(-dtau)) / dtau : 1;
        light += Math.exp(-tau) * lit * rho * h * source(Math.hypot(...x));
        tau += dtau;
    }
    return { light, tau };
}

/**
 * Where the two winds balance, as a bow round the O/B star, in AU: `nose` from
 * that star towards the other, where the ram pressures ṀV/4πr² are equal,
 * √η/(1+√η) of the way across; `curve` sets how blunt it is. Its outline, with s
 * along the axis away from the Wolf–Rayet star and ρ off it, is the hyperbola
 *   s = −nose − curve + √(curve² + ρ² cot²θ),
 * which opens to the cone's half-angle θ. `curve` is set so that level with the
 * star it is √3 noses out, as the thin-shell balance gives for a weak wind.
 */
export function shockBow(eta, theta = shockHalfAngle(eta), a = orbitSeparation()) {
    const q = Math.sqrt(eta);
    const nose = (a * q) / (1 + q);
    const cot2 = 1 / Math.tan(theta) ** 2;
    return { nose, curve: Math.max((nose * (3 * cot2 - 1)) / 2, 0.05 * nose) };
}

/** The bow's outline: how far along the axis the shock is at distance rho off it. */
export function bowAt(rho, { nose, curve }, theta) {
    return -nose - curve + Math.hypot(curve, rho / Math.tan(theta));
}

/** The O/B star's radius in AU (about eleven suns). Its look, not a measurement. */
export const OB_RADIUS = 0.05;
/** No nearer the Wolf–Rayet star than this, in AU: inside it is only glare. */
export const WR_KEEP_OUT = 0.4;

/**
 * Where the camera looks from `dist` AU: the middle of the orbit from far off, and
 * the O/B star, with the shock round it, by the time that fills the frame.
 */
export function closeAim(dist, starB) {
    const x = Math.min(Math.max(Math.log(6.5 / dist) / Math.log(6.5 / 1.8), 0), 1);
    const k = x * x * (3 - 2 * x);
    return starB.map((v) => v * k);
}

/** `pos`, moved straight out from the Wolf–Rayet star if it is too near it. */
export function keepOffStar(pos, starA, min = WR_KEEP_OUT) {
    const d = pos.map((v, i) => v - starA[i]);
    const r = Math.hypot(...d);
    if (r >= min) return pos;
    return r < 1e-6 ? [pos[0], pos[1], pos[2] + min] : starA.map((v, i) => v + (d[i] * min) / r);
}

/**
 * Real seconds an orbit takes, seen from `dist` AU: 20 for the whole spiral, 80
 * among the stars, and nearer than that slower still, so that the wind takes about
 * as long to cross the frame.
 */
export function orbitSeconds(dist) {
    const out = Math.min(Math.max(Math.log(dist / 20) / Math.log(60), 0), 1);
    return 80 * Math.pow(20 / 80, out) * Math.pow(Math.max(5 / dist, 1), 0.9);
}

/** Real seconds the pull-back takes, and the distances it runs between. */
export const PULL_BACK = { seconds: 15, from: 7, to: 4300 };

/**
 * The pull-back, `t` seconds in: from between the two stars to the whole
 * spiral, each second multiplying the distance by the same factor (easing in
 * and out over the first and last moments), tipping up to face the spiral.
 */
export function pullBackPose(t) {
    const { seconds, from, to } = PULL_BACK;
    const u = Math.min(Math.max(t / seconds, 0), 1);
    const E = 0.08; // the ease at each end, as a share of the whole
    const ramp = (x) => (x < E ? (x * x) / (2 * E) : x > 1 - E ? 1 - E - ((1 - x) ** 2) / (2 * E) : x - E / 2);
    const k = ramp(u) / (1 - E);
    const tip = Math.min(Math.max((k - 0.15) / 0.75, 0), 1);
    const DEG = Math.PI / 180;
    return {
        dist: from * Math.pow(to / from, k),
        el: (22 + 56 * tip * tip * (3 - 2 * tip)) * DEG,
        fov: 50 * DEG - 4 * DEG * k,
        done: u >= 1,
    };
}

/**
 * The radii, out to rMax, at which the spiral's centre line crosses the
 * direction at angle `phi` in the orbital plane at time t: where the cone's
 * axis, back when that dust left, pointed at phi ± theta.
 */
export function spiralCrossings(phi, t, theta, rMax, { v = outflowAuPerDay(), P = WR104.periodDays } = {}) {
    const out = [];
    for (const side of [-1, 1]) {
        // The axis pointed at phi + side·theta at times t0 + kP.
        const target = phi + side * theta;
        let lag = t - (target * P) / (2 * Math.PI);
        lag = ((lag % P) + P) % P;
        for (let r = lag * v; r <= rMax; r += P * v) out.push(r);
    }
    return out.sort((a, b) => a - b);
}

/**
 * The two stars' masses in suns. Not measured: a WC9 star of about ten
 * suns and an early B companion of about twenty are typical, and only their
 * sum (through the separation) and ratio (through who sits where) matter.
 */
export const MASSES = { wr: 10, ob: 20 };

/** The stars' separation in AU, from Kepler's third law. */
export function orbitSeparation(P = WR104.periodDays, mTotal = MASSES.wr + MASSES.ob) {
    const years = P / 365.25;
    return Math.cbrt(mTotal * years * years);
}

/**
 * How far the cone trails the line between the stars, in radians: the
 * stars move on while the wind crosses the gap, so the cone is swept back
 * by about atan(v_orbit / v_wind).
 */
export function coneTrail(v = outflowAuPerDay(), P = WR104.periodDays) {
    const vOrbit = (2 * Math.PI * orbitSeparation(P)) / P;
    return Math.atan(vOrbit / v);
}

/** Where the two stars are at time t: the Wolf–Rayet star, then its companion. */
export function starPositions(t, P = WR104.periodDays) {
    const a = orbitSeparation(P);
    const [x, y] = coneAxis(t, P);
    const total = MASSES.wr + MASSES.ob;
    const fWr = -MASSES.ob / total;
    const fOb = MASSES.wr / total;
    return [[a * fWr * x, a * fWr * y, 0], [a * fOb * x, a * fOb * y, 0]];
}
