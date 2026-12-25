import { describe, it, expect } from 'vitest';
import { createDisk, diskMass, addToDisk, stepDisk, diskHeat, spreadingRing, DISK_INNER } from './viscousDisk';

const eccentricityAt = (D, i) => Math.hypot(D.ex[i], D.ey[i]) / D.mass[i];

describe('the disk a disruption leaves', () => {
    it('takes in all the mass it is given', () => {
        const D = createDisk();
        addToDisk(D, 20, 0.1);
        addToDisk(D, 6.01, 0.02); // against the inner edge
        addToDisk(D, 5000, 0.03); // past the outer
        expect(diskMass(D)).toBeCloseTo(0.15, 14);
    });

    it('loses none of it but what falls into the hole, whatever the time step', () => {
        for (const dt of [10, 400, 20000]) {
            const D = createDisk();
            addToDisk(D, 20, 0.2);
            for (let t = 0; t < 60000; t += dt) stepDisk(D, dt);
            expect(diskMass(D) + D.drained).toBeCloseTo(0.2, 12);
            expect(D.drained).toBeGreaterThan(0.02);
            expect(Math.min(...D.mass)).toBeGreaterThanOrEqual(0);
        }
    });

    it('spreads as Lynden-Bell & Pringle’s exact solution does', () => {
        // Their ring reaches the centre, so put the inner edge far inside it.
        const r1 = 20, spread = 9000;
        const D = createDisk({ n: 600, rIn: 0.004, rOut: 2000, r1, spread });
        for (let i = 0; i < D.n; i++) D.mass[i] = D.area[i] * spreadingRing(D.r[i], 1, 1, r1);
        const steps = 2000;
        for (let k = 0; k < steps; k++) stepDisk(D, (2 * spread) / steps);
        for (const at of [20, 40, 60, 120]) {
            const i = D.r.findIndex((r) => r >= at);
            const exact = spreadingRing(D.r[i], 3, 1, r1);
            expect(D.mass[i] / D.area[i] / exact).toBeCloseTo(1, 1.5);
        }
    });

    it('is hottest just outside its inner edge once it is fed steadily, at 49/36 of it', () => {
        const D = createDisk();
        for (let k = 0; k < 4000; k++) { addToDisk(D, 150, 1e-5); stepDisk(D, 60); }
        let best = 0;
        for (let i = 1; i < D.n; i++) if (diskHeat(D, i) > diskHeat(D, best)) best = i;
        expect(D.r[best] / DISK_INNER).toBeGreaterThan(1.25);
        expect(D.r[best] / DISK_INNER).toBeLessThan(1.5);
        // And cooler with distance from there: well over twofold across it.
        const far = D.r.findIndex((r) => r > 60);
        expect(diskHeat(D, best) / diskHeat(D, far)).toBeGreaterThan(2);
    });

    it('rounds its orbits off, turning the inner ones fastest', () => {
        const D = createDisk();
        addToDisk(D, 12, 0.05, 0.4, 0);
        addToDisk(D, 60, 0.05, 0.4, 0);
        const a = D.r.findIndex((r) => r > 12), b = D.r.findIndex((r) => r > 60);
        stepDisk(D, 40);
        const turn = (i) => Math.atan2(D.ey[i], D.ex[i]);
        expect(turn(a)).toBeGreaterThan(10 * turn(b));
        // 6π/r radians an orbit of 2π r^3/2.
        expect(turn(a) / (40 * 3 * D.r[a] ** -2.5)).toBeCloseTo(1, 1);
        const was = eccentricityAt(D, b);
        for (let k = 0; k < 200; k++) stepDisk(D, 100);
        expect(eccentricityAt(D, b)).toBeLessThan(0.2 * was);
    });
});
