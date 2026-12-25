// The tidal disruption's debris, as a picture the GPU can read: the particle
// lattice (utils/tidalDisruption.js) drawn into a texture over the hole's
// equatorial plane, which the ray tracer samples wherever a light ray
// crosses it (exoticShaders.js TDE_FRAG).
//
// The texture is log-polar: columns are ln r, rows are the angle round the
// hole. That puts its resolution where the picture needs it: a few hundredths
// of M near the hole, where the stream is thin and the lensing sharp, and
// coarser far out where the debris is spread thin anyway.
//
// Each chain of the lattice is drawn as a line of soft capsules from particle
// to particle, so the stream stays continuous however far it stretches. Per
// texel: surface density Σ, and Σ-weighted temperature and velocity (for the
// Doppler shift), RGBA.
//
// `collectCapsules` makes the list of them; two things draw it. On most GPUs
// utils/debrisGpu.js does, each capsule a quad blended into a float target,
// at 16 times the texels, with a second target for where in the star each bit
// of gas came from (its filaments are fixed to that). Here `drawCapsules` does
// the same sum on the CPU: the fallback for a GPU that can't blend floats, and
// the reference the tests hold the GPU's arithmetic to (`capsuleAt`).

import { STAR_RADIUS, FREE, RELEASE_HEAT, drawnAt } from './tidalDisruption';

export const RASTER = { width: 256, height: 512, rMin: 2, rMax: 1500 };
/** The GPU's: four times the CPU's each way. */
export const GPU_RASTER = { width: 1024, height: 2048, rMin: 2, rMax: 1500 };
/** And its second one, for shocked gas: each puff covers so much that drawing them all finely took most of a frame. */
export const PUFF_RASTER = { width: 192, height: 384, rMin: 2, rMax: 1500 };

/** A raster's lookup tables, made once. */
export function createRaster({ width, height, rMin, rMax } = RASTER) {
    const lnMin = Math.log(rMin);
    const lnMax = Math.log(rMax);
    const dLn = (lnMax - lnMin) / width;
    const r = new Float64Array(width);
    for (let i = 0; i < width; i++) r[i] = Math.exp(lnMin + (i + 0.5) * dLn);
    const cos = new Float64Array(height);
    const sin = new Float64Array(height);
    for (let j = 0; j < height; j++) {
        const a = ((j + 0.5) / height - 0.5) * 2 * Math.PI;
        cos[j] = Math.cos(a);
        sin[j] = Math.sin(a);
    }
    return {
        width, height, rMin, rMax, lnMin, lnMax, dLn, r, cos, sin,
        data: new Float32Array(width * height * 4),
    };
}

/** Area of texel (i, j), in M². */
export function texelArea(R, i) {
    const r0 = Math.exp(R.lnMin + i * R.dLn);
    const r1 = Math.exp(R.lnMin + (i + 1) * R.dLn);
    return (Math.PI * (r1 * r1 - r0 * r0)) / R.height;
}

// The capsules' Gaussian, e^−q out to where they are cut off, as a table: it
// is looked up a million times a frame.
const CUT = 4.84;
const GAUSS_N = 2048;
const GAUSS = Float64Array.from({ length: GAUSS_N + 1 }, (_, i) => Math.exp((-CUT * (i + 0.5)) / GAUSS_N));

// How much of a capsule's line lies to one side of a point, blurred by the same
// Gaussian: ½(1 + erf x) over ±EDGE, as a table for the same reason.
const EDGE = 2.2;
const EDGE_N = 1024;
const HALF_ERF = new Float64Array(EDGE_N + 1);
{
    const h = (2 * EDGE) / EDGE_N;
    const g = (i) => Math.exp(-((i * h - EDGE) ** 2));
    for (let i = 1; i <= EDGE_N; i++) HALF_ERF[i] = HALF_ERF[i - 1] + 0.5 * h * (g(i - 1) + g(i));
    const all = HALF_ERF[EDGE_N];
    for (let i = 0; i <= EDGE_N; i++) HALF_ERF[i] /= all;
}
const halfErf = (x) => (x <= -EDGE ? 0 : x >= EDGE ? 1
    : HALF_ERF[((x + EDGE) * (EDGE_N / (2 * EDGE)) + 0.5) | 0]);

/** Where angle a falls in the rows, fractionally. */
function row(R, a) {
    return ((a / (2 * Math.PI)) + 0.5) * R.height - 0.5;
}

