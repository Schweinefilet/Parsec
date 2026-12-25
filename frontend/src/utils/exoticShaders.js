// The /exotic renderers, as GLSL: one full-screen fragment shader per object,
// each tracing a ray per pixel the way /gargantua does, and sharing its
// noise, blackbody lookup and procedural sky (utils/gargantuaShaders.js).
// The composite pass (exposure, film curve, grain) is Gargantua's too.
//
// Each shader has a CPU twin that the tests hold to closed-form answers:
//   wormhole      utils/wormhole.js     (Ellis metric, 2D in the ray's plane)
//   neutron star  utils/neutronStar.js  (Kerr at a = 0, stopped at the surface)
//   binary        utils/binaryHole.js   (two superposed Schwarzschild pulls)
//   Roche         utils/roche.js        (flat space, ray marched)
//   HL Tau        utils/protoplanetaryDisk.js (flat space: the dust at the
//                 midplane crossing, the gas marched)
//   WR 104        utils/pinwheel.js     (flat space, marched)
//   Ring Nebula   utils/planetaryNebula.js (flat space, marched, lines not
//                 blackbodies)
//   disruption    utils/tidalDisruption.js (kerr.js at a = 0; the debris a
//                 raster, utils/debrisRaster.js, read where rays cross it)
//
// Noise that only turns or drifts is painted into a texture once and looked up
// (utils/exoticBake.js, from the *_GLSL chunks here).
//
// None of them may call texture() (blackbody, sky) inside a long loop or a
// branch it can skip: ANGLE's D3D compiler unrolls the loop or flattens the
// branch, and the frame costs everything the branch was meant to skip.

import { SIMPLEX, COLOUR_GLSL, SKY_GLSL, KERR_GLSL } from './gargantuaShaders';
import { CLUMP_PERIODS, OB_RADIUS } from './pinwheel';
import { GAPS, PLANETS } from './protoplanetaryDisk';

/** Upper bound on every integration loop; `uMaxSteps` picks the real count. */
export const MAX_STEPS = 3000;
/** Points on the Roche stream's polyline; utils/roche.js streamPath's `count`. */
export const STREAM_POINTS = 48;
const GAP_COUNT = GAPS.length;
const PLANET_COUNT = PLANETS.length;

const HEADER = /* glsl */ `
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 outColor;

#define MAX_STEPS ${MAX_STEPS}

uniform vec2 uResolution;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform float uTanHalfFov;
uniform float uPixelAngle;
uniform float uTime;
uniform float uStepScale;
uniform int uMaxSteps;
uniform float uEscape;

uniform sampler2D uBlackbody;
uniform vec2 uBlackbodyRange;
uniform mat3 uSkyRot;
uniform float uStarGain;
uniform float uMilkyWay;
uniform samplerCube uSkyMap;

${SIMPLEX}

${COLOUR_GLSL}

${SKY_GLSL}

vec3 primaryRay() {
    vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
    ndc.x *= uResolution.x / uResolution.y;
    return normalize(uCamFwd + uTanHalfFov * (ndc.x * uCamRight + ndc.y * uCamUp));
}
`;

// ── wormhole ────────────────────────────────────────────────────────────────

// What glows in the other universe: painted into `uOtherMap` once.
export const OTHER_SKY_GLSL = /* glsl */ `
uniform mat3 uOtherRot;  // the other universe's sky, turned differently
uniform vec3 uGalaxyDir; // where its big galaxy sits

// A spiral galaxy seen at a slant: an exponential disk with two log-spiral
// arms, a yellow bulge, blue arms knotted with pink star-forming regions.
vec3 galaxy(vec3 d) {
    vec3 g = normalize(uGalaxyDir);
    float cosA = dot(d, g);
    if (cosA < 0.6) return vec3(0.0);
    vec3 e1 = normalize(cross(g, vec3(0.0, 0.0, 1.0)));
    vec3 e2 = cross(e1, g);
    vec2 q = vec2(dot(d, e1), dot(d, e2)) / 0.3;
    // Tilt about e1, and turn the whole thing a little.
    q.y /= 0.55;
    q = mat2(0.86, 0.51, -0.51, 0.86) * q;
    float rho = length(q);
    float th = atan(q.y, q.x);
    float arms = 0.5 + 0.5 * cos(2.0 * (th - 2.3 * log(rho + 0.05)));
    float disk = exp(-rho / 0.42);
    float knots = pow(max(snoise(vec3(q * 9.0, 3.0)), 0.0), 3.0);
    vec3 col = vec3(0.55, 0.65, 1.0) * disk * (0.25 + 1.2 * arms * arms);
    col += vec3(1.0, 0.45, 0.7) * knots * arms * disk * 2.0;
    col += vec3(1.0, 0.85, 0.6) * exp(-rho * rho / 0.012) * 2.4;
    float dust = smoothstep(0.1, 0.6, fbm(vec3(q * 4.0, 7.0), 4)) * arms;
    return col * (1.0 - 0.5 * dust) * 0.9;
}

// Dense, glowing gas everywhere, rose and teal clouds over the stars, and a
// galaxy close enough to fill a good part of the view through the throat.
vec3 otherGas(vec3 dir) {
    vec3 d = uOtherRot * dir;
    float n1 = fbm(d * 1.6 + 3.0, 5);
    float n2 = fbm(d * 2.7 - 8.0, 5);
    vec3 col = vec3(0.85, 0.32, 0.45) * pow(max(n1 + 0.15, 0.0), 1.6) * 0.32;
    col += vec3(0.18, 0.55, 0.75) * pow(max(n2 + 0.05, 0.0), 1.8) * 0.22;
    return col + galaxy(dir) * 2.2;
}
`;

export const WORMHOLE_FRAG = /* glsl */ `
${HEADER}

uniform float uThroat;   // b
uniform float uCamL;     // the camera's signed ℓ; < 0 is the other universe
uniform mat3 uOtherRot;  // the other universe's sky, turned differently
uniform samplerCube uOtherMap;

// The universe on the far side: different stars, a warmer Milky Way.
vec3 otherSky(vec3 dir) {
    return skyAt(uOtherRot * dir) * vec3(1.15, 0.92, 0.78) + textureLod(uOtherMap, dir, 0.0).rgb;
}

void main() {
    vec3 n = primaryRay();
    float b = uThroat;

    // The plane the ray stays in: the camera's outward radial and the part
    // of the ray square to it.
    vec3 eOut = normalize(uCamPos);
    float c = dot(n, eOut);
    vec3 tv = n - c * eOut;
    float st = length(tv);
    vec3 eT = st > 1e-6 ? tv / st
        : normalize(cross(eOut, abs(eOut.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));

    // utils/wormhole.js tracePendulum(): ℓ = b tan α turns the ray into a
    // pendulum, α'' = h² sin α cos α, whose swing ends at α = ±π/2, which is
    // infinity on either side; it has gone round by h times the time it took.
    float h = sqrt(uCamL * uCamL / (b * b) + 1.0) * st;
    float al = atan(uCamL, b);
    float va = c;
    float phi = 0.0;
    float dt = uStepScale / sqrt(1.0 + h * h);
    float over = 0.0;
    for (int i = 0; i < MAX_STEPS; i++) {
        if (i >= uMaxSteps) break;
        float f1 = 0.5 * h * h * sin(2.0 * al);
        float f2 = 0.5 * h * h * sin(2.0 * (al + 0.5 * dt * va + 0.125 * dt * dt * f1));
        float f3 = 0.5 * h * h * sin(2.0 * (al + dt * va + 0.5 * dt * dt * f2));
        al += dt * va + (dt * dt / 6.0) * (f1 + 2.0 * f2);
        va += (dt / 6.0) * (f1 + 4.0 * f2 + f3);
        phi += h * dt;
        over = abs(al) - 1.57079633;
        if (over >= 0.0) break;
    }
    // Back up from past infinity to it.
    phi -= atan(h * max(over, 0.0), abs(va));
    float side = al >= 0.0 ? 1.0 : -1.0;
    vec3 dir = side * (cos(phi) * eOut + sin(phi) * eT);

    outColor = vec4(sane(side > 0.0 ? sky(dir) : otherSky(dir)), 1.0);
}
`;

// ── neutron star ────────────────────────────────────────────────────────────

export const NEUTRON_FRAG = /* glsl */ `
${HEADER}

uniform float uSpin;      // always 0: a Kerr integrator run as Schwarzschild
uniform float uRadius;    // R in M
uniform float uRedshift;  // √(1 − 2/R)
uniform float uPhase;     // the star's rotation angle about +z
uniform float uSurfTemp;  // the cool surface
uniform float uHotTemp;   // the two hot regions
// utils/neutronStar.js hotRegions(), in the star's own frame.
uniform vec3 uSpotA;      // the round spot's centre
uniform vec3 uSpotB;      // the crescent's outer circle
uniform vec3 uSpotBIn;    // the circle cut out of it
uniform vec3 uSpotRadii;  // their angular radii
uniform vec3 uBeamA;      // the spots' centres turned with the star, for the beams
uniform vec3 uBeamB;
uniform float uBeams;     // 0..1
uniform float uGrid;      // 0..1

${KERR_GLSL}

float stepSize(float r) {
    float h = uStepScale * max(r - 1.8, 0.06) * clamp(r / 3.0, 1.0, 6.0);
    return min(min(h, 0.1 * r + 1.0), max(r - uRadius, 0.02) + 0.02);
}

// One beam rising from a spot: a bright core and a fainter hollow cone round
// it, the shape radio pulse profiles suggest. Real pulsar beams are radio,
// not light; these are drawn so the sweep can be seen.
float beamProfile(vec3 xr, float r, vec3 axis) {
    float c = dot(xr, axis);
    if (c <= 0.0) return 0.0;
    float th = sqrt(max(2.0 * (1.0 - c), 0.0));
    float core = exp(-th * th / 0.0016);
    float cone = exp(-sq((th - 0.11) / 0.025)) * 0.45;
    return core + cone;
}
vec3 beamGlow(vec3 x0, vec3 x1) {
    // Far out the integrator's steps are long next to a beam's width, so
    // sample each step several times or the beam breaks into bands.
    float len = length(x1 - x0);
    float r0 = length(x0);
    int n = int(clamp(ceil(len / (0.025 * r0 + 0.05)), 1.0, 12.0));
    float b = 0.0;
    for (int k = 0; k < 12; k++) {
        if (k >= n) break;
        vec3 x = mix(x0, x1, (float(k) + 0.5) / float(n));
        float r = length(x);
        vec3 xr = x / r;
        float lift = smoothstep(uRadius, uRadius * 1.6, r);
        float fall = exp(-r / 80.0) / (1.0 + 0.015 * r);
        b += (beamProfile(xr, r, uBeamA) + beamProfile(xr, r, uBeamB)) * lift * fall;
    }
    return vec3(0.55, 0.72, 1.0) * b * (len / float(n)) * 0.08 * uBeams;
}

// How far inside a circle of angular radius rad round c the direction q
// is, as a soft 0..1 edge w radians wide.
float cap(vec3 q, vec3 c, float rad, float w) {
    float a = acos(clamp(dot(q, c), -1.0, 1.0));
    return 1.0 - smoothstep(rad - w, rad + w, a);
}

vec3 surface(vec3 xs, vec3 v) {
    vec3 nrm = normalize(xs);
    // The surface's own coordinates, turning with the star.
    float cp = cos(-uPhase), sp = sin(-uPhase);
    vec3 q = vec3(cp * nrm.x - sp * nrm.y, sp * nrm.x + cp * nrm.y, nrm.z);
    float lat = asin(clamp(q.z, -1.0, 1.0));
    float lon = atan(q.y, q.x);

    // NICER's two hot regions. The edges are softened by about a pixel at
    // the default framing, and heat leaking out of them warms a thin halo.
    const float W = 0.006;
    float spotA = cap(q, uSpotA, uSpotRadii.x, W);
    float spotB = cap(q, uSpotB, uSpotRadii.y, W) * (1.0 - cap(q, uSpotBIn, uSpotRadii.z, W));
    float hot = max(spotA, spotB);
    float halo = exp(-max(acos(clamp(dot(q, uSpotA), -1.0, 1.0)) - uSpotRadii.x, 0.0) / 0.05)
        + 0.6 * exp(-max(acos(clamp(dot(q, uSpotB), -1.0, 1.0)) - uSpotRadii.y, 0.0) / 0.05)
            * (1.0 - cap(q, uSpotBIn, uSpotRadii.z - 0.04, 0.03));

    // The rest of the surface: smooth to a millimetre, but not one
    // temperature. Heat flows along the crust's magnetic field more easily
    // than across it, so it is mottled on the scale of the field's patches.
    float mott = fbm(q * 1.6 + 4.0, 3) * 0.75 + fbm(q * 5.0 - 2.0, 2) * 0.25;
    float T = uSurfTemp * (1.0 + 0.14 * mott);
    // Heat from the caps spreads through the crust: the hemisphere holding
    // them runs warmer than the one facing Earth.
    T *= 1.0 + 0.45 * smoothstep(0.2, -0.9, q.z);
    T = mix(T, uHotTemp, hot);
    T += uSurfTemp * 0.9 * halo * (1.0 - hot);

    // Visible light is far down the Rayleigh–Jeans tail at these
    // temperatures: the colour is the same pale blue-white everywhere and
    // only the brightness follows T, in proportion. Seen from far away the
    // whole surface is redshifted by g, which dims it by g.
    vec3 col = blackbody(T * uRedshift) * (T / uHotTemp) * uRedshift * 4.4;
    // A hydrogen atmosphere a few centimetres deep darkens the limb a little
    // (a bare blackbody would not darken it at all).
    float mu = clamp(dot(nrm, -normalize(v)), 0.0, 1.0);
    col *= 0.68 + 0.32 * mu;

    // Latitude and longitude every 30°, amber on the hemisphere facing away
    // from the camera, so seeing round the back shows as amber at the edge.
    float step30 = 3.14159265 / 6.0;
    float gl = abs(fract(lat / step30 + 0.5) - 0.5) * step30;
    float go = abs(fract(lon / step30 + 0.5) - 0.5) * step30 * cos(lat);
    float line = 1.0 - smoothstep(0.012, 0.03, min(gl, go));
    bool back = dot(nrm, normalize(uCamPos)) < 0.0;
    vec3 ink = back ? vec3(1.0, 0.62, 0.18) * 1.6 : vec3(0.02, 0.03, 0.06);
    if (back) col = mix(col, col * vec3(1.25, 0.8, 0.45), 0.6 * uGrid);
    return mix(col, ink, line * uGrid * 0.85);
}

void main() {
    vec3 n = primaryRay();
    vec3 x = uCamPos;
    vec3 p = launch(x, n);
    vec3 col = vec3(0.0);
    vec3 v = n;
    bool hit = false;
    bool escaped = false;

    for (int i = 0; i < MAX_STEPS; i++) {
        if (i >= uMaxSteps) { escaped = true; break; }
        float r = blRadius(x);
        if (r > uEscape && dot(x, p) > 0.0) { escaped = true; break; }

        float h = stepSize(r);
        vec3 k1x, k1p, k2x, k2p, k3x, k3p, k4x, k4p;
        rayDeriv(x, p, k1x, k1p);
        rayDeriv(x + 0.5 * h * k1x, p + 0.5 * h * k1p, k2x, k2p);
        rayDeriv(x + 0.5 * h * k2x, p + 0.5 * h * k2p, k3x, k3p);
        rayDeriv(x + h * k3x, p + h * k3p, k4x, k4p);
        vec3 xn = x + (h / 6.0) * (k1x + 2.0 * k2x + 2.0 * k3x + k4x);
        vec3 pn = p + (h / 6.0) * (k1p + 2.0 * k2p + 2.0 * k3p + k4p);
        v = k4x;

        if (uBeams > 0.0) col += beamGlow(x, xn);

        float rn = length(xn);
        if (rn < uRadius) {
            float t = (r - uRadius) / max(r - rn, 1e-6);
            col += surface(mix(x, xn, t), v);
            hit = true;
            break;
        }
        x = xn;
        p = pn;
    }

    if (escaped && !hit) col += sky(normalize(v));
    outColor = vec4(sane(col), 1.0);
}
`;

