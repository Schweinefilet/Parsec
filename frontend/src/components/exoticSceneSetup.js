import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { damp } from '../utils/gargantuaCamera';
import { THROAT } from '../utils/wormhole';
import { surfaceRedshift, visibleFraction, hotRegions, J0030, DEFAULT_RADIUS, KM_PER_M } from '../utils/neutronStar';
import {
    START_SEPARATION, MERGE_SEPARATION, REMNANT_MASS, petersSeparation, petersMergeTime,
    orbitalOmega, holePositions, gwFrequency, SECONDS_PER_M_SUN,
} from '../utils/binaryHole';
import {
    masses, positions, l1Point, rochePotential, rocheGradient, lobeRadius, streamPath,
    diskOuterRadius, eggletonRadius, accretorAzimuth,
} from '../utils/roche';
import { STREAM_POINTS, PINWHEEL_DUST_FRAG } from '../utils/exoticShaders';
import { FULLSCREEN_VERT } from '../utils/gargantuaShaders';
import { HL_TAU, GAPS, PLANETS, planetPosition, gasAspect } from '../utils/protoplanetaryDisk';
import {
    WR104, CLUMP_PERIODS, SHELL_WIDTH, DUST_OPACITY, outflowAuPerDay, armSpacing, dustOnset, shockHalfAngle, shockBow,
    coneTrail, starPositions, dustTemperature, kBandPlanck, midInfrared, marchDust,
} from '../utils/pinwheel';
import {
    RING, SHELL, HALO, ARCSEC_KAU, paletteColours,
} from '../utils/planetaryNebula';
import { blackbodyRGB } from '../utils/blackbody';
import {
    mostBoundPeriod,
    TDE, STAR_RADIUS, FREE, M_SECONDS, M_KM, createEvent, stepEvent, debrisBudget, debrisShape, tidalStretch,
} from '../utils/tidalDisruption';
import { diskHeat } from '../utils/viscousDisk';
import { RASTER, GPU_RASTER, PUFF_RASTER, createRaster, collectCapsules, fitRaster, rasterizeDebris } from '../utils/debrisRaster';
import { canRasterizeOnGpu, createGpuRaster } from '../utils/debrisGpu';
import {
    HOLD_SECONDS, beatOf, clockRate, clockEase, phaseOf, createDirector,
} from '../utils/tdeDirector';

// Each /exotic object's own uniforms, and what it does every frame: the
// physics clock, the moving parts, the readouts. Exotic3D.jsx owns the
// renderer, the camera and the passes; this is the part that differs.
//
// `update` gets { dt, s (settings), u (the uniforms), frame, cam } and
// returns the readouts for the page, or null. It also returns `skyTurn` when
// the scene turns its sky (the Roche system orbits; the camera does not).

const GW_SOLAR_MASSES = 65; // a GW150914-sized pair, for the readout
// J0030 turns 205 times a second; one turn every few seconds shows it.
const SPIN_SECONDS = 4;
const ORBIT_SECONDS = 26; // one turn of the Roche binary, real seconds
const INSPIRAL_SECONDS = 38;
const MERGED_HOLD = 7;

function wormhole() {
    const otherRot = new THREE.Matrix3().setFromMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.6, 1.9, 0.3, 'XYZ')),
    );
    const uniforms = {
        uThroat: { value: THROAT },
        uCamL: { value: 10 },
        uOtherRot: { value: otherRot },
        // Behind the throat as the camera first sees it.
        uGalaxyDir: { value: new THREE.Vector3(-Math.cos(0.3), -Math.sin(0.3), -0.12).normalize() },
    };
    const update = ({ u, cam }) => {
        u.uCamL.value = cam.dist;
        u.uEscape.value = Math.max(Math.abs(cam.dist) * 1.5, 60 * THROAT);
        return { l: cam.dist };
    };
    return { uniforms, update };
}

