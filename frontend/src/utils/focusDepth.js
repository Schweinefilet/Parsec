// The camera's depth range while it is parked on one body.
//
// A 24-bit depth buffer resolves out to roughly near × 16 million. At true
// sizes the ISS is 3.5e-8 of a unit across, so a near plane taken as a tenth
// of its radius puts everything past six hundredths of a unit — Earth, the
// Sun, the sky — at the same depth. Two things then go wrong, and this holds
// the answers to both.

import { PLANETS } from '../data/solarSystemBodies';

const PLANET_IDS = new Set(PLANETS.map((p) => p.id));

/**
 * Near plane for a focused body of `radius`, seen from `distance`.
 *
 * A planet keeps a tenth of its radius: its moons really do pass between it
 * and the camera. Nothing comes between the camera and a moon or a craft, so
 * those take half the gap to the surface instead (up to three radii), which
 * is worth ten to thirty times more depth precision behind them.
 */
export function focusNear(id, radius, distance) {
    const base = Math.max(Math.min(0.01, radius * 0.02), radius * 0.1);
    if (PLANET_IDS.has(id) || id === 'sun' || id === 'halley') return base;
    return Math.max(base, Math.min(radius * 3, (distance - radius) * 0.5));
}

// Sixteen steps of a 24-bit buffer.
const FAR_MARGIN = 2 ** -20;

/**
 * Stop distant geometry from being cut by the far plane's rounding error.
 *
 * With near that small, clip-space z and w of anything far away are the same
 * 32-bit float, and which side of z ≤ w each corner of a triangle lands on is
 * down to rounding: the Sun's disc and glow came out with black blocks torn
 * from them. Scaling z a hair under w keeps all of it inside.
 *
 * Call after camera.updateProjectionMatrix(), which undoes it.
 */
export function insetFarPlane(camera) {
    camera.projectionMatrix.elements[10] = -(1 - FAR_MARGIN);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