// ── binary black hole ───────────────────────────────────────────────────────

// The circumbinary disk's turbulence, painted into `uDiskMap` once: angle
// across, radius up, on two seeds.
export const BINARY_DISK_GLSL = /* glsl */ `
float diskNoise(float r, float ang, float seed) {
    return fbm(vec3(cos(ang) * 2.2, sin(ang) * 2.2, r * 0.35 + seed), 5);
}
`;

export const BINARY_FRAG = /* glsl */ `
${HEADER}

uniform vec4 uHole1;      // xyz, mass
uniform vec4 uHole2;      // mass 0 after the merger
uniform float uDisk;      // 0..1, the circumbinary disk
uniform float uDiskIn;
uniform float uDiskOut;
uniform float uDiskTemp;
uniform sampler2D uDiskMap;

// utils/binaryHole.js binaryAcceleration(), on the GPU.
vec3 pullFrom(vec4 hole, vec3 x, vec3 v, float v2) {
    if (hole.w <= 0.0) return vec3(0.0);
    vec3 d = x - hole.xyz;
    float r2 = dot(d, d);
    // h² = |d × v|², by Lagrange's identity.
    float dv = dot(d, v);
    float i2 = 1.0 / r2;
    return (-3.0 * hole.w * (r2 * v2 - dv * dv) * i2 * i2 * inversesqrt(r2)) * d;
}
vec3 pull(vec3 x, vec3 v) {
    float v2 = dot(v, v);
    return pullFrom(uHole1, x, v, v2) + pullFrom(uHole2, x, v, v2);
}

// Gas circling the pair, well outside it, where the two pulls blur into one.
vec4 shadeDisk(vec3 x) {
    float r = length(x.xy);
    if (r < uDiskIn || r > uDiskOut) return vec4(0.0);
    float edge = smoothstep(uDiskIn, uDiskIn * 1.15, r) * (1.0 - smoothstep(uDiskOut * 0.7, uDiskOut, r));
    float m = uHole1.w + uHole2.w;
    float omega = sqrt(m / (r * r * r));
    // As /gargantua: two copies of the texture half a cycle apart, so the
    // shear never winds it into stripes.
    const float P = 500.0;
    float t1 = mod(uTime, P), t2 = mod(uTime + 0.5 * P, P);
    float w1 = 1.0 - abs(2.0 * t1 / P - 1.0);
    float ang = atan(x.y, x.x);
    float a1 = ang - omega * t1, a2 = ang - omega * t2;
    float row = (r - uDiskIn) / (uDiskOut - uDiskIn);
    float d1 = textureLod(uDiskMap, vec2(a1 / 6.2831853, row), 0.0).r;
    float d2 = textureLod(uDiskMap, vec2(a2 / 6.2831853, row), 0.0).g;
    float dens = smoothstep(-0.4, 0.6, mix(d2, d1, w1)) * (0.7 + 0.3 * sin(r * 1.7));
    float T = uDiskTemp * pow(r / uDiskIn, -0.75);
    vec3 col = blackbody(T) * pow(uDiskIn / r, 2.0) * 1.6;
    return vec4(col * (0.4 + 0.6 * dens), clamp(dens * edge * 1.1, 0.0, 0.95) * uDisk);
}

void main() {
    vec3 n = primaryRay();
    vec3 x = uCamPos;
    vec3 v = n;
    vec3 col = vec3(0.0);
    float trans = 1.0;
    bool escaped = false;
    float mMin = uHole2.w > 0.0 ? min(uHole1.w, uHole2.w) : uHole1.w;

    for (int i = 0; i < MAX_STEPS; i++) {
        if (i >= uMaxSteps) { escaped = true; break; }
        float d1 = length(x - uHole1.xyz);
        float d2 = uHole2.w > 0.0 ? length(x - uHole2.xyz) : 1e9;
        if (d1 < 2.0 * uHole1.w || d2 < 2.0 * uHole2.w) break;
        if (length(x) > uEscape && dot(x, v) > 0.0) { escaped = true; break; }

        float near = min(d1 / uHole1.w, uHole2.w > 0.0 ? d2 / uHole2.w : 1e9);
        // utils/binaryHole.js binaryStep(): in proportion to the distance, all
        // the way out, and up to twice that far from both holes, where the
        // ray is nearly straight.
        float h = uStepScale * max(near - 1.0, 0.08) * clamp(near / 30.0, 1.0, 2.0) * mMin;

        vec3 a1 = pull(x, v);
        vec3 x2 = x + 0.5 * h * v, v2 = v + 0.5 * h * a1;
        vec3 a2 = pull(x2, v2);
        vec3 x3 = x + 0.5 * h * v2, v3 = v + 0.5 * h * a2;
        vec3 a3 = pull(x3, v3);
        vec3 x4 = x + h * v3, v4 = v + h * a3;
        vec3 a4 = pull(x4, v4);
        vec3 xn = x + (h / 6.0) * (v + 2.0 * v2 + 2.0 * v3 + v4);
        vec3 vn = v + (h / 6.0) * (a1 + 2.0 * a2 + 2.0 * a3 + a4);

        if (uDisk > 0.0 && x.z * xn.z < 0.0) {
            // Out at the disk the steps are long: cross it on the cubic
            // through both ends, not on the chord.
            float t = x.z / (x.z - xn.z);
            vec3 m0 = h * v, m1 = h * vn;
            vec3 c2 = 3.0 * (xn - x) - 2.0 * m0 - m1, c3 = m0 + m1 - 2.0 * (xn - x);
            for (int k = 0; k < 2; k++) {
                float fz = x.z + t * (m0.z + t * (c2.z + t * c3.z));
                float dz = m0.z + t * (2.0 * c2.z + 3.0 * t * c3.z);
                if (abs(dz) > 1e-6) t = clamp(t - fz / dz, 0.0, 1.0);
            }
            vec4 d = shadeDisk(x + t * (m0 + t * (c2 + t * c3)));
            col += trans * d.rgb * d.a;
            trans *= 1.0 - d.a;
            if (trans < 0.004) break;
        }
        x = xn;
        v = vn;
    }

    if (escaped && trans > 0.004) col += trans * sky(normalize(v));
    outColor = vec4(sane(col), 1.0);
}
`;

// ── Roche lobe overflow ─────────────────────────────────────────────────────

