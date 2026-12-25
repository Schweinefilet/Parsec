import * as THREE from 'three';
import { CAPSULE, GPU_RASTER, MIN_TEXELS } from './debrisRaster';

// The debris raster, drawn by the GPU: every capsule of utils/debrisRaster.js
// collectCapsules() as an instanced quad, added into two float targets over
// (ln r, angle). The fragment shader is debrisRaster.js capsuleAt(), and the
// quad is the box addCapsule() works out for itself.
//
//   0: Σ, ΣT, Σvx, Σvy
//   1: Σs, Σc, Σs², Σ·puff — where in the star the gas came from, s along and c
//      across. The spread ⟨s²⟩ − ⟨s⟩² is what gives away two streams crossing in
//      one texel, whose average came from nowhere.

const VERT = /* glsl */ `
in vec4 aEnds;   // x0 y0 x1 y1
in vec4 aBody;   // width, mass, T, puff
in vec4 aFlow;   // vx vy s0 s1
in float aAcross;
uniform vec4 uGrid; // ln r min, d ln r per texel, rMin, rMax
uniform vec2 uSize;
uniform vec2 uTurn; // the angle its middle is at, and how much of a turn it covers
flat out vec4 vEnds;
flat out vec4 vBody;
flat out vec4 vFlow;
flat out float vAcross;

void main() {
    vec2 a = aEnds.xy, b = aEnds.zw, d = b - a;
    float r0 = length(a), r1 = length(b);
    float w = max(aBody.x, ${MIN_TEXELS.toFixed(2)} * 0.5 * (r0 + r1) * max(uGrid.y, uTurn.y / uSize.y));
    vEnds = aEnds;
    vBody = vec4(w, aBody.yzw);
    vFlow = aFlow;
    vAcross = aAcross;
    float s = clamp(-dot(a, d) / max(dot(d, d), 1e-12), 0.0, 1.0);
    float near = length(a + s * d);
    float reach = 2.2 * w;
    vec2 u = (log(clamp(vec2(near - reach, max(r0, r1) + reach), uGrid.z, uGrid.w)) - uGrid.x) / (uGrid.y * uSize.x);
    vec2 v;
    if (near < reach + 0.5) {
        v = vec2(0.0, 1.0);
    } else {
        float a0 = atan(a.y, a.x) - uTurn.x, a1 = atan(b.y, b.x) - uTurn.x;
        a0 -= 6.2831853 * floor(a0 / 6.2831853 + 0.5);
        a1 -= 6.2831853 * floor(a1 / 6.2831853 + 0.5);
        if (a1 - a0 > 3.14159265) a1 -= 6.2831853;
        if (a0 - a1 > 3.14159265) a1 += 6.2831853;
        float pad = asin(min(1.0, reach / near));
        v = vec2(min(a0, a1) - pad, max(a0, a1) + pad) / uTurn.y + 0.5;
        if (v.y - v.x >= 1.0) v = vec2(0.0, 1.0);
    }
    // A texel's margin, then the corner; the second quad is the part that wraps.
    u += vec2(-1.0, 1.0) / uSize.x;
    v += vec2(-1.0, 1.0) / uSize.y;
    int c = gl_VertexID % 4;
    vec2 p = vec2((c & 1) == 0 ? u.x : u.y, (c & 2) == 0 ? v.x : v.y);
    if (gl_VertexID >= 4) p.y += (v.x < 0.0 ? 1.0 : -1.0) * 6.2831853 / uTurn.y;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp float;
flat in vec4 vEnds;
flat in vec4 vBody;
flat in vec4 vFlow;
flat in float vAcross;
uniform vec4 uGrid;
uniform vec2 uSize;
uniform vec2 uTurn;
layout(location = 0) out vec4 oGas;
layout(location = 1) out vec4 oFrom;

vec2 halfErf(vec2 v) {
    vec2 v2 = v * v;
    vec2 e = sqrt(1.0 - exp(-v2 * (1.2732395 + 0.147 * v2) / (1.0 + 0.147 * v2)));
    return 0.5 + 0.5 * mix(e, -e, vec2(lessThan(v, vec2(0.0))));
}

void main() {
    float r = exp(uGrid.x + gl_FragCoord.x * uGrid.y);
    float ang = (gl_FragCoord.y / uSize.y - 0.5) * uTurn.y + uTurn.x;
    vec2 q = r * vec2(cos(ang), sin(ang)) - vEnds.xy;
    vec2 d = vEnds.zw - vEnds.xy;
    float len = length(d), w = vBody.x;
    float sig, t = 0.5;
    if (len < 0.05 * w) {
        sig = exp(-dot(q, q) / (w * w)) / (3.14159265 * w * w);
    } else {
        vec2 n = d / len;
        float along = dot(q, n), off = q.x * n.y - q.y * n.x;
        vec2 e = halfErf(vec2(along, along - len) / w);
        sig = exp(-off * off / (w * w)) / (len * w * 1.7724539) * (e.x - e.y);
        t = clamp(along / len, 0.0, 1.0);
    }
    sig *= vBody.y;
    if (!(sig > 0.0)) discard;
    float s = mix(vFlow.z, vFlow.w, t);
    oGas = sig * vec4(1.0, vBody.z, vFlow.xy);
    oFrom = sig * vec4(s, vAcross, s * s + 0.003 * vAcross * vAcross, vBody.w);
}
`;

