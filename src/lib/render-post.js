import { html, rawHtml, renderToStringSync } from 'async-htm-to-string';

import { PostTags } from './components/post-metadata.js';
import { extractExcerpt } from './excerpt.js';
import { renderPostContent } from './render-post-content.js';
import { renderPostLike } from './render-post-like.js';
import { renderTil } from './render-til.js';
import { safeHref, safePostUrl } from './safe-url.js';
import { extractFullDomain, parseDateSafe } from './utils.js';

export { safePostUrl } from './safe-url.js';

/**
 * @typedef {object} PostVarsBase
 * @property {string} [title]
 * @property {string} [date]
 * @property {string} [lang]
 * @property {string} [category]
 * @property {string} [pageUrl]
 * @property {string[]} [tags]
 * @property {string[]} [persontags]
 * @property {string[]} [submitto]
 * @property {string} [content]
 */

/**
 * @typedef {object} TilPostVarsExtra
 * @property {'til'} category
 * @property {string} [topic]
 * @property {string} [via]
 */

/** @typedef {PostVarsBase & TilPostVarsExtra & Record<string, unknown>} TilPostVars */
/** @typedef {PostVarsBase & { category?: undefined | 'social' | 'links' | 'release' } & Record<string, unknown>} BasePostVars */

/**
 * Discriminated union over post category. Narrowing (e.g. the cast inside
 * renderTil where the dispatcher guarantees category==='til') exposes
 * topic/via as typed fields. The Record<string, unknown> intersection on
 * both branches preserves the existing `post['mf-*']` bracket-access
 * pattern used by render-post-content.js et al. — a full typedef of every
 * microformat field is out of scope for this refactor.
 *
 * @typedef {TilPostVars | BasePostVars} PostVars
 */

/**
 * A post's language, as Jekyll resolved it for this site: frontmatter `lang`
 * wins; an uncategorized blog post without one is Swedish (the blog's original
 * language — every such post is); a categorized post without one is unknown.
 *
 * The single source for both `<html lang>` (root.layout.js) and the post's own
 * `<article lang>`. They agree whenever the language is known. For a
 * categorized post WITHOUT `lang` (a few 2015–2017 social/link posts) the
 * page stays `en` while renderPost keeps the historical `<article lang="sv">`
 * — exactly what Jekyll served. Those posts' languages genuinely differ (some
 * Swedish, some English), so the fix is a `lang:` in their frontmatter, not a
 * guess here.
 *
 * @param {Record<string, unknown>} post
 * @returns {string|undefined}
 */
export function postLang (post) {
  if (typeof post.lang === 'string' && post.lang) return post.lang;
  return post.category ? undefined : 'sv';
}

/**
 * Smart post dispatcher - renders as blog summary, like, or full content
 *
 * @param {object} options
 * @param {PostVars} options.post - Post frontmatter/vars
 * @param {string|undefined} [options.content] - Rendered content
 * @param {boolean|undefined} [options.excerpt] - Show content excerpt in listing
 * @param {boolean|undefined} [options.standalone]
 * @param {string|undefined} [options.container] - Container element tag (default: 'article')
 * @param {string} options.authorName
 * @param {string} options.siteUrl
 * @param {string|undefined} [options.webmentionEndpoint] - Webmention endpoint (forwarded to renderPostContent for standalone pages)
 * @returns {string}
 */
