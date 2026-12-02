import { escapeXml } from './lib/escape.js';
import { getSiteVars } from './lib/get-site-vars.js';
import { entryUpdatedDate, feedDate, renderRssEntry } from './lib/render-rss-entry.js';

/** @import { TemplateOutputOverride } from './global-types.d.ts' */

export const dataDeps = [
  'recentPosts',
  'recentEnglishPosts',
  'recentLinks',
  'recentTils',
  'recentReleases',
  'recentStream',
];

/**
 * @param {Array<Record<string, unknown>>} posts
 * @returns {Date|undefined}
 */
function newestUpdated (posts) {
  const newest = Math.max(0, ...posts.map(post => entryUpdatedDate(post)?.getTime() ?? 0));
  return newest > 0 ? new Date(newest) : undefined;
}

/**
 * Generate multiple Atom feeds using async generator pattern.
 *
 * Consuming the shared collections keeps ONE executable definition of every
 * feed's membership (global.data.js + lib/categories.js): the
 * selectors were previously re-derived here "kept in sync by convention",
 * which is exactly how the til-superset rule grew three drifting copies. It
 * also reuses the content global.data.js already rendered instead of
 * re-rendering every feed post.
 *
 * @param {{ vars: Record<string, unknown>, data: Record<string, unknown> }} options
 * @returns {AsyncIterable<TemplateOutputOverride>}
 */
export default async function * feedsTemplate ({ data, vars }) {
  const { authorEmail, authorName, feedTitle, feedUidBase, pushHub, siteUrl } = getSiteVars(vars);

  /**
   * @param {string} key
   * @returns {Array<Record<string, unknown>>}
   */
  function collection (key) {
    const value = data[key];
    if (!Array.isArray(value)) {
      // Loud, not lenient: a missing collection would otherwise ship a valid
      // but EMPTY feed — which readers treat as "everything was deleted".
      throw new TypeError(`feeds.template.js: global.data collection "${key}" not available via template data`);
    }
    return value;
  }

  /**
   * @param {object} options
   * @param {string} options.selfUrl
   * @param {string} [options.htmlUrl]
   * @param {string} [options.feedId] - path for the feed-level <id>; defaults to
   *   selfUrl. RFC 4287 requires feed ids to be universally unique — deriving
   *   them from htmlUrl collided all.xml/english.xml/stream.xml on the same id.
   *   Like entry ids, a feed id is permanent once served: all.xml keeps its
   *   historical `/` explicitly; every other feed identifies as its self URL.
   * @param {string} [options.subtitle]
   * @param {Array<Record<string, unknown>>} options.posts
   * @returns {string}
   */
  function buildFeed ({ feedId, htmlUrl, posts, selfUrl, subtitle }) {
    const entries = posts.map(post => {
      // global.data.js pre-renders content onto every blog + til-superset
      // post — the members of every feed below.
      const html = typeof post.content === 'string'
        // markdown-it-anchor's `tabindex="-1"` makes headings in-page focus
        // targets. Meaningless in a feed reader, and it would make every
        // pre-migration entry's content differ from what Jekyll served.
        // Headings are the only elements rendered content gives `-1`.
        ? post.content.replaceAll(' tabindex="-1"', '')
        : '';
      return renderRssEntry({ content: html, post, siteUrl, uidBase: feedUidBase });
    });

    // Feed-level <updated> = the newest entry, not the build time (Jekyll used
    // `site.time`). Rebuilding without content changes now yields byte-identical
    // feeds, so readers and WebSub aren't told about phantom updates.
    // An EMPTY feed (e.g. releases while every release is a draft) falls back
    // to the newest post on the whole site — still deterministic, and the
    // honest answer to "when did anything here last change".
    const feedUpdated = feedDate(newestUpdated(posts) ?? newestUpdated(collection('recentStream')) ?? new Date(0));

    return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">

 <title>${escapeXml(feedTitle)}${subtitle ? ` \u2013 ${escapeXml(subtitle)}` : ''}</title>
 <link href="${escapeXml(siteUrl + selfUrl)}" rel="self" type="application/atom+xml" />
 ${pushHub ? `<link href="${escapeXml(pushHub)}" rel="hub" />` : ''}
 ${htmlUrl ? `<link href="${escapeXml(siteUrl + htmlUrl)}" type="text/html" />` : ''}
 <updated>${feedUpdated}</updated>
 <id>${escapeXml(siteUrl + (feedId || selfUrl))}</id>
 <author>
   <name>${escapeXml(authorName)}</name>
   <email>${escapeXml(authorEmail)}</email>
 </author>

${entries.join('\n')}

</feed>`;
  }

  yield {
    outputName: 'all.xml',
    content: buildFeed({
      selfUrl: '/all.xml',
      htmlUrl: '/',
      // Historical exception: all.xml has identified as the site root since
      // the Jekyll era — keep it for subscriber continuity.
      feedId: '/',
      posts: collection('recentPosts'),
    }),
  };

  yield {
    outputName: 'english.xml',
    content: buildFeed({
      selfUrl: '/english.xml',
      htmlUrl: '/',
      subtitle: 'English posts',
      posts: collection('recentEnglishPosts'),
    }),
  };

  yield {
    outputName: 'links/all.xml',
    content: buildFeed({
      selfUrl: '/links/all.xml',
      htmlUrl: '/links/',
      subtitle: 'Links',
      posts: collection('recentLinks'),
    }),
  };

  yield {
    outputName: 'til/feed.atom',
    content: buildFeed({
      selfUrl: '/til/feed.atom',
      htmlUrl: '/til/',
      subtitle: 'TIL',
      posts: collection('recentTils'),
    }),
  };

  yield {
    outputName: 'releases/feed.atom',
    content: buildFeed({
      selfUrl: '/releases/feed.atom',
      htmlUrl: '/releases/',
      subtitle: 'Releases',
      posts: collection('recentReleases'),
    }),
  };

  // Firehose: everything except social posts — the unified stream.
  yield {
    outputName: 'stream.xml',
    content: buildFeed({
      selfUrl: '/stream.xml',
      htmlUrl: '/',
      subtitle: 'Stream',
      posts: collection('recentStream'),
    }),
  };
}