export const ROCHE_FRAG = /* glsl */ `
${HEADER}

#define STREAM_POINTS ${STREAM_POINTS}

uniform float uMd;        // donor mass, total 1
uniform float uMa;        // accretor mass
uniform float uXd;        // donor x
uniform float uXa;        // accretor x
uniform float uXL1;
uniform float uPhiL1;     // the donor's surface: the potential at L1
uniform float uBound;     // donor bounding-sphere radius
uniform float uGPole;     // surface gravity at the donor's back, for darkening
uniform float uDonorTemp;
uniform vec3 uStream[STREAM_POINTS];
uniform float uStreamWidth;
uniform float uDiskIn;
uniform float uDiskOut;
uniform float uDiskTemp;  // at the rim
uniform float uDiskHR;    // H/r at the rim
uniform float uSpotPhi;   // the stream's impact, as an azimuth round the accretor
uniform float uIrrTemp;   // irradiation temperature reaching L1's distance

// utils/roche.js rochePotential(), on the GPU.
float roche(vec3 x) {
    float rd = length(x - vec3(uXd, 0.0, 0.0));
    float ra = length(x - vec3(uXa, 0.0, 0.0));
    return -uMd / rd - uMa / ra - 0.5 * dot(x.xy, x.xy);
}
vec3 rocheGrad(vec3 x) {
    vec3 dd = x - vec3(uXd, 0.0, 0.0);
    vec3 da = x - vec3(uXa, 0.0, 0.0);
    float rd = length(dd), ra = length(da);
    return uMd * dd / (rd * rd * rd) + uMa * da / (ra * ra * ra) - vec3(x.xy, 0.0);
}

// Distance along the ray to the donor's surface, or -1.
float hitDonor(vec3 ro, vec3 rd) {
    vec3 oc = ro - vec3(uXd, 0.0, 0.0);
    float bq = dot(oc, rd);
    float cq = dot(oc, oc) - uBound * uBound;
    float disc = bq * bq - cq;
    if (disc < 0.0) return -1.0;
    float sq = sqrt(disc);
    float t0 = max(-bq - sq, 0.0), t1 = -bq + sq;
    if (t1 < 0.0) return -1.0;
    const int N = 64;
    float dt = (t1 - t0) / float(N);
    float prev = t0;
    for (int i = 1; i <= N; i++) {
        float t = t0 + dt * float(i);
        vec3 p = ro + t * rd;
        if (p.x > uXL1 && roche(p) < uPhiL1) {
            float lo = prev, hi = t;
            for (int k = 0; k < 12; k++) {
                float mid = 0.5 * (lo + hi);
                vec3 q = ro + mid * rd;
                if (q.x > uXL1 && roche(q) < uPhiL1) hi = mid; else lo = mid;
            }
            return hi;
        }
        prev = t;
    }
    return -1.0;
}

// Cellular noise: distances to the nearest and second-nearest feature points.
vec2 worley(vec3 p) {
    vec3 c = floor(p);
    float f1 = 9.0, f2 = 9.0;
    for (int i = -1; i <= 1; i++)
    for (int j = -1; j <= 1; j++)
    for (int k = -1; k <= 1; k++) {
        vec3 cell = c + vec3(float(i), float(j), float(k));
        vec3 d = cell + hash3(cell) - p;
        float dd = dot(d, d);
        if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) { f2 = dd; }
    }
    return sqrt(vec2(f1, f2));
}

// utils/roche.js inDiskShadow(), softened: 1 in full view of the inner disk.
float diskShadow(vec3 p) {
    float elev = abs(p.z) / max(length(p.xy - vec2(uXa, 0.0)), 1e-4);
    return smoothstep(uDiskHR * 0.5, uDiskHR * 1.8, elev);
}

vec3 shadeDonor(vec3 p, vec3 rd) {
    vec3 g = rocheGrad(p);
    float gl = length(g);
    // At the L1 point itself gravity vanishes and so does the normal: this
    // is the pixel whose NaN used to black out the whole frame.
    vec3 nrm = gl > 1e-6 ? g / gl : vec3(-1.0, 0.0, 0.0);
    // The star turns with the orbit, so its surface is fixed in this frame.
    vec3 sd = normalize(p - vec3(uXd, 0.0, 0.0));

    // Below about 7000 K a star's outer layers churn (convective); above it
    // they are still (radiative). That decides most of what follows.
    float conv = 1.0 - smoothstep(6500.0, 8500.0, uDonorTemp);

    // Gravity darkening: the stretched tip towards L1, where gravity all
    // but cancels, is cooler. T goes as g^0.25 for a radiative star (von
    // Zeipel 1924), only g^0.08 for a convective one (Lucy 1967).
    float T = uDonorTemp * pow(max(gl / uGPole, 0.03), mix(0.25, 0.08, conv));

    // Convection, on a cool donor. A star this swollen has low gravity and
    // so a few huge cells (on the red giant pi1 Gruis each spans a quarter
    // of the star: Paladini et al. 2018), with finer granulation inside
    // them. Bright rising centres, dark sinking lanes; they churn slowly.
    float tt = uTime * 0.02;
    // Warped, so the cells come out irregular rather than a tiled pattern.
    vec3 warp = vec3(fbm(sd * 2.5 + 1.0, 3), fbm(sd * 2.5 + 7.0, 3), fbm(sd * 2.5 - 5.0, 3));
    vec2 w1 = worley(sd * 3.6 + 0.55 * warp + vec3(0.0, 0.0, tt));
    vec2 w2 = worley(sd * 14.0 + 0.8 * warp + vec3(tt * 2.1, 5.3, -tt));
    float big = smoothstep(0.0, 0.6, w1.y - w1.x);
    float fine = smoothstep(0.0, 0.4, w2.y - w2.x);
    T *= 1.0 + conv * (0.06 * big + 0.03 * fine - 0.07) + 0.01 * snoise(sd * 40.0);

    // Starspots, on a cool donor with a deep convective envelope; the tidal
    // lock spins it fast enough for a strong dynamo.
    float spotty = 1.0 - smoothstep(5000.0, 6800.0, uDonorTemp);
    float spots = smoothstep(0.42, 0.62, fbm(sd * 2.0 + 9.0, 4));
    T *= 1.0 - 0.16 * spots * spotty;

    // Irradiation: the inner disk's glare heats the face turned to it,
    // except along the equator, which the disk's own rim shades.
    vec3 toA = vec3(uXa, 0.0, 0.0) - p;
    float dA = length(toA);
    float cosI = max(dot(nrm, toA / dA), 0.0);
    float irr = cosI * diskShadow(p) * pow((uXL1 - uXa) / dA, 2.0);
    T = pow(pow(T, 4.0) + pow(uIrrTemp, 4.0) * irr, 0.25);

    // Limb darkening (quadratic law): strong for a cool star, milder hot.
    float mu = clamp(dot(nrm, -rd), 0.0, 1.0);
    float u1 = mix(0.74, 0.38, clamp((uDonorTemp - 3500.0) / 8500.0, 0.0, 1.0));
    float limb = 1.0 - u1 * (1.0 - mu) - 0.16 * (1.0 - mu) * (1.0 - mu);
    // Visible-band brightness rises faster than T, slower than T^4.
    float b = pow(T / uDonorTemp, 2.5);
    return blackbody(T) * b * max(limb, 0.0) * 0.62;
}

// ── the disk, as a volume ───────────────────────────────────────────────────

// utils/roche.js diskScaleHeight(), with the azimuth past the impact.
float diskH(float r, float dphi) {
    float h = uDiskHR * uDiskOut * pow(r / uDiskOut, 1.125);
    float rim = smoothstep(0.55 * uDiskOut, 0.95 * uDiskOut, r);
    // Rising over a short arc before the impact, trailing off long after.
    float sgn = dphi > 3.14159265 ? dphi - 6.2831853 : dphi;
    float bulge = sgn < 0.0 ? exp(-sgn * sgn / 0.09) : exp(-sgn / 1.2);
    return h * (1.0 + 0.6 * bulge * rim);
}

// Emitted colour (rgb) and extinction (a), per unit length at p.
vec4 diskSample(vec3 p) {
    vec2 d = p.xy - vec2(uXa, 0.0);
    float r = length(d);
    if (r > uDiskOut * 1.1 || r < uDiskIn) return vec4(0.0);
    float phi = atan(d.y, d.x);
    float dphi = mod(phi - uSpotPhi + 6.2831853, 6.2831853);
    float H = diskH(r, dphi);
    // Steeper than a Gaussian: an opaque disk ends in a fairly sharp
    // photosphere, not a haze that grazing rays pile up through.
    float zz = p.z * p.z / (H * H);
    float vert = exp(-0.5 * zz * (1.0 + 0.25 * zz));
    if (vert < 1e-3) return vec4(0.0);
    float x = r / uDiskOut;
    float zh = p.z / H;

    // Turbulence sheared by the Keplerian flow: two copies of the texture
    // half a cycle apart, as on /gargantua, so it never winds to stripes.
    float omega = sqrt(uMa / (r * r * r)) * 0.25;
    const float P = 60.0;
    float t1 = mod(uTime, P), t2 = mod(uTime + 0.5 * P, P);
    float w1 = 1.0 - abs(2.0 * t1 / P - 1.0);
    float a1 = phi - omega * t1, a2 = phi - omega * t2;
    float lr = log(r);
    float n1 = fbm(vec3(cos(a1) * 3.0, sin(a1) * 3.0, lr * 3.5 + zh * 0.35), 4);
    float n2 = fbm(vec3(cos(a2) * 3.0, sin(a2) * 3.0, lr * 3.5 + 17.0 + zh * 0.35), 4);
    float turb = smoothstep(-0.55, 0.65, mix(n2, n1, w1));

    // Two tidal spiral arms: the donor's pull raises them in the outer disk,
    // and they stand still in the binary's frame (Steeghs et al. 1997).
    float arm = 0.5 + 0.5 * cos(2.0 * (phi - log(x) / tan(0.38)) + 0.6);
    float spiral = pow(arm, 4.0) * smoothstep(0.35, 0.75, x) * (1.0 - smoothstep(0.92, 1.08, x));

    // Column optical depth rises inward (surface density ~ r^-3/4), spread
    // over the local thickness so a thin inner disk is as opaque as a thick
    // rim.
    float edge = 1.0 - smoothstep(0.88, 1.1, x);
    float tauV = 3.0 * pow(x, -0.75) * (0.3 + 0.7 * turb) * (1.0 + 1.4 * spiral) * edge;
    float ext = tauV * vert / (2.5066 * H);

    // Viscous heating, T ~ r^-3/4, plus the spirals' shocks.
    float T = uDiskTemp * pow(x, -0.75) * (1.0 + 0.3 * spiral);

    // The bright spot: the stream slamming into the rim, the hot gas smeared
    // downstream along it, puffed up above the plane with the bulge.
    float sd = mod(phi - uSpotPhi + 3.14159265, 6.2831853) - 3.14159265;
    float along = sd > 0.0 ? sd / 0.6 : -sd / 0.2;
    float spot = exp(-along * along) * exp(-sq((x - 0.95) / 0.06));
    T = mix(T, 15000.0, spot);
    ext *= 1.0 + 2.0 * spot;

    // Brightness grows with T, steeply enough that the inner disk glares.
    // The disk is opaque, so what shows is its photosphere's temperature:
    // the turbulence and the arms have to come through as brightness.
    float bright = pow(T / uDiskTemp, 1.3) * 0.2 * (1.0 + 2.0 * spot)
        * (0.7 + 0.6 * turb) * (1.0 + 0.9 * spiral);
    vec3 S = blackbody(min(T, 99000.0)) * min(bright, 12.0);
    return vec4(S, ext);
}

// The stream along this ray: a soft tube round the path, its density set by
// the ray's closest approach to the whole polyline (so the joins are
// seamless), hidden behind the donor. The rgb is its light; the alpha is how
// much of what lies behind it the gas blocks.
vec4 streamGlow(vec3 ro, vec3 rd, float tDonor) {
    float best = 1e9, bestF = 0.0, bestDen = 1.0, bestT = -1.0;
    vec3 bestC = vec3(0.0), bestU = vec3(1.0, 0.0, 0.0);
    for (int i = 0; i < STREAM_POINTS - 1; i++) {
        vec3 a = uStream[i];
        vec3 u = uStream[i + 1] - a;
        float segLen = length(u);
        if (segLen < 1e-6) continue;
        u /= segLen;
        // Closest approach between the ray and the segment.
        vec3 w0 = ro - a;
        float bb = dot(rd, u);
        float dd = dot(rd, w0), ee = dot(u, w0);
        float den = max(1.0 - bb * bb, 1e-5);
        float s = clamp((ee - bb * dd) / den, 0.0, segLen);
        vec3 q = a + s * u;
        float t = max(dot(q - ro, rd), 0.0);
        vec3 c = (ro + t * rd) - q;
        float d2 = dot(c, c);
        if (d2 < best) {
            best = d2;
            bestF = (float(i) + s / segLen) / float(STREAM_POINTS - 1);
            bestDen = den;
            bestT = t;
            bestC = c;
            bestU = u;
        }
    }
    if (bestT <= 0.0 || (tDonor > 0.0 && bestT > tDonor)) return vec4(0.0);
    float f = bestF;
    // Wide where it leaves L1 (a cone of the sound speed over the orbital
    // rate), then narrowing as it falls and speeds up.
    float wdt = uStreamWidth * mix(2.4, 0.7, pow(f, 0.45));
    float g = exp(-best / (wdt * wdt));
    if (g < 1e-3) return vec4(0.0);
    // Clumps that flow down the stream towards the disk.
    vec3 side = normalize(cross(bestU, vec3(0.0, 0.0, 1.0)));
    float clump = 0.75 + 0.35 * snoise(vec3(f * 9.0 - uTime * 0.5, dot(bestC, side) / wdt * 0.5, bestC.z / wdt * 0.5));
    float through = wdt * 1.77 / sqrt(max(bestDen, 0.04));
    float dens = g * through * max(clump, 0.05) / uStreamWidth;
    // Cool gas from the shaded L1, heated as it falls and lit by the disk.
    float T = mix(uDonorTemp * 0.9, 9500.0, f * f);
    vec3 col = blackbody(T) * dens * mix(0.3, 1.4, f * f) * 0.3;
    return vec4(col, 1.0 - exp(-dens * 0.6));
}

void main() {
    vec3 rd = primaryRay();
    vec3 ro = uCamPos;

    float tDonor = hitDonor(ro, rd);
    float tEnd = tDonor > 0.0 ? tDonor : 1e9;

    // Where the ray is within reach of the disk's gas: a slab round the
    // orbital plane ...
    float zMax = 5.0 * uDiskHR * uDiskOut;
    float t0 = 0.0, t1 = -1.0;
    if (abs(rd.z) > 1e-6) {
        float ta = (-zMax - ro.z) / rd.z, tb = (zMax - ro.z) / rd.z;
        t0 = max(min(ta, tb), 0.0);
        t1 = max(ta, tb);
    } else if (abs(ro.z) < zMax) {
        t1 = 1e9;
    }
    // ... cut by a cylinder round the accretor.
    vec2 oc = ro.xy - vec2(uXa, 0.0);
    float A = dot(rd.xy, rd.xy);
    float B = dot(oc, rd.xy);
    float C = dot(oc, oc) - pow(uDiskOut * 1.1, 2.0);
    float disc = B * B - A * C;
    if (disc > 0.0 && A > 1e-9) {
        float sq = sqrt(disc);
        t0 = max(t0, (-B - sq) / A);
        t1 = min(t1, (-B + sq) / A);
    } else if (C > 0.0) {
        t1 = -1.0;
    }
    t1 = min(t1, tEnd);

    // The innermost disk, far too small and hot to resolve at this scale,
    // glares as a point; how much of it the disk itself hides is read off
    // the march as it passes.
    float tc = max(-dot(ro - vec3(uXa, 0.0, 0.0), rd), 0.0);
    vec3 cp = ro + tc * rd - vec3(uXa, 0.0, 0.0);
    float glare = tc > tEnd ? 0.0 : -1.0;

    vec3 col = vec3(0.0);
    float trans = 1.0;
    if (t1 > t0) {
        // Steps sized to the local thickness, so the thin inner disk is not
        // stepped over; jittered per pixel against banding.
        // A fresh offset every pixel and every frame: what is left of the
        // steps is fine noise that the film grain swallows.
        float jit = hash3(vec3(gl_FragCoord.xy, floor(fract(uTime * 0.37) * 4096.0))).x;
        float t = t0;
        for (int i = 0; i < 360; i++) {
            if (t >= t1 || trans < 0.01) break;
            vec3 p = ro + t * rd;
            vec2 dp = p.xy - vec2(uXa, 0.0);
            float r = max(length(dp), uDiskIn);
            float H = diskH(r, mod(atan(dp.y, dp.x) - uSpotPhi + 6.2831853, 6.2831853));
            float above = abs(p.z) - 3.5 * H;
            float dt = above > 0.0
                ? max(above / max(abs(rd.z), 0.05), 0.4 * H)
                : 0.45 * H / max(abs(rd.z), 0.12);
            float h = min(clamp(dt, 0.0004, 0.006), t1 - t);
            vec4 smp = diskSample(ro + (t + jit * h) * rd);
            if (glare < 0.0 && t + h > tc) glare = trans;
            if (smp.a > 0.0) {
                float a = 1.0 - exp(-smp.a * h);
                col += trans * smp.rgb * a;
                trans *= 1.0 - a;
            }
            t += h;
        }
    }
    if (glare < 0.0) glare = trans;
    float d2 = dot(cp, cp);
    col += glare * vec3(0.85, 0.92, 1.0) * 0.00002 / (d2 + 0.000004);

    // The stream lies outside the disk; only its end overlaps the rim.
    vec4 stream = streamGlow(ro, rd, tDonor);
    col = stream.rgb + (1.0 - stream.a) * col;
    trans *= 1.0 - stream.a;

    if (tDonor > 0.0) {
        col += trans * shadeDonor(ro + tDonor * rd, rd);
    } else {
        col += trans * sky(rd);
    }
    outColor = vec4(sane(col), 1.0);
}
`;

// ── protoplanetary disk (HL Tau) ────────────────────────────────────────────