function neutronStar() {
    const spots = hotRegions();
    const uniforms = {
        uSpin: { value: 0 },
        uRadius: { value: DEFAULT_RADIUS },
        uRedshift: { value: surfaceRedshift(DEFAULT_RADIUS) },
        uPhase: { value: 0 },
        uSurfTemp: { value: J0030.surfaceTemp },
        uHotTemp: { value: J0030.spotTemp },
        uSpotA: { value: new THREE.Vector3(...spots.st) },
        uSpotB: { value: new THREE.Vector3(...spots.pst) },
        uSpotBIn: { value: new THREE.Vector3(...spots.pstInner) },
        uSpotRadii: { value: new THREE.Vector3(J0030.st.radius, J0030.pst.radius, J0030.pst.innerRadius) },
        uBeamA: { value: new THREE.Vector3() },
        uBeamB: { value: new THREE.Vector3() },
        uBeams: { value: 1 },
        uGrid: { value: 0 },
    };
    // Turn a star-frame vector by the spin phase, into the scene's frame.
    const turn = (v, ph, out) => out.set(
        Math.cos(ph) * v[0] - Math.sin(ph) * v[1],
        Math.sin(ph) * v[0] + Math.cos(ph) * v[1],
        v[2],
    );
    let t = 0;
    let radius = DEFAULT_RADIUS;
    let beams = 1;
    let grid = 0;
    let frac = visibleFraction(radius);
    const update = ({ dt, s, u, cam }) => {
        t += dt;
        const r = damp(radius, s.radius, 3, dt);
        if (Math.abs(r - radius) > 1e-4) frac = visibleFraction(r);
        radius = r;
        beams = damp(beams, s.pulsar ? 1 : 0, 3, dt);
        grid = damp(grid, s.grid ? 1 : 0, 4, dt);
        const phase = (2 * Math.PI * t) / SPIN_SECONDS;
        u.uRadius.value = radius;
        u.uRedshift.value = surfaceRedshift(radius);
        u.uPhase.value = phase;
        turn(spots.st, phase, u.uBeamA.value);
        turn(spots.pst, phase, u.uBeamB.value);
        u.uBeams.value = beams;
        u.uGrid.value = grid;
        u.uEscape.value = Math.max(cam.dist * 1.4, 60);
        return {
            radius, km: radius * KM_PER_M, visible: frac,
            redshift: surfaceRedshift(radius),
        };
    };
    return { uniforms, update };
}

function binary() {
    const uniforms = {
        uHole1: { value: new THREE.Vector4(5, 0, 0, 0.5) },
        uHole2: { value: new THREE.Vector4(-5, 0, 0, 0.5) },
        uDisk: { value: 1 },
        uDiskIn: { value: 2.1 * START_SEPARATION },
        uDiskOut: { value: 4.4 * START_SEPARATION },
        uDiskTemp: { value: 4200 },
    };
    const m1 = 0.5, m2 = 0.5;
    const T = petersMergeTime(START_SEPARATION, m1, m2);
    // Sim time (in M) per real second, so the inspiral takes INSPIRAL_SECONDS.
    const rate = T / INSPIRAL_SECONDS;
    let tSim = 0;
    let held = START_SEPARATION;
    let phase = 0;
    let merged = null; // seconds since the merger
    let disk = 1;
    let diskTime = 0;
    const update = ({ dt, s, u, cam }) => {
        disk = damp(disk, s.disk ? 1 : 0, 3, dt);
        u.uDisk.value = disk;
        diskTime += dt * rate;
        u.uTime.value = diskTime;
        u.uEscape.value = Math.max(cam.dist * 1.4, 90);

        if (merged != null) {
            merged += dt;
            if (merged > MERGED_HOLD) { merged = null; tSim = 0; held = START_SEPARATION; }
        }
        if (merged != null) {
            u.uHole1.value.set(0, 0, 0, REMNANT_MASS);
            u.uHole2.value.set(1e4, 0, 0, 0);
            return { merged: true, separation: 0, gw: null, toMerge: 0 };
        }

        let a;
        if (s.hold) {
            a = held;
        } else {
            tSim += dt * rate;
            a = petersSeparation(tSim, START_SEPARATION, m1, m2);
            held = a;
        }
        if (a <= MERGE_SEPARATION) {
            merged = 0;
            return { merged: true, separation: 0, gw: null, toMerge: 0 };
        }
        phase += dt * rate * orbitalOmega(a);
        const [h1, h2] = holePositions(a, phase, m1, m2);
        u.uHole1.value.set(h1.c[0], h1.c[1], h1.c[2], h1.m);
        u.uHole2.value.set(h2.c[0], h2.c[1], h2.c[2], h2.m);
        const left = petersMergeTime(a, m1, m2) - petersMergeTime(MERGE_SEPARATION, m1, m2);
        return {
            merged: false, separation: a,
            gw: gwFrequency(a, GW_SOLAR_MASSES),
            toMerge: left * SECONDS_PER_M_SUN * GW_SOLAR_MASSES,
        };
    };
    return { uniforms, update };
}

