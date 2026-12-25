import { describe, it, expect } from 'vitest';
import { createRaster, addCapsule, texelArea, rasterizeDebris, debrisTemperature, capsuleAt, collectCapsules, streamTemperature, STREAM_FLOOR, CAPSULE, fitRaster, GPU_RASTER } from './debrisRaster';
import { createEvent, stepEvent, RELEASE_HEAT, TDE, FREE } from './tidalDisruption';

// What the raster holds in all, Σ times each texel's area.
const total = (R, ch = 0) => {
    let m = 0;
    for (let j = 0; j < R.height; j++) {
        for (let i = 0; i < R.width; i++) m += R.data[(j * R.width + i) * 4 + ch] * texelArea(R, i);
    }
    return m;
};

describe('the debris raster', () => {
    it('tiles the plane: its texels add up to the annulus they cover', () => {
        const R = createRaster();
        let a = 0;
        for (let i = 0; i < R.width; i++) a += texelArea(R, i) * R.height;
        expect(a).toBeCloseTo(Math.PI * (R.rMax ** 2 - R.rMin ** 2), -2);
    });

    it('keeps a capsule’s mass, short or long, near or far', () => {
        for (const [x0, y0, x1, y1, w] of [[20, 0, 21, 0, 0.3], [40, 10, 60, -5, 0.8], [-300, 200, -320, 230, 6]]) {
            const R = createRaster();
            addCapsule(R, x0, y0, x1, y1, w, 0.25, 9000, 0.1, -0.2);
            expect(total(R)).toBeCloseTo(0.25, 1);
            // The weighted channels carry the same mass times their value.
            expect(total(R, 1) / total(R)).toBeCloseTo(9000, 2);
            expect(total(R, 3) / total(R)).toBeCloseTo(-0.2, 5);
        }
    });

    it('puts a capsule where it is: densest on it, nothing well away from it', () => {
        const R = createRaster();
        addCapsule(R, 0, 30, 0, 32, 0.5, 1, 6000, 0, 0);
        const at = (x, y) => {
            const r = Math.hypot(x, y);
            const i = Math.floor((Math.log(r) - R.lnMin) / R.dLn);
            const j = Math.floor(((Math.atan2(y, x) / (2 * Math.PI)) + 0.5) * R.height);
            return R.data[(j * R.width + i) * 4];
        };
        expect(at(0, 31)).toBeGreaterThan(0);
        expect(at(0, -31)).toBe(0);
        expect(at(5, 31)).toBe(0);
    });

    it('lays capsules end to end without a seam', () => {
        const R = createRaster();
        // A straight, even stream in pieces about as long as it is wide.
        for (let k = 0; k < 20; k++) addCapsule(R, 40, -20 + 2 * k, 40, -18 + 2 * k, 1.5, 1, 6000, 0, 0);
        const along = [];
        for (let y = -10; y <= 10; y += 0.25) {
            const col = Math.floor((Math.log(Math.hypot(40, y)) - R.lnMin) / R.dLn);
            const r = R.r[col];
            const j = Math.round((Math.atan2(y, 40) / (2 * Math.PI) + 0.5) * R.height - 0.5);
            // Off the line's centre by whatever the texel grid leaves; undo it.
            const d = r * R.cos[j] - 40;
            if (Math.abs(d) < 1) along.push(R.data[(j * R.width + col) * 4] / Math.exp(-((d / 1.5) ** 2)));
        }
        expect(along.length).toBeGreaterThan(40);
        expect(Math.max(...along) / Math.min(...along)).toBeLessThan(1.03);
    });

    it('draws nothing before the star lets go, and the whole star just after', () => {
        const ev = createEvent(1.5);
        const R = createRaster();
        rasterizeDebris(R, ev);
        expect(total(R)).toBe(0);
        while (ev.released == null) stepEvent(ev, 2);
        stepEvent(ev, 20);
        rasterizeDebris(R, ev);
        // The chains' interior segments carry nearly all of it.
        expect(total(R)).toBeGreaterThan(0.85);
        expect(total(R)).toBeLessThan(1.05);
    });

    it('heats shocked gas from the stream’s orange to blue-white', () => {
        expect(debrisTemperature(0)).toBe(6000);
        expect(debrisTemperature(0.05)).toBeGreaterThan(20000);
        // It leaves the star at the star's own temperature.
        expect(debrisTemperature(RELEASE_HEAT) / TDE.starTemp).toBeCloseTo(1, 1);
    });

    it('draws on the CPU what the GPU works out per texel', () => {
        const cases = [[40, 10, 60, -5, 1.2], [20, 0, 20.3, 0.1, 0.8], [-120, 80, -119.99, 80, 6]];
        for (const [x0, y0, x1, y1, w] of cases) {
            const R = createRaster({ width: 512, height: 1024, rMin: 2, rMax: 1500 });
            addCapsule(R, x0, y0, x1, y1, w, 0.3, 9000, 0, 0);
            const peak = R.data.reduce((a, v, k) => (k % 4 ? a : Math.max(a, v)), 0);
            let worst = 0, seen = 0;
            for (let j = 0; j < R.height; j++) {
                for (let i = 0; i < R.width; i++) {
                    const cpu = R.data[(j * R.width + i) * 4];
                    if (cpu < 0.03 * peak) continue;
                    seen++;
                    worst = Math.max(worst, Math.abs(cpu - capsuleAt(R.r[i] * R.cos[j], R.r[i] * R.sin[j], x0, y0, x1, y1, w, 0.3)));
                }
            }
            expect(seen).toBeGreaterThan(30);
            expect(worst / peak).toBeLessThan(0.01);
        }
    });

    it('cools the stream as it is drawn out, from the star’s light to a dim amber', () => {
        const start = debrisTemperature(RELEASE_HEAT);
        expect(streamTemperature(1, start)).toBeCloseTo(start, 9);
        let last = Infinity;
        for (const x of [2, 10, 50, 300]) {
            const T = streamTemperature(x, start);
            expect(T).toBeLessThan(last);
            last = T;
        }
        expect(streamTemperature(1e6, start)).toBe(STREAM_FLOOR);
    });

    it('draws every bit of loose debris, all the way through the event', () => {
        const ev = createEvent(1.5);
        let list;
        for (const until of [2200, 6000, 14000, 17000, 24000]) {
            while (ev.time < until) stepEvent(ev, 40);
            list = collectCapsules(ev, list);
            let drawn = 0, loose = 0;
            for (let k = 0; k < list.count; k++) {
                drawn += list.data[k * CAPSULE + 5];
                expect(list.data[k * CAPSULE + 4]).toBeGreaterThan(0);
            }
            for (let k = 0; k < ev.n; k++) if (ev.alive[k] === FREE) loose += ev.weight[k];
            expect(drawn).toBeCloseTo(loose, 6);
        }
    });

    it('zooms in on the debris without cropping any of it', () => {
        const ev = createEvent(1.5, { nAlong: 401, nAcross: 3 });
        const full = Math.log(GPU_RASTER.rMax / GPU_RASTER.rMin);
        while (ev.released == null) stepEvent(ev, 4);
        for (const since of [60, 400, 2000, 9000]) {
            while (ev.time - ev.released < since) stepEvent(ev, 20);
            const list = collectCapsules(ev), part = fitRaster(list);
            for (let i = 0, o = 0; i < list.count; i++, o += CAPSULE) {
                const r = Math.hypot(list.data[o], list.data[o + 1]);
                if (r > GPU_RASTER.rMax || r < GPU_RASTER.rMin) continue;
                const a = Math.atan2(list.data[o + 1], list.data[o]) - part.mid;
                expect(Math.log(r)).toBeGreaterThanOrEqual(part.lnMin);
                expect(Math.log(r)).toBeLessThanOrEqual(part.lnMax);
                expect(Math.abs(a - 2 * Math.PI * Math.round(a / (2 * Math.PI)))).toBeLessThanOrEqual(part.span / 2 + 1e-9);
            }
            // The stream a few hundred M out was a few texels wide on the whole of it.
            if (since === 2000) expect(part.lnMax - part.lnMin).toBeLessThan(0.5 * full);
        }
    });
});