export const PROTODISK_FRAG = /* glsl */ `
${HEADER}

#define N_GAPS ${GAP_COUNT}
#define N_PLANETS ${PLANET_COUNT}

uniform vec3 uGaps[N_GAPS];       // radius, Gaussian sigma, depth
uniform float uOuter;             // where the millimetre dust ends
uniform vec4 uPlanets[N_PLANETS]; // position, h/r at the planet
uniform float uPlanetQ[N_PLANETS];
uniform float uPlanetOn;          // 0..1
uniform float uView;              // 0 = ALMA's millimetre glow, 1 = starlight
uniform float uJet;               // 0..1
uniform float uStarTemp;

// utils/protoplanetaryDisk.js gapFactor(), dustOpticalDepth(), dustTemperature().
float gapFactor(float r) {
    float f = 1.0;
    for (int i = 0; i < N_GAPS; i++) {
        float d = (r - uGaps[i].x) / uGaps[i].y;
        f *= 1.0 - (1.0 - uGaps[i].z) * exp(-0.5 * d * d);
    }
    return f;
}
float dustTau(float r) {
    float rr = max(r, 0.5);
    return 2.5 * (20.0 / rr) * exp(-pow(rr / uOuter, 6.0)) * gapFactor(rr);
}
float dustTemp(float r) {
    return 30.0 * pow(max(r, 0.5) / 50.0, -0.5);
}
float gasAspect(float r) {
    return 0.05 * pow(max(r, 0.5) / 10.0, 0.25);
}

// utils/protoplanetaryDisk.js wakePhase().
float wakePhase(float r, float rp, float hp) {
    float x = r / rp;
    const float c1 = 1.0 / 1.25;
    const float c2 = 1.0 / (1.0 - 1.5 + 0.25);
    float f = pow(x, 1.25) * (c1 - c2 * pow(x, -1.5)) - (c1 - c2);
    return -sign(r - rp) * f / hp;
}

// How much the planets' spiral wakes pile up the gas at p: a crest a scale
// height wide along each wake, stronger for a heavier planet, fading away
// from it.
float wakes(vec3 p, float r) {
    if (uPlanetOn <= 0.0) return 1.0;
    float phi = atan(p.y, p.x);
    float w = 0.0;
    for (int i = 0; i < N_PLANETS; i++) {
        vec3 pp = uPlanets[i].xyz;
        float rp = length(pp.xy);
        if (abs(r - rp) > 2.5 * rp) continue;
        float hp = uPlanets[i].w;
        float phiP = atan(pp.y, pp.x);
        float dphi = phi - phiP - wakePhase(r, rp, hp);
        dphi = mod(dphi + 3.14159265, 6.2831853) - 3.14159265;
        float across = dphi * r / (hp * r * 1.2);
        float reach = exp(-abs(r - rp) / (0.9 * rp));
        w += uPlanetQ[i] * 2500.0 * exp(-across * across) * reach;
    }
    return 1.0 + w * uPlanetOn;
}

// The ALMA image's false colour: dark red through orange to near white.
vec3 almaColour(float I) {
    float x = 1.0 - exp(-1.3 * I);
    vec3 c = mix(vec3(0.1, 0.008, 0.0), vec3(0.95, 0.3, 0.035), smoothstep(0.0, 0.5, x));
    c = mix(c, vec3(1.0, 0.9, 0.68), smoothstep(0.5, 1.0, x));
    return c * (0.2 + 1.7 * x);
}

// Extinction per AU in the midplane at 10 AU. The column (density times
// thickness) falls as 1/r, so in a flaring disk the midplane density falls
// as r^−9/4.
const float GAS_RHO = 3.0;
float gasMid(float r) {
    return GAS_RHO * pow(10.0 / max(r, 1.0), 2.25);
}

// The gas and small dust: a flared layer, thin near the star and thicker
// relative to its radius further out. Its density, per unit length.
float gasDensity(vec3 p, float r) {
    float H = gasAspect(r) * r;
    float vert = exp(-0.5 * p.z * p.z / (H * H));
    float taper = exp(-pow(r / (uOuter * 1.35), 4.0)) * smoothstep(0.3, 2.0, r);
    // Most samples on a slanted ray are well clear of the gas: stop there.
    // (Not too soon: the lit skin is four scale heights up.)
    if (vert * taper < 1e-7) return 0.0;
    // Gas gaps are shallower than the dust's: the planets hold back pebbles
    // more than they hold back gas.
    float gaps = pow(gapFactor(r), 0.6);
    float mott = 0.85 + 0.3 * snoise(vec3(p.xy * 0.06, p.z * 0.1));
    return gasMid(r) * vert * taper * gaps * mott * wakes(p, r);
}

// Starlight reaching p, and how much of it the gas between p and the star
// takes out. Along the straight line out from the star at a fixed angle
// θ = z/r the density integrates to K(r)·exp(−θ²/2h²), K being gasMid's
// integral from the inner edge; so the disk is opaque to its star below a
// surface about four scale heights up, and only the skin above it is lit.
// Scattered-light images are shown multiplied by r² so the outer disk
// isn't lost to the inverse square (SPHERE's are); so is this, except near
// the star. (The colour is the star's, applied once outside the march: a
// texture lookup inside a long loop makes ANGLE's D3D compiler unroll it.)
float starlightAt(vec3 p, float r) {
    float d2 = dot(p, p) + 0.25;
    float th = p.z / max(r, 0.5);
    float h = gasAspect(r);
    float K = GAS_RHO * 8.0 * (pow(20.0, 1.25) - pow(10.0 / max(r, 0.6), 1.25));
    float tauStar = max(K, 0.0) * exp(-0.5 * th * th / (h * h));
    return exp(-tauStar) * (1.0 + 40.0 / (d2 + 4.0));
}

// Henyey–Greenstein phase function: small grains throw most light forwards.
float phaseHG(float c, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}

// HL Tau's jet: a narrow outflow along the poles, glowing red in H-α and
// [S II], knotted where faster gas runs into slower.
float jetDensity(vec3 p) {
    float z = abs(p.z);
    float rad = 0.8 + 0.06 * z;
    float q = length(p.xy) / rad;
    float knots = 0.55 + 0.45 * sin(z * 0.11 - uTime * 0.35) + 0.3 * snoise(vec3(p.xy * 0.2, z * 0.05 - uTime * 0.04));
    return exp(-q * q) * smoothstep(3.0, 12.0, z) * exp(-z / 260.0) * max(knots, 0.05);
}

void main() {
    vec3 rd = primaryRay();
    vec3 ro = uCamPos;
    float jit = hash3(vec3(gl_FragCoord.xy, floor(fract(uTime * 0.37) * 4096.0))).x;

    // ── millimetre: the dust at the midplane, where the ray crosses it ─────
    vec3 mm = vec3(0.0);
    float tCross = -1.0;
    float muCross = max(abs(rd.z), 0.04);
    float transMid = 1.0; // what the midplane dust lets through, in starlight
    if (abs(rd.z) > 1e-6) {
        float t = -ro.z / rd.z;
        if (t > 0.0) {
            vec3 p = ro + t * rd;
            float r = length(p.xy);
            if (r < uOuter * 1.4) {
                tCross = t;
                float tau = dustTau(r);
                float I = dustTemp(r) / dustTemp(20.0) * (1.0 - exp(-tau / muCross));
                // A little of the azimuthal grain the real image has.
                I *= 0.92 + 0.16 * fbm(vec3(p.xy * 0.15, 3.0), 3);
                mm = almaColour(I * 1.25);
                // Big grains are black in visible light: opaque where thick.
                transMid = exp(-6.0 * tau / muCross);
            }
        }
    }
    // The planets' own disks are warm, and ALMA has seen one (PDS 70c):
    // a faint compact source in the gap.
    vec3 mmPlanets = vec3(0.0);
    vec3 visPlanets = vec3(0.0);
    for (int i = 0; i < N_PLANETS; i++) {
        vec3 c = uPlanets[i].xyz - ro;
        float tc = dot(c, rd);
        if (tc <= 0.0) continue;
        float d2 = dot(c, c) - tc * tc;
        // Hidden behind the midplane dust, from the far side.
        float behind = (tCross > 0.0 && tCross < tc) ? transMid : 1.0;
        mmPlanets += almaColour(0.5) * exp(-d2 / 0.5) * 0.9;
        visPlanets += behind * (vec3(1.0, 0.55, 0.25) * exp(-d2 / 0.02) * 6.0
            + vec3(1.0, 0.45, 0.2) * exp(-d2 / 0.6) * 0.25);
    }
    mm += mmPlanets * uPlanetOn;

    // ── starlight: scattered by the flared gas, the jet glowing ────────────
    vec3 vis = vec3(0.0);
    float trans = 1.0;
    if (uView > 0.001) {
        // The box the gas and the jet's base fit in.
        float zMax = 60.0;
        float rMax = uOuter * 1.6;
        float t0 = 0.0, t1 = 1e9;
        if (abs(rd.z) > 1e-6) {
            float ta = (-zMax - ro.z) / rd.z, tb = (zMax - ro.z) / rd.z;
            t0 = max(min(ta, tb), 0.0);
            t1 = max(ta, tb);
        } else if (abs(ro.z) > zMax) {
            t1 = -1.0;
        }
        float A = dot(rd.xy, rd.xy), B = dot(ro.xy, rd.xy), C = dot(ro.xy, ro.xy) - rMax * rMax;
        float disc = B * B - A * C;
        if (disc > 0.0 && A > 1e-9) {
            float sq = sqrt(disc);
            t0 = max(t0, (-B - sq) / A);
            t1 = min(t1, (-B + sq) / A);
        } else if (C > 0.0) {
            t1 = -1.0;
        }

        float tStar = dot(-ro, rd);
        float starTrans = tStar > 0.0 ? 1.0 : 0.0;
        bool crossed = false;
        // Small grains scatter blue a little better than red.
        vec3 starCol = blackbody(uStarTemp) * vec3(0.86, 0.95, 1.1);
        if (t1 > t0) {
            // Sphere-traced through the empty space above and below the gas
            // (outside a wedge |z| < 0.42 r, which holds four scale heights
            // out to the edge), and in steps of a fraction of the local scale
            // height inside it. uMaxSteps caps the count.
            float dtMax = (t1 - t0) / 20.0;
            float t = t0;
            float dt = 0.0;
            float firstJit = jit + 0.05;
            for (int i = 0; i < 1000; i++) {
                if (i >= uMaxSteps || trans < 0.004 || t >= t1) break;
                vec3 p = ro + t * rd;
                float r = length(p.xy);
                float clear = abs(p.z) - 0.42 * r;
                if (clear > 0.5) {
                    dt = clear / (abs(rd.z) + 0.42) + 0.2;
                    if (tStar > 0.0 && t <= tStar && t + dt > tStar) starTrans = trans;
                    if (!crossed && tCross > 0.0 && t + dt > tCross) { crossed = true; trans *= transMid; }
                    t += dt;
                    continue;
                }
                float H = gasAspect(r) * max(r, 1.0);
                // The first step into the gas is jittered per pixel, against banding.
                dt = clamp(0.25 * H / max(abs(rd.z), 0.3), 0.1, dtMax) * firstJit;
                firstJit = 1.0;
                p = ro + (t + 0.5 * dt) * rd;
                r = length(p.xy);
                float rho = gasDensity(p, r);
                if (rho > 1e-6) {
                    vec3 light = starCol * (starlightAt(p, r) * phaseHG(dot(normalize(p), -rd), 0.55));
                    float a = 1.0 - exp(-rho * dt);
                    vis += trans * light * 3000.0 * a;
                    trans *= 1.0 - a;
                }
                if (!crossed && tCross > 0.0 && t + dt > tCross) {
                    crossed = true;
                    trans *= transMid;
                }
                if (tStar > 0.0 && t <= tStar && t + dt > tStar) starTrans = trans;
                t += dt;
            }
        }
        if (!crossed && tCross > 0.0 && tCross < t0) trans *= transMid;

        // The jet: marched on its own along where the ray passes the axis.
        if (uJet > 0.001) {
            float Aj = dot(rd.xy, rd.xy), Bj = dot(ro.xy, rd.xy);
            float Cj = dot(ro.xy, ro.xy) - 24.0 * 24.0;
            float dj = Bj * Bj - Aj * Cj;
            float ja = 0.0, jb = -1.0;
            if (Aj > 1e-9 && dj > 0.0) {
                float sq = sqrt(dj);
                ja = max((-Bj - sq) / Aj, 0.0);
                jb = (-Bj + sq) / Aj;
            } else if (Cj < 0.0) {
                ja = 0.0;
                jb = 900.0;
            }
            jb = min(jb, ja + 900.0);
            if (jb > ja) {
                const int NJ = 40;
                float hj = (jb - ja) / float(NJ);
                float jetAcc = 0.0;
                for (int k = 0; k < NJ; k++) {
                    vec3 p = ro + (ja + (float(k) + jit) * hj) * rd;
                    jetAcc += jetDensity(p);
                }
                // Behind the disk from the far side: the midplane takes it.
                vis += vec3(1.0, 0.22, 0.3) * jetAcc * hj * 0.004 * uJet;
            }
        }

        // The star itself, far too small to resolve: a glare, dimmed by
        // whatever gas lies in front of it.
        vec3 cs = -ro;
        float tc = dot(cs, rd);
        float d2 = dot(cs, cs) - tc * tc;
        if (tCross > 0.0 && tCross < tc) starTrans *= transMid;
        vis += starTrans * blackbody(uStarTemp) * (0.0005 / (d2 + 0.0002) + 0.06 * exp(-d2 / 4.0));
        vis += visPlanets * uPlanetOn;
        vis += trans * sky(rd);
    }

    vec3 col = mix(mm, vis, uView);
    outColor = vec4(sane(col), 1.0);
}
`;

// ── WR 104's pinwheel ───────────────────────────────────────────────────────

// The dust's structure, by when it left (in orbits) and where round the cone:
// painted into `uClumps` once, since a parcel keeps both all its life.
//   r  how much dust: ridged filaments with knots along them
//   g  how much further out than the rest it is thrown (−1..1), broad and smooth
//   b  how late it condenses (0..1)
// The pattern repeats every `span` orbits, so the clock can wrap without a
// jump: over the last quarter orbit it fades into what came before zero.
export const CLUMP_GLSL = /* glsl */ `
float ridge(vec3 p) { return 1.0 - abs(snoise(p)); }
vec3 dustNoise(float orbit, vec2 round) {
    vec3 q = vec3(orbit * 5.0, round * 2.2);
    float w1 = fbm(q * 0.9 + 3.1, 3), w2 = fbm(q * 0.9 - 7.7, 3);
    vec3 p = q + vec3(1.1 * w1, 0.6 * w2, 0.6 * w1);
    float big = 0.5 + 0.9 * fbm(p, 4);
    float r1 = ridge(p * vec3(1.6, 1.5, 1.5) + 11.0);
    float r2 = ridge(p * vec3(4.2, 3.4, 3.4) + 23.0);
    float r3 = ridge(p * vec3(9.5, 7.0, 7.0) + 41.0);
    float web = 0.5 * r1 * r1 * r1 + 0.32 * r2 * r2 * r2 + 0.18 * r3 * r3;
    float dust = clamp(0.1 + 2.3 * web * smoothstep(0.05, 0.85, big + 0.25 * web), 0.0, 2.5);
    float drift = fbm(vec3(orbit * 2.1 + 31.0, round * 1.15), 2) * 1.5;
    float late = 0.5 + 0.75 * fbm(vec3(orbit * 6.0 - 17.0, round * 1.9), 3);
    return vec3(dust, clamp(drift, -1.0, 1.0), clamp(late, 0.0, 1.0));
}
vec3 clumps(float orbit, float beta, float span) {
    vec2 c = vec2(cos(beta), sin(beta));
    vec3 n = dustNoise(orbit, c);
    float k = smoothstep(span - 0.25, span, orbit);
    if (k > 0.0) n = mix(n, dustNoise(orbit - span, c), k);
    return n;
}
`;

// Where the dust and the shock are, shared by the pass that marches them.
const PINWHEEL_UNIFORMS = /* glsl */ `
#define CLUMP_PERIODS ${CLUMP_PERIODS}.0
#define OB_RADIUS ${OB_RADIUS}

uniform float uTheta;   // the cone's half-angle
uniform float uWidth;   // the dust shell's angular half-thickness
uniform float uV;       // AU per day
uniform float uPeriod;  // days
uniform float uSkew;    // how far the cone trails the orbit
uniform float uR0;      // where dust forms
uniform float uRMax;
uniform float uDays;    // time, wrapped to CLUMP_PERIODS orbits
uniform sampler2D uClumps;    // r how much dust, g how late it condenses
uniform sampler2D uClumpsFar; // the same, averaged along
uniform sampler2D uDrift;     // how far ahead of the rest it is thrown
uniform vec3 uStarA;    // the Wolf–Rayet star
uniform vec3 uStarB;    // the O/B star
uniform float uStarDim; // how much of their light gets through the dust
uniform float uOpacity;
uniform sampler2D uGlow; // utils/pinwheel.js midInfrared() and, in a, the 2.2 µm glow, by ln r
uniform vec2 uGlowR;
uniform float uKeck;    // 0 the mid-infrared, 1 Keck's 2.2 µm
uniform float uEngine;  // 1 in among the stars
uniform vec3 uNose;     // the shock's bow: nose, curve, cot θ
uniform sampler2D uDust;
uniform float uDustPixel;
`;

