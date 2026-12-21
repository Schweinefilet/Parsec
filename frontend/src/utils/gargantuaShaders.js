// The /gargantua renderer, as GLSL.
//
// One full-screen pass traces a light ray per pixel backward from the camera
// through Kerr spacetime (utils/kerr.js has the maths and the tests: main() below
// is its `traceMino`, stage for stage). Along the way the ray can:
//
//   - cross the equatorial plane, where the disk is. Each crossing adds the
//     disk's light there, weighted by how much light earlier crossings already
//     blocked. A ray that goes over the hole and is bent down onto the far side
//     of the disk is what draws the arch over the top in the film; the thin
//     ring just outside the shadow is the same disk seen after a full loop.
//   - pass through the disk's glow, a thin emitting haze either side of it.
//   - fall in (black), or get far enough away that it no longer bends: then
//     its direction picks a point on the procedural sky.
//
// Nothing here is a lensing *effect* painted on a picture. The sky and the disk
// are flat, ordinary things; every distortion on screen is the rays themselves
// bending.
//
// The disk follows DNGR's choices for the film (James et al. 2015): thin,
// in the equatorial plane, blackbody at a set temperature. What the film left
// out — Doppler shift, beaming and gravitational redshift — is `uDoppler`.
// At 1 the disk's colour is the blackbody at the shifted temperature gT and
// its brightness goes as g⁴, which is the lopsided, one-sided disk the paper
// shows and the film declined to use.
//
// What doesn't change from frame to frame isn't worked out again every frame:
// the sky's gas and the disk's turbulence are fields of noise, painted once
// into textures (utils/exoticBake.js) and read back here.
//
// Orientation: the integrator runs light *forward* from the camera in
// ingoing Kerr–Schild coordinates (that is what lets a ray cross the horizon
// cleanly), which is the time-reverse of the light that actually reaches the
// eye. Time-reversing Kerr flips its spin, so the picture drawn is that of a
// hole spinning towards −φ, and the disk is made to orbit that way too.

// Ashima Arts / Stefan Gustavson 3D simplex noise (MIT licence).
export const SIMPLEX = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
        i.z + vec4(0.0, i1.z, i2.z, 1.0))
        + i.y + vec4(0.0, i1.y, i2.y, 1.0))
        + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
float fbm(vec3 p, int oct) {
    float s = 0.0, amp = 0.5;
    for (int i = 0; i < 7; i++) {
        if (i >= oct) break;
        s += amp * snoise(p);
        p = p * 2.03 + vec3(1.7, 9.2, 3.1);
        amp *= 0.5;
    }
    return s;
}
`;

// The Kerr spacetime in Kerr–Schild coordinates, stepped by brute force: the
// neutron star's integrator (at a = 0). Gargantua and the tidal disruption use
// the separated forms instead, several times cheaper. Expects `uniform float
// uSpin`.
export const KERR_GLSL = /* glsl */ `
float blRadius(vec3 x) {
    float a = uSpin;
    float w = dot(x, x) - a * a;
    return sqrt(0.5 * (w + sqrt(w * w + 4.0 * a * a * x.z * x.z)));
}

// utils/kerr.js rayDerivative(), on the GPU.
void rayDeriv(vec3 x, vec3 p, out vec3 dx, out vec3 dp) {
    float a = uSpin;
    float a2 = a * a;
    float w = dot(x, x) - a2;
    float r2 = 0.5 * (w + sqrt(w * w + 4.0 * a2 * x.z * x.z));
    float r = sqrt(r2);
    float r3 = r2 * r;
    float S = r2 + a2;
    float Q = r2 * r2 + a2 * x.z * x.z;
    float f = 2.0 * r3 / Q;
    vec3 l = vec3((r * x.x + a * x.y) / S, (r * x.y - a * x.x) / S, x.z / r);
    float L = 1.0 + dot(l, p);

    vec3 R = vec3(r3 * x.x / Q, r3 * x.y / Q, r * x.z * (r2 + a2) / Q);
    float c = 2.0 / (Q * Q);
    vec3 df = c * (3.0 * r2 * Q * R - 4.0 * r3 * r3 * R);
    df.z -= c * r3 * 2.0 * a2 * x.z;

    float B = x.x * p.x + x.y * p.y;
    float A = r * B + a * (x.y * p.x - x.x * p.y);
    vec3 dA = vec3(R.x * B + r * p.x - a * p.y, R.y * B + r * p.y + a * p.x, R.z * B);
    vec3 dL = (dA * S - A * 2.0 * r * R) / (S * S) - p.z * x.z * R / r2;
    dL.z += p.z * r / r2;

    dx = p - f * L * l;
    dp = 0.5 * L * L * df + f * L * dL;
}

vec3 launch(vec3 x, vec3 n) {
    float a = uSpin;
    float r = blRadius(x);
    float S = r * r + a * a;
    float f = 2.0 * r * r * r / (r * r * r * r + a * a * x.z * x.z);
    vec3 l = vec3((r * x.x + a * x.y) / S, (r * x.y - a * x.x) / S, x.z / r);
    float ln = dot(l, n);
    float A = 1.0 - f * ln * ln;
    float B = -2.0 * f * ln;
    float C = -(1.0 + f);
    float k = (-B + sqrt(B * B - 4.0 * A * C)) / (2.0 * A);
    return k * n;
}
`;

