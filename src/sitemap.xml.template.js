import { escapeXml } from './lib/escape.js';
import { getSiteVars } from './lib/get-site-vars.js';
import { tagHref } from './lib/tag-path.js';
import { groupTopics } from './lib/topics.js';

/**
 * @typedef {object} SitemapData
 * @property {string[]} sourcePagePaths
 * @property {Array<{tag: string}>} tagCounts
 * @property {Array<Record<string, unknown>>} tilPosts
 */

export const dataDeps = ['sourcePagePaths', 'tagCounts', 'tilPosts'];

/**
 * Decide whether a given page path should appear in the sitemap.
 *
 * @param {string} pagePath - DomStack page path, e.g. `2020/05/slug` or `404`.
 * @returns {boolean}
 */
function isIndexable (pagePath) {
  // The 404 page is a source page but not canonical content. Feeds and
  // redirect stubs come from templates, never from sourcePagePaths, so they
  // cannot reach the sitemap and need no filter (a mutation pass confirmed
  // those filters were dead code).
  return pagePath !== '404' && pagePath !== '404/';
}

/**
 * @param {{ vars: Record<string, unknown>, data: Record<string, unknown> }} options
 * @returns {import('./global-types.d.ts').TemplateOutputOverride}
 */
export default function sitemapTemplate ({ data, vars }) {
  const { siteUrl } = getSiteVars(vars);

  const { sourcePagePaths, tagCounts, tilPosts } = /** @type {SitemapData} */ (data);
  const pagePaths = new Set([
    ...sourcePagePaths,
    'tags',
    ...tagCounts.map(({ tag }) => tagHref(tag).slice(1, -1)),
    ...[...groupTopics(tilPosts).keys()].map(slug => `til/topics/${slug}`),
  ]);
  const urls = [...pagePaths]
    .filter(pagePath => isIndexable(pagePath))
    .map(pagePath => {
      const url = pagePath ? '/' + pagePath + '/' : '/';
      return `  <url>
    <loc>${escapeXml(siteUrl + url)}</loc>
  </url>`;
    })
    .join('\n');

  return {
    outputName: 'sitemap.xml',
    content: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`,
  };
}