export function renderPost ({ authorName, container, content, excerpt, post, siteUrl, standalone, webmentionEndpoint }) {
  const resolvedLang = postLang(post);
  // Unknown (categorized, no lang) keeps the historical Swedish rendering.
  const swedish = !resolvedLang || resolvedLang === 'sv';
  const nonenglish = post.lang !== 'en';
  const tag = container || 'article';

  // Blog article summary (no category, not standalone)
  if (!post.category && !standalone) {
    const dateObj = parseDateSafe(post.date);
    const isoDate = dateObj.toISOString();
    const isoDateShort = isoDate.slice(0, 10).replaceAll('-', '.');
    const wordCount = typeof content === 'string' && content
      ? content.replaceAll(/<[^>]*>/g, '').split(/\s+/).length
      : 0;
    const readTime = Math.max(1, Math.round(wordCount / 275));

    const lang = swedish ? 'sv' : (nonenglish ? /** @type {string} */ (post.lang) : false);
    const postUrl = post.pageUrl || '';

    // Extract excerpt when requested and content is available. Blog cards keep
    // the legacy stacked layout (excerpt above, read-more below) — concatenate
    // the split halves back into one HTML chunk.
    const excerptResult = excerpt && content ? extractExcerpt(content) : undefined;
    const excerptPair = excerptResult
      ? renderExcerpt(excerptResult, postUrl)
      : { excerptHtml: '', readMoreHtml: '' };
    const excerptHtml = excerptPair.excerptHtml + excerptPair.readMoreHtml;

    return renderToStringSync(html`
      <${tag} class="post-card h-entry">
          <div class="post-meta">
            <relative-time><time class="dt-published" datetime=${isoDate}>${isoDateShort}</time></relative-time>
            ${wordCount > 0 ? html`<span class="badge">${readTime} MIN READ</span>` : ''}
          </div>
          <h3 class="post-title p-name"><a lang=${lang} class="u-url u-uid" href=${safePostUrl(postUrl)}>${post.title || ''}</a></h3>
          ${rawHtml(excerptHtml)}
        </${tag}>
    `);
  }

  // TIL or release post — compact card in listings, full content on
  // standalone pages. Release posts share the TIL card shape (title →
  // internal permalink; external GitHub release URL surfaces as "via"
  // via renderTil's mf-bookmark-of fallback) per SWARM-13 Q3 decision.
  if (post.category === 'til' || post.category === 'release') {
    return renderTil({
      authorName,
      compact: !standalone,
      content,
      nonenglish,
      post,
      siteUrl,
      standalone,
      swedish,
      webmentionEndpoint,
    });
  }

  // Links post (compact variant) — same visual family as til-card but the
  // title links to the external bookmark target (u-bookmark-of) rather than
  // the permalink, and a .domain-badge replaces the topic pill. Standalone
  // links articles still route through renderPostContent (full content +
  // PostHeader bookmark variant) for long-form commentary pages.
  if (post.category === 'links' && !standalone) {
    return renderBookmarkCard({ content, post, swedish, nonenglish });
  }

  // Like post — compact in listings, full on standalone pages
  if (post['mf-like-of']) {
    return renderPostLike({ authorName, compact: !standalone, post });
  }

  // Full content post — compact in listings (suppress author, webmention link)
  return renderPostContent({
    authorName,
    compact: !standalone,
    content,
    nonenglish,
    post,
    siteUrl,
    standalone,
    swedish,
    webmentionEndpoint,
  });
}

/**
 * Render a bookmark-style compact card for links posts in a listing context.
 *
 * Shape mirrors renderTil's til-card but the primary title link targets the
 * external bookmark URL (u-bookmark-of microformat) and a .domain-badge
 * shows the source domain. When the excerpt truncates, renderExcerpt emits an
 * explicit "Read full note →" permalink link — the ONLY route to the note,
 * since the title (and the card-body cover it hosts) go off-site.
 *
 * @param {object} options
 * @param {PostVars} options.post
 * @param {string|undefined} [options.content] - Rendered markdown content (for excerpt)
 * @param {boolean|undefined} [options.swedish]
 * @param {boolean|undefined} [options.nonenglish]
 * @returns {string}
 */