// Blackbody lookup, an integer hash and the output guard, shared with /exotic. Expects
// `uBlackbody` and `uBlackbodyRange`.
export const COLOUR_GLSL = /* glsl */ `
// textureLod, not texture: a lookup with implicit derivatives can't sit in a
// dynamic branch or loop, so ANGLE's D3D compiler flattens the branch (both
// sides always run) or unrolls the loop round it.
vec3 blackbody(float T) {
    float u = clamp((log(T) - uBlackbodyRange.x) / (uBlackbodyRange.y - uBlackbodyRange.x), 0.0, 1.0);
    return textureLod(uBlackbody, vec2(u, 0.5), 0.0).rgb;
}

// Integer hash (PCG3D, Jarzynski & Olano 2020).
uvec3 pcg3d(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
}
vec3 hash3(vec3 cell) {
    return vec3(pcg3d(uvec3(ivec3(cell) + ivec3(1 << 20)))) * (1.0 / 4294967295.0);
}

// Not pow(x, 2.0), which is undefined for x < 0: a compiler with fast maths
// off gives NaN.
float sq(float x) { return x * x; }

// One NaN pixel is enough to black out the whole frame: the bloom blurs it
// into every pixel round it, and then into the rest. Every shader's output
// goes through this. It reads the exponent's bits, all ones in a NaN or an
// infinity, rather than call isnan(): a shader with isnan() or isinf()
// anywhere in it is compiled without fast maths on Macs (Chrome's Metal
// backend), which made every one of these two to four times slower.
vec3 sane(vec3 c) {
    uvec3 e = floatBitsToUint(c) & 0x7f800000u;
    return any(equal(e, uvec3(0x7f800000u))) ? vec3(0.0) : max(c, vec3(0.0));
}
`;

// The sky, shared with /exotic: the stars, drawn per pixel so they stay points
// however the hole bends them, over the gas, which is a cubemap. Expects
// `uSkyRot`, `uSkyMap`, `uPixelAngle`, `uStarGain` and `uMilkyWay`, and
// SIMPLEX and COLOUR_GLSL above it.
export const SKY_GLSL = /* glsl */ `
vec3 stars(vec3 d) {
    // Three layers of cells on the sphere, each holding at most one star:
    // a few bright ones, more faint ones. About 60 000 in all.
    vec3 col = vec3(0.0);
    for (int k = 0; k < 3; k++) {
        float fk = float(k);
        float sc = 36.0 * pow(2.4, fk);
        vec3 q = d * sc;
        vec3 cell = floor(q);
        vec3 h = hash3(cell + fk * 1013.0);
        if (h.x > 0.55 / (1.0 + 2.5 * fk)) continue;
        vec3 sp = cell + 0.2 + 0.6 * h.yzx;
        float ang = length(q - sp) / sc;
        float size = uPixelAngle * 0.8;
        float bright = (pow(fract(h.y * 37.31 + h.z), 14.0) * 4.0 + 0.05) / (1.0 + fk * 1.5);
        float T = mix(2800.0, 16000.0, pow(fract(h.z * 91.7), 1.6));
        col += blackbody(T) * bright * exp(-ang * ang / (size * size));
    }
    return col * uStarGain;
}

// The sky towards d, in the sky's own frame.
vec3 skyAt(vec3 d) {
    vec3 col = stars(d) + textureLod(uSkyMap, d, 0.0).rgb * uMilkyWay;
    // Unresolved stars in the band: grit finer than the map's texels.
    float band = exp(-d.z * d.z / 0.02);
    if (band > 0.01) {
        col += vec3(0.8, 0.85, 1.0) * pow(max(snoise(d * 220.0), 0.0), 6.0) * band * 0.8 * uMilkyWay;
    }
    return col;
}
vec3 sky(vec3 dir) {
    return skyAt(uSkyRot * dir);
}
`;