// The dust, the winds and the shock, at about a CSS pixel a ray: their light,
// already stretched for display, and what gets through them.
export const PINWHEEL_DUST_FRAG = /* glsl */ `
${HEADER}
${PINWHEEL_UNIFORMS}

// Some parcels are thrown out a little ahead of the rest, and a little faster
// (AU, and AU per AU flown).
const vec2 DRIFT = vec2(3.5, 0.0058);

float halfErf(float x) {
    float x2 = x * x;
    float e = sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2)));
    return x < 0.0 ? -0.5 * e : 0.5 * e;
}

// What a parcel is like, by when it left and where round the cone. From far off
// a pixel covers many texels along and few round, so there is a second map with
// that much already averaged.
vec2 parcel(float tau, float beta, float px) {
    vec2 at = vec2(tau / (uPeriod * CLUMP_PERIODS), beta / 6.2831853);
    float k = smoothstep(0.5, 1.6, px);
    vec2 n = k < 1.0 ? textureLod(uClumps, at, 0.0).rg : vec2(0.0);
    return k > 0.0 ? mix(n, textureLod(uClumpsFar, at, max(log2(px / 2.7), 0.0)).rg, k) : n;
}

// Infrared false colour, as the Keck images are shown: black through red
// and orange to white.
vec3 heat(float x) {
    x = clamp(x, 0.0, 1.2);
    vec3 c = mix(vec3(0.0), vec3(0.55, 0.05, 0.02), smoothstep(0.0, 0.3, x));
    c = mix(c, vec3(1.0, 0.42, 0.06), smoothstep(0.25, 0.6, x));
    c = mix(c, vec3(1.0, 0.86, 0.5), smoothstep(0.55, 0.9, x));
    return mix(c, vec3(1.0, 0.97, 0.92), smoothstep(0.9, 1.2, x));
}

// An asinh stretch on the brightest band, the other two kept in proportion: a
// bright turn keeps its detail and its colour instead of clipping to white.
vec3 stretch(vec3 c) {
    float top = max(c.r, max(c.g, c.b));
    if (top <= 0.0) return vec3(0.0);
    float red = max(c.r, 1e-3 * top);
    // The differences between bands drawn out, as those pictures' are: 15 µm most,
    // since it says so nearly the same as 21 µm that all warm dust came out mustard.
    vec3 hue = vec3(1.0, pow(c.g / red, 4.5), pow(c.b / red, 2.2));
    hue.g = min(hue.g, 0.52 * (hue.r + hue.b));
    hue /= max(hue.r, max(hue.g, hue.b));
    float v = log(top + sqrt(top * top + 1.0)) * 0.5;
    // A toe, so the thin haze between two turns stays dark.
    return hue * v * v / (v + 0.2) * 1.25;
}

// The mean of a Gaussian of unit width from a to b.
float gauss(float a, float b) {
    return abs(b - a) > 0.02 ? 1.7724539 * (halfErf(b) - halfErf(a)) / (b - a) : exp(-0.25 * (a + b) * (a + b));
}

// utils/pinwheel.js marchDust(), going from shell to shell. The shell is thinner
// than any even step worth taking, and stepping over it is what drew ripples
// between the turns. But where it is next is known: seen from the hole's axis,
// a point's angle round the orbit has to come within a fixed phase of the cone's.
// So a ray jumps to just short of there, and through the shell takes a few steps
// with its Gaussian integrated exactly between them.
vec4 dust(vec3 ro, vec3 rd) {
    float bq = dot(ro, rd);
    // From in among the stars the near turns hide the far ones.
    // Nor does it need as many from the side, where each hides the next.
    float far = length(ro);
    float rOut = mix(uR0, uRMax, mix(0.4, mix(0.62, 1.0, smoothstep(0.35, 0.85, abs(ro.z) / far)), smoothstep(300.0, 1500.0, far)));
    float disc = bq * bq - dot(ro, ro) + rOut * rOut;
    if (disc <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
    float sq1 = sqrt(disc);
    float t0 = max(-bq - sq1, 0.0), t1 = -bq + sq1;
    // The cone sweeps round in the orbit's plane, so no dust is ever
    // further from it than the cone is wide: the ray only matters where
    // it is inside that wedge, z² < k²(x² + y²), between the roots of a
    // quadratic or outside them.
    float k = tan(min(uTheta + 2.5 * uWidth, 1.5));
    float qa = rd.z * rd.z - k * k * dot(rd.xy, rd.xy);
    float qb = ro.z * rd.z - k * k * dot(ro.xy, rd.xy);
    float qc = ro.z * ro.z - k * k * dot(ro.xy, ro.xy);
    float qd = qb * qb - qa * qc;
    float ga = 1e9, gb = -1e9; // the stretch between, when that is the empty part
    if (qd > 0.0 && abs(qa) > 1e-7) {
        // Written so that neither root is a small difference of large numbers.
        float q = -(qb + (qb < 0.0 ? -1.0 : 1.0) * sqrt(qd));
        float ra = q / qa, rb = abs(q) > 1e-12 ? qc / q : ra;
        float r1 = qa > 0.0 ? min(ra, rb) : max(ra, rb), r2 = qa > 0.0 ? max(ra, rb) : min(ra, rb);
        if (qa > 0.0) {
            t0 = max(t0, r1);
            t1 = min(t1, r2);
        } else {
            ga = r2;
            gb = r1;
        }
    } else if (qa > 0.0) {
        t1 = t0;
    }

    float turn = 6.2831853 / (uV * uPeriod); // radians the spiral winds in an AU
    float cosT = cos(uTheta), sinT = sin(uTheta);
    vec3 light = vec3(0.0), depth = vec3(0.0);
    float keck = 0.0, keckDepth = 0.0;
    float t = t0, hop = 0.0;
    float dWas = 1e3, rWas = 0.0, wWas = 1.0, gWas = 0.0;
    vec2 nWas = vec2(0.0);
    float vWas = 0.0;
    bool jumped = false;
    for (int i = 0; i < MAX_STEPS; i++) {
        if (t > ga && t < gb) { t = gb; dWas = 1e3; }
        if (i >= uMaxSteps || t >= t1 || depth.r > 3.6) break;
        vec3 x = ro + t * rd;
        float r = max(length(x), 1e-3);
        float toward = -dot(x, rd); // how far on it is closest to the stars
        if (r < uR0 * 0.9) {
            // Out the far side of the dust-free middle.
            t += max(toward + sqrt(max(toward * toward - r * r + uR0 * uR0 * 0.82, 0.0)), 0.5);
            dWas = 1e3;
            continue;
        }
        float mu = -toward / r;
        float tau = uDays - r / uV;
        float a = turn * uV * tau - uSkew;
        vec2 ax = vec2(cos(a), sin(a));
        float beta = atan(x.z, ax.x * x.y - ax.y * x.x);
        // Moved by how far ahead of the rest this parcel was thrown.
        a += turn * textureLod(uDrift, vec2(tau / (uPeriod * CLUMP_PERIODS), beta / 6.2831853), 0.0).r * (DRIFT.x + DRIFT.y * r);
        ax = vec2(cos(a), sin(a));
        float c = dot(x.xy, ax) / r, side = (ax.x * x.y - ax.y * x.x) / r;
        float psi = acos(clamp(c, -1.0, 1.0));
        float d = psi - uTheta;
        // No thinner than the ray is wide: a line finer than a pixel is spread
        // over it, as faintly, instead of breaking up.
        float px = t * uDustPixel, ray = 0.6 * px * turn;
        float w = sqrt(uWidth * uWidth + min(ray * ray, 0.12));
        // How fast d is changing, and so where it got to half way here: a ray that
        // skims a turn's edge dips into the shell and out again in one step.
        float v = -((dot(rd.xy, ax) - c * mu) / r - side * turn * mu) / max(sin(psi), 0.05);
        float dm = 0.5 * (d + dWas) + 0.125 * hop * (vWas - v);
        // A jump that came down in the shell, or past it, or dipped through it, goes
        // back half way: the drift, which changes from place to place, wasn't in its
        // reckoning.
        if (jumped && hop > 0.4 * w * min(1.0 / turn, r) && (d * dWas < 0.0 || abs(d) < 1.8 * w || (min(abs(d), abs(dWas)) < 6.0 * w && (dm * d < 0.0 || abs(dm) < 1.8 * w))) && dWas < 100.0) {
            hop *= 0.5;
            t -= hop;
            continue;
        }
        float g = exp(-min(d * d / (w * w), 9.0));
        // Averaged over the step it stands for: a ray skimming along the shell takes
        // long ones, and single samples of the clumps made false grain of them.
        vec2 n = abs(d) < 3.0 * w || d * dWas < 0.0 ? parcel(tau, beta, jumped ? px : mix(px, max(px, 0.7 * hop * (abs(mu) + 200.0 * sqrt(max(1.0 - mu * mu, 0.0)) / (r * sinT))), smoothstep(0.35, 1.1, px))) : vec2(0.0);
        if (min(abs(d), abs(dWas)) < 3.0 * w || d * dWas < 0.0) {
            float wm = 0.5 * (w + wWas), rm = (r * (g + 1e-5) + rWas * (gWas + 1e-5)) / (g + gWas + 2e-5);
            // Along the curve through both ends, in two straight halves.
            float a0 = dWas / wm, b0 = d / wm, m0 = jumped ? 0.5 * (a0 + b0) : dm / wm;
            float across = 0.5 * (gauss(a0, m0) + gauss(m0, b0));
            vec2 nm = (n * g + nWas * gWas) / max(g + gWas, 1e-5);
            // Dust doesn't switch on at one radius: each clump condenses
            // when it has cooled enough, some sooner than others.
            float from = uR0 * (0.95 + 1.15 * nm.g);
            float born = smoothstep(from * 0.92, from * 1.45, rm);
            float col = dWas > 100.0 ? 0.0 : hop * across * (uWidth / wm) * born * (1.0 - smoothstep(0.88 * rOut, rOut, rm)) * nm.r / (rm * rm);
            vec4 glow = textureLod(uGlow, vec2((log(rm) - uGlowR.x) * uGlowR.y, 0.5), 0.0);
            // Finer light, more of it stopped: carbon dust's opacity goes about as 1/λ.
            vec3 dt = col * uOpacity * vec3(0.37, 0.51, 1.0);
            vec3 lit = mix(1.0 - 0.5 * dt, (1.0 - exp(-dt)) / max(dt, vec3(1e-3)), step(vec3(1e-2), dt));
            light += exp(-depth) * glow.rgb * col * lit;
            depth += dt;
            keck += exp(-keckDepth) * glow.a * col;
            keckDepth += col * uOpacity * 0.6;
        }
        vWas = v; dWas = d; rWas = r; wWas = w; gWas = g; nWas = n;

        float rho2 = max(dot(x.xy, x.xy), 1e-4);
        float bend = turn * (1.0 - mu * mu) / r; // how fast the winding rate itself changes
        jumped = abs(d) >= 2.4 * w;
        if (!jumped) {
            // Through the shell, by how fast the angle off it is changing.
            float rate = abs(v);
            // Where it skims a turn's edge that is nothing for a moment, and only the
            // spiral's own winding says how soon it will be more.
            // Finer close by, where each step's clumps can be told apart.
            float go = mix(0.8, 2.1, smoothstep(0.2, 1.0, px)) * w * uStepScale;
            bend += turn * turn * max(1.0, abs(c) / max(sin(psi), 0.05));
            hop = 2.0 * go / (rate + sqrt(rate * rate + 4.0 * bend * go) + 1e-6);
        } else {
            // On to the next, by the phase between the cone's axis and here: it is
            // met at ±open, whichever comes next.
            float spin = x.x * rd.y - x.y * rd.x;
            float rate = -turn * mu - spin / rho2;
            float p = atan(-side, c) * (rate < 0.0 ? -1.0 : 1.0);
            float open = acos(min(cosT * r / sqrt(rho2), 1.0));
            // Ahead, and behind: the phase can slow, stop and come back the other way.
            float on = p < -open ? -open - p : p < open ? open - p : 6.2831853 - open - p;
            float back = p > open ? p - open : p > -open ? p + open : 6.2831853 - open + p;
            float margin = 2.0 * w * sinT / max(sin(open), 0.25);
            on = 0.93 * max(on - margin, 0.5 * w);
            back = 0.93 * max(back - margin, 0.5 * w);
            rate = abs(rate);
            bend = 1.5 * (bend + 2.0 * abs(spin * dot(x.xy, rd.xy)) / (rho2 * rho2)) + 1e-7;
            hop = min(2.0 * on / (rate + sqrt(rate * rate + 2.0 * bend * on)),
                      2.0 * back / max(sqrt(rate * rate + 2.0 * bend * back) - rate, 1e-6));
            if (toward > 0.0) hop = min(hop, max(toward, 0.03 * r));
            // Close in, the cone's edge moves up and down as well as round: no further
            // there than the angle between it and here can close.
            float safe = max(abs(d) - 1.4 * w, 0.3 * w) / (sqrt(max(1.0 - mu * mu, 0.0)) / r + turn * abs(mu));
            hop = min(hop, safe * mix(1.0, 6.0, smoothstep(1.5, 5.0, r / uR0)));
            hop = min(hop, 0.6 * r);
        }
        t += hop;
    }
    vec3 mid = stretch(light * mix(1100.0, 210.0, uEngine) * min(pow(0.463 / tan(min(uTheta, 1.5)), 0.8), 1.15));
    vec3 two = heat(log(1.0 + keck * 1e8) / log(1.0 + 1e8 * 6e-5)) * 1.1;
    float through = mix(exp(-dot(depth, vec3(0.3333))), exp(-keckDepth), uKeck);
    return vec4(mix(mid, two, uKeck), through);
}

// In among the stars: the Wolf–Rayet star's wind, dense enough to glow, and
// the shock where the O/B star's holds it off. Hot gas like this shines in
// X-rays and radio; how it looks here is a display choice, and the credit
// says so. Its shape is utils/pinwheel.js shockBow(), swept back by the orbit.
vec4 engine(vec3 ro, vec3 rd) {
    const float REACH = 46.0;
    float bq = dot(ro, rd);
    float disc = bq * bq - dot(ro, ro) + REACH * REACH;
    if (disc <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
    float t = max(-bq - sqrt(disc), 0.0), t1 = -bq + sqrt(disc);
    float turn = 6.2831853 / uPeriod;
    float now = turn * uDays - uSkew;
    vec3 col = vec3(0.0);
    float trans = 1.0, dWas = 1e3, tWas = t, lumpsWas = -1.0;
    for (int i = 0; i < 170; i++) {
        if (t >= t1 || trans < 0.01) break;
        vec3 x = ro + t * rd;
        vec3 q = x - uStarB;
        float db = length(q), da = length(x - uStarA);
        // What is here left the nose a while ago, when the stars were further back round.
        float a = now - turn * db / uV;
        vec2 ax = vec2(cos(a), sin(a));
        float s = dot(q.xy, ax);
        vec2 off = vec2(ax.x * q.y - ax.y * q.x, q.z);
        float rho = length(off);
        float slope = uNose.z;
        float root = sqrt(uNose.y * uNose.y + rho * rho * slope * slope);
        float lead = slope * slope * rho / root;
        // Signed distance to the bow, near enough; inside it is the O/B star's side.
        float d = (s + uNose.x + uNose.y - root) / sqrt(1.0 + lead * lead);
        float thick = 0.022 + 0.03 * db;
        float dt = clamp(min(max(0.7 * abs(d), 0.6 * thick), min(0.42 * da, 0.6 * db) + 0.05), 0.016, 7.0);
        if (dWas < 1e2) {
            float h = t - tWas;
            float u0 = dWas / thick, u1 = d / thick;
            float sheet = abs(u1 - u0) > 0.02 ? 1.7724539 * (halfErf(u1) - halfErf(u0)) / (u1 - u0) : exp(-u1 * u1);
            // The gas in it streams away, in the clumps that will be the dust's.
            float beta = atan(off.y, off.x);
            float lumps = 0.0, lumpsNow = -1.0;
            if (min(abs(u0), abs(u1)) < 2.5 || u0 * u1 < 0.0) {
                lumpsNow = textureLod(uClumps, vec2((uDays - db * 1.6 / uV) / (uPeriod * CLUMP_PERIODS) * 7.0, beta / 6.2831853), 0.0).r;
                // Round the axis they would all pinch to a point: evened out there.
                lumpsNow = mix(textureLod(uClumpsFar, vec2(0.5), 9.0).r, lumpsNow, smoothstep(0.5, 3.0, rho / uNose.x));
                // Over the step, not at its end: that drew hatching.
                lumps = lumpsWas < 0.0 ? lumpsNow : 0.5 * (lumpsNow + lumpsWas);
            }
            lumpsWas = lumpsNow;
            float far = db / uNose.x;
            // Hardest at the nose, where the winds meet head on.
            float hard = 1.0 / (1.0 + 0.32 * far * far) + 0.03 / (1.0 + 0.02 * db * db);
            vec3 hot = mix(vec3(0.62, 0.66, 1.25), vec3(1.15, 0.5, 0.2), smoothstep(1.5, 26.0, db));
            col += trans * hot * sheet * h * hard / uNose.x * (0.3 + lumps) * 1.5;
            // The wind: density 1/r², its glow the square of that, in strands
            // flying straight out. None of it gets past the shock.
            if (d < 0.0) {
                vec3 e = (x - uStarA) / da;
                float strand = textureLod(uClumps, vec2((uDays - da / uV) / (uPeriod * CLUMP_PERIODS) * 11.0, 0.5 + 0.23 * e.x + 0.37 * e.z + 0.11 * e.y), 0.0).r;
                float g = 1.0 / (da * da + 0.02);
                col += trans * vec3(0.5, 0.78, 1.0) * h * (0.045 * g * sqrt(g) * (0.35 + 1.1 * strand) + 0.012 * g);
            } else {
                float g = 1.0 / (db * db + 0.01);
                col += trans * vec3(0.45, 0.6, 1.0) * h * 0.007 * g;
            }
        }
        dWas = d;
        tWas = t;
        t += dt;
    }
    return vec4(col, trans);
}

void main() {
    vec3 rd = primaryRay();
    vec4 g = dust(uCamPos, rd);
    if (uEngine > 0.0) {
        // Inside the dust's empty middle: in front of half of it and behind the
        // other half, near enough.
        vec4 e = engine(uCamPos, rd);
        g.rgb = g.rgb * mix(1.0, e.a, uEngine) + uEngine * e.rgb * sqrt(g.a);
        g.a *= mix(1.0, e.a, uEngine);
        // Exposed for the star as it fills the frame, or the gas round it is a white haze.
        g.rgb *= mix(0.3, 1.0, smoothstep(0.2, 4.5, length(uCamPos - uStarB)));
    }
    outColor = vec4(sane(g.rgb), clamp(g.a, 0.0, 1.0));
}
`;

