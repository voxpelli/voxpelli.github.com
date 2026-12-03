import { queryPages } from '@domstack/static';

/**
 * Shared post-filtering and sorting logic for indexes, feeds, and archives.
 *
 * This projection is an ALLOWLIST: a frontmatter field a renderer consumes
 * must be carried through here (or added in global.data.js enrichment) or it
 * silently reads as undefined everywhere downstream — which is how the
 * via-badge and feed <updated> support both shipped as dead code.
 *
 * String-typed fields are narrowed at this boundary with typeof guards, so
 * untrusted frontmatter exits as real types instead of `unknown`
 * (required-but-maybe-undefined properties, which play nicer with
 * exactOptionalPropertyTypes than optional ones).
 *
 * @typedef {object} BasePost
 * @property {string} title
 * @property {unknown} date
 * @property {unknown} lang
 * @property {string | undefined} category
 * @property {string} path
 * @property {string} pageUrl
 * @property {string | undefined} via
 * @property {string | undefined} updated
 * @property {unknown} [topic]
 */

/**
 * A post's date, parsed. Fails loudly: downstream parseDateSafe() would
 * otherwise turn a typo like `2015-13-01` into "now", sorting the post to the
 * top, stamping today's date on it, and filing it under a NaN-year heading.
 * (queryPages itself would quietly sort an invalid date last.)
 *
 * @param {import('../global-types.d.ts').PageData} page
 * @returns {Date}
 */
function postDate ({ pageInfo, vars }) {
  const parsedDate = vars['date'] instanceof Date ? vars['date'] : new Date(/** @type {string} */ (vars['date']));
  if (Number.isNaN(parsedDate.getTime())) {
    throw new TypeError(`Invalid date ${JSON.stringify(vars['date'])} in ${pageInfo.path || '/'}`);
  }
  return parsedDate;
}

/**
 * Newest first, and for equal dates the later path first. That is Jekyll's
 * order (it sorts by date, then path, and feeds reverse it), which the live
 * feeds and post navigation were published in. queryPages' own sortBy can't
 * express it: its tie-break is always sourceId ascending, which flips the two
 * posts dated 2016-01-03T10:00Z.
 *
 * @param {import('../global-types.d.ts').PageData} a
 * @param {import('../global-types.d.ts').PageData} b
 * @returns {number}
 */
function newestFirst (a, b) {
  return (postDate(b).getTime() - postDate(a).getTime()) ||
    (a.pageInfo.path < b.pageInfo.path ? 1 : (a.pageInfo.path > b.pageInfo.path ? -1 : 0));
}

/**
 * Select blog posts (layout === 'article' with a truthy date) with DomStack's
 * queryPages, sort them newest first, and project each to a minimal post
 * object.
 *
 * @param {import('../global-types.d.ts').PageData[]} pages
 * @returns {BasePost[]}
 */
export function filterAndSortPosts (pages) {
  const articles = queryPages(pages, {
    vars: { layout: 'article' },
    where: page => Boolean(page.vars['date']),
  });
  // Validate every date up front: a comparator never runs for a lone post.
  for (const page of articles) postDate(page);

  return articles
    .toSorted(newestFirst)
    .map(page => {
      const { vars } = page;
      const pagePath = page.pageInfo.path;
      // DomStack pageInfo.path is the directory path (e.g., "2015/01/pubsub-with-postgres-and-node-js")
      const pageUrl = pagePath ? '/' + pagePath + '/' : '/';
      // Same for `updated`: it feeds the Atom <updated>, where an invalid value
      // used to surface as an anonymous RangeError deep in feed rendering.
      if (vars.updated !== undefined && Number.isNaN((vars.updated instanceof Date ? vars.updated : new Date(/** @type {string} */ (vars.updated))).getTime())) {
        throw new TypeError(`Invalid updated ${JSON.stringify(vars.updated)} in ${pagePath || '/'}`);
      }

      return {
        title: /** @type {string} */ (vars.title) || '',
        date: vars.date,
        lang: vars.lang,
        category: typeof vars.category === 'string' ? vars.category : undefined,
        path: pagePath,
        pageUrl,
        // `via` (jvns-style soft-citation badge on listing cards,
        // render-til.js) and `updated` (feed <updated> distinct from
        // <published>, render-rss-entry.js) are consumed downstream —
        // omitting them from the projection made both features dead code
        // and let a hostile `via:` URL bypass the URL_FIELDS build canary.
        via: typeof vars.via === 'string' ? vars.via : undefined,
        // YAML 1.1 parses an unquoted timestamp into a Date; accept both.
        updated: vars.updated instanceof Date
          ? vars.updated.toISOString()
          : (typeof vars.updated === 'string' ? vars.updated : undefined),
        topic: vars.topic,
        // Preserve all mf-* fields
        ...Object.fromEntries(
          Object.entries(vars).filter(([k]) => k.startsWith('mf-'))
        ),
      };
    });
}