// The gas in the sky: twenty octaves of noise a pixel that never change, so
// they are painted into `uSkyMap` once (utils/exoticBake.js). Expects SIMPLEX.
export const SKY_GAS_GLSL = /* glsl */ `
vec3 skyGas(vec3 d) {
    // A Milky Way band: a soft glow in a plane, mottled, cut by dust lanes.
    const vec3 pole = vec3(0.0, 0.0, 1.0);
    const vec3 core = vec3(1.0, 0.0, 0.0);
    float b = dot(d, pole);
    float band = exp(-b * b / 0.02);
    float bulge = exp(-pow(acos(clamp(dot(d, core), -1.0, 1.0)), 2.0) / 0.35);
    float mott = fbm(d * 4.0, 5) * 0.5 + 0.5;
    float dust = smoothstep(0.05, 0.45, fbm(d * 9.0 + 5.0, 5));
    vec3 glow = mix(vec3(0.42, 0.48, 0.62), vec3(1.0, 0.82, 0.6), bulge);
    float lane = 1.0 - 0.85 * dust * exp(-b * b / 0.004);
    vec3 col = glow * (band * (0.35 + 0.9 * bulge) * mott * lane);
    // Faint nebulosity anywhere.
    float neb = pow(max(fbm(d * 1.7 + 11.0, 5), 0.0), 2.5);
    col += vec3(0.32, 0.12, 0.22) * neb * 0.35;
    col += vec3(0.08, 0.16, 0.3) * pow(max(fbm(d * 2.3 - 4.0, 4), 0.0), 2.0) * 0.3;
    return col;
}
`;

// Gas density in the disk at radius r, angle ang (already wound back by the
// orbit), on a seed. Long arcs: the angle is sampled on a small circle and
// the radius finely, so a feature is several times longer than it is wide.
// Painted once into `uDiskMap`, angle across and radius up. Expects SIMPLEX.
export const DISK_TEXTURE_GLSL = /* glsl */ `
float diskTexture(float r, float ang, float seed) {
    vec3 q = vec3(cos(ang) * 2.4, sin(ang) * 2.4, r * 1.35 + seed);
    float n = fbm(q, 6);
    float fine = fbm(vec3(cos(ang) * 9.0, sin(ang) * 9.0, r * 7.0 + seed * 3.0), 3);
    float rings = 0.6 + 0.4 * sin(r * 11.0 + 4.0 * n + seed);
    float d = smoothstep(-0.45, 0.65, n + 0.25 * fine) * rings;
    return d;
}
`;

export const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Upper bound on the integration loop; `uMaxSteps` picks the real count below it. */
export const MAX_STEPS = 3000;