function rocheSystem() {
    const uniforms = {
        uMd: { value: 0.3 }, uMa: { value: 0.7 },
        uXd: { value: 0.7 }, uXa: { value: -0.3 },
        uXL1: { value: 0 }, uPhiL1: { value: -1.5 },
        uBound: { value: 0.3 }, uGPole: { value: 1 },
        uDonorTemp: { value: 4800 },
        uStream: { value: Array.from({ length: STREAM_POINTS }, () => new THREE.Vector3()) },
        uStreamWidth: { value: 0.014 },
        // Where the disk is cut off: the real inner edge is a hundred
        // thousand times smaller, and stands in for the point glare.
        uDiskIn: { value: 0.003 },
        uDiskOut: { value: 0.25 },
        // A cool outer disk, T ∝ r^−3/4 inward from here to the white-hot middle.
        uDiskTemp: { value: 4200 },
        uDiskHR: { value: 0.07 },
        uSpotPhi: { value: 1 },
        uIrrTemp: { value: 5400 },
    };
    let q = null;
    let info = null;
    let orbit = 0;
    let time = 0;
    const rebuild = (nq) => {
        q = nq;
        const { md, ma } = masses(q);
        const { xd, xa } = positions(q);
        const lx = l1Point(q);
        const phiL1 = rochePotential(lx, 0, 0, q);
        const back = lobeRadius([1, 0, 0], q, phiL1);
        const gp = Math.hypot(...rocheGradient(xd + back, 0, 0, q));
        const rd = diskOuterRadius(q);
        const { points } = streamPath(q, { count: STREAM_POINTS, rStop: rd });
        uniforms.uMd.value = md;
        uniforms.uMa.value = ma;
        uniforms.uXd.value = xd;
        uniforms.uXa.value = xa;
        uniforms.uXL1.value = lx;
        uniforms.uPhiL1.value = phiL1;
        uniforms.uBound.value = (xd - lx) * 1.01;
        uniforms.uGPole.value = gp;
        uniforms.uDiskOut.value = rd;
        points.forEach((p, i) => uniforms.uStream.value[i].set(p[0], p[1], p[2]));
        const end = points[points.length - 1];
        uniforms.uSpotPhi.value = accretorAzimuth(end[0], end[1], q);
        info = { q, l1: lx - xa, lobe: eggletonRadius(q), disk: rd };
    };
    const update = ({ dt, s, u }) => {
        if (s.q !== q) rebuild(s.q);
        u.uDonorTemp.value = damp(u.uDonorTemp.value, s.donorTemp, 3, dt);
        orbit += (dt * 2 * Math.PI) / ORBIT_SECONDS;
        time += dt;
        u.uTime.value = time;
        return { ...info, skyTurn: orbit };
    };
    return { uniforms, update };
}

// Years of the disk's life per real second: the inner planet laps the star
// in about nine seconds.
const HL_TAU_YEARS_PER_SECOND = 4;

function hlTau() {
    const FWHM = 2 * Math.sqrt(2 * Math.log(2));
    const uniforms = {
        uGaps: { value: GAPS.map((g) => new THREE.Vector3(g.r, g.width / FWHM, g.depth)) },
        uOuter: { value: HL_TAU.outerRadius },
        uPlanets: { value: PLANETS.map(() => new THREE.Vector4()) },
        uPlanetQ: { value: PLANETS.map((p) => p.q) },
        uPlanetOn: { value: 1 },
        uView: { value: 0 },
        uJet: { value: 1 },
        uStarTemp: { value: HL_TAU.starTemp },
    };
    let years = 0;
    let first = true;
    const update = ({ dt, s, u, cam }) => {
        years += dt * HL_TAU_YEARS_PER_SECOND;
        u.uTime.value = years;
        const view = s.view === 'visible' ? 1 : 0;
        u.uView.value = first ? view : damp(u.uView.value, view, 2.5, dt);
        u.uPlanetOn.value = damp(u.uPlanetOn.value, s.planets ? 1 : 0, 3, dt);
        u.uJet.value = damp(u.uJet.value, s.jet ? 1 : 0, 3, dt);
        first = false;
        PLANETS.forEach((p, i) => {
            const [x, y, z] = planetPosition(p, years);
            u.uPlanets.value[i].set(x, y, z, gasAspect(p.r));
        });
        return { years, au: Math.abs(cam.dist) };
    };
    return { uniforms, update };
}

