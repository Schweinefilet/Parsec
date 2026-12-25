import { describe, it, expect } from 'vitest';
import {
    WR104, MASSES, outflowAuPerDay, outflowKmPerS, armSpacing, dustOnset, shockHalfAngle, dustTemperature,
    kBandPlanck, coneAxis, dustDensity, spiralCrossings, orbitSeparation, coneTrail, starPositions,
    MID_BANDS, planckAt, bandGlow, midInfrared, marchDust, shockBow, bowAt, pullBackPose, PULL_BACK, SHELL_WIDTH,
    OB_RADIUS, WR_KEEP_OUT, closeAim, keepOffStar, orbitSeconds,
} from './pinwheel';
import { EXOTIC } from './exoticScenes';

const opts = { theta: shockHalfAngle(0.02), width: 0.08 };

describe('WR 104 close in', () => {
    const [starA, starB] = starPositions(40);

    it('looks at the middle of the orbit from afar and at the companion star up close', () => {
        expect(closeAim(PULL_BACK.from, starB).every((v) => v === 0)).toBe(true);
        expect(closeAim(4300, starB).every((v) => v === 0)).toBe(true);
        closeAim(EXOTIC.wr104.minDist, starB).forEach((v, i) => expect(v).toBeCloseTo(starB[i], 12));
    });

    it('stops outside the companion star, with all of its face in frame', () => {
        const { minDist, shots } = EXOTIC.wr104;
        expect(minDist).toBeGreaterThan(2 * OB_RADIUS);
        expect(Math.asin(OB_RADIUS / minDist)).toBeLessThan(shots.engine.fov / 2);
    });

    it('keeps the camera out of the Wolf–Rayet star, and leaves it alone elsewhere', () => {
        const near = [starA[0] + 0.1, starA[1], 0.05];
        const off = keepOffStar(near, starA);
        expect(Math.hypot(...off.map((v, i) => v - starA[i]))).toBeCloseTo(WR_KEEP_OUT, 12);
        expect(keepOffStar(starA, starA).every(Number.isFinite)).toBe(true);
        expect(keepOffStar(starB, starA)).toBe(starB);
    });

    it('runs the orbit slower the closer in, without a jump', () => {
        expect(orbitSeconds(4300)).toBeCloseTo(20, 6);
        expect(orbitSeconds(8.5)).toBeCloseTo(80, 6);
        let was = Infinity;
        for (let d = 0.2; d < 6000; d *= 1.01) {
            const s = orbitSeconds(d);
            expect(s).toBeLessThanOrEqual(was + 1e-9);
            if (was < Infinity) expect(s / was).toBeGreaterThan(0.98);
            was = s;
        }
    });
});

