import { describe, it, expect } from 'vitest';
import { placeLabel, labelAt, rectHitsDisc } from './labelLayout';

const at = { x: 100, y: 100, w: 40, h: 12 };

describe('placeLabel', () => {
    it('prints to the right of a body with nothing around it', () => {
        expect(placeLabel(at, {})).toMatchObject({ side: 'r', rect: { l: 112, r: 152 } });
    });

    it('moves to the left when the right is taken by text', () => {
        const text = [{ l: 130, r: 300, t: 80, b: 120 }];
        expect(placeLabel(at, { text }).side).toBe('l');
    });

    it('yields to page text altogether when both sides cover it, moons included', () => {
        const text = [{ l: 0, r: 300, t: 80, b: 120 }];
        expect(placeLabel(at, { text })).toBeNull();
        expect(placeLabel(at, { text, keep: true })).toBeNull();
    });

    it('stays off the Sun', () => {
        expect(placeLabel(at, { disc: { x: 130, y: 100, r: 20 } }).side).toBe('l');
        expect(placeLabel(at, { disc: { x: 100, y: 100, r: 30 } })).toBeNull();
    });

    it('hides behind a more important label, unless told to stay', () => {
        const labels = [{ l: 0, r: 300, t: 95, b: 107 }];
        expect(placeLabel(at, { labels })).toBeNull();
        expect(placeLabel(at, { labels, keep: true })).not.toBeNull();
    });

    it('keeps its side rather than swapping back at the first chance', () => {
        expect(placeLabel(at, {}, 'l').side).toBe('l');
    });

    it('needs a little more room to come back than it needed to stay', () => {
        const labels = [{ l: 0, r: 300, t: 108, b: 120 }];
        expect(placeLabel(at, { labels }, 'r')).not.toBeNull();
        expect(placeLabel(at, { labels }, null)).toBeNull();
    });
});

describe('labelAt', () => {
    const placed = [
        { id: 'a', rect: { l: 100, r: 110, t: 100, b: 110 } },
        { id: 'b', rect: { l: 100, r: 110, t: 114, b: 124 } },
    ];
    it('gives a small label at least a 24px target', () => {
        expect(labelAt(94, 95, placed)).toBe('a');
        expect(labelAt(90, 95, placed)).toBeNull();
    });
    it('gives a shared pixel to the nearer label', () => {
        expect(labelAt(105, 111, placed)).toBe('a');
        expect(labelAt(105, 113, placed)).toBe('b');
    });
});

it('measures a rect against a disc by its nearest edge', () => {
    expect(rectHitsDisc({ l: 10, r: 20, t: 0, b: 10 }, { x: 0, y: 5, r: 11 })).toBe(true);
    expect(rectHitsDisc({ l: 10, r: 20, t: 0, b: 10 }, { x: 0, y: 5, r: 9 })).toBe(false);
});