/**
 * Add one soft capsule from (x0, y0) to (x1, y1), half-width w, carrying
 * `mass` at temperature T and velocity (vx, vy). It is a line of even density
 * blurred by a Gaussian of width w, so capsules laid end to end add up to one
 * unbroken line: each fades out over a joint exactly as the next fades in.
 * (With a rounded cap on each end instead, every joint counted twice, and the
 * stream was striped across at every particle.) Its integral over the plane is
 * `mass`.
 */
export function addCapsule(R, x0, y0, x1, y1, w, mass, T, vx, vy) {
    const dx = x1 - x0, dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    const len = Math.sqrt(len2);
    // Across, a Gaussian integrates to w√π; along, the blurred line to its
    // length. One too short to have a length is a round blob, πw².
    const dot = len < 0.05 * w;
    const norm = dot ? mass / (Math.PI * w * w) : mass / (len * w * Math.sqrt(Math.PI));
    // The closest the segment comes to the hole.
    let s = len2 > 0 ? -(x0 * dx + y0 * dy) / len2 : 0;
    s = Math.min(Math.max(s, 0), 1);
    const near = Math.sqrt((x0 + s * dx) ** 2 + (y0 + s * dy) ** 2);
    const r0 = Math.hypot(x0, y0), r1 = Math.hypot(x1, y1);
    // Out to 2.2 widths, where the Gaussian is down to 0.8%.
    const rLo = Math.max(near - 2.2 * w, R.rMin);
    const rHi = Math.max(r0, r1) + 2.2 * w;
    if (rHi < R.rMin || rLo > R.rMax) return;
    const iLo = Math.max(0, Math.floor((Math.log(rLo) - R.lnMin) / R.dLn));
    const iHi = Math.min(R.width - 1, Math.floor((Math.log(rHi) - R.lnMin) / R.dLn));
    // Rows: the angles the segment spans, padded by its width; all of them
    // if it passes close to the hole.
    let jLo, jHi;
    if (near < 2.2 * w + 0.5) {
        jLo = 0;
        jHi = R.height - 1;
    } else {
        const a0 = Math.atan2(y0, x0);
        let a1 = Math.atan2(y1, x1);
        if (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
        if (a0 - a1 > Math.PI) a1 += 2 * Math.PI;
        const pad = Math.asin(Math.min(1, (2.2 * w) / near));
        jLo = Math.floor(row(R, Math.min(a0, a1) - pad));
        jHi = Math.ceil(row(R, Math.max(a0, a1) + pad));
        if (jHi - jLo >= R.height) { jLo = 0; jHi = R.height - 1; }
    }
    // Along a row the texel is r(cos, sin), so its distances from the segment
    // are short polynomials in r.
    const inv = (GAUSS_N / CUT) / (w * w);
    const perLen = len2 > 0 ? 1 / len2 : 0;
    const alongW = dot ? 0 : 1 / (len * w);
    const lenW = len / w;
    const start2 = x0 * x0 + y0 * y0;
    const startAlong = x0 * dx + y0 * dy;
    const d = R.data, rs = R.r;
    for (let jj = jLo; jj <= jHi; jj++) {
        const j = ((jj % R.height) + R.height) % R.height;
        const c = R.cos[j], sn = R.sin[j];
        const along = c * dx + sn * dy;
        const toStart = 2 * (c * x0 + sn * y0);
        let k = (j * R.width + iLo) * 4;
        for (let i = iLo; i <= iHi; i++, k += 4) {
            const ri = rs[i];
            const p = ri * along - startAlong;
            // Squared distance to the line it lies on (to its start, for a dot).
            const t = dot ? 0 : p * perLen;
            const q = (ri * (ri - toStart) + start2 - t * p) * inv;
            if (q >= GAUSS_N) continue;
            let sig = norm * GAUSS[q > 0 ? q | 0 : 0];
            if (!dot) {
                const e = p * alongW;
                sig *= halfErf(e) - halfErf(e - lenW);
                if (sig <= 0) continue;
            }
            d[k] += sig;
            d[k + 1] += sig * T;
            d[k + 2] += sig * vx;
            d[k + 3] += sig * vy;
        }
    }
}

/** A particle's temperature: the stream's own, raised by the heat of shocks. */
export function debrisTemperature(heat) {
    return 6000 * Math.pow(1 + 2000 * heat, 0.3);
}

/** What the stream cools to and no further: carbon and oxygen take their electrons back, and the gas stops shining. */
export const STREAM_FLOOR = 2900;
/**
 * The stream's temperature once it is `stretch` times as long as it was: it
 * starts at the star's and cools as it expands, T ∝ stretch^−0.31, blue-white
 * through white to dim amber. A gas held in a thread by its own gravity cools
 * faster than this; the exponent is chosen so the whole run of colour falls
 * inside the picture.
 */
export function streamTemperature(stretch, start) {
    return Math.max(start * Math.pow(Math.max(stretch, 1), -0.31), STREAM_FLOOR);
}

/** Numbers per capsule: x0 y0 x1 y1 · width mass T puff · vx vy · s0 s1 c, and spare. */
export const CAPSULE = 16;

/**
 * The stretch of the plane, ln r by angle, that a list of capsules lies in: a
 * star just torn is a speck of the whole, a few texels long, and its edge showed
 * every one of them.
 */
export function fitRaster(list, { width, height, rMin, rMax } = GPU_RASTER) {
    const d = list.data, whole = { lnMin: Math.log(rMin), lnMax: Math.log(rMax), mid: 0, span: 2 * Math.PI };
    if (!list.count) return whole;
    let mx = 0, my = 0, lo = Infinity, hi = 0;
    for (let i = 0, o = 0; i < list.count; i++, o += CAPSULE) {
        const r = Math.hypot(d[o], d[o + 1]) || 1, w = 2.4 * d[o + 4];
        mx += d[o] / r; my += d[o + 1] / r;
        lo = Math.min(lo, r - w);
        hi = Math.max(hi, r + w);
    }
    const mid = Math.atan2(my, mx);
    let half = 0;
    for (let i = 0, o = 0; i < list.count; i++, o += CAPSULE) {
        const a = Math.atan2(d[o + 1], d[o]) - mid, r = Math.hypot(d[o], d[o + 1]) || 1;
        half = Math.max(half, Math.abs(a - 2 * Math.PI * Math.round(a / (2 * Math.PI))) + (2.4 * d[o + 4]) / r);
    }
    const lnLo = Math.log(Math.max(lo * 0.94, rMin)), lnHi = Math.log(Math.min(Math.max(hi * 1.06, 2 * rMin), rMax));
    // Finer than this shows nothing more of a star's breadth, and costs.
    const texel = (STAR_RADIUS / 12) * Math.exp(-0.5 * (lnLo + lnHi));
    const pad = Math.max(width * texel - (lnHi - lnLo), 0) / 2;
    return {
        lnMin: Math.max(lnLo - pad, whole.lnMin),
        lnMax: Math.min(lnHi + pad, whole.lnMax),
        mid,
        span: Math.min(Math.max(2.12 * half, height * texel), 2 * Math.PI),
    };
}

/**
 * Every capsule of the event's debris, as a flat list: `out` is reused if
 * given. Returns { data, count }. Each particle gives half its mass to the
 * link either side of it; where a link has parted (its ends have gone separate
 * ways) that half is a short streak along the particle's own path instead, so
 * all the mass is always drawn.
 *
 * s and c are where the gas came from: along the star (0 nearest the hole
 * to 1) and across it (−1 to 1). `puff` is 0 in the cold thin stream, 1 in gas
 * that has been through a shock and swollen; those go on the list `puffs`,
 * if that is given, instead.
 */
export function collectCapsules(ev, out = { data: new Float32Array(0), count: 0 }, puffs = out) {
    out.count = 0;
    puffs.count = 0;
    if (ev.released == null) return out;
    const { nAlong, nAcross, state: s, alive, weight, heat, E, shocked, spacing, along: place } = ev;
    const at = out.at = drawnAt(ev, out.at?.length === ev.n * 2 ? out.at : undefined);
    for (const l of [out, puffs]) if (!l.data.length) l.data = new Float32Array(ev.n * 2 * CAPSULE);
    const start = debrisTemperature(RELEASE_HEAT);
    // Chains are about the star's diameter / nAcross apart, give or take
    // the tide; each is drawn wide enough that they merge into one ribbon.
    const w0 = (2.2 * STAR_RADIUS) / nAcross;
    // Tapering to the star's own two ends.
    const thin = (k) => w0 * Math.max(2 * Math.sqrt(place[k % nAlong] * (1 - place[k % nAlong])), 0.2);
    const put = (x0, y0, x1, y1, w, m, T, puff, vx, vy, s0, s1, c) => {
        const to = puff === 1 ? puffs : out;
        const o = to.count * CAPSULE;
        if (o + CAPSULE > to.data.length) {
            const more = new Float32Array(to.data.length * 2);
            more.set(to.data);
            to.data = more;
        }
        const d = to.data;
        d[o] = x0; d[o + 1] = y0; d[o + 2] = x1; d[o + 3] = y1;
        d[o + 4] = w; d[o + 5] = m; d[o + 6] = T; d[o + 7] = puff;
        d[o + 8] = vx; d[o + 9] = vy; d[o + 10] = s0; d[o + 11] = s1; d[o + 12] = c;
        to.count++;
    };
    // The gap to the chains either side, square to the way it is going: as the
    // chains draw apart each is drawn wider, so they stay one ribbon.
    const girth = (k, dx, dy, r) => {
        const ok = (m) => m >= 0 && m < ev.n && alive[m] === FREE && weight[m] > 0 && !shocked[m];
        const p = ok(k + nAlong) ? k + nAlong : k, q = ok(k - nAlong) ? k - nAlong : k;
        if (p === q) return thin(k);
        const gap = Math.abs((at[2 * p] - at[2 * q]) * dy - (at[2 * p + 1] - at[2 * q + 1]) * dx) / (Math.hypot(dx, dy) || 1);
        return Math.min(Math.max((0.85 * gap * nAlong) / (p - q), thin(k)), 0.12 * r);
    };
    const temp = (k, stretch) => streamTemperature(stretch, start) + debrisTemperature(heat[k]) - 6000;
    // d(x, y)/dt = u (1 − 2/r) / E.
    const slow = (k, r) => (1 - 2 / r) / E[k];
    // A particle on its own: a stretch of its path, bent as the hole bends it,
    // soft at the ends.
    const TAPER = [0.27, 0.46, 0.27];
    const streak = (k, m, along, across) => {
        const x = at[2 * k], y = at[2 * k + 1], r = Math.hypot(x, y);
        const f = slow(k, r), vx = s[4 * k + 2] * f, vy = s[4 * k + 3] * f;
        const v = Math.hypot(vx, vy) || 1;
        const T = temp(k, shocked[k] ? 60 : 900);
        const h = ((shocked[k] ? 0.5 : 0.3) * r) / v, g = -0.5 / (r * r * r);
        const path = (t) => [x * (1 + g * t * t) + vx * t, y * (1 + g * t * t) + vy * t];
        let [px, py] = path(-h);
        TAPER.forEach((share, i) => {
            const [nx, ny] = path(h * (-1 + (2 * (i + 1)) / TAPER.length));
            const l = Math.hypot(nx - px, ny - py) || 1;
            put(px, py, nx, ny, (shocked[k] ? 0.3 : 0.012) * r + thin(k), m * share, T, shocked[k] ? 1 : 0.5, (v * (nx - px)) / l, (v * (ny - py)) / l, along, along, across);
            px = nx; py = ny;
        });
    };
    // Catmull–Rom from b to c, with a and e the neighbours beyond.
    const curve = (a, b, c, e, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - e) * t * t + (3 * b - a - 3 * c + e) * t * t * t);
    // In (ln r, angle), where a stream swinging round the hole is close to
    // straight; angles measured from `ref` so they don't jump.
    const polar = (k, ref) => {
        const x = at[2 * k], y = at[2 * k + 1], a = Math.atan2(y, x);
        return [Math.log(Math.hypot(x, y)), ref + Math.atan2(Math.sin(a - ref), Math.cos(a - ref))];
    };
    for (let c = 0; c < nAcross; c++) {
        const across = -1 + (2 * c + 1) / nAcross;
        let joined = false; // was the link before this particle drawn
        for (let i = 0; i < nAlong; i++) {
            const a = c * nAlong + i, b = a + 1;
            const along = place[i];
            const here = alive[a] === FREE && weight[a] > 0;
            let link = false;
            if (here && i < nAlong - 1 && alive[b] === FREE && weight[b] > 0 && shocked[a] === shocked[b]) {
                const x0 = at[2 * a], y0 = at[2 * a + 1], x1 = at[2 * b], y1 = at[2 * b + 1];
                const r0 = Math.hypot(x0, y0), r1 = Math.hypot(x1, y1);
                const len = Math.hypot(x1 - x0, y1 - y0);
                // Neighbours that have gone separate ways are no longer one stream.
                if (!shocked[a] && (len < 10 || (Math.abs(Math.log(r0 / r1)) < 1.1 && x0 * x1 + y0 * y1 > -0.6 * r0 * r1))) {
                    link = true;
                    const T = 0.5 * (temp(a, len / spacing[a]) + temp(b, len / spacing[a]));
                    const fa = slow(a, r0), fb = slow(b, r1);
                    // The ends of a chain have no link beyond to give their other half to.
                    const m = 0.5 * (weight[a] * (i ? 1 : 2) + weight[b] * (i < nAlong - 2 ? 1 : 2));
                    // Long links bend: a few straight pieces along a smooth curve.
                    const parts = Math.min(Math.ceil(len / (0.08 * Math.min(r0, r1) + 0.2)), 18);
                    const beyond = (k, x, y) => alive[k] === FREE && !shocked[k] && Math.hypot(at[2 * k] - x, at[2 * k + 1] - y) < 3 * len;
                    const A = polar(a, Math.atan2(y0, x0)), B = polar(b, A[1]);
                    const P = i > 0 && beyond(a - 1, x0, y0) ? polar(a - 1, A[1]) : A;
                    const Q = i < nAlong - 2 && beyond(b + 1, x1, y1) ? polar(b + 1, B[1]) : B;
                    const wa = girth(a, x1 - x0, y1 - y0, r0), wb = girth(b, x1 - x0, y1 - y0, r1);
                    let px = x0, py = y0;
                    for (let k = 1; k <= parts; k++) {
                        const t = k / parts;
                        let nx = x1, ny = y1;
                        if (k < parts) {
                            const r = Math.exp(curve(P[0], A[0], B[0], Q[0], t)), g = curve(P[1], A[1], B[1], Q[1], t);
                            nx = r * Math.cos(g); ny = r * Math.sin(g);
                        }
                        const tm = (k - 0.5) / parts;
                        put(px, py, nx, ny, (1 - tm) * wa + tm * wb, m / parts, T, 0,
                            (1 - tm) * s[4 * a + 2] * fa + tm * s[4 * b + 2] * fb,
                            (1 - tm) * s[4 * a + 3] * fa + tm * s[4 * b + 3] * fb,
                            along + ((k - 1) / parts) * (place[i + 1] - along), along + t * (place[i + 1] - along), across);
                        px = nx; py = ny;
                    }
                }
            }
            if (here) {
                if (!link && i < nAlong - 1) streak(a, 0.5 * weight[a], along, across);
                if (!joined && i) streak(a, 0.5 * weight[a], along, across);
            }
            joined = link;
        }
    }
    return out;
}