describe('WR 104', () => {
    it('expands at about 1250 km/s, the speed of a WC9 star’s wind', () => {
        expect(outflowAuPerDay()).toBeCloseTo(0.28e-3 * 2580, 12);
        expect(outflowKmPerS(WR104.masPerDay, WR104.distancePc)).toBeGreaterThan(1200);
        expect(outflowKmPerS(WR104.masPerDay, WR104.distancePc)).toBeLessThan(1300);
    });

    it('spaces its turns by the wind speed times the period: about 174 AU, 68 mas', () => {
        expect(armSpacing()).toBeCloseTo(outflowAuPerDay() * 241.5, 12);
        expect(armSpacing()).toBeCloseTo(174.5, 0);
        expect((armSpacing() / WR104.distancePc) * 1e3).toBeCloseTo(0.28 * 241.5, 6);
        expect(dustOnset()).toBeCloseTo(34.3, 1);
    });

    it('opens the wind-collision cone wider for a stronger O-star wind (Eichler & Usov 1993)', () => {
        expect(shockHalfAngle(1)).toBeCloseTo(2.1 * 0.75, 12);
        // Small η: the cone narrows as η^⅓.
        expect(shockHalfAngle(1e-6) / Math.cbrt(1e-6)).toBeCloseTo(2.1, 1);
        let prev = 0;
        for (const eta of [0.001, 0.01, 0.03, 0.1, 0.3]) {
            expect(shockHalfAngle(eta)).toBeGreaterThan(prev);
            prev = shockHalfAngle(eta);
        }
    });

    it('cools its dust outward, and dims it in the infrared faster still', () => {
        expect(dustTemperature(dustOnset())).toBeCloseTo(1500, 9);
        expect(dustTemperature(dustOnset() * 2 ** 2.5)).toBeCloseTo(750, 6);
        expect(kBandPlanck(1500) / kBandPlanck(750)).toBeGreaterThan(50);
    });

    it('has no dust inside the cavity', () => {
        expect(dustDensity([10, 0, 0], 0, opts)).toBe(0);
    });

    it('puts the dust on the spiral where the crossings say', () => {
        const t = 37;
        const phi = 0.8;
        const rs = spiralCrossings(phi, t, opts.theta, 700).filter((r) => r > dustOnset());
        expect(rs.length).toBeGreaterThan(5);
        for (const r of rs) {
            const on = dustDensity([r * Math.cos(phi), r * Math.sin(phi), 0], t, opts) * r * r;
            expect(on).toBeGreaterThan(0.99);
        }
        // Half way between two turns of the same edge there is nothing.
        const r = rs[2] + armSpacing() / 2;
        const off = dustDensity([r * Math.cos(phi), r * Math.sin(phi), 0], t, opts) * r * r;
        expect(off).toBeLessThan(0.01);
    });

    it('repeats every orbit, and turns as a whole once per orbit', () => {
        const x = [120, -60, 15];
        expect(dustDensity(x, 10 + WR104.periodDays, opts)).toBeCloseTo(dustDensity(x, 10, opts), 12);
        const a = 0.9;
        const rx = [x[0] * Math.cos(a) - x[1] * Math.sin(a), x[0] * Math.sin(a) + x[1] * Math.cos(a), x[2]];
        const dt = (a / (2 * Math.PI)) * WR104.periodDays;
        expect(dustDensity(rx, 10 + dt, opts)).toBeCloseTo(dustDensity(x, 10, opts), 12);
    });

    it('turns its cone counter-clockwise in the orbital plane', () => {
        const a = coneAxis(0);
        const b = coneAxis(WR104.periodDays / 4);
        expect(a[0] * b[1] - a[1] * b[0]).toBeCloseTo(1, 12);
        expect(a[2]).toBe(0);
    });

    it('keeps its stars a couple of AU apart, the companion further along the cone', () => {
        // 30 suns in 241.5 days: Kepler gives about 2.4 AU.
        expect(orbitSeparation()).toBeCloseTo(Math.cbrt(30 * (241.5 / 365.25) ** 2), 12);
        expect(orbitSeparation()).toBeGreaterThan(2);
        expect(orbitSeparation()).toBeLessThan(3);
        const [wr, ob] = starPositions(50);
        expect(Math.hypot(ob[0] - wr[0], ob[1] - wr[1])).toBeCloseTo(orbitSeparation(), 10);
        // The centre of mass stays put.
        expect(wr[0] * MASSES.wr + ob[0] * MASSES.ob).toBeCloseTo(0, 10);
        const ax = coneAxis(50);
        expect((ob[0] - wr[0]) * ax[0] + (ob[1] - wr[1]) * ax[1]).toBeGreaterThan(0);
        // A few degrees of trail: the orbit is slow next to the wind.
        expect((coneTrail() * 180) / Math.PI).toBeGreaterThan(3);
        expect((coneTrail() * 180) / Math.PI).toBeLessThan(8);
    });

    it('sees far more turns in the mid-infrared than Keck can at 2.2 µm', () => {
        // How much fainter than the first turn's dust the tenth's is, in each band.
        const tenth = dustOnset() + 10 * armSpacing();
        const keck = (dustOnset() / tenth) ** 2 * (kBandPlanck(dustTemperature(tenth)) / kBandPlanck(1500));
        expect(bandGlow(tenth, 21) / keck).toBeGreaterThan(1e6);
        // The longer the wave, the slower it fades.
        const [b, g, r] = MID_BANDS.map((um) => bandGlow(tenth, um));
        expect(r).toBeGreaterThan(g);
        expect(g).toBeGreaterThan(b);
        expect(bandGlow(dustOnset(), 15)).toBeCloseTo(1, 12);
        // Rayleigh–Jeans at the long end: brightness goes as temperature.
        expect(planckAt(5000, 2000) / planckAt(5000, 1000)).toBeCloseTo(2, 2);
    });

    it('colours the mid-infrared by temperature: blue-white, then redder every turn', () => {
        let bg = Infinity, br = Infinity, last = Infinity;
        for (let turn = 0; turn < 20; turn++) {
            const [r, g, b] = midInfrared(dustOnset() + turn * armSpacing());
            expect(b / r).toBeLessThan(br);
            expect(b / g).toBeLessThan(bg);
            br = b / r; bg = b / g;
            // Per unit of column the evened-out brightness still climbs less than the column thins.
            const seen = g / (dustOnset() + turn * armSpacing()) ** 2;
            expect(seen).toBeLessThan(last);
            last = seen;
        }
        const [r0, , b0] = midInfrared(dustOnset());
        expect(b0).toBeGreaterThan(r0);
    });

    it('adds the dust up exactly when it is thin, and hides what is behind when it is thick', () => {
        const dust = { theta: opts.theta, width: SHELL_WIDTH, rMax: 900 };
        const ro = [150, 40, 1200], rd = [0, 0, -1];
        const h = 0.05;
        let sum = 0;
        for (let z = 900; z > -900; z -= h) sum += dustDensity([150, 40, z - h / 2], 20, dust) * h;
        expect(sum).toBeGreaterThan(0);
        const thin = marchDust(ro, rd, 20, { ...dust, step: 0.1, kappa: 0 });
        expect(thin.light / sum).toBeCloseTo(1, 3);
        expect(thin.tau).toBe(0);
        // With a source of 1 throughout, the light is (1 − e^−τ)/κ whatever the layout.
        const thick = marchDust(ro, rd, 20, { ...dust, step: 0.1, kappa: 5000 });
        expect(thick.tau / (5000 * sum)).toBeCloseTo(1, 3);
        expect(thick.light * 5000).toBeCloseTo(1 - Math.exp(-thick.tau), 6);
        // And it is the near side that shows: lit from one half only, a thick shell
        // looks bright from that side and dark from the other.
        const from = (dir) => marchDust([150, 40, 1200 * dir], [0, 0, -dir], 20, {
            ...dust, step: 0.1, kappa: 5e5, source: () => 1,
        });
        expect(from(1).light).toBeCloseTo(from(-1).light, 9);
        expect(from(1).light).toBeLessThan(0.05 * sum);
        // A ray that misses, and one stopped short, meet nothing.
        expect(marchDust([0, 2000, 0], [1, 0, 0], 0, dust).light).toBe(0);
        expect(marchDust([0, 0, 1200], rd, 0, { ...dust, to: 100 }).light).toBe(0);
    });

    it('moves a parcel that was thrown out faster further ahead the further it flies', () => {
        // Dust flung `ahead` AU and `faster` per AU in front of the rest turns up that much further out.
        const drift = () => [3, 0.01];
        const phi = 1.1, t = 60;
        const peak = (from, d) => {
            let best = 0, at = 0;
            for (let r = from - 12; r < from + 25; r += 0.05) {
                const v = dustDensity([r * Math.cos(phi), r * Math.sin(phi), 0], t, { ...opts, width: 0.03, drift: d }) * r * r;
                if (v > best) { best = v; at = r; }
            }
            return at;
        };
        for (const r of spiralCrossings(phi, t, opts.theta, 1500).filter((v) => v > 100 && v < 1400).slice(0, 8)) {
            const plain = peak(r, null);
            expect(plain).toBeCloseTo(r, 0);
            const gone = peak(r, drift) - plain;
            expect(Math.abs(gone - (3 + 0.01 * r) / (1 - 0.01))).toBeLessThan(0.3);
        }
    });

    it('sets the winds’ shock where they push equally hard, bending round to the cone', () => {
        const a = orbitSeparation();
        for (const eta of [0.003, 0.01, 0.1, 0.4]) {
            const theta = shockHalfAngle(eta);
            const bow = shockBow(eta, theta);
            // Ram pressure falls as 1/r²: η/nose² = 1/(a − nose)².
            expect(eta / bow.nose ** 2).toBeCloseTo(1 / (a - bow.nose) ** 2, 8);
            expect(bowAt(0, bow, theta)).toBeCloseTo(-bow.nose, 12);
            // Far down it, it opens at the cone's own angle.
            const slope = (bowAt(1e5, bow, theta) - bowAt(9e4, bow, theta)) / 1e4;
            expect(Math.atan(1 / slope)).toBeCloseTo(theta, 3);
        }
        // Level with the star, √3 noses out.
        const theta = shockHalfAngle(0.01), bow = shockBow(0.01, theta);
        expect(bowAt(Math.sqrt(3) * bow.nose, bow, theta)).toBeCloseTo(0, 9);
    });

    it('pulls back from the stars to the whole spiral, evenly in ratio, never reversing', () => {
        const start = pullBackPose(0), end = pullBackPose(PULL_BACK.seconds);
        expect(start.dist).toBeCloseTo(PULL_BACK.from, 9);
        expect(start.done).toBe(false);
        expect(end.dist).toBeCloseTo(PULL_BACK.to, 6);
        expect(end.done).toBe(true);
        let last = start;
        const rates = [];
        for (let t = 0.1; t < PULL_BACK.seconds; t += 0.1) {
            const p = pullBackPose(t);
            expect(p.dist).toBeGreaterThan(last.dist);
            expect(p.el).toBeGreaterThanOrEqual(last.el);
            rates.push(Math.log(p.dist / last.dist));
            last = p;
        }
        const cruise = rates.slice(20, 120);
        expect(Math.max(...cruise) / Math.min(...cruise)).toBeCloseTo(1, 6);
    });
});
