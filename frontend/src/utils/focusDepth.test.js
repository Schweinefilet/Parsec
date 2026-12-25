import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { focusNear, insetFarPlane } from './focusDepth';

const ISS = 3.5e-8;

describe('focusNear', () => {
    it('keeps a planet at a tenth of its radius, clear of its moons', () => {
        expect(focusNear('saturn', 3.56, 14)).toBeCloseTo(0.356);
    });

    it('never reaches the surface of a moon or a craft, however close', () => {
        for (const d of [2.5, 4, 8.3, 100, 1e6]) {
            const near = focusNear('iss', ISS, ISS * d);
            expect(near).toBeGreaterThan(0);
            expect(near).toBeLessThan(ISS * d - ISS);
        }
    });

    it('leaves far more depth behind a craft than a tenth of its radius did', () => {
        expect(focusNear('iss', ISS, ISS * 8.3)).toBeGreaterThan(ISS * 0.1 * 20);
    });
});

describe('insetFarPlane', () => {
    it('puts the Sun inside the clip volume in 32-bit arithmetic', () => {
        const cam = new THREE.PerspectiveCamera(45, 1.6, 1e-7, 50000);
        insetFarPlane(cam);
        const e = new Float32Array(cam.projectionMatrix.elements);
        for (const d of [0.004, 1, 96, 4000, 49000]) {
            const z = Math.fround(Math.fround(e[10] * Math.fround(-d)) + e[14]);
            expect(z).toBeLessThan(Math.fround(d));
        }
    });

    it('still projects and unprojects', () => {
        const cam = new THREE.PerspectiveCamera(45, 1.6, 0.1, 1000);
        insetFarPlane(cam);
        const v = new THREE.Vector3(1, 2, -30).project(cam).unproject(cam);
        expect(v.z).toBeCloseTo(-30, 3);
    });
});
