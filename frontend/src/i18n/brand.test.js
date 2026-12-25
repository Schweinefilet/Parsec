import { describe, it, expect } from 'vitest';
import { ar } from './locales/ar';
import { registerLocale, makeTranslator, flatKeys } from './translate';
import { CITIES, citiesIn } from '../data/cities';

describe('the wordmark', () => {
    it('keeps its 4 in Arabic, where every other digit changes', () => {
        registerLocale('ar', ar);
        const t = makeTranslator('ar');
        const titles = flatKeys(ar).map((k) => t(k, { n: 7, count: 7 })).filter((v) => /P.RSEC/.test(v));
        expect(titles.length).toBeGreaterThan(0);
        for (const title of titles) expect(title).toContain('P4RSEC');
        expect(t.digits('2026')).toBe('٢٠٢٦');
    });
});

describe('the cities to see the sky from', () => {
    it('are real places, once each, named in every language', () => {
        expect(new Set(CITIES.map((c) => c.id)).size).toBe(CITIES.length);
        for (const c of CITIES) {
            expect(Math.abs(c.lat)).toBeLessThanOrEqual(90);
            expect(Math.abs(c.lon)).toBeLessThanOrEqual(180);
            for (const code of ['en', 'vi', 'ar']) expect(c[code], `${c.id} ${code}`).toBeTruthy();
        }
        expect(citiesIn('ar', 'ar')[0].name).toMatch(/[\u0600-\u06ff]/);
    });
});