export const PINWHEEL_FRAG = /* glsl */ `
${HEADER}
${PINWHEEL_UNIFORMS}

// The dust, scaled up through a Catmull–Rom cubic (nine taps, Sigg &
// Hadwiger's trick): as sharp as it was marched, without the squares.
vec4 dustAt(vec2 uv) {
    vec2 size = vec2(textureSize(uDust, 0));
    vec2 p = uv * size;
    vec2 c = floor(p - 0.5) + 0.5;
    vec2 f = p - c;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    vec2 w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w12 = w1 + w2;
    vec2 p0 = (c - 1.0) / size, p3 = (c + 2.0) / size, p12 = (c + w2 / w12) / size;
    vec4 s = (textureLod(uDust, vec2(p0.x, p0.y), 0.0) * w0.x + textureLod(uDust, vec2(p12.x, p0.y), 0.0) * w12.x + textureLod(uDust, vec2(p3.x, p0.y), 0.0) * w3.x) * w0.y
        + (textureLod(uDust, vec2(p0.x, p12.y), 0.0) * w0.x + textureLod(uDust, vec2(p12.x, p12.y), 0.0) * w12.x + textureLod(uDust, vec2(p3.x, p12.y), 0.0) * w3.x) * w12.y
        + (textureLod(uDust, vec2(p0.x, p3.y), 0.0) * w0.x + textureLod(uDust, vec2(p12.x, p3.y), 0.0) * w12.x + textureLod(uDust, vec2(p3.x, p3.y), 0.0) * w3.x) * w3.y;
    return max(s, vec4(0.0));
}

void main() {
    vec3 rd = primaryRay();
    vec3 ro = uCamPos;
    vec4 g = dustAt(vUv);
    vec3 col = g.rgb;
    // Keck's view is a picture of the dust alone; the sky stays back.
    col += sky(rd) * min(g.a, 1.0) * mix(0.8, 0.35, uKeck);

    // The two stars: discs from close in, points from anywhere else.
    for (int k = 0; k < 2; k++) {
        vec3 cs = (k == 0 ? uStarA : uStarB) - ro;
        float tc = dot(cs, rd);
        if (tc <= 0.0) continue;
        float off = sqrt(max(dot(cs, cs) - tc * tc, 0.0)) / tc;
        // The O/B star's face is sharp; the Wolf–Rayet star's is its wind,
        // thinning outwards, round a core too small and hot to see.
        float size = k == 0 ? 0.03 / tc : OB_RADIUS / sqrt(max(dot(cs, cs) - OB_RADIUS * OB_RADIUS, 1e-6));
        float px = max(uPixelAngle, size);
        vec3 tint = k == 0 ? vec3(0.8, 0.95, 1.1) : vec3(0.55, 0.72, 1.35);
        float q = off / px;
        float soft = mix(0.15, 0.012, smoothstep(4.0, 60.0, size / uPixelAngle));
        float disc = k == 0 ? exp(-q * q * 0.8) : 1.0 - smoothstep(1.0 - soft, 1.0 + soft, q);
        // Near enough to have a face: darker and bluer to the limb, faintly mottled,
        // and dimmed to just under where the bloom starts, which would blotch it.
        float cover = disc;
        float face = k == 0 ? 0.0 : smoothstep(12.0, 70.0, size / uPixelAngle);
        if (face > 0.0 && q < 1.1) {
            float mu = sqrt(max(1.0 - q * q, 0.0));
            vec3 n = normalize(rd * (tc - OB_RADIUS * mu) - cs);
            float mottle = snoise(n * 5.0 + vec3(0.0, 0.0, uTime * 0.05)) + 0.6 * snoise(n * 13.0 - vec3(uTime * 0.07, 0.0, 0.0));
            // The gas behind it doesn't show through. (Done here, not where the gas
            // is marched: that is coarser, and left a seam round the edge.)
            col *= 1.0 - 0.9 * face * disc;
            tint = mix(tint, vec3(0.74, 0.86, 1.3), face * mu);
            disc *= mix(1.0, (0.17 + 0.075 * mu) * (1.0 + 0.09 * mottle), face);
        }
        float near = mix(1.0, 0.45, uEngine);
        float halo = 0.12 * exp(-q * 0.55) + 0.02 / (1.0 + 0.06 * q * q) * near;
        // Close to, its glare is round it and not over its face.
        halo = mix(halo, 0.3 * exp(-2.6 * max(q - 1.0, 0.0)) * (1.0 - cover), face);
        col += tint * uStarDim * ((k == 0 ? 3.2 : 4.2) * disc + halo * (k == 0 ? 2.0 : 1.3));
    }
    outColor = vec4(sane(col), 1.0);
}
`;

// ── planetary nebula (the Ring) ─────────────────────────────────────────────

export const NEBULA_FRAG = /* glsl */ `
${HEADER}

uniform vec3 uAxes;      // the shell's semi-axes, kAU
uniform float uThick;    // its thickness, in ellipsoidal radius
uniform vec2 uHaloR;     // the halo's inner and outer ellipsoidal radius
uniform float uHaloDens;
uniform float uArc;      // spacing of the halo's arcs, kAU
uniform vec3 uColHe2;    // each line's colour times its strength
uniform vec3 uColHb;
uniform vec3 uColO3;
uniform vec3 uColHa;
uniform vec3 uColN2;
uniform vec3 uColS2;
uniform vec3 uStar;      // the white dwarf, a little off centre
uniform vec3 uStarCol;
uniform vec3 uCompanion;
uniform float uKnots;    // 0..1, the globules
uniform float uGain;

// utils/planetaryNebula.js nebulaDensity(), roughened: radial spokes, the
// way the JWST image is streaked, and mottling everywhere.
// \`arcs\` is the halo's arc pattern averaged over the step (see main).
float density(vec3 p, float s, float r, vec3 n, float arcs) {
    float pole = p.z / (uAxes.z * max(s, 1e-6));
    float waist = 0.25 + 0.75 * exp(-pole * pole / 0.5);
    float d = (s - 1.0) / uThick;
    float shell = exp(-d * d) * waist;
    float inside = 0.08 * (1.0 - smoothstep(0.85, 1.0, s));
    float halo = uHaloDens * smoothstep(uHaloR.x - 0.1, uHaloR.x + 0.1, s)
        * (1.0 - smoothstep(uHaloR.y - 0.3, uHaloR.y, s));
    halo *= 0.6 + 0.4 * arcs;
    // Spokes: noise that changes with direction but hardly with radius.
    float spokes = snoise(n * 5.0 + vec3(0.0, 0.0, s * 0.4));
    float mott = snoise(p * 0.07);
    return (shell * (0.75 + 0.25 * spokes + 0.25 * mott) + inside * (0.8 + 0.3 * mott) + halo * (0.6 + 0.6 * spokes))
        * step(0.0, s);
}

// utils/planetaryNebula.js zoneWeights(): which lines shine at s.
// Past the shell, the halo: older, thinner gas, still lit, glowing mostly
// in hydrogen and nitrogen.
void zones(float s, out float he2, out float o3, out float h, out float n2) {
    float front = exp(-sq((s - 1.02) / 0.08));
    float halo = smoothstep(uHaloR.x - 0.12, uHaloR.x, s);
    he2 = 1.0 - smoothstep(0.55, 0.8, s);
    o3 = 1.0 - smoothstep(0.88, 1.02, s) + 0.25 * halo;
    h = max(1.0 - smoothstep(1.04, 1.14, s), halo);
    n2 = 0.15 * h + front + 0.5 * halo;
}

// The globules: dense knots of gas and dust in the ring, each with a tail
// pointing away from the star, shaded from the ultraviolet behind its head.
// Cells on a sphere stretched three times along the radius: the cometary
// shape. Returns the knot density at p.
float knots(vec3 n, float s) {
    // In the ring, round the shell's waist, not over its thin poles.
    if (s < 0.9 || s > 1.2 || abs(n.z) > 0.6) return 0.0;
    float f = 34.0 + 15.0 * (s - 1.0);
    vec3 c = n * f;
    vec3 cell = floor(c);
    float best = 0.0;
    for (int i = 0; i < 8; i++) {
        vec3 o = vec3(float(i & 1), float((i >> 1) & 1), float((i >> 2) & 1));
        vec3 id = cell + o - step(fract(c), vec3(0.5));
        vec3 h = hash3(id + 71.0);
        if (h.x > 0.4) continue;
        vec3 q = c - (id + 0.15 + 0.7 * h);
        float dr = dot(q, n);
        vec3 perp = q - dr * n;
        // Head towards the star, tail away.
        float along = dr > 0.0 ? dr / 2.2 : dr * 1.4;
        float d2 = dot(perp, perp) + along * along;
        best = max(best, exp(-d2 / 0.008));
    }
    return best;
}

void main() {
    vec3 rd = primaryRay();
    vec3 ro = uCamPos;
    float jit = hash3(vec3(gl_FragCoord.xy, floor(fract(uTime * 0.37) * 4096.0))).x;

    vec3 col = vec3(0.0);
    float trans = 1.0;
    // The nebula's bounding ellipsoid, as a sphere through its long axis.
    float R = uAxes.z * uHaloR.y;
    float bq = dot(ro, rd);
    float cq = dot(ro, ro) - R * R;
    float disc = bq * bq - cq;
    float tStar = dot(uStar - ro, rd);
    float starTrans = 1.0;
    if (disc > 0.0) {
        float sq = sqrt(disc);
        float t0 = max(-bq - sq, 0.0), t1 = -bq + sq;
        float t = t0;
        float first = jit;
        for (int i = 0; i < MAX_STEPS; i++) {
            if (i >= uMaxSteps || t >= t1 || trans < 0.01) break;
            vec3 p = ro + t * rd;
            float s = length(p / uAxes);
            // Fine through the shell and its knots, coarser elsewhere.
            float dt = s > 0.82 && s < 1.25 ? 0.6 : (s < 0.82 ? 3.0 : 3.0);
            dt *= uStepScale * first;
            first = 1.0;
            vec3 pm = ro + (t + 0.5 * dt) * rd;
            float r = length(pm);
            vec3 n = pm / max(r, 1e-3);
            float sm = length(pm / uAxes);
            // The arcs are finer than a halo step: average cos(2πr/λ) over
            // the step exactly rather than sample it, or it aliases.
            float ra = length(p), rb = length(ro + (t + dt) * rd);
            float k = 6.2831853 / uArc;
            float arcs = abs(rb - ra) * k > 1e-3
                ? (sin(k * rb) - sin(k * ra)) / (k * (rb - ra))
                : cos(k * r);
            float rho = density(pm, sm, r, n, arcs);
            float he2, o3, h, n2;
            zones(sm, he2, o3, h, n2);
            // Recombination and collisionally excited lines both go as
            // density squared.
            float e = rho * rho;
            vec3 em = e * (uColHe2 * he2 + uColO3 * o3 + (uColHa + uColHb) * h + (uColN2 + uColS2) * n2);
            float ext = 0.0;
            if (uKnots > 0.0) {
                float k = knots(n, sm) * uKnots;
                // Their sunward faces are lit up in hydrogen and nitrogen as
                // the ultraviolet boils them; their dust blocks what's behind.
                em += k * (uColHa + uColN2 * 1.4) * 0.5 * smoothstep(0.92, 1.0, sm);
                ext = k * 1.3;
            }
            col += trans * em * uGain * dt;
            trans *= exp(-ext * dt);
            if (tStar > t && tStar <= t + dt) starTrans = trans;
            t += dt;
        }
    }

    // The white dwarf, and its distant red companion.
    vec3 cs = uStar - ro;
    float tc = dot(cs, rd);
    if (tc > 0.0) {
        float d2 = (dot(cs, cs) - tc * tc) / (tc * tc);
        float px = uPixelAngle * uPixelAngle;
        col += starTrans * uStarCol * (2.5 * exp(-d2 / (px * 2.0)) + 0.06 * exp(-d2 / (px * 40.0)));
    }
    vec3 cc = uCompanion - ro;
    float tcc = dot(cc, rd);
    if (tcc > 0.0) {
        float d2 = (dot(cc, cc) - tcc * tcc) / (tcc * tcc);
        col += vec3(1.0, 0.45, 0.25) * 0.5 * exp(-d2 / (uPixelAngle * uPixelAngle * 1.5));
    }
    col += trans * sky(rd);
    outColor = vec4(sane(col), 1.0);
}
`;

