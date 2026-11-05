// Moon orbital-speed arithmetic, extracted from the render loop so it can be
// tested without a WebGL context.
//
// This is where the "moons sometimes disappear until you refresh" bug lived:
// focusing a planet with no moons made the target speed Infinity, the smoothing
// step below computed Infinity - Infinity = NaN, and because every comparison
// and arithmetic op involving NaN yields NaN again, the speed stayed poisoned
// for the rest of the session. Every moon angle then became NaN and the moons
// vanished. The guards here are load-bearing, hence the tests.

export const DEFAULT_ORBIT_SPEED = 2000;
export const HOVER_ORBIT_SPEED = 80;
export const MOON_FOCUS_ORBIT_SPEED = 500;
const SMOOTHING = 0.05;

/**
 * Target orbital speed for the moons of the currently focused body.
 *
 * @param {object}   opts
 * @param {?string}  opts.hoveredMoonId    moon under the cursor, if any
 * @param {?object}  opts.focusedMoon      focused moon definition, if a moon is focused
 * @param {?object}  opts.focusedPlanet    focused planet definition, if a planet is focused
 * @param {object[]} opts.moons            full moon table
 * @returns {number} a finite speed, always
 */
export function targetOrbitSpeed({ hoveredMoonId, focusedMoon, focusedPlanet, moons }) {
    if (hoveredMoonId) return HOVER_ORBIT_SPEED;
    if (focusedMoon) return MOON_FOCUS_ORBIT_SPEED;
    if (!focusedPlanet) return DEFAULT_ORBIT_SPEED;

    // Bodies flagged noSpeedScaling (the spacecraft) have ultra-short periods that
    // would otherwise collapse the speed for every other moon of that planet.
    const scaled = moons.filter(m => m.parent === focusedPlanet.name && !m.noSpeedScaling);
    if (scaled.length === 0) return DEFAULT_ORBIT_SPEED;   // moonless planet

    const shortestPeriod = Math.min(...scaled.map(m => m.period));
    if (!Number.isFinite(shortestPeriod)) return DEFAULT_ORBIT_SPEED;

    return Math.max(DEFAULT_ORBIT_SPEED, (shortestPeriod * 86400) / 30);
}

/**
 * Advance the smoothed speed one frame.
 * Snaps rather than eases when the focused planet changed and the new target is
 * slower, so switching focus doesn't bleed the previous planet's high speed.
 */
export function stepOrbitSpeed(current, target,
    { planetFocusChanged = false, frameScale = 1 } = {}) {
    // Never let a non-finite value enter or leave this function
    if (!Number.isFinite(target)) target = DEFAULT_ORBIT_SPEED;
    if (!Number.isFinite(current)) return target;
    if (planetFocusChanged && target < current) return target;
    // SMOOTHING is a fraction of the remaining distance per 60fps frame, so it
    // has to be re-based on how long this frame actually was. Defaulting to 1
    // keeps every existing caller, and every test, on the old behaviour.
    const f = frameScale === 1 ? SMOOTHING : 1 - Math.pow(1 - SMOOTHING, frameScale);
    return current + (target - current) * f;
}

/**
 * Target speed for an Earth-orbiting craft (anything flagged noSpeedScaling),
 * which reacts immediately rather than easing from the moons' ~78k.
 *
 * The numbers were tuned for the ISS. `speedScale` stretches them for a craft
 * whose period is far longer — Chandra's 64-hour loop at the ISS's rate would
 * take six minutes to go round while the Moon did it in thirty seconds.
 */
export function targetCraftSpeed({ craft, focusedId, hoveredMoonId, parentFocused }) {
    if (!craft) return DEFAULT_ORBIT_SPEED;
    const k = Number.isFinite(craft.speedScale) && craft.speedScale > 0 ? craft.speedScale : 1;
    if (craft.id === focusedId) return 10 * k;
    if (hoveredMoonId === craft.id) return HOVER_ORBIT_SPEED * k;
    if (parentFocused) return 667 * k;
    return DEFAULT_ORBIT_SPEED * k;
}

/**
 * The eccentricity a moon is drawn with at size-progress `t`. A craft like
 * Chandra has two: a gentler one for the compressed layout, where a real
 * 0.8 would dip its perigee inside the low-orbit rings, and the real one at
 * true sizes, where everything is to scale anyway.
 */
export function moonEccentricity(moon, t = 0) {
    const e0 = moon.ecc ?? 0;
    const e1 = moon.eccTrue ?? e0;
    const e = e0 + (e1 - e0) * (Number.isFinite(t) ? t : 0);
    return Math.max(0, Math.min(0.99, e));
}

/** Eccentric anomaly for mean anomaly M (Newton's method). */
export function eccentricAnomaly(M, e) {
    if (!e) return M;
    const m = Math.atan2(Math.sin(M), Math.cos(M));   // wrap to (−π, π]
    let E = e > 0.8 ? Math.PI * Math.sign(m || 1) : m;
    for (let i = 0; i < 12; i++) {
        const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
        E -= d;
        if (Math.abs(d) < 1e-12) break;
    }
    return E + (M - m);                               // put the wrapped turns back
}

/**
 * Position of a moon relative to its parent, in scene units.
 * Returns the parent's own position for a non-finite angle rather than
 * propagating NaN into the scene graph.
 *
 * `radiusScale` shrinks the orbit without touching its shape or phase — how
 * true sizes pull a moon system in around a planet that has just become its
 * real size. Defaults to 1, which is the drawn layout. `ecc` defaults to the
 * moon's drawn eccentricity; pass moonEccentricity(moon, t) to follow true sizes.
 */
export function moonOffset(moon, angle, radiusScale = 1, ecc = moon.ecc ?? 0) {
    if (!Number.isFinite(angle)) return { x: 0, y: 0, z: 0 };
    const incRad = (moon.inc * Math.PI) / 180;
    const r = moon.orbitR * (Number.isFinite(radiusScale) ? radiusScale : 1);
    if (!ecc) {
        return {
            x: Math.cos(angle) * r,
            y: Math.sin(angle) * r * Math.sin(incRad),
            z: Math.sin(angle) * r * Math.cos(incRad),
        };
    }
    // An ellipse with orbitR as its semi-major axis and the angle read as the
    // mean anomaly — so it sweeps fast through perigee and dawdles at apogee
    // the way a real orbit does — turned within its plane by the argument of
    // perigee, then tilted exactly as the circle above is.
    const E  = eccentricAnomaly(angle, ecc);
    const px = r * (Math.cos(E) - ecc);
    const py = r * Math.sqrt(1 - ecc * ecc) * Math.sin(E);
    const w  = ((moon.peri ?? 0) * Math.PI) / 180;
    const u  = px * Math.cos(w) - py * Math.sin(w);
    const v  = px * Math.sin(w) + py * Math.cos(w);
    return { x: u, y: v * Math.sin(incRad), z: v * Math.cos(incRad) };
}

/** Angle after one frame. Direction flips for retrograde moons. */
export function advanceMoonAngle(moon, angle, deltaDays, speed) {
    const dir = moon.retrograde ? -1 : 1;
    const next = angle + dir * ((Math.PI * 2) / moon.period) * deltaDays * speed;
    return Number.isFinite(next) ? next : moon.phase0;
}
