// Rewrites public/sitemap.xml from the catalog.
// Run with:  node scripts/build-sitemap.mjs
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

// Through Vite, because the app's own modules import each other without
// extensions, which Node on its own will not follow.
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { sitemapXml, sitemapPaths } = await vite.ssrLoadModule('/src/utils/sitemap.js');
writeFileSync(new URL('../public/sitemap.xml', import.meta.url), sitemapXml());
console.log(`${sitemapPaths().length} addresses`);
await vite.close();