// Kerr light rays with the radial and polar motions separated: utils/kerr.js
// from launchMino() to hermiteRoot(), with (s, w) packed in one vec4. Expects
// `uSpin` and `uStepScale`.
export const MINO_GLSL = /* glsl */ `
// The ray's constants: Lz, J², K, and the radial force's coefficients.
float gLz, gJ2, gK;
vec3 gW;

// χ', the rate the frame dragging turns it, in whichever of its two equal
// forms isn't 0/0 at the horizon.
float twistRate(float w, float dw) {
    float a = uSpin;
    float n = w * (2.0 - a * gLz * w);
    float D = 1.0 - 2.0 * w + a * a * w * w;
    return dw > 0.0 && n > 0.0
        ? a * (gK * w * w - 2.0 * n - D) / (n + dw)
        : a * (n - dw) / D;
}

// (s'', w'') at (s, w).
vec4 minoForce(vec4 q) {
    float a2 = uSpin * uSpin;
    float c = gJ2 + 2.0 * a2 * q.z * q.z;
    return vec4(-c * q.xy, (a2 - c) * q.z, q.w * (gW.x + q.w * (gW.y + q.w * gW.z)));
}

void launchMino(vec3 x, vec3 n, out vec4 q, out vec4 dq) {
    float a = uSpin;
    float a2 = a * a;
    float b = dot(x, x) - a2;
    float r2 = 0.5 * (b + sqrt(b * b + 4.0 * a2 * x.z * x.z));
    float r = sqrt(r2);
    float S = r2 + a2;
    float Q = r2 * r2 + a2 * x.z * x.z;
    float f = 2.0 * r2 * r / Q;
    vec3 l = vec3((r * x.x + a * x.y) / S, (r * x.y - a * x.x) / S, x.z / r);
    // |p| that makes the ray null.
    float ln = dot(l, n);
    float A = 1.0 - f * ln * ln;
    float B = -2.0 * f * ln;
    vec3 p = (-B + sqrt(B * B + 4.0 * A * (1.0 + f))) / (2.0 * A) * n;

    vec3 v = (p - f * (1.0 + dot(l, p)) * l) * (Q / r2);
    float dr = r * (r2 * dot(x.xy, v.xy) + S * x.z * v.z) / Q;
    vec3 e = v - dr * l;
    gLz = x.x * p.y - x.y * p.x;
    q = vec4(l, 1.0 / r);
    dq.w = -dr / r2;
    float nn = q.w * (2.0 - a * gLz * q.w);
    float chi = a * (nn - dq.w) / (1.0 - 2.0 * q.w + a2 * q.w * q.w);
    dq.xyz = vec3((r * e.x + a * e.y) / S + chi * l.y, (r * e.y - a * e.x) / S - chi * l.x, e.z / r);

    gJ2 = dot(dq.xyz, dq.xyz) - a2 * l.z * l.z;
    gK = gJ2 + a2 - 2.0 * a * gLz;
    float m = a2 - a * gLz;
    gW = vec3(2.0 * m - gK, 3.0 * gK, 2.0 * (m * m - a2 * gK));
}

float minoStep(float w) {
    return uStepScale / sqrt(max(gJ2, gK) * (1.0 + 6.0 * w) + 1.0);
}

// How much further to infinity, w = 0: near it the motion is harmonic.
float toInfinity(float w, float dw) {
    float om = sqrt(max(gK, 1e-6));
    return atan(om * w, -dw) / om;
}

vec2 turn(vec2 v, float ang) {
    float c = cos(ang), s = sin(ang);
    return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}
vec3 minoPosition(vec4 q, float chi) {
    float r = 1.0 / max(q.w, 1e-6);
    return vec3(turn(r * q.xy + uSpin * vec2(-q.y, q.x), chi), r * q.z);
}

// The cubic with end values a, b and end slopes (over the whole step) da, db.
vec4 hermite(vec4 a, vec4 b, vec4 da, vec4 db, float t) {
    return a + t * (da + t * (3.0 * (b - a) - 2.0 * da - db + t * (da + db - 2.0 * (b - a))));
}
float hermiteRoot(float p0, float p1, float m0, float m1) {
    float c2 = 3.0 * (p1 - p0) - 2.0 * m0 - m1;
    float c3 = m0 + m1 - 2.0 * (p1 - p0);
    float t = p0 / (p0 - p1);
    for (int i = 0; i < 2; i++) {
        float f = p0 + t * (m0 + t * (c2 + t * c3));
        float d = m0 + t * (2.0 * c2 + t * 3.0 * c3);
        if (abs(d) > 1e-9) t = clamp(t - f / d, 0.0, 1.0);
    }
    return t;
}
`;

