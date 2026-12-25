import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { FULLSCREEN_VERT, SIMPLEX, SKY_GAS_GLSL, DISK_TEXTURE_GLSL } from './gargantuaShaders';
import {
    OTHER_SKY_GLSL, BINARY_DISK_GLSL, CLUMP_GLSL, TDE_DISK_GLSL, FILAMENT_GLSL, STAR_FACE_GLSL,
} from './exoticShaders';
import { CLUMP_PERIODS } from './pinwheel';

// The parts of the /exotic pictures that never change, painted once.
//
// Each object's gas is made of simplex noise, five or six octaves at a time.
// Worked out per pixel per frame that was up to forty noise calls for a pixel
// whose answer was the same as last frame's: the Milky Way behind everything,
// the turbulence in the two disks (which only turns), the clumps in WR 104's
// dust (which only fly outwards). So each is drawn into a texture when the
// object is opened, by the GPU, from the very functions the shaders used to
// call, and the shaders look it up. What has to stay sharp at any zoom, the
// stars, is still drawn per pixel.
//
// Sizes are set by the finest octave: at least three or four texels to its
// wavelength, or it would come out visibly softer than it was.

/** Edge of a sky cubemap's faces, in texels. */
export const SKY_SIZE = 768;
/** The radii Gargantua's disk map runs between: inside every ISCO, out to the disk's rim. */
export const DISK_MAP_R = [1, 15];
/** The radii the tidal disruption's disk map runs between; its rows are evenly spaced in ln r. */
export const TDE_MAP_R = [4, 260];

const HEAD = `
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 outColor;
${SIMPLEX}
`;

const cubeFrag = (glsl, call) => `
${HEAD}
uniform int uFace;
${glsl}
void main() {
    vec2 p = vUv * 2.0 - 1.0;
    // The direction each texel of each face looks in (OpenGL ES 3.0, table 3.21).
    vec3 d = uFace == 0 ? vec3(1.0, -p.y, -p.x)
        : uFace == 1 ? vec3(-1.0, -p.y, p.x)
        : uFace == 2 ? vec3(p.x, 1.0, p.y)
        : uFace == 3 ? vec3(p.x, -1.0, -p.y)
        : uFace == 4 ? vec3(p.x, -p.y, 1.0)
        : vec3(-p.x, -p.y, -1.0);
    outColor = vec4(${call}, 1.0);
}
`;

const flatFrag = (glsl, main) => `
${HEAD}
uniform vec2 uRange;
${glsl}
void main() {
    ${main}
}
`;

const DISK_FRAG = flatFrag(DISK_TEXTURE_GLSL, `
    float ang = vUv.x * 6.2831853;
    float r = mix(uRange.x, uRange.y, vUv.y);
    outColor = vec4(diskTexture(r, ang, 0.0), diskTexture(r, ang, 37.0), 0.0, 1.0);
`);
const BINARY_DISK_FRAG = flatFrag(BINARY_DISK_GLSL, `
    float ang = vUv.x * 6.2831853;
    float r = mix(uRange.x, uRange.y, vUv.y);
    outColor = vec4(diskNoise(r, ang, 0.0), diskNoise(r, ang, 31.0), 0.0, 1.0);
`);
const CLUMP_FRAG = flatFrag(CLUMP_GLSL, `
    outColor = vec4(clumps(vUv.x * uRange.y, vUv.y * 6.2831853, uRange.y).rb, 0.0, 1.0);
`);
// The same for far off, where a pixel spans many of those texels along: each of
// these, eight times as long, is the average of what it covers.
const CLUMP_FAR = 512;
const CLUMP_FAR_FRAG = flatFrag(CLUMP_GLSL, `
    vec2 sum = vec2(0.0);
    for (int k = 0; k < 8; k++) sum += clumps((vUv.x + ((float(k) + 0.5) / 8.0 - 0.5) / ${CLUMP_FAR}.0) * uRange.y, vUv.y * 6.2831853, uRange.y).rb;
    outColor = vec4(sum / 8.0, 0.0, 1.0);
`);
const DRIFT_FRAG = flatFrag(CLUMP_GLSL, `
    outColor = vec4(clumps(vUv.x * uRange.y, vUv.y * 6.2831853, uRange.y).g, 0.0, 0.0, 1.0);
`);
const TDE_DISK_FRAG = flatFrag(`${TDE_DISK_GLSL}
float sq2(float x) { return x * x; }`, `
    float ang = vUv.x * 6.2831853;
    float lr = mix(uRange.x, uRange.y, vUv.y);
    // The average round the ring, for where it turns too fast to see.
    float mean = 0.0;
    for (int k = 0; k < 24; k++) mean += sq2(tdeGas(lr, 6.2831853 * float(k) / 24.0, 0.0));
    // Mean square, since its light goes about as the square.
    outColor = vec4(tdeGas(lr, ang, 0.0), tdeGas(lr, ang, 41.0), sqrt(mean / 24.0), 1.0);
`);
const FILAMENT_FRAG = flatFrag(FILAMENT_GLSL, `
    outColor = vec4(filaments(vUv), 0.0, 0.0, 1.0);
`);

