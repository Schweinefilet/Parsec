// Every address worth a search result, for public/sitemap.xml. It is a static
// file, written by scripts/build-sitemap.mjs; sitemap.test.js fails when the
// catalog has moved on without it.

import { CATEGORY_TABS, DEFAULT_TAB, OBJECTS } from '../data/objectCatalog.js';
import { EXOTIC_ORDER } from './exoticScenes.js';

const SITE = 'https://p4rsec.com';

export const sitemapPaths = () => [
    '/',
    ...CATEGORY_TABS.filter((t) => t.id !== DEFAULT_TAB).map((t) => `/?tab=${t.id}`),
    '/satellites',
    '/sky',
    ...EXOTIC_ORDER.map((id) => `/exotic/${id}`),
    ...OBJECTS.map((o) => `/object/${o.id}`),
];

export const sitemapXml = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapPaths().map((p) => `  <url><loc>${SITE}${p}</loc></url>`).join('\n')}
</urlset>
`;