/** A capsule is never drawn thinner than about this many texels, or it breaks into dots. */
export const MIN_TEXELS = 0.6;

/** Draw a list of capsules on the CPU. */
export function drawCapsules(R, list) {
    const d = list.data;
    for (let k = 0; k < list.count; k++) {
        const o = k * CAPSULE;
        const rm = 0.5 * (Math.hypot(d[o], d[o + 1]) + Math.hypot(d[o + 2], d[o + 3]));
        addCapsule(R, d[o], d[o + 1], d[o + 2], d[o + 3], Math.max(d[o + 4], MIN_TEXELS * rm * R.dLn),
            d[o + 5], d[o + 6], d[o + 8], d[o + 9]);
    }
    return R;
}

/**
 * One capsule's Σ at one point: what the GPU's fragment shader works out
 * (utils/debrisGpu.js), written the same way, so that addCapsule() can be
 * checked against it point by point.
 */
export function capsuleAt(x, y, x0, y0, x1, y1, w, mass) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    if (len < 0.05 * w) return (mass / (Math.PI * w * w)) * Math.exp(-((x - x0) ** 2 + (y - y0) ** 2) / (w * w));
    const p = ((x - x0) * dx + (y - y0) * dy) / len;
    const q = ((x - x0) * dy - (y - y0) * dx) / len;
    const half = (v) => {
        // ½(1 + erf v), Winitzki's form: within 1.3e-4 of it.
        const v2 = v * v, k = 0.147;
        const e = Math.sqrt(1 - Math.exp((-v2 * (4 / Math.PI + k * v2)) / (1 + k * v2)));
        return 0.5 * (1 + (v < 0 ? -e : e));
    };
    return (mass / (len * w * Math.sqrt(Math.PI))) * Math.exp(-(q * q) / (w * w)) * (half(p / w) - half((p - len) / w));
}

/**
 * Draw the whole event's debris. `ev` is a utils/tidalDisruption.js event
 * after its release; nothing is drawn before it.
 */
export function rasterizeDebris(R, ev, list, puffShare = 1) {
    R.data.fill(0);
    const all = collectCapsules(ev, list);
    // Shocked gas has no raster of its own here, to be drawn more faintly from.
    if (puffShare !== 1) for (let i = 0; i < all.count; i++) if (all.data[i * CAPSULE + 7] === 1) all.data[i * CAPSULE + 5] *= puffShare;
    return drawCapsules(R, all);
}