function paint(renderer, fragmentShader, uniforms, target, faces = 1) {
    const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms,
        vertexShader: FULLSCREEN_VERT,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
    });
    const quad = new FullScreenQuad(mat);
    const before = renderer.getRenderTarget();
    for (let face = 0; face < faces; face++) {
        if (uniforms.uFace) uniforms.uFace.value = face;
        renderer.setRenderTarget(target, face);
        quad.render(renderer);
    }
    renderer.setRenderTarget(before);
    quad.dispose();
    mat.dispose();
    return target;
}

function cube(renderer, glsl, call, uniforms = {}, size = SKY_SIZE) {
    const target = new THREE.WebGLCubeRenderTarget(size, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        generateMipmaps: false,
        magFilter: THREE.LinearFilter,
        minFilter: THREE.LinearFilter,
    });
    return paint(renderer, cubeFrag(glsl, call), { uFace: { value: 0 }, ...uniforms }, target, 6);
}

/**
 * Angle (or time) across, wrapping; radius up, not. With `mips`, for what is seen
 * so far off or so edge-on that a pixel covers many texels: the shader says how
 * many, and which way, with textureGrad.
 */
function map(renderer, frag, width, height, range, format, wrapT = THREE.ClampToEdgeWrapping, mips = false) {
    const target = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        format,
        depthBuffer: false,
        generateMipmaps: mips,
        magFilter: THREE.LinearFilter,
        minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
        anisotropy: mips ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1,
        wrapS: THREE.RepeatWrapping,
        wrapT,
    });
    return paint(renderer, frag, { uRange: { value: new THREE.Vector2(...range) } }, target);
}

/**
 * Paint what object `id` looks up. `scene` is its uniforms, for the ones a
 * map depends on. Returns the uniforms to add, and a `dispose`.
 */
export function bakeExotic(renderer, id, scene = {}) {
    const targets = { uSkyMap: cube(renderer, SKY_GAS_GLSL, 'skyGas(normalize(d))') };
    const uniforms = {};
    if (id === 'gargantua') {
        targets.uDiskMap = map(renderer, DISK_FRAG, 2048, 2048, DISK_MAP_R, THREE.RGFormat);
        uniforms.uDiskMapR = { value: new THREE.Vector2(...DISK_MAP_R) };
    } else if (id === 'binary') {
        const range = [scene.uDiskIn.value, scene.uDiskOut.value];
        targets.uDiskMap = map(renderer, BINARY_DISK_FRAG, 1024, 1024, range, THREE.RGFormat);
    } else if (id === 'tde') {
        const range = TDE_MAP_R.map(Math.log);
        targets.uDiskMap = map(renderer, TDE_DISK_FRAG, 2048, 1024, range, THREE.RGBAFormat, THREE.ClampToEdgeWrapping, true);
        targets.uFilaments = map(renderer, FILAMENT_FRAG, 2048, 512, [0, 1], THREE.RGBAFormat, THREE.ClampToEdgeWrapping, true);
        targets.uStarMap = cube(renderer, STAR_FACE_GLSL, 'starFace(normalize(d))', {}, 256);
        uniforms.uMapLogR = { value: new THREE.Vector2(range[0], 1 / (range[1] - range[0])) };
    } else if (id === 'wr104') {
        const span = [0, CLUMP_PERIODS];
        targets.uClumps = map(renderer, CLUMP_FRAG, 4096, 512, span, THREE.RGFormat, THREE.RepeatWrapping);
        targets.uClumpsFar = map(renderer, CLUMP_FAR_FRAG, CLUMP_FAR, 512, span, THREE.RGFormat, THREE.RepeatWrapping, true);
        targets.uDrift = map(renderer, DRIFT_FRAG, 1024, 256, span, THREE.RedFormat, THREE.RepeatWrapping);
    } else if (id === 'wormhole') {
        targets.uOtherMap = cube(renderer, OTHER_SKY_GLSL, 'otherGas(normalize(d))', {
            uOtherRot: scene.uOtherRot, uGalaxyDir: scene.uGalaxyDir,
        });
    }
    for (const k in targets) uniforms[k] = { value: targets[k].texture };
    return {
        uniforms,
        dispose: () => { for (const k in targets) targets[k].dispose(); },
    };
}
