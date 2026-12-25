import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { sitemapXml, sitemapPaths } from './sitemap';

describe('public/sitemap.xml', () => {
    it('is what the catalog says it should be (node scripts/build-sitemap.mjs)', () => {
        expect(readFileSync('public/sitemap.xml', 'utf8')).toBe(sitemapXml());
    });

    it('lists each address once', () => {
        const paths = sitemapPaths();
        expect(new Set(paths).size).toBe(paths.length);
        expect(paths).toContain('/object/saturn');
    });

    it('is the only page-like thing in public: no dev page ships', () => {
        expect(readdirSync('public').filter((f) => f.endsWith('.html'))).toEqual([]);
    });
});