export const TRACE_FRAG = /* glsl */ `
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 outColor;

#define MAX_STEPS ${MAX_STEPS}

uniform vec2 uResolution;
uniform vec2 uJitter;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform float uTanHalfFov;
uniform float uPixelAngle;

uniform float uSpin;
uniform float uIsco;
uniform float uDiskOuter;
uniform float uDiskTemp;
uniform float uDoppler;
uniform float uDiskGain;
uniform float uDiskOpacity;
uniform float uHaze;
uniform float uObsFactor;
uniform float uTime;

uniform float uJet;          // 0..1, the quasar's jets
uniform float uJetGain;
uniform vec3 uJetColour;     // utils/jets.js synchrotronRGB()
uniform float uJetLen;
uniform float uJetGamma;     // top Lorentz factor
uniform float uJetAccel;     // how far out it reaches it
uniform float uJetAlpha;     // synchrotron spectral index

uniform float uStepScale;
uniform int uMaxSteps;
uniform float uEscape;

uniform sampler2D uBlackbody;
uniform vec2 uBlackbodyRange; // log(min K), log(max K)
uniform mat3 uSkyRot;
uniform float uStarGain;
uniform float uMilkyWay;
uniform samplerCube uSkyMap;
uniform sampler2D uDiskMap;  // the disk's turbulence, two seeds: angle × radius
uniform vec2 uDiskMapR;      // the radii its rows run between
uniform float uWCapture;     // 1/r past which a ray falling in is lost

${SIMPLEX}

// ── spacetime ───────────────────────────────────────────────────────────────

${MINO_GLSL}

// ── colour ──────────────────────────────────────────────────────────────────

${COLOUR_GLSL}

// ── the disk ────────────────────────────────────────────────────────────────

// Novikov–Thorne temperature shape, 1 at its peak (r = 49/36 r_in), 0 at r_in.
float ntShape(float r) {
    float xr = r / uIsco;
    return pow(xr, -0.75) * pow(max(1.0 - inversesqrt(xr), 0.0), 0.25) / 0.48795;
}

// How bright the disk is for its temperature shape. With the physics on it
// is σT⁴-like, dark at the inner edge where the gas has not yet heated up;
// the film's disk is lit nearly evenly right up to its edge, so with the
// physics off it is much flatter.
float diskBrightness(float shape) {
    return mix(0.3 + 0.7 * shape, 0.04 + pow(shape, 3.0), uDoppler);
}

// Frequency shift g = E_seen / E_emitted for light leaving the disk material
// at radius r on the traced ray, whose p_φ is its Lz all the way along.
// Circular Kepler orbit; see the header for the direction it turns.
float diskShift(float r) {
    float a = uSpin;
    float rr = r * sqrt(r);
    float omega = 1.0 / (rr + a);
    float ut = (rr + a) / sqrt(rr * max(rr - 3.0 * sqrt(r) + 2.0 * a, 1e-3));
    float g = uObsFactor / max(ut * (1.0 - omega * gLz), 1e-3);
    return mix(1.0, g, uDoppler);
}

// Two copies of the texture, half a cycle apart, each restarting from
// unwound once a cycle and faded out before it does: gas closer in orbits
// faster, so a single copy would shear into ever-finer stripes for as long
// as the page is open.
float diskDensity(vec3 x, float r) {
    const float P = 90.0;
    float phi = atan(x.y, x.x);
    float omega = 1.0 / (pow(r, 1.5) + uSpin);
    float t1 = mod(uTime, P);
    float t2 = mod(uTime + 0.5 * P, P);
    float w1 = 1.0 - abs(2.0 * t1 / P - 1.0);
    float v = (r - uDiskMapR.x) / (uDiskMapR.y - uDiskMapR.x);
    float d1 = textureLod(uDiskMap, vec2((phi + omega * t1) / 6.2831853, v), 0.0).r;
    float d2 = textureLod(uDiskMap, vec2((phi + omega * t2) / 6.2831853, v), 0.0).g;
    return mix(d2, d1, w1);
}

vec4 shadeDisk(vec3 x, float r) {
    if (r < uIsco || r > uDiskOuter) return vec4(0.0);
    float edge = smoothstep(uIsco, uIsco * 1.08, r) * (1.0 - smoothstep(uDiskOuter * 0.55, uDiskOuter, r));
    float dens = diskDensity(x, r) * edge;
    float alpha = clamp(dens * uDiskOpacity, 0.0, 0.985);
    float shape = ntShape(r);
    float T = uDiskTemp * mix(1.0, shape, 0.45);
    float g = diskShift(r);
    float g2 = g * g;
    vec3 col = blackbody(T * g) * diskBrightness(shape) * g2 * g2 * uDiskGain;
    return vec4(col * (0.4 + 0.6 * dens), alpha);
}

float erfApprox(float x) {
    // Winitzki's approximation, good to about 1e-4.
    float x2 = x * x;
    const float k = 0.147;
    float e = sqrt(1.0 - exp(-x2 * (1.2732395 + k * x2) / (1.0 + k * x2)));
    return x < 0.0 ? -e : e;
}

// The glow off the disk's faces over one step of the ray: thin, flaring with
// radius, unstructured. The Gaussian across the plane is integrated exactly
// along each stretch rather than sampled at a point; sampled, a coarse step
// hits or misses the thin layer in bands that track the step pattern. The
// steps are long, so the step is cut to the part inside the disk's reach and
// into stretches short next to the radius, and each stretch's light is that
// of the radius its share of the layer is centred on.
vec3 diskHaze(vec4 q0, vec4 q1, vec4 m0, vec4 m1, float dchi) {
    // z / H > 3.3 at both ends, H = 0.05 r + 0.05: over or under all of it.
    float wHi = max(q0.w, q1.w);
    if (q0.z * q1.z > 0.0 && min(abs(q0.z), abs(q1.z)) > 0.165 * (1.0 + wHi)) return vec3(0.0);
    float wOut = 1.0 / (uDiskOuter * 1.25);
    float wIn = 1.0 / (uIsco * 0.85);
    if (wHi < wOut || min(q0.w, q1.w) > wIn) return vec3(0.0);
    float ta = q0.w < wOut ? (wOut - q0.w) / (q1.w - q0.w) : 0.0;
    float tb = q1.w < wOut ? (q0.w - wOut) / (q0.w - q1.w) : 1.0;
    float wa = max(q0.w, wOut), wb = max(q1.w, wOut);
    int n = int(clamp(ceil(abs(wb - wa) / (0.22 * min(wa, wb))), 1.0, 10.0));

    vec3 sum = vec3(0.0);
    vec4 q = ta > 0.0 ? hermite(q0, q1, m0, m1, ta) : q0;
    vec3 a = minoPosition(q, dchi * ta);
    float ra = 1.0 / q.w;
    for (int k = 1; k <= 10; k++) {
        if (k > n) break;
        float t = mix(ta, tb, float(k) / float(n));
        q = t < 1.0 ? hermite(q0, q1, m0, m1, t) : q1;
        vec3 b = minoPosition(q, dchi * t);
        float rb = 1.0 / max(q.w, 1e-6);
        float H = 0.025 * (ra + rb) + 0.05;
        float za = a.z / H, zb = b.z / H;
        float ds = length(b - a);
        float lineInt, mid = 0.5;
        if (abs(zb - za) > 1e-3) {
            float area = 0.8862269 * (erfApprox(zb) - erfApprox(za));
            lineInt = ds * area / (zb - za);
            if (abs(area) > 1e-3) {
                mid = clamp((0.5 * (exp(-za * za) - exp(-zb * zb)) / area - za) / (zb - za), 0.0, 1.0);
            }
        } else {
            lineInt = ds * exp(-za * za);
        }
        float r = mix(ra, rb, mid);
        if (lineInt > 1e-5 && r > uIsco * 0.85 && r < uDiskOuter * 1.25) {
            float radial = smoothstep(uIsco * 0.85, uIsco * 1.2, r)
                * (1.0 - smoothstep(uDiskOuter * 0.5, uDiskOuter * 1.25, r));
            float shape = ntShape(max(r, uIsco * 1.01));
            float g = diskShift(max(r, uIsco));
            float g2 = g * g;
            sum += blackbody(uDiskTemp * mix(1.0, shape, 0.45) * g) * diskBrightness(shape) * g2 * g2
                * lineInt * radial;
        }
        a = b;
        ra = rb;
    }
    return sum * uHaze * uDiskGain;
}

// ── the jets ────────────────────────────────────────────────────────────────

// utils/jets.js jetRadius() and jetLorentz().
float jetRadius(float z) {
    return 1.4 + 0.9 * pow(abs(z), 1.0 / 1.73);
}
float jetLorentz(float z) {
    return 1.0 + (uJetGamma - 1.0) * (1.0 - exp(-abs(z) / uJetAccel));
}

// Synchrotron emissivity at x, in the jet's own frame, times its beaming
// towards the camera. dir is the way the light leaves x for the camera: the
// traced ray runs the other way.
float jetEmission(vec3 x, vec3 dir) {
    float z = abs(x.z);
    if (z < 1.6) return 0.0;
    float R = jetRadius(z);
    float q = length(x.xy) / R;
    if (q > 1.6) return 0.0;
    // Limb-brightened: a sheath brighter than the spine, as radio images of
    // M87's jet show.
    float prof = 0.45 * exp(-2.5 * q * q) + exp(-sq((q - 0.72) / 0.2));
    float fall = pow(z / 4.0 + 1.0, -0.9) * smoothstep(1.6, 5.0, z)
        * (1.0 - smoothstep(uJetLen * 0.55, uJetLen, z));
    float gam = jetLorentz(z);
    float beta = sqrt(1.0 - 1.0 / (gam * gam));
    // Knots that flow out at the jet's own speed.
    float zk = z - uTime * beta;
    float ph = atan(x.y, x.x);
    float n = snoise(vec3(cos(ph) * q * 1.3, sin(ph) * q * 1.3, zk * 0.045));
    float knots = 0.5 + 1.1 * smoothstep(-0.15, 0.75, n);
    // utils/jets.js dopplerFactor() and jetBoost(), the jet moving along ±z.
    float cosT = sign(x.z) * dir.z;
    float delta = 1.0 / (gam * (1.0 - beta * cosT));
    float boost = mix(1.0, pow(delta, 2.0 + uJetAlpha), uDoppler);
    return prof * fall * knots * boost * 4.0 / R;
}

// The jets' light over one step, x0 → x1, sub-sampled where the step is long
// next to the jet's width. Most steps are nowhere near the axis.
vec3 jetGlow(vec3 x0, vec3 x1, vec3 dir) {
    float zMax = max(abs(x0.z), abs(x1.z));
    float Rm = 1.6 * jetRadius(zMax);
    vec2 a = x0.xy, d = x1.xy - x0.xy;
    float dd = dot(d, d);
    float s = dd > 1e-9 ? clamp(-dot(a, d) / dd, 0.0, 1.0) : 0.0;
    if (length(a + s * d) > Rm) return vec3(0.0);
    float len = length(x1 - x0);
    float zMin = min(abs(x0.z), abs(x1.z));
    int n = int(clamp(ceil(len / (0.3 * jetRadius(max(zMin, 1.6)))), 1.0, 10.0));
    float sum = 0.0;
    for (int k = 0; k < 10; k++) {
        if (k >= n) break;
        sum += jetEmission(mix(x0, x1, (float(k) + 0.5) / float(n)), dir);
    }
    return uJetColour * sum * (len / float(n)) * uJetGain * uJet;
}

// ── the sky ─────────────────────────────────────────────────────────────────

${SKY_GLSL}

// ── main ────────────────────────────────────────────────────────────────────

void main() {
    vec2 ndc = ((gl_FragCoord.xy + uJitter) / uResolution) * 2.0 - 1.0;
    ndc.x *= uResolution.x / uResolution.y;
    vec3 n = normalize(uCamFwd + uTanHalfFov * (ndc.x * uCamRight + ndc.y * uCamUp));

    vec4 q, dq;          // direction (dragging taken out) and 1/r; their rates
    launchMino(uCamPos, n, q, dq);
    float chi = 0.0;     // the dragging
    float rate = twistRate(q.w, dq.w);
    vec3 col = vec3(0.0);
    float trans = 1.0;
    bool escaped = false;
    bool jetsOn = uJet > 0.0;
    vec3 x = uCamPos;
    // Outside this there is nothing to sample, only a path to follow.
    float wEmpty = jetsOn ? 0.0 : 1.0 / (uDiskOuter * 1.3);

    for (int i = 0; i < MAX_STEPS; i++) {
        if (i >= uMaxSteps) { escaped = true; break; }
        if (dq.w > 0.0 && q.w > uWCapture) break;

        float h = minoStep(q.w) * (q.w < wEmpty ? 2.0 : 1.0);
        bool last = false;
        if (dq.w < 0.0) {
            float left = toInfinity(q.w, dq.w);
            if (left < h) { h = left; last = true; }
        }
        vec4 f1 = minoForce(q);
        vec4 qm = q + 0.5 * h * dq + 0.125 * h * h * f1;
        vec4 f2 = minoForce(qm);
        vec4 f3 = minoForce(q + h * dq + 0.5 * h * h * f2);
        vec4 qn = q + h * dq + (h * h / 6.0) * (f1 + 2.0 * f2);
        vec4 dqn = dq + (h / 6.0) * (f1 + 4.0 * f2 + f3);
        // Simpson's rule for the dragging.
        float rateN = twistRate(qn.w, dqn.w);
        float dchi = (h / 6.0) * (rate + 4.0 * twistRate(qm.w, dq.w + 0.25 * h * (f1.w + f2.w)) + rateN);

        if (uHaze > 0.0) {
            col += trans * diskHaze(q, qn, h * dq, h * dqn, dchi);
        }
        if (jetsOn) {
            vec3 xn = minoPosition(qn, chi + dchi);
            vec3 dir = normalize(xn - x);
            if (dq.w < 0.0 && q.w < 1.0 / uEscape) {
                // Out here the rays are as good as straight but the jets go
                // on: march the stretch of the ray inside their cylinder.
                float Rc = 1.6 * jetRadius(uJetLen);
                float A = dot(dir.xy, dir.xy), B = dot(x.xy, dir.xy), C = dot(x.xy, x.xy) - Rc * Rc;
                float disc = B * B - A * C;
                float ta = 0.0, tb = -1.0;
                if (A > 1e-9 && disc > 0.0) {
                    float sq = sqrt(disc);
                    ta = max((-B - sq) / A, 0.0);
                    tb = (-B + sq) / A;
                } else if (C < 0.0) {
                    tb = 2.0 * uJetLen;
                }
                // ... and below the jets' far end.
                if (abs(dir.z) > 1e-6) {
                    float tz = (sign(dir.z) * uJetLen - x.z) / dir.z;
                    tb = min(tb, tz);
                }
                if (tb > ta) {
                    const int NJ = 32;
                    float h = (tb - ta) / float(NJ);
                    vec3 acc = vec3(0.0);
                    for (int k = 0; k < NJ; k++) {
                        vec3 a = x + (ta + float(k) * h) * dir;
                        acc += jetGlow(a, a + h * dir, -dir);
                    }
                    col += trans * acc;
                }
                jetsOn = false;
            } else {
                col += trans * jetGlow(x, xn, -dir);
            }
            x = xn;
        }

        if (q.z * qn.z < 0.0) {
            float t = hermiteRoot(q.z, qn.z, h * dq.z, h * dqn.z);
            vec4 qc = hermite(q, qn, h * dq, h * dqn, t);
            float chiC = chi + t * mix(h * rate, dchi, t);
            vec4 d = shadeDisk(minoPosition(qc, chiC), 1.0 / max(qc.w, 1e-6));
            col += trans * d.rgb * d.a;
            trans *= 1.0 - d.a;
            if (trans < 0.004) break;
        }

        chi += dchi;
        rate = rateN;
        q = qn;
        dq = dqn;
        if (last) { escaped = true; break; }
    }

    if (escaped && trans > 0.004) {
        // The last hair's breadth to infinity, where the direction from the
        // hole is the direction of the ray.
        float left = dq.w < 0.0 ? toInfinity(q.w, dq.w) : 0.0;
        vec3 dir = normalize(q.xyz + left * dq.xyz);
        dir.xy = turn(dir.xy, chi);
        col += trans * sky(dir);
    }
    outColor = vec4(sane(col), 1.0);
}
`;