// ── tidal disruption ────────────────────────────────────────────────────────

// The disk's turbulence over (angle, ln r): two copies on their own seeds and
// their average round each ring, painted into `uDiskMap` once. Drawn out along
// the orbit and leaning back, the way a disk turning like this shears
// everything in it.
export const TDE_DISK_GLSL = /* glsl */ `
float tdeRings(float lr) {
    return 0.5 + 0.5 * snoise(vec3(lr * 19.0, 3.7, 1.3)) * 0.6 + 0.2 * snoise(vec3(lr * 47.0, 8.1, 2.9));
}
float tdeGas(float lr, float ang, float seed) {
    float a = ang + 2.0 * lr;
    vec3 q = vec3(cos(a) * 1.7, sin(a) * 1.7, lr * 7.0 + seed);
    float warp = fbm(q * 0.8 + 4.0, 3);
    float n = fbm(q + vec3(0.0, 0.0, 1.3 * warp), 6);
    float b = ang + 3.4 * lr;
    float fine = 1.0 - abs(fbm(vec3(cos(b) * 5.0, sin(b) * 5.0, lr * 34.0 + seed * 3.0 + 2.0 * warp), 4)) * 2.2;
    float d = smoothstep(-0.55, 0.6, n) * (0.55 + 0.6 * max(fine, 0.0));
    return d * mix(0.55, 1.15, tdeRings(lr + 0.05 * warp));
}
`;

// Threads in the stream: over where the gas came from, along the star by
// across it, so they are drawn out with it. Long ridges, knots along them.
export const FILAMENT_GLSL = /* glsl */ `
float filaments(vec2 p) {
    // Periodic along, so nothing shows at the seam.
    float a = p.x * 6.2831853;
    vec3 q = vec3(cos(a) * 3.5, sin(a) * 3.5, p.y * 5.0);
    float warp = fbm(q * 0.6, 3);
    float r1 = 1.0 - abs(snoise(vec3(q.xy * 0.45, p.y * 8.0 + 2.2 * warp))) * 1.3;
    float r2 = 1.0 - abs(snoise(vec3(q.xy * 0.8 + 3.0, p.y * 19.0 + 3.0 * warp))) * 1.4;
    float knots = 0.5 + 0.5 * snoise(vec3(q.xy * 0.9, p.y * 5.0 + 9.0));
    float n = 0.6 * max(r1, 0.0) * max(r1, 0.0) + 0.4 * max(r2, 0.0) * max(r2, 0.0);
    return clamp(n * (0.6 + 0.8 * knots), 0.0, 1.5);
}
`;

// A white dwarf's face: broad mottling, barely there.
export const STAR_FACE_GLSL = /* glsl */ `
vec3 starFace(vec3 d) {
    float warp = fbm(d * 2.0, 3);
    float n = fbm(d * 5.0 + 1.5 * warp, 5), g = fbm(d * 16.0 + 7.0, 3);
    return vec3(0.5 + 0.5 * n + 0.18 * g);
}
`;