// Real seconds an orbit takes, close in among the stars and out where the
// whole spiral shows: in close, at the far pace, the winds would only flicker.
const WR104_ORBIT_SECONDS = { near: 80, far: 20 };
// A weak O/B wind: about the cone the images suggest (Tuthill et al. 2008).
const WR104_ETA = 0.01;
// Inside this many AU the camera is in the engine room, and the winds, the
// shock and the stars' discs are drawn.
const ENGINE_FROM = 260;
const GLOW_BINS = 512;
// The dust is soft: it is marched on a coarser grid, a ray per CSS pixel and
// never more than this many, and scaled up under the stars.
const DUST_PIXELS = 0.44e6;
// From the side, or in among the stars, a ray goes through many times more of it,
// and all of it is softer: fewer rays do. In two sizes, not by degrees, since
// each change is a new texture; and not back at the angle it changed at.
let fewer = false;
const dustShare = ({ x, y, z }) => {
    const far = Math.hypot(x, y, z), up = Math.abs(z) / Math.max(far, 1e-6);
    if (far < 200 || up < 0.72) fewer = true;
    else if (far > 230 && up > 0.78) fewer = false;
    return fewer ? 0.6 : 1;
};

function wr104() {
    const P = WR104.periodDays;
    const rMax = dustOnset() + 16 * armSpacing();
    // What dust at r shines with in each band, by ln r.
    const glow = new Float32Array(GLOW_BINS * 4);
    const lnR = [Math.log(dustOnset() * 0.7), Math.log(rMax)];
    for (let i = 0; i < GLOW_BINS; i++) {
        const r = Math.exp(lnR[0] + ((i + 0.5) / GLOW_BINS) * (lnR[1] - lnR[0]));
        glow.set([...midInfrared(r), kBandPlanck(dustTemperature(r))], i * 4);
    }
    const glowTex = new THREE.DataTexture(glow, GLOW_BINS, 1, THREE.RGBAFormat, THREE.FloatType);
    glowTex.needsUpdate = true;
    const uniforms = {
        uTheta: { value: shockHalfAngle(WR104_ETA) },
        uWidth: { value: SHELL_WIDTH },
        uV: { value: outflowAuPerDay() },
        uPeriod: { value: P },
        uSkew: { value: coneTrail() },
        uR0: { value: dustOnset() },
        uRMax: { value: rMax },
        uDays: { value: 0 },
        uStarA: { value: new THREE.Vector3() },
        uStarB: { value: new THREE.Vector3() },
        uStarDim: { value: 1 },
        uOpacity: { value: DUST_OPACITY },
        uGlow: { value: glowTex },
        uGlowR: { value: new THREE.Vector2(lnR[0], 1 / (lnR[1] - lnR[0])) },
        uKeck: { value: 0 },
        uEngine: { value: 0 },
        uNose: { value: new THREE.Vector3() },
        uDust: { value: null },
        uDustPixel: { value: 0.001 },
    };
    // The half of the picture that is dust, on its own smaller target.
    const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false,
        magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter,
    });
    uniforms.uDust.value = target.texture;
    const size = { value: new THREE.Vector2(1, 1) };
    let quad = null;

    let days = 0;
    let theta = uniforms.uTheta.value;
    let eta = WR104_ETA;
    let keck = null;
    const update = ({ dt, s, u, cam }) => {
        const out = Math.min(Math.max(Math.log(Math.abs(cam.dist) / 20) / Math.log(60), 0), 1);
        const pace = Math.exp(Math.log(WR104_ORBIT_SECONDS.near) * (1 - out) + Math.log(WR104_ORBIT_SECONDS.far) * out);
        // The spiral repeats every orbit and its clumps every CLUMP_PERIODS, so
        // the clock wraps: small numbers for the GPU's floats. (uDays − r/v
        // going negative is fine.)
        days = (days + (dt * P) / pace) % (P * CLUMP_PERIODS);
        u.uTime.value += dt;
        u.uDays.value = days;
        theta = damp(theta, shockHalfAngle(s.eta), 3, dt);
        eta = Math.exp(damp(Math.log(eta), Math.log(s.eta), 3, dt));
        u.uTheta.value = theta;
        // A wider cone, a proportionally thicker shell.
        u.uWidth.value = SHELL_WIDTH * Math.max(theta / shockHalfAngle(WR104_ETA), 0.6);
        const [a, b] = starPositions(days);
        u.uStarA.value.set(...a);
        u.uStarB.value.set(...b);
        const bow = shockBow(eta, theta);
        u.uNose.value.set(bow.nose, bow.curve, 1 / Math.tan(theta));
        const want = s.view === 'keck' ? 1 : 0;
        keck = keck == null ? want : damp(keck, want, 4, dt);
        u.uKeck.value = keck;
        const x = Math.min(Math.max((Math.log(ENGINE_FROM) - Math.log(Math.abs(cam.dist))) / 1.4, 0), 1);
        u.uEngine.value = x * x * (3 - 2 * x);
        return {
            spacing: armSpacing(), cone: (2 * theta * 180) / Math.PI, day: days % P, period: P,
            au: Math.abs(cam.dist), turns: (rMax - dustOnset()) / armSpacing(),
        };
    };
    const before = (renderer, { u, q }) => {
        const { x: w, y: h } = u.uResolution.value;
        // One dust ray per CSS pixel, scaled by the quality level the same way.
        const scale = Math.min(1 / Math.max(renderer.getPixelRatio(), 1), Math.sqrt((DUST_PIXELS * dustShare(u.uCamPos.value) * q.scale) / (w * h)), 1);
        const dw = Math.max(1, Math.round(w * scale)), dh = Math.max(1, Math.round(h * scale));
        if (size.value.x !== dw || size.value.y !== dh) {
            size.value.set(dw, dh);
            target.setSize(dw, dh);
        }
        u.uDustPixel.value = (u.uPixelAngle.value * h) / dh;
        if (!quad) {
            quad = new FullScreenQuad(new THREE.ShaderMaterial({
                glslVersion: THREE.GLSL3, uniforms: { ...u, uDust: { value: null }, uResolution: size },
                vertexShader: FULLSCREEN_VERT, fragmentShader: PINWHEEL_DUST_FRAG, depthTest: false, depthWrite: false,
            }));
        }
        // How much of the stars' light gets out along the line to the camera.
        const [ox, oy, oz] = u.uCamPos.value.toArray();
        const far = Math.hypot(ox, oy, oz) || 1;
        const { tau } = marchDust([ox, oy, oz], [-ox / far, -oy / far, -oz / far], u.uDays.value, {
            theta, width: u.uWidth.value, skew: uniforms.uSkew.value, rMax, to: far, step: 0.8,
        });
        u.uStarDim.value = Math.exp(-Math.min(tau, 20));
        renderer.setRenderTarget(target);
        quad.render(renderer);
    };
    return {
        uniforms, update, before,
        dispose: () => {
            quad?.material.dispose();
            quad?.dispose();
            target.dispose();
            glowTex.dispose();
        },
    };
}