/**
 * HDR frame → screen: exposure, film curve, lens, grain. The bloom is already
 * in the frame (UnrealBloomPass adds it back into the target it read).
 */
export const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D tScene;
uniform float uExposure;
uniform float uFade;
uniform float uTime;
uniform float uGrain;
uniform float uAberration;
uniform vec2 uAspect;

// ACES filmic, Hill's fit (RRT + ODT), linear in, linear out.
vec3 rrtOdt(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
}
vec3 aces(vec3 c) {
    const mat3 inM = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 outM = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    return clamp(outM * rrtOdt(inM * c), 0.0, 1.0);
}
vec3 srgb(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
float hash(vec2 p) {
    p = fract(p * vec2(443.897, 441.423));
    p += dot(p, p.yx + 19.19);
    return fract((p.x + p.y) * p.x);
}

void main() {
    vec2 c = vUv - 0.5;
    vec2 off = c * uAberration * dot(c, c);
    vec3 col = vec3(
        texture(tScene, vUv - off).r,
        texture(tScene, vUv).g,
        texture(tScene, vUv + off).b
    );
    col *= uExposure;
    col = aces(col);
    float vig = smoothstep(1.15, 0.25, length(c * uAspect));
    col *= mix(0.55, 1.0, vig);
    col = srgb(col);
    col += (hash(gl_FragCoord.xy + fract(uTime * 7.31) * 100.0) - 0.5) * uGrain;
    outColor = vec4(col * uFade, 1.0);
}
`;
