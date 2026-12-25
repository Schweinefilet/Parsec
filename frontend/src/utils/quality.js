// Device-appropriate render settings.
//
// The scene was authored for a desktop GPU: 4K maps on every planet came to
// roughly 400 MB of GPU texture memory, which is over what mobile Safari will
// hand a tab. Past that limit iOS does not warn — it drops textures, stalls, or
// kills the page, which is what "loads poorly on iPhone" looked like.
//
// So quality is chosen once at startup and everything expensive reads from it:
// texture resolution, device pixel ratio, shadows, belt density, and geometry
// detail.

/** @typedef {'low'|'medium'|'high'} Tier */

function detectTier() {
    if (typeof window === 'undefined') return 'high';

    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const shortSide = Math.min(window.screen?.width ?? 1920, window.screen?.height ?? 1080);
    const cores = navigator.hardwareConcurrency ?? 8;
    // Chrome-only, absent on Safari — treated as "unknown", not "low"
    const memory = navigator.deviceMemory ?? null;

    // Phones: a coarse pointer on a small screen. This is the tier that has to
    // fit inside mobile Safari's budget, so it is deliberately conservative.
    if (coarse && shortSide <= 480) return 'low';

    // Tablets, and any device advertising few cores or little memory
    if (coarse || cores <= 4 || (memory !== null && memory <= 4)) return 'medium';

    return 'high';
}

const TIERS = {
    low: {
        texturePath: '/textures/1k/',
        maxPixelRatio: 1.5,
        pixelBudget: 1_100_000,
        shadows: false,
        // Analytic ring/moon shadows are cheap (no shadow map) so they stay on
        planetSegments: 32,
        moonSegments: 24,
        skySegments: 24,
        beltParticles: { asteroid: 1200, kuiper: 1600 },
        beltLOD: false,          // instanced STL asteroids: skip entirely
        beltLODRotate: false,
        // No Milky Way sphere on phones. It is a full-screen backdrop with an
        // 8192-wide map behind it, which is the worst possible shape for a
        // mobile GPU: maximum overdraw for something you look past.
        skyTexture: null,
        // Bump maps double a painted body's texture memory. The phone tier
        // has the least room and the smallest screen to show relief on.
        bumpMaps: false,
        // The multi-megabyte STL bodies (Vesta 1.9 MB, the ISS 2.8 MB) are a
        // phone's single largest download and they parse on the main thread.
        // Neither is more than a few pixels across from the home view, so this
        // tier goes without: Vesta stays a painted sphere, and the ISS model
        // loads only if you actually fly to it.
        heavyModels: false,
        heroTextureSize: 512,    // procedural map resolution for close-up bodies
        minorTextureSize: 256,
        // Kept on: tile-based mobile GPUs resolve MSAA cheaply, and without it
        // planet limbs stair-step badly at this pixel ratio. The savings that
        // matter on this tier are texture memory and fill rate, not this.
        antialias: true,
        starCount: 70,
        // The /sky scene's real star field — a distinct knob from starCount
        // above, which is the solar-system skybox's decorative background
        // dots and would collide in meaning. mag ≤ ~4.5 still shows every
        // major constellation clearly; the full mag ≤ 6.5 catalog is
        // reserved for devices that can afford nine thousand points.
        nightSkyStars: 2000,
        nightSkyLines: true,     // tens of KB total — on everywhere
        nightSkyTwinkle: false,
        nightSkyHalo: false,     // soft glow round bright stars, and the air above the horizon
        // Was off on this tier — a few extra screen-space quads while the
        // Sun is on screen read as not worth it next to everything else this
        // tier already trims. Turned back on by request: it's the same
        // three.js Lensflare technique the medium tier already runs, and
        // medium already covers plenty of real phones (four cores or fewer,
        // or a coarse pointer on a bigger screen) without issue, so there
        // was never real evidence this tier specifically couldn't afford it.
        lensFlare: true,
        // Noise detail in the Sun's corona and surface shaders
        // (utils/sunShaders.js). Each octave is another simplex lookup per
        // fragment, and the corona covers the whole screen on the Sun's own
        // focus view.
        coronaOctaves: 2,
        // The Sun's bloom (utils/sceneComposer.js): a half-resolution
        // re-draw of the Sun and whatever eclipses it, a blur chain and a
        // full-screen composite, every frame. Desktop only.
        bloom: null,
    },
    medium: {
        texturePath: '/textures/',
        maxPixelRatio: 2,
        pixelBudget: 2_200_000,
        shadows: true,
        planetSegments: 48,
        moonSegments: 32,
        skySegments: 48,
        beltParticles: { asteroid: 2200, kuiper: 3200 },
        beltLOD: true,
        beltLODRotate: false,    // build the instances once, don't spin them per frame
        skyTexture: 'milky_way.jpg',            // 2K
        bumpMaps: true,
        heavyModels: true,
        heroTextureSize: 1024,
        minorTextureSize: 512,
        antialias: true,
        starCount: 140,
        nightSkyStars: 5000,
        nightSkyLines: true,
        nightSkyTwinkle: true,
        nightSkyHalo: true,
        lensFlare: true,
        coronaOctaves: 3,
        bloom: null,
    },
    high: {
        texturePath: '/textures/',
        maxPixelRatio: 2,
        pixelBudget: 3_200_000,
        shadows: true,
        planetSegments: 64,
        moonSegments: 48,
        skySegments: 64,
        beltParticles: { asteroid: 3500, kuiper: 5000 },
        beltLOD: true,
        beltLODRotate: true,
        // Desktop gets the full 8K sky. It costs ~170 MB of GPU texture memory,
        // which only a discrete/desktop GPU should be asked for — but it is the
        // difference between a starfield and a Milky Way.
        skyTexture: '8k/milky_way.jpg',
        bumpMaps: true,
        heavyModels: true,
        heroTextureSize: 1024,
        minorTextureSize: 512,
        antialias: true,
        starCount: 260,
        nightSkyStars: 8920,   // the full mag ≤ 6.5 catalog
        nightSkyLines: true,
        nightSkyTwinkle: true,
        nightSkyHalo: true,
        lensFlare: true,
        coronaOctaves: 4,
        // Only the Sun is in the glare source, so the threshold is not what
        // keeps planets out of it: it trims the corona's dim outer haze so
        // just the limb and the disc throw glare.
        bloom: { strength: 0.45, radius: 0.45, threshold: 0.85 },
    },
};