/** Can this GPU add floats into a float texture and read them back smoothly? */
export function canRasterizeOnGpu(renderer) {
    const has = (n) => !!renderer?.getContext?.()?.getExtension?.(n);
    return has('EXT_color_buffer_float') && has('EXT_float_blend') && has('OES_texture_float_linear');
}

/** A target and a `draw(renderer, list)` for it. */
export function createGpuRaster({ width, height, rMin, rMax } = GPU_RASTER) {
    const target = new THREE.WebGLRenderTarget(width, height, {
        count: 2,
        type: THREE.FloatType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        generateMipmaps: false,
        magFilter: THREE.LinearFilter,
        minFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.RepeatWrapping,
    });
    const geo = new THREE.InstancedBufferGeometry();
    // Never read (the corners come from gl_VertexID), but three.js wants one.
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24), 3));
    geo.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
    let buffer = null;
    const lnMin = Math.log(rMin);
    const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: {
            uGrid: { value: new THREE.Vector4(lnMin, (Math.log(rMax) - lnMin) / width, rMin, rMax) },
            uSize: { value: new THREE.Vector2(width, height) },
            uTurn: { value: new THREE.Vector2(0, 2 * Math.PI) },
        },
        vertexShader: VERT,
        fragmentShader: FRAG,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    const camera = new THREE.Camera();
    const black = new THREE.Color(0, 0, 0);
    const was = new THREE.Color();

    // `part` is debrisRaster.js fitRaster()'s, for the whole of the raster to go on
    // the stretch of the plane the gas is in.
    const draw = (renderer, list, part) => {
        if (part) {
            mat.uniforms.uGrid.value.set(part.lnMin, (part.lnMax - part.lnMin) / width, Math.exp(part.lnMin), Math.exp(part.lnMax));
            mat.uniforms.uTurn.value.set(part.mid, part.span);
        }
        if (!buffer || buffer.array !== list.data) {
            buffer = new THREE.InstancedInterleavedBuffer(list.data, CAPSULE);
            buffer.setUsage(THREE.DynamicDrawUsage);
            geo.setAttribute('aEnds', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
            geo.setAttribute('aBody', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
            geo.setAttribute('aFlow', new THREE.InterleavedBufferAttribute(buffer, 4, 8));
            geo.setAttribute('aAcross', new THREE.InterleavedBufferAttribute(buffer, 1, 12));
        }
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, list.count * CAPSULE);
        buffer.needsUpdate = true;
        geo.instanceCount = list.count;
        const before = renderer.getRenderTarget();
        const alpha = renderer.getClearAlpha();
        renderer.getClearColor(was);
        renderer.setClearColor(black, 0);
        renderer.setRenderTarget(target);
        renderer.clear(true, false, false);
        if (list.count) renderer.render(scene, camera);
        renderer.setRenderTarget(before);
        renderer.setClearColor(was, alpha);
    };
    return {
        target, gas: target.textures[0], from: target.textures[1], width, height, draw,
        dispose: () => { target.dispose(); geo.dispose(); mat.dispose(); },
    };
}
