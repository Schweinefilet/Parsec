import { describe, it, expect } from 'vitest';
import { OBJECTS, getObjectById } from '../data/objectCatalog';
import { hasImage } from '../data/objectImages';
import { artFor, ellipseOf } from './objectArt';

describe('art for the worlds without a photograph', () => {
    const drawn = OBJECTS.filter((o) => !hasImage(o.id) && ['exoplanets', 'neos'].includes(o.category));

    it('gives every exoplanet and near-Earth object a drawing of its own', () => {
        expect(drawn.length).toBeGreaterThanOrEqual(10);
        const seen = drawn.map((o) => JSON.stringify(artFor(o)));
        expect(seen).not.toContain('null');
        expect(new Set(seen).size).toBe(drawn.length);
    });

    it('reads the figures off the page: K2-18 b, round a red dwarf', () => {
        expect(artFor(getObjectById('k2-18b'))).toMatchObject({ kind: 'star', a: 0.1429, mass: 8.63, color: '#ffb26b' });
        // Given in Jupiters, drawn in Earths
        expect(artFor(getObjectById('51-peg-b')).mass).toBeCloseTo(0.472 * 317.8, 6);
    });

    it('draws the real ellipse, with the Sun at its focus', () => {
        const art = artFor(getObjectById('apophis'));
        const o = ellipseOf(art);
        expect((o.cx + o.rx) * art.span).toBeCloseTo(art.a * (1 - art.e), 9);
        expect((o.rx - o.cx) * art.span).toBeCloseTo(art.a * (1 + art.e), 9);
    });

    it('does not send a moon round the Sun', () => {
        expect(artFor(getObjectById('proteus'))).toBeNull();
    });
});