let cached = null;

/** Render settings for this device. Resolved once and reused. */
export function quality() {
    if (!cached) {
        const tier = detectTier();
        cached = { tier, ...TIERS[tier] };
    }
    return cached;
}

/** Full URL for a texture, at the resolution this device should load. */
export function texturePath(file) {
    return quality().texturePath + file;
}

/**
 * Whether this viewport should carry the Milky Way backdrop.
 *
 * The tier already answers "can this GPU afford it", and phones are told no
 * outright. This is the second question: a handheld held upright is the one
 * shape the backdrop suits worst. A tall narrow window shows a sliver of an
 * equirectangular map stretched over the full height of the screen, so the
 * band that makes it read as the Milky Way is usually off the top and bottom
 * edges — you pay the full-screen fill rate for what looks like grey fog.
 * Turned sideways the same tablet frames the band properly and gets it back.
 *
 * Separate from the tier because orientation changes while the page is open,
 * and the tier is resolved once at startup.
 */
export function skyAllowed() {
    if (typeof window === 'undefined') return true;
    const coarse   = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const portrait = window.matchMedia?.('(orientation: portrait)').matches ?? false;
    return !(coarse && portrait);
}

/**
 * Device pixel ratio to render a canvas of this CSS size at.
 *
 * A flat DPR cap ignores how big the surface is: an iPad at 820x1180 and DPR 2
 * is 3.9 million fragments, three times a typical laptop, which is why tablets
 * struggled even though their GPU is fine. Budgeting total pixels scales the
 * ratio down only when the surface is genuinely large.
 */
export function pixelRatioFor(cssWidth, cssHeight) {
    const q = quality();
    const dpr = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio);
    const area = Math.max(1, cssWidth * cssHeight);
    const fitted = Math.sqrt(q.pixelBudget / area);
    // Never below 1 — sub-native rendering looks worse than a slower frame rate
    return Math.max(1, Math.min(dpr, fitted));
}

/** Test seam: force a tier regardless of what the device reports. */
export function __setTier(tier) {
    cached = tier ? { tier, ...TIERS[tier] } : null;
}