export const TDE_FRAG = /* glsl */ `
${HEADER}

uniform sampler2D uDebris;  // utils/debrisRaster.js: Σ, ΣT, Σvx, Σvy over ln r × angle
uniform sampler2D uFrom;    // utils/debrisGpu.js: Σs, Σc, Σs², Σ·puff
uniform sampler2D uPuffs;   // the shocked gas, like uDebris but coarser
uniform float uThreads;     // 1 where the GPU could draw uFrom, 0 where it couldn't
uniform sampler2D uFilaments;
uniform vec3 uDrawn;        // 0 as the star lets go, 1 once its gas has drawn out into threads; once its edges have frayed; once only the trickle is left
uniform vec2 uLogR;         // the raster's ln r range
uniform vec2 uTurn;         // the angle at its middle, and how much of a turn it covers
uniform vec2 uPuffLogR;
uniform float uDebrisGain;
uniform float uKappa;       // the stream's opacity per unit Σ
uniform sampler2D uDisk;    // utils/viscousDisk.js by ln r: Σ, T, eccentricity x and y
uniform vec2 uDiskLogR;     // ln r at its first edge, 1 / its span
uniform float uDiskKappa;
uniform float uDiskGain;
uniform float uDiskOn;
uniform sampler2D uDiskMap; // the turbulence: angle × ln r
uniform vec2 uMapLogR;
uniform vec3 uWind;         // M each copy has been turning for, and the second's share
uniform float uBlur;        // M of orbit in one frame: what turns too fast to see smears out
uniform vec4 uStar;         // the star while it holds together: centre, then unused
uniform vec3 uStarAxis;     // its long axis, in the plane
uniform vec3 uStarSize;     // half-lengths: along that, across it, out of the plane
uniform float uStarFade;    // 1 whole, 0 gone
uniform float uStarTemp;
uniform samplerCube uStarMap;
uniform vec4 uFlash;        // where the stream strikes itself, how hard (1 is typical), how big
uniform sampler2D uPast;    // that power over the last uFan.y M, newest first
uniform vec3 uFan;          // on, M of history, speed of the gas thrown off
uniform float uFanFlow;

// The edge of the shadow without spin: rays aimed closer than this fall in.
#define B_CRIT 5.19615242

float erfApprox(float x) {
    float x2 = x * x;
    const float k = 0.147;
    float e = sqrt(1.0 - exp(-x2 * (1.2732395 + k * x2) / (1.0 + k * x2)));
    return x < 0.0 ? -e : e;
}

// Surface brightness of gas at T seen shifted by g. The hue is a blackbody's
// at gT; the brightness climbs more gently than its T⁴, or the inner disk
// would leave the rest black.
vec3 shine(float T, float g) {
    float g2 = g * g;
    return blackbody(T * g) * pow(T * 1e-4, 1.05) * g2 * g2;
}

// The same for the star and the stream it becomes, gentler still: the gas
// cools eightfold on its way out, and has to be seen all the way.
vec3 glow(float T, float g) {
    float g2 = g * g;
    return blackbody(T * g) * pow(T * 1e-4, 0.3) * g2 * g2;
}

// The raster through a cubic B-spline, in four taps. Its texels are wider than
// the stream is, and read straight between them, a stream lying at an angle
// to the grid came out in steps: stripes all the way across it.
vec4 smoothly(sampler2D map, vec2 uv) {
    vec2 size = vec2(textureSize(map, 0));
    vec2 p = uv * size - 0.5;
    vec2 f = fract(p);
    p -= f;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
    vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
    vec2 w3 = f3 / 6.0;
    vec2 g0 = w0 + w1;
    vec2 g1 = 1.0 - g0;
    vec2 a = (p - 0.5 + w1 / g0) / size;
    vec2 b = (p + 1.5 + w3 / g1) / size;
    return g0.y * (g0.x * textureLod(map, a, 0.0) + g1.x * textureLod(map, vec2(b.x, a.y), 0.0))
        + g1.y * (g0.x * textureLod(map, vec2(a.x, b.y), 0.0) + g1.x * textureLod(map, b, 0.0));
}

// Doppler shift and beaming (utils/tidalDisruption.js gives the velocity in
// coordinate time; the frame at rest here runs slow by √(1 − 2/r)), and the
// gravitational redshift climbing out.
float shift(vec2 vel, float r, vec3 dir) {
    float lapse = sqrt(max(1.0 - 2.0 / r, 1e-3));
    vec2 beta = vel / lapse;
    float b2 = min(dot(beta, beta), 0.9);
    float g = lapse * sqrt(1.0 - b2) / (1.0 - dot(beta, dir.xy));
    return clamp(g, 0.05, 4.0);
}

// How much of a Gaussian layer's column the stretch a → a + d crosses.
float through(float az, float dz, float ds, float H) {
    return abs(dz) > 1e-3 * H
        ? ds / abs(dz) * 0.5 * abs(erfApprox((az + dz) / H) - erfApprox(az / H))
        : ds * exp(-az * az / (H * H)) / (1.7724539 * H);
}

// Which ring of the leaning disk passes through m: its ln r, as the texture's u.
vec4 diskAt(vec2 m, float r, out float lean) {
    vec4 d = textureLod(uDisk, vec2((log(r) - uDiskLogR.x) * uDiskLogR.y, 0.5), 0.0);
    lean = clamp((m.x * d.z + m.y * d.w) / r, -0.6, 0.6);
    return textureLod(uDisk, vec2((log(r * (1.0 + lean)) - uDiskLogR.x) * uDiskLogR.y, 0.5), 0.0);
}

// What a pixel covers of a map laid out in angle × ln r round the hole, at m: a
// long thin patch of the plane, seen at a slant. Handed to textureGrad, so that
// fine rings average out there instead of beating against the pixels.
void footprint(vec2 m, float r, vec3 dir, int turns, out vec2 du, out vec2 dv) {
    // Wider in the pictures bent all the way round, which are squeezed thin.
    float px = length(uCamPos - vec3(m, 0.0)) * uPixelAngle * (turns > 0 ? 12.0 : 1.5);
    vec2 n = dir.xy / max(length(dir.xy), 1e-4);
    vec2 far = n * px / max(abs(dir.z), 0.03), side = vec2(-n.y, n.x) * px;
    du = vec2((m.x * far.y - m.y * far.x) / 6.2831853, dot(m, far) * uMapLogR.y) / (r * r);
    dv = vec2((m.x * side.y - m.y * side.x) / 6.2831853, dot(m, side) * uMapLogR.y) / (r * r);
}

// The gas where a ray crosses its plane, at m: its light (rgb) and what it lets
// through (a). The layers are thin, so where the ray goes through the middle is
// what it sees, and that point is exact: stepping through a thin layer instead
// met the fine threads in it at whatever points the steps fell on, and the
// picture rippled.
vec4 plane(vec2 m, float r, vec3 dir, int turns) {
    float slant = 1.0 / max(abs(dir.z), 0.16);
    float lr = log(r);
    float phi = atan(m.y, m.x);
    float tauS = 0.0, tauD = 0.0, tauF = 0.0;
    vec3 light = vec3(0.0);

    // ── the disk ──
    if (uDiskOn > 0.0 && r > 4.5) {
        float lean;
        vec4 d = diskAt(m, r, lean);
        float base = uDiskKappa * d.x * slant * smoothstep(5.2, 6.8, r) * (1.0 - 0.7 * lean);
        if (base > 1e-4) {
            float om = 1.0 / (r * sqrt(r));
            float v = (lr - uMapLogR.x) * uMapLogR.y;
            vec2 du, dv;
            footprint(m, r, dir, turns, du, dv);
            vec4 t1 = textureGrad(uDiskMap, vec2((phi - om * uWind.x) / 6.2831853, v), du, dv);
            vec4 t2 = textureGrad(uDiskMap, vec2((phi - om * uWind.y) / 6.2831853, v), du, dv);
            // What turns too far in one frame to be seen smears into its ring.
            float gas = mix(mix(0.55, t1.b, 0.4), mix(t1.r, t2.g, uWind.z), exp(-sq(om * uBlur * 1.4)));
            tauD = base * (0.3 + 1.7 * gas * gas);
            vec2 vel = vec2(-m.y, m.x) / r * inversesqrt(r);
            light += tauD * shine(d.y * (0.8 + 0.4 * gas), shift(vel, r, dir)) * uDiskGain * (0.16 + 1.7 * gas * sqrt(gas));
        }
    }

    float buried = exp(-1.5 * tauD);

    // ── the stream ──
    float round = phi - uTurn.x;
    round -= 6.2831853 * floor(round / 6.2831853 + 0.5);
    vec2 at = vec2((lr - uLogR.x) / (uLogR.y - uLogR.x), round / uTurn.y + 0.5);
    vec2 atPuff = vec2((lr - uPuffLogR.x) / (uPuffLogR.y - uPuffLogR.x), phi / 6.2831853 + 0.5);
    if (atPuff.x > 0.0 && atPuff.x < 1.0) {
        vec4 near = at.x > 0.0 && at.x < 1.0 && abs(at.y - 0.5) <= 0.5 ? textureLod(uDebris, at, 0.0) : vec4(0.0);
        // Most of the plane is empty: look before working anything out.
        if (near.r > 1e-9) {
            vec4 tex = smoothly(uDebris, at);
            float sig = max(tex.r, 1e-9);
            float T = tex.g / sig;
            float thread = 1.0, tube = 1.0, across = 0.0, sureOf = 0.0;
            if (uThreads > 0.5) {
                vec4 from = smoothly(uFrom, at) / sig;
                // Two streams in one texel: the average came from nowhere.
                float mixed = from.z - from.x * from.x - 0.003 * from.y * from.y;
                float sure = 1.0 - smoothstep(3e-4, 1.4e-3, mixed);
                across = from.y;
                sureOf = sure;
                // Smooth at first, like the star; the threads come out as it is drawn,
                // long for its width from the start, however stubby it still is.
                float f = mix(0.55, textureLod(uFilaments, vec2(from.x * mix(0.12, 1.0, uDrawn.y), from.y * 0.5 + 0.5), 0.0).r, uDrawn.x * (1.0 - 0.75 * uDrawn.z));
                // Frayed at the edges, where threads part from the rest.
                float edge = uDrawn.y * smoothstep(0.5, 1.0, abs(from.y));
                // Round in section: hottest down the middle, darker to its limbs.
                float limb = max(1.0 - 0.92 * from.y * from.y, 0.05);
                tube = mix(1.0, mix(limb, sqrt(limb), uDrawn.y), sure);
                thread = mix(1.0, (0.3 + 1.5 * f) * (1.0 - 0.9 * edge * smoothstep(0.6, 0.1, f)), sure);
            }
            // Rays are let go at uEscape: fade the debris out short of there, or it
            // ends at a hard edge wherever their last steps happened to stop.
            // Its edge is where its outermost gas is, which is smooth: the raster's own
            // last texels, this opaque, stood out as steps.
            float edged = uThreads > 0.5 ? mix(1.0, 1.0 - smoothstep(0.78, 0.97, abs(across)), sureOf) : 1.0;
            tauS = uKappa * sig * thread * slant * edged * (1.0 - smoothstep(0.85, 1.0, r / uEscape));
            // Inside the disk, the disk is what is seen.
            tauS *= buried;
            light += tauS * glow(T * (0.62 + 0.3 * tube + 0.12 * thread), shift(tex.ba / sig, r, dir)) * uDebrisGain * mix(0.5, 1.0, uDrawn.x) * (0.3 + 0.7 * thread) * tube;
        }
        if (uThreads > 0.5 && textureLod(uPuffs, atPuff, 0.0).r > 1e-10) {
            vec4 p = smoothly(uPuffs, atPuff);
            float sig = max(p.r, 1e-10), om = 1.0 / (r * sqrt(r));
            // Shocked gas is as stirred as the disk it is about to join.
            float s = textureLod(uDiskMap, vec2((phi - om * uWind.x) / 6.2831853, (lr - uMapLogR.x) * uMapLogR.y), 1.0).r;
            float s2 = textureLod(uDiskMap, vec2((phi - om * uWind.y) / 6.2831853, (lr - uMapLogR.x) * uMapLogR.y), 1.0).g;
            s = mix(0.45, mix(s, s2, uWind.z), exp(-sq(om * uBlur * 1.4)));
            float tauP = 0.12 * uKappa * sig * slant * (0.15 + 2.2 * s * s) * buried;
            tauS += tauP;
            light += tauP * glow(p.g / sig, shift(p.ba / sig, r, dir)) * uDebrisGain * (0.475 + 0.98 * s);
        }
    }

    // ── what the collision threw off, streaming away along the plane ──
    if (uFan.x > 0.0) {
        vec2 q = m - uFlash.xy;
        float dist = length(q), far = uFan.y * uFan.z;
        if (dist < far) {
            vec2 n = q / max(dist, 1e-3);
            float past = textureLod(uPast, vec2(dist / far, 0.5), 0.0).r;
            // Streaks flying straight out: noise over which way, drawn out along the way.
            float streak = textureLod(uFilaments, vec2((dist / far - uFanFlow) * 0.14, 0.5 + 0.31 * n.y + 0.14 * n.x), 0.0).r;
            float cool = pow(uFlash.w / (dist + uFlash.w), 0.5);
            tauF = 0.55 * past * cool * cool * (0.06 + 1.7 * streak * streak) * (1.0 - smoothstep(0.35, 1.0, dist / far));
            light += tauF * shine(34000.0 * cool, 1.0) * 0.5;
        }
    }
    float tau = tauS + tauD + tauF;
    if (tau < 1e-5) return vec4(0.0, 0.0, 0.0, 1.0);
    float keep = exp(-tau);
    return vec4(light / tau * (1.0 - keep), keep);
}

// Soft light off the disk's faces and the cloud round the collision, over one
// step x0 → x1. Both are smooth, so one sample a step is enough: the disk's
// layer is integrated exactly up and down (a coarse step through a thin layer
// otherwise bands), and the cloud's 1/d² exactly along the step.
vec4 haze(vec3 x0, vec3 x1, vec3 dir) {
    vec3 col = vec3(0.0);
    float tau = 0.0;
    vec3 d = x1 - x0;
    float len = length(d);
    // Where it comes nearest the disk's plane, so what it finds doesn't hang on
    // where the steps happen to fall.
    vec3 m = x0 + d * (abs(d.z) > 1e-6 ? clamp(-x0.z / d.z, 0.0, 1.0) : 0.5);
    float r = length(m.xy);
    if (uDiskOn > 0.0 && r > 4.0) {
        float H = 0.06 * r;
        if (min(abs(x0.z), abs(x1.z)) < 2.2 * H || x0.z * x1.z < 0.0) {
            vec4 dk = textureLod(uDisk, vec2((log(r) - uDiskLogR.x) * uDiskLogR.y, 0.5), 0.0);
            tau = 0.05 * uDiskKappa * dk.x * through(x0.z, d.z, len, H) * smoothstep(4.6, 7.5, r);
            col = (1.0 - exp(-tau)) * shine(dk.y, shift(vec2(-m.y, m.x) / r * inversesqrt(r), r, dir)) * uDiskGain * 0.8;
        }
    }
    if (uFan.x > 0.0) {
        vec3 q0 = x0 - vec3(uFlash.xy, 0.0), u = d / max(len, 1e-6);
        float s0 = dot(q0, u);
        float b2 = max(dot(q0, q0) - s0 * s0, 0.0);
        float core = uFlash.w * 0.32;
        float B = sqrt(b2 + core * core);
        float a = (atan((s0 + len) / B) - atan(s0 / B)) / B * core;
        // A tight, white-hot knot in a faint wider cloud (Lu & Bonnerot 2020 find
        // it close to round): steeper than 1/d² so it stays where it is.
        float fall = core * core / (b2 + core * core);
        col += blackbody(32000.0) * uFlash.z * a * (2.4 * fall + 0.05 * sqrt(fall));
    }
    return vec4(col, exp(-tau));
}

// The star while whole: an ellipsoid. The step x0 → x1 is a straight segment,
// so where it enters is a quadratic in the step's fraction; -1 if it doesn't.
vec3 starSpace(vec3 p) {
    return vec3(dot(p, uStarAxis), dot(p, vec3(-uStarAxis.y, uStarAxis.x, 0.0)), p.z) / uStarSize;
}
float hitStar(vec3 x0, vec3 x1) {
    vec3 q0 = starSpace(x0 - uStar.xyz), qd = starSpace(x1 - x0);
    float A = dot(qd, qd), B = dot(q0, qd), C = dot(q0, q0) - 1.0;
    float disc = B * B - A * C;
    if (disc < 0.0 || A < 1e-12) return -1.0;
    float t = (-B - sqrt(disc)) / A;
    return t >= 0.0 && t <= 1.0 ? t : (C < 0.0 ? 0.0 : -1.0);
}

vec3 rayAt(vec2 px) {
    vec2 ndc = (px / uResolution) * 2.0 - 1.0;
    ndc.x *= uResolution.x / uResolution.y;
    return normalize(uCamFwd + uTanHalfFov * (ndc.x * uCamRight + ndc.y * uCamUp));
}

// 1/b² of the ray, b its aim's distance from the hole; and what it needs to set off.
float launch(vec3 n, out vec3 e1, out vec3 e2, out float w, out float dw) {
    float r0 = length(uCamPos);
    e1 = uCamPos / r0;
    // The ray's direction in Kerr–Schild coordinates: kerr.js launch() at a = 0.
    float ln = dot(e1, n);
    float f = 2.0 / r0;
    float A = 1.0 - f * ln * ln;
    float k = (f * ln + sqrt(f * f * ln * ln + A * (1.0 + f))) / A;
    float vr = k * ln - f * (1.0 + k * ln);
    vec3 side = n - ln * e1;
    float sl = max(length(side), 1e-5);
    e2 = side / sl;
    w = 1.0 / r0;
    dw = -vr / (r0 * k * sl);
    return dw * dw + w * w * (1.0 - 2.0 * w);
}

vec3 trace(vec3 n) {
    vec3 x = uCamPos;
    vec3 col = vec3(0.0);
    float trans = 1.0;
    bool escaped = false;
    vec2 glowBest = vec2(1e9, 0.0);

    // Round a hole that doesn't spin a ray stays in one plane, where w = 1/r
    // against the angle φ it has swept is w'' = 3w² − w, exactly
    // (utils/kerr.js traceMino() at a = 0, with J times its clock for φ).
    vec3 e1, e2;
    float w, dw;
    launch(n, e1, e2, w, dw);
    float phi = 0.0;
    // Its plane goes through the hole, so it meets the equator, where the gas
    // is, at angles known from the start: half a turn apart.
    float next = atan(-e1.z, e2.z);
    if (next <= 1e-4) next += 3.14159265;
    int turns = 0;

    for (int i = 0; i < MAX_STEPS; i++) {
        if (i >= uMaxSteps) { escaped = true; break; }
        if (w > 0.495) break;
        if (dw < 0.0 && w * uEscape < 1.0) { escaped = true; break; }

        // Never so long that a ray aimed straight at the hole skips it.
        float h = min(uStepScale / (1.0 + 2.0 * w), (0.4 * w + 0.004) / abs(dw));
        float was = w, dwas = dw * h;
        float f1 = w * (3.0 * w - 1.0);
        float w2 = w + 0.5 * h * dw + 0.125 * h * h * f1;
        float f2 = w2 * (3.0 * w2 - 1.0);
        float w3 = w + h * dw + 0.5 * h * h * f2;
        float f3 = w3 * (3.0 * w3 - 1.0);
        w += h * dw + (h * h / 6.0) * (f1 + 2.0 * f2);
        dw += (h / 6.0) * (f1 + 4.0 * f2 + f3);
        phi += h;
        vec3 xn = (cos(phi) * e1 + sin(phi) * e2) / max(w, 2e-4);
        vec3 dir = normalize(x - xn);

        if (uStarFade > 0.0) {
            // How close the ray comes to the star, in its own radii: it gets a
            // tight glare, since a point of light this hot would.
            vec3 sd = xn - x;
            vec3 s0 = starSpace(x - uStar.xyz), s1 = starSpace(sd);
            float near = length(s0 + clamp(-dot(s0, s1) / max(dot(s1, s1), 1e-12), 0.0, 1.0) * s1);
            if (near < glowBest.x) glowBest = vec2(near, trans);
            float th = hitStar(x, xn);
            if (th >= 0.0) {
                vec3 q = starSpace(mix(x, xn, th) - uStar.xyz);
                vec3 nw = normalize(q.x / uStarSize.x * uStarAxis + q.y / uStarSize.y * vec3(-uStarAxis.y, uStarAxis.x, 0.0)
                    + vec3(0.0, 0.0, q.z / uStarSize.z));
                float mu = clamp(dot(nw, dir), 0.0, 1.0);
                // Limb darkening, quadratic, as a hot white dwarf's; redder there too.
                float limb = 1.0 - 0.55 * (1.0 - mu) - 0.2 * sq(1.0 - mu);
                float face = textureLod(uStarMap, q, 0.0).r;
                float T = uStarTemp * mix(0.8, 1.0, limb) * (0.86 + 0.28 * face);
                col += trans * uStarFade * glow(T, 1.0) * uDebrisGain * 0.8 * limb * (0.55 + 0.9 * face);
                trans *= 1.0 - uStarFade;
                if (trans < 0.004) break;
            }
        }
        if (uDiskOn + uFan.x > 0.0) {
            vec4 g = haze(x, xn, dir);
            col += trans * g.rgb;
            trans *= g.a;
        }
        if (phi >= next) {
            // 1/r there, on the cubic through the step's ends.
            float t = clamp((next - phi + h) / h, 0.0, 1.0);
            float dnow = dw * h, gap = w - was;
            float wc = was + t * (dwas + t * (3.0 * gap - 2.0 * dwas - dnow + t * (dwas + dnow - 2.0 * gap)));
            float dwc = (dwas + t * (2.0 * (3.0 * gap - 2.0 * dwas - dnow) + t * 3.0 * (dwas + dnow - 2.0 * gap))) / h;
            if (wc > 2e-4 && wc < 0.49) {
                float c = cos(next), sn = sin(next);
                vec3 out1 = c * e1 + sn * e2;
                vec4 g = plane(out1.xy / wc, 1.0 / wc, normalize(out1 * dwc - (c * e2 - sn * e1) * wc), turns);
                col += trans * g.rgb;
                trans *= g.a;
            }
            next += 3.14159265;
            turns++;
        }
        if (trans < 0.004) break;
        x = xn;
    }

    if (uStarFade > 0.0) {
        float q = max(glowBest.x - 1.0, 0.0);
        col += uStarFade * glowBest.y * blackbody(uStarTemp) * (0.3 * exp(-q * 5.0) + 0.05 * exp(-q * 1.1));
    }
    if (escaped && trans > 0.004) {
        // The rest of the way out to w = 0, all but harmonic from here.
        phi += atan(w, -dw);
        col += trans * sky(cos(phi) * e1 + sin(phi) * e2);
    }
    return col;
}

void main() {
    vec3 e1, e2;
    float w, dw;
    vec3 n = rayAt(gl_FragCoord.xy);
    float b = inversesqrt(max(launch(n, e1, e2, w, dw), 1e-12));
    vec3 col = trace(n);
    // The photon ring: every turn a ray makes round the hole squeezes the
    // picture by e^π, so the second image of the disk is thinner than a pixel
    // and one ray per pixel catches it in dots. Where a pixel straddles it,
    // average several across it.
    float per = length(uCamPos) * uPixelAngle;
    if (abs(b - B_CRIT - 0.4 * per) < 2.0 * per) {
        // Straight away from the hole on the screen.
        vec2 out2 = vec2(dot(e2, uCamRight), dot(e2, uCamUp));
        out2 /= max(length(out2), 1e-5);
        for (int k = 0; k < 5; k++) col += trace(rayAt(gl_FragCoord.xy + out2 * ((float(k) + 0.5) / 5.0 - 0.5)));
        col /= 6.0;
    }
    outColor = vec4(sane(col), 1.0);
}
`;

export const EXOTIC_FRAGS = {
    wormhole: WORMHOLE_FRAG,
    'neutron-star': NEUTRON_FRAG,
    binary: BINARY_FRAG,
    roche: ROCHE_FRAG,
    'hl-tau': PROTODISK_FRAG,
    wr104: PINWHEEL_FRAG,
    ring: NEBULA_FRAG,
    tde: TDE_FRAG,
};