const RING_ARC_KAU = (280 * 30 * 3.15576e7) / 1.495978707e11;

function ringNebula() {
    const cols = {};
    const colour = (palette) => paletteColours(palette);
    const start = colour('eye');
    for (const id of Object.keys(start)) cols[id] = new THREE.Vector3(...start[id]);
    // The star is 2" from the shell's centre, in the plane of the sky.
    const off = RING.starOffsetArcsec * ARCSEC_KAU;
    const uniforms = {
        uAxes: { value: new THREE.Vector3(SHELL.a, SHELL.b, SHELL.c) },
        uThick: { value: SHELL.thickness },
        uHaloR: { value: new THREE.Vector2(HALO.inner, HALO.outer) },
        uHaloDens: { value: HALO.density },
        uArc: { value: RING_ARC_KAU },
        uColHe2: { value: cols.he2 },
        uColHb: { value: cols.hb },
        uColO3: { value: cols.o3 },
        uColHa: { value: cols.ha },
        uColN2: { value: cols.n2 },
        uColS2: { value: cols.s2 },
        uStar: { value: new THREE.Vector3(off * 0.8, -off * 0.6, 0) },
        uStarCol: { value: new THREE.Vector3(...blackbodyRGB(RING.starTemp)) },
        uCompanion: { value: new THREE.Vector3(RING.companionAu / 1000 * 0.7, RING.companionAu / 1000 * 0.7, 2) },
        uKnots: { value: 1 },
        uGain: { value: 0.05 },
    };
    const info = { temp: RING.starTemp, age: RING.ageYears };
    let palette = 'eye';
    let target = start;
    const update = ({ dt, s, u, cam }) => {
        u.uTime.value += dt;
        if (s.palette !== palette) {
            palette = s.palette;
            target = colour(palette);
        }
        // Ease each line's colour to the palette's.
        for (const id of Object.keys(cols)) {
            const c = cols[id];
            const g = target[id];
            c.set(damp(c.x, g[0], 3, dt), damp(c.y, g[1], 3, dt), damp(c.z, g[2], 3, dt));
        }
        u.uKnots.value = damp(u.uKnots.value, s.knots ? 1 : 0, 3, dt);
        return { ...info, kau: Math.abs(cam.dist) };
    };
    return { uniforms, update };
}