function renderBookmarkCard ({ content, nonenglish, post, swedish }) {
  const bookmarkOf = Array.isArray(post['mf-bookmark-of']) ? post['mf-bookmark-of'] : undefined;
  const bookmarkUrl = typeof bookmarkOf?.[0] === 'string' ? bookmarkOf[0] : undefined;
  const safeBookmarkUrl = bookmarkUrl ? safePostUrl(bookmarkUrl) : '';
  const domain = bookmarkUrl ? extractFullDomain(bookmarkUrl) : '';

  const dateObj = parseDateSafe(post.date);
  const isoDate = dateObj.toISOString();
  const isoDateShort = isoDate.slice(0, 10).replaceAll('-', '.');

  const postUrl = post.pageUrl || '';
  const safeUrl = safePostUrl(postUrl);
  const tags = Array.isArray(post.tags) ? post.tags : undefined;
  const lang = swedish ? 'sv' : (nonenglish ? /** @type {string} */ (post.lang) : false);

  const excerptResult = content ? extractExcerpt(content) : undefined;
  // "Read full note →" signals the permalink carries the author's commentary
  // (more than fits in the card excerpt). The card-body cover lives on the
  // TITLE anchor's ::before (see "Card cover-link stacking" in global.css)
  // and goes to the EXTERNAL bookmark URL — the read-more is the escape
  // hatch back to the permalink, and the only route there.
  const excerpt = excerptResult
    ? renderExcerpt(excerptResult, postUrl, { readMoreLabel: 'Read full note' })
    : { excerptHtml: '', readMoreHtml: '' };

  // Density pass: header (pill + title), body (excerpt), footer with
  // read-more left + right-aligned meta (date + domain + tags). Mirrors
  // renderTil structure.
  return renderToStringSync(html`
    <article class="h-entry til-card til-card--bookmark" lang=${lang}>
        <div class="til-card-header">
          <a class="post-type-badge post-type-badge--link" href="/links/">LINK</a>
          <h3 class="post-title p-name">
            ${safeBookmarkUrl
              ? html`<a class="u-bookmark-of" href=${safeBookmarkUrl}>${post.title || ''}</a>`
              : html`<a class="u-url u-uid" href=${safeUrl}>${post.title || ''}</a>`}
          </h3>
        </div>
        <span class="p-category" hidden>links</span>
        ${rawHtml(excerpt.excerptHtml)}
        <div class="til-card-footer">
          ${rawHtml(excerpt.readMoreHtml)}
          <div class="til-card-meta">
            ${safeBookmarkUrl
              // The title links to the bookmarked page (u-bookmark-of), so the
              // date is the permalink: the h-entry's u-url, and the visible
              // route to the note even when the excerpt is shown in full and
              // there is no "Read full note" link (as on like posts).
              ? html`<a class="u-url u-uid" href=${safeUrl}><relative-time><time class="dt-published" datetime=${isoDate}>${isoDateShort}</time></relative-time></a>`
              : html`<relative-time><time class="dt-published" datetime=${isoDate}>${isoDateShort}</time></relative-time>`}
            ${domain ? html`<span class="domain-badge" aria-hidden="true">${domain}</span>` : ''}
            ${PostTags({ category: post.category, headingLang: false, swedish: swedish || false, tags })}
          </div>
        </div>
      </article>
  `);
}

/**
 * Render excerpt HTML, returning the excerpt and read-more as separate strings
 * so callers can place them independently. Blog cards concatenate them (excerpt
 * then read-more, stacked). Lifestream cards (bookmark/TIL/release) place the
 * excerpt in the body and the read-more inside the footer alongside meta.
 *
 * @param {import('./excerpt.js').ExcerptResult} result
 * @param {string} postUrl
 * @param {{ readMoreLabel?: string }} [options]
 * @returns {{ excerptHtml: string, readMoreHtml: string }}
 */
function renderExcerpt (result, postUrl, options = {}) {
  const { readMoreLabel = 'Read full article' } = options;
  const mfClass = result.truncated ? 'p-summary' : 'e-content';
  const fade = result.truncated
    ? '<div class="post-excerpt-fade" aria-hidden="true"></div>'
    : '';
  const href = safeHref(postUrl);
  const excerptHtml = `<div class="post-excerpt ${mfClass}">${result.html}${fade}</div>`;
  const readMoreHtml = result.truncated && href
    ? `<a class="post-read-more" href="${href}">${readMoreLabel} \u2192</a>`
    : '';
  return { excerptHtml, readMoreHtml };
}