// The fade out at the end of a run, in seconds.
const TDE_FADE = 1.6;
// The disk's temperature for utils/viscousDisk.js diskHeat(): about 13,500 K at
// its hottest. A display mapping, and the credit says so; the shape is real,
// but a disk round this hole would really peak in X-rays.
const DISK_KELVIN = 4.3e6;
// One copy of the disk's turbulence is wound up for this long, in real seconds,
// before it has faded into the other.
const WIND_SECONDS = 3.6;
const SWIRL_RATE = 260;
const STREAM_KAPPA = 5e5;
const PERIOD = mostBoundPeriod();
// The gas the collision throws off: how fast (of light), and how long it is drawn for (M).
const FAN_SPEED = 0.085;
const FAN_PAST = 1500;
const PAST_BINS = 64;

function dataRow(width) {
    const tex = new THREE.DataTexture(new Float32Array(width * 4), width, 1, THREE.RGBAFormat, THREE.FloatType);
    return tex;
}

function tde(gl) {
    const onGpu = canRasterizeOnGpu(gl);
    const list = { data: new Float32Array(0), count: 0 };
    // Float textures filter smoothly only with this extension; most desktop
    // GPUs have it.
    const linear = onGpu || gl?.extensions?.has?.('OES_texture_float_linear') ? THREE.LinearFilter : THREE.NearestFilter;
    const R = onGpu ? null : createRaster(RASTER);
    const G = onGpu ? createGpuRaster(GPU_RASTER) : null;
    const puffs = { data: new Float32Array(0), count: 0 };
    const Gp = onGpu ? createGpuRaster(PUFF_RASTER) : null;
    const cpuTex = R && new THREE.DataTexture(R.data, R.width, R.height, THREE.RGBAFormat, THREE.FloatType);
    if (cpuTex) {
        cpuTex.wrapS = THREE.ClampToEdgeWrapping;
        cpuTex.wrapT = THREE.RepeatWrapping;
    }
    const probe = createEvent(1.5);
    const diskTex = dataRow(probe.disk.n);
    const pastTex = dataRow(PAST_BINS);
    for (const t of [cpuTex, diskTex, pastTex]) {
        if (!t) continue;
        t.magFilter = linear;
        t.minFilter = linear;
        t.needsUpdate = true;
    }
    const grid = G ? GPU_RASTER : RASTER;
    const uniforms = {
        uDebris: { value: G ? G.gas : cpuTex },
        uFrom: { value: G ? G.from : cpuTex },
        uPuffs: { value: Gp ? Gp.gas : cpuTex },
        uThreads: { value: G ? 1 : 0 },
        uDrawn: { value: new THREE.Vector3() },
        uLogR: { value: new THREE.Vector2(Math.log(grid.rMin), Math.log(grid.rMax)) },
        uTurn: { value: new THREE.Vector2(0, 2 * Math.PI) },
        uPuffLogR: { value: new THREE.Vector2(Math.log(PUFF_RASTER.rMin), Math.log(PUFF_RASTER.rMax)) },
        uDebrisGain: { value: 0.9 },
        uKappa: { value: STREAM_KAPPA },
        uDisk: { value: diskTex },
        uDiskLogR: { value: new THREE.Vector2(probe.disk.lnIn, 1 / (probe.disk.n * probe.disk.dLn)) },
        uDiskKappa: { value: 2.6e5 },
        uDiskGain: { value: 0.72 },
        uDiskOn: { value: 0 },
        uWind: { value: new THREE.Vector3() },
        uBlur: { value: 0 },
        uStar: { value: new THREE.Vector4() },
        uStarAxis: { value: new THREE.Vector3(1, 0, 0) },
        uStarSize: { value: new THREE.Vector3(1, 1, 1) },
        uStarFade: { value: 1 },
        uStarTemp: { value: TDE.starTemp },
        uFlash: { value: new THREE.Vector4(0, 0, 0, 1) },
        uPast: { value: pastTex },
        uFan: { value: new THREE.Vector3(0, FAN_PAST, FAN_SPEED) },
        uFanFlow: { value: 0 },
    };
    const director = createDirector();
    const smooth = (x) => { const t = Math.min(Math.max(x, 0), 1); return t * t * (3 - 2 * t); };
    let ev = null;
    let beta = null;
    let shown = 0; // real seconds of this run
    let ending = null; // real seconds into the fade-out
    let rate = 0;
    let phase = 'approach';
    let drawn = false; // is there debris in the raster
    let wind = 0; // the turbulence's cycle, 0..1
    const wound = [0, 0]; // M each copy has turned
    let past = []; // [time, power] of the collision
    const restart = (b) => {
        beta = b;
        ev = createEvent(b);
        shown = 0;
        ending = null;
        rate = clockRate(ev);
        phase = 'approach';
        past = [];
        director.reset();
    };

    const writeDisk = () => {
        const D = ev.disk, d = diskTex.image.data;
        for (let i = 0; i < D.n; i++) {
            const m = D.mass[i];
            d[4 * i] = m / D.area[i];
            d[4 * i + 1] = Math.max(DISK_KELVIN * diskHeat(D, i), 900);
            d[4 * i + 2] = m > 1e-12 ? D.ex[i] / m : 0;
            d[4 * i + 3] = m > 1e-12 ? D.ey[i] / m : 0;
        }
        diskTex.needsUpdate = true;
    };
    const writePast = (typical) => {
        const d = pastTex.image.data;
        let j = past.length - 1;
        for (let b = 0; b < PAST_BINS; b++) {
            const when = ev.time - ((b + 0.5) / PAST_BINS) * FAN_PAST;
            while (j > 0 && past[j - 1][0] >= when) j--;
            d[4 * b] = j >= 0 && past[j][0] >= when ? Math.min(past[j][1] / typical, 3) : 0;
        }
        pastTex.needsUpdate = true;
        while (past.length && past[0][0] < ev.time - 1.2 * FAN_PAST) past.shift();
    };

    const update = ({ dt, s, u, cam, camR, shot }) => {
        if (s.beta !== beta || s.replay !== update.replay) {
            update.replay = s.replay;
            restart(s.beta);
        }
        shown += dt;
        const beat = beatOf(ev);
        const goal = clockRate(ev, beat);
        rate = goal * Math.exp(Math.log(rate / goal) * Math.exp(-clockEase(beat) * dt));
        // In chunks, so no particle's step outruns its own orbit. The first
        // moments after the tear in small ones: the stream changes shape fast.
        let left = rate * dt;
        while (left > 0) {
            const h = Math.min(left, ev.released == null ? 4 : 40);
            stepEvent(ev, h);
            left -= h;
            if (ev.flash.since != null) past.push([ev.time, ev.flash.power]);
        }
        u.uTime.value = ev.time;
        const elapsed = ev.released == null ? 0 : ev.time - ev.released;
        // Late debris is a trickle beside the disk, its stream no wider than before:
        // at the first debris's opacity it was a bright scratch across the disk.
        const late = smooth((elapsed / PERIOD - 1.02) / 0.42);
        u.uKappa.value = STREAM_KAPPA * (1 - 0.975 * late);
        u.uDrawn.value.set(smooth((elapsed / PERIOD - 0.004) / 0.1), smooth((elapsed / PERIOD - 0.78) / 0.3), late);
        phase = phaseOf(ev, phase);
        const budget = debrisBudget(ev);
        if (ending == null && director.held > HOLD_SECONDS) ending = 0;
        // In from black at the start of a run, out to it at the end.
        let fade = smooth(shown / 0.9);
        if (ending != null) {
            ending += dt;
            fade = Math.max(0, 1 - ending / TDE_FADE);
            if (ending > TDE_FADE + 0.3) { restart(beta); fade = 0; }
        }

        // The star, while whole; and while it comes apart, the debris's own
        // shape, fading as it draws out into a stream of the same light.
        let star;
        if (ev.released == null) {
            const [x, y] = ev.cm, r = Math.hypot(x, y), st = tidalStretch(r, ev.rt);
            star = { x, y, ang: Math.atan2(y, x), long: STAR_RADIUS * st, wide: STAR_RADIUS / Math.sqrt(st), fade: 1 };
        } else {
            star = elapsed < 400 ? debrisShape(ev) : { x: 0, y: 0, ang: 0, long: 1, wide: 0 };
            star.fade = elapsed < 400 ? 1 - smooth((star.long / Math.max(star.wide, 1e-3) - 2.8) / 5) : 0;
        }
        const high = STAR_RADIUS / Math.sqrt(tidalStretch(ev.rt, ev.rt));
        u.uStar.value.set(star.x, star.y, 0, 0);
        u.uStarAxis.value.set(Math.cos(star.ang), Math.sin(star.ang), 0);
        u.uStarSize.value.set(star.long, Math.max(star.wide, 0.05), ev.released == null ? star.wide : high);
        u.uStarFade.value = star.fade;

        const D = budget.disk;
        u.uDiskOn.value = D > 1e-5 ? 1 : 0;
        if (D > 1e-5) writeDisk();
        // Two copies of the turbulence, half a cycle apart, each faded out by
        // the time it has wound up tight.
        const was = wind;
        wind = (wind + dt / WIND_SECONDS) % 1;
        // While the disk fills the clock runs so fast that a few seconds of it would
        // wind any pattern into grooves: its swirls keep to a pace that can be seen.
        const swirl = Math.min(rate, SWIRL_RATE);
        wound[0] += swirl * dt;
        wound[1] += swirl * dt;
        if (wind < was) wound[0] = 0;
        if (was < 0.5 && wind >= 0.5) wound[1] = 0;
        u.uWind.value.set(wound[0], wound[1], Math.abs(2 * wind - 1));
        u.uBlur.value = swirl / 60;

        // The collision, against what a stream of this energy typically gives.
        const typical = 6e-6 / ev.crossR;
        const f = ev.flash;
        u.uFlash.value.set(f.x, f.y, Math.min(f.power / typical, 3), 0.035 * Math.min(ev.crossR, 160) + 0.4);
        u.uFan.value.x = f.since == null ? 0 : 1;
        if (f.since != null) writePast(typical);
        u.uFanFlow.value = (ev.time / FAN_PAST) % 5;

        // How far light has to be followed: past the camera, and past the
        // debris that is coming back.
        let far = 0;
        for (let k = 0; k < ev.n; k++) {
            if (ev.alive[k] !== FREE || ev.E[k] >= 1) continue;
            far = Math.max(far, ev.state[4 * k] ** 2 + ev.state[4 * k + 1] ** 2);
        }
        u.uEscape.value = Math.max((camR ?? Math.abs(cam.dist)) * 1.4, Math.min(1.25 * Math.sqrt(far), 900), 80);

        // Upright, a phone sees less to either side, and the shots lie on their sides.
        const pose = director.update(ev, elapsed < 400 ? star : null, shot, dt, s.cinematic);
        const upright = u.uResolution.value.y / Math.max(u.uResolution.value.x, 1);
        return {
            pose: upright > 1 ? { ...pose, dist: pose.dist * Math.sqrt(upright) } : pose,
            phase, beta, rp: ev.rp, rpKm: ev.rp * M_KM,
            minutes: (elapsed * M_SECONDS) / 60,
            speed: rate * M_SECONDS,
            ...budget,
            fade,
        };
    };
    update.replay = undefined;

    // Nothing to draw, or to send to the GPU, until the star lets go.
    const before = (renderer) => {
        if (ev?.released == null && !drawn) return;
        if (G) {
            const part = fitRaster(collectCapsules(ev, list, puffs));
            uniforms.uLogR.value.set(part.lnMin, part.lnMax);
            uniforms.uTurn.value.set(part.mid, part.span);
            G.draw(renderer, list, part);
            Gp.draw(renderer, puffs);
        } else {
            rasterizeDebris(R, ev, list, 0.12);
            // Its texels are as wide as a young stream, so an opaque one would show
            // them as blocks: thin enough here to fade out at its edges instead.
            let one = 0, two = 0;
            for (let i = 0; i < R.data.length; i += 4) { one += R.data[i]; two += R.data[i] ** 2; }
            if (two > 0) uniforms.uKappa.value = Math.min(uniforms.uKappa.value, (2 * one) / two);
            cpuTex.needsUpdate = true;
        }
        drawn = ev.released != null;
    };
    return {
        uniforms,
        update,
        before,
        dispose: () => { for (const t of [cpuTex, diskTex, pastTex, G, Gp]) t?.dispose(); },
    };
}

export function createExoticScene(id, gl) {
    switch (id) {
        case 'tde': return tde(gl);
        case 'ring': return ringNebula();
        case 'wr104': return wr104();
        case 'hl-tau': return hlTau();
        case 'neutron-star': return neutronStar();
        case 'binary': return binary();
        case 'roche': return rocheSystem();
        default: return wormhole();
    }
}
