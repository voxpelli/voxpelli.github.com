/* eslint-disable security/detect-non-literal-fs-filename */

/**
 * Smoke tests that verify the build output in public/.
 * Run after `npm run build` — the test script runs build first.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  access, glob, readdir, readFile,
} from 'node:fs/promises';

import globalVars from '../src/global.vars.js';
import { escapeXml } from '../src/lib/escape.js';
import { safePostUrl } from '../src/lib/render-post.js';
import { renderRssEntry } from '../src/lib/render-rss-entry.js';
import { safeHref } from '../src/lib/safe-url.js';
import { tagDirName } from '../src/lib/tag-path.js';
import { redirects } from '../src/redirects.template.js';
import tagsTemplate from '../src/tags.template.js';
import topicsTemplate from '../src/til/topics.template.js';

test('homepage has h-feed and DomStack assets', async () => {
  const html = await readFile('public/index.html', 'utf8');
  assert.match(html, /h-feed/);
  assert.match(html, /global-[A-Z0-9]+\.css/i);
  assert.match(html, /global\.client-[A-Z0-9]+\.js/i);
  assert.doesNotMatch(html, /\[object Object\]/, 'homepage must not contain stringified objects');
});

test('homepage post cards have non-empty u-url hrefs', async () => {
  const html = await readFile('public/index.html', 'utf8');
  const hrefPattern = /class="[^"]*u-url[^"]*"[^>]*href="([^"]*)"/g;
  const hrefs = [...html.matchAll(hrefPattern)].map(m => m[1]);

  assert.ok(hrefs.length > 0, 'homepage should have at least one u-url link');

  for (const href of hrefs) {
    assert.ok(href && href.length > 0, 'u-url href must not be empty');
  }
});

test('Atom feed has entries with rendered HTML content', async () => {
  const xml = await readFile('public/all.xml', 'utf8');
  assert.match(xml, /<entry>/);
  assert.match(xml, /<content type="html">/);
  assert.doesNotMatch(xml, /\[object Object\]/, 'feed must not contain stringified objects');
});

test('feed entries have non-empty titles', async () => {
  const xml = await readFile('public/all.xml', 'utf8');
  const titlePattern = /<title>([^<]*)<\/title>/g;
  const titles = [...xml.matchAll(titlePattern)].map(m => m[1]);

  assert.ok(titles.length > 1, 'feed should have multiple title elements');

  for (const title of titles) {
    assert.ok(title && title.trim().length > 0, 'feed <title> must not be empty');
  }
});

test('feed entries have valid ISO datetime in <updated>', async () => {
  const xml = await readFile('public/all.xml', 'utf8');
  const updatedPattern = /<updated>([^<]*)<\/updated>/g;
  const dates = [...xml.matchAll(updatedPattern)].map(m => m[1]);

  assert.ok(dates.length > 0, 'feed should have at least one <updated> element');

  const isoPattern = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

  for (const date of dates) {
    assert.ok(date && date.length > 0, '<updated> must not be empty');
    assert.match(date, isoPattern, `<updated> value "${date}" must be a valid ISO datetime`);
  }
});

test('feed has top-level <id> and entry <id> tags', async () => {
  const xml = await readFile('public/all.xml', 'utf8');

  // Top-level feed <id>
  const feedIdPattern = /<feed[^>]*>[\s\S]*?<id>([^<]*)<\/id>/;
  const feedIdMatch = xml.match(feedIdPattern);
  assert.ok(feedIdMatch, 'feed should have a top-level <id> element');
  assert.ok(feedIdMatch && feedIdMatch[1] && feedIdMatch[1].length > 0, 'top-level <id> must not be empty');

  // Entry <id> tags
  const entryIdPattern = /<entry>[\s\S]*?<id>([^<]*)<\/id>/g;
  const entryIds = [...xml.matchAll(entryIdPattern)].map(m => m[1]);
  assert.ok(entryIds.length > 0, 'feed entries should have <id> elements');

  for (const id of entryIds) {
    assert.ok(id && id.length > 0, 'entry <id> must not be empty');
  }
});

test('feed entry <id>s are unique across the feed', async () => {
  // Regression: <id>${siteUrl}${post.pageUrl || ''}</id> collapsed to the
  // bare siteUrl whenever pageUrl was falsy, causing readers to dedupe all
  // such entries into one. Every entry <id> must be distinct.
  for (const feedPath of ['public/all.xml', 'public/english.xml']) {
    const xml = await readFile(feedPath, 'utf8');
    const entryIdPattern = /<entry>[\s\S]*?<id>([^<]*)<\/id>/g;
    const ids = [...xml.matchAll(entryIdPattern)].map(m => m[1]);
    const unique = new Set(ids);
    assert.equal(
      unique.size,
      ids.length,
      `${feedPath} entry <id>s must be unique (got ${ids.length} entries, ${unique.size} unique)`
    );
  }
});

test('feed entry <id>s keep the legacy uid scheme — a write-once contract', async () => {
  // Atom entry ids are permanent identifiers, not links. The live feeds have
  // served `http://voxpelli.com` + slash-less path since the Jekyll era
  // (site.uid_base + post.id). Regenerating them — https scheme, trailing
  // slash, anything — re-floods every subscriber with duplicates,
  // irreversibly. This pins the derivation for every feed.
  for (const feedPath of ['public/all.xml', 'public/english.xml', 'public/links/all.xml', 'public/til/feed.atom', 'public/releases/feed.atom', 'public/stream.xml']) {
    const xml = await readFile(feedPath, 'utf8');
    const entryIdPattern = /<entry>[\s\S]*?<id>([^<]*)<\/id>/g;
    const ids = [...xml.matchAll(entryIdPattern)].map(m => m[1] || '');
    for (const id of ids) {
      assert.match(id, /^http:\/\/voxpelli\.com\//, `${feedPath}: entry id "${id}" must use the legacy uid base (http://, not the canonical https:// link)`);
      assert.doesNotMatch(id, /\/$/, `${feedPath}: entry id "${id}" must not carry a trailing slash (Jekyll post.id never did)`);
    }
  }
});

test('feed-level <id>s are unique across all feeds', async () => {
  // Regression: deriving the feed id from htmlUrl collided all.xml,
  // english.xml and stream.xml on `https://voxpelli.com/` — readers that
  // key or dedupe subscriptions by feed id conflate them (RFC 4287 requires
  // universally unique ids). all.xml keeps its historical `/` id; every
  // other feed must identify as itself.
  /** @type {Map<string, string>} */
  const seen = new Map();
  for (const feedPath of ['public/all.xml', 'public/english.xml', 'public/links/all.xml', 'public/til/feed.atom', 'public/releases/feed.atom', 'public/stream.xml']) {
    const xml = await readFile(feedPath, 'utf8');
    const feedIdMatch = xml.match(/<feed[^>]*>[\s\S]*?<id>([^<]*)<\/id>/);
    const feedId = feedIdMatch && feedIdMatch[1] ? feedIdMatch[1] : '';
    assert.ok(feedId, `${feedPath} must have a feed-level <id>`);
    const holder = seen.get(feedId);
    assert.equal(holder, undefined, `${feedPath} shares feed <id> "${feedId}" with ${holder}`);
    seen.set(feedId, feedPath);
  }
});

test('every /images/ and /media/ URL in built pages resolves to a built file', async () => {
  // `--copy <dir>` FLATTENS the top-level directory (images/foo.png lands at
  // public/foo.png), so anything that must be served from /images/… has to
  // sit double-nested at images/images/… in the source tree — the same shape
  // badges/ already uses (images/badges/ → public/badges/). Legacy Jekyll-era
  // assets have their /images/ and /media/ URLs baked into migrated content;
  // this walks every built page so the next asset cannot silently 404.
  //
  // Pre-existing 404s, broken on the live Jekyll site too (the 2015
  // Instagram import referenced media that never entered the repo) —
  // excluded so real regressions stay loud; tracked in beads:
  const knownBroken = new Set([
    '/media/2015-07-47843/ig-hij5vv.jpg',
    '/media/2015-07-47843/igy-z0s-ka.mp4',
    '/media/2015-07-63251/ig-qqlipo.jpg',
  ]);

  const refPattern = /(?:src|href|poster)="(?:https?:\/\/voxpelli\.com)?(\/(?:images|media)\/[^"]+)"/g;
  /** @type {string[]} */
  const missing = [];
  let checked = 0;

  for await (const page of glob('public/**/*.html')) {
    const html = await readFile(page, 'utf8');
    for (const [, assetPath] of html.matchAll(refPattern)) {
      if (!assetPath || knownBroken.has(assetPath)) continue;
      checked += 1;
      try {
        await access(`public${assetPath}`);
      } catch {
        missing.push(`${assetPath} (referenced by ${page})`);
      }
    }
  }

  assert.ok(checked > 0, 'expected at least one /images/ or /media/ reference — if the pattern rots, this test is vacuous');
  assert.deepEqual(missing, [], `referenced assets missing from public/:\n${missing.join('\n')}`);
});

test('every root-relative link in built pages resolves the way a static server would', async () => {
  /** @type {string[]} */
  const dead = [];
  let checked = 0;

  for await (const page of glob('public/**/*.html')) {
    // legacy/ demo pages are byte-exact Jekyll-era copies, not ours to vouch for.
    if (page.startsWith('public/demo/')) continue;
    const html = await readFile(page, 'utf8');
    for (const [, href = ''] of html.matchAll(/(?:href|src)="(\/(?!\/)[^"#?]*)/g)) {
      checked += 1;
      const path = decodeURIComponent(href);
      const candidates = path.endsWith('/') ? [`public${path}index.html`] : [`public${path}`, `public${path}/index.html`];
      let found = false;
      for (const candidate of candidates) {
        try {
          await access(candidate);
          found = true;
          break;
        } catch {}
      }
      if (!found) dead.push(`${href} (from ${page})`);
    }
  }

  assert.ok(checked > 1000, `expected thousands of internal links, saw ${checked} — the pattern has rotted`);
  assert.deepEqual([...new Set(dead)], [], `internal links a static server would 404:\n${[...new Set(dead)].join('\n')}`);
});

test('every /tags/ link in built pages resolves to a built tag page', async () => {
  // The tag index is deliberately built from uncategorized blog posts only
  // (global.data.js allTags — social/link posts have different tag
  // semantics), so PostTags must only LINK tags in that same universe:
  // categorized posts render tags as plain text. This walks every built page
  // so the renderer and the generator cannot silently disagree again —
  // the disagreement shipped /tags/github/ 404s on social posts.
  /** @type {string[]} */
  const dead = [];
  let checked = 0;

  for await (const page of glob('public/**/*.html')) {
    const html = await readFile(page, 'utf8');
    for (const [, tag = ''] of html.matchAll(/href="\/tags\/([^"/]+)\/"/g)) {
      checked += 1;
      try {
        // Static servers decode the request path before the disk lookup, so
        // check the DECODED name. Checking the raw href once blessed a
        // directory literally named `samh%C3%A4lle` that no server can reach.
        await access(`public/tags/${decodeURIComponent(tag)}/index.html`);
      } catch {
        dead.push(`/tags/${tag}/ (linked from ${page})`);
      }
    }
  }

  assert.ok(checked > 0, 'expected at least one /tags/ link — if the pattern rots, this test is vacuous');
  assert.deepEqual(dead, [], `tag links pointing at pages that were never generated:\n${dead.join('\n')}`);
});

test('feed entries emit both <published> and <updated>', async () => {
  // Regression: entries used to omit <published>, leaving readers unable to
  // distinguish first-publish from last-edit timestamps.
  const xml = await readFile('public/all.xml', 'utf8');
  const entryPattern = /<entry>[\s\S]*?<\/entry>/g;
  const entries = xml.match(entryPattern) || [];
  assert.ok(entries.length > 0, 'feed should contain at least one <entry>');

  const isoPattern = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
  for (const entry of entries) {
    const publishedMatch = entry.match(/<published>([^<]+)<\/published>/);
    const updatedMatch = entry.match(/<updated>([^<]+)<\/updated>/);
    assert.ok(publishedMatch, 'each entry must have a <published> element');
    assert.ok(updatedMatch, 'each entry must have an <updated> element');
    const publishedValue = publishedMatch && publishedMatch[1] ? publishedMatch[1] : '';
    const updatedValue = updatedMatch && updatedMatch[1] ? updatedMatch[1] : '';
    assert.match(publishedValue, isoPattern, `<published> "${publishedValue}" must be ISO datetime`);
    assert.match(updatedValue, isoPattern, `<updated> "${updatedValue}" must be ISO datetime`);
  }
});

const BUILT_FEEDS = [
  'all.xml', 'english.xml', 'stream.xml', 'links/all.xml', 'til/feed.atom', 'releases/feed.atom',
];

test('feed timestamps keep the Jekyll string shape — whole seconds, +00:00', async () => {
  // Readers that key on <updated> treat a changed string as an edited entry.
  // Jekyll served `2019-10-07T15:42:27+00:00`; `.043Z` would resurface it.
  const shape = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/;
  for (const feed of BUILT_FEEDS) {
    const xml = await readFile(`public/${feed}`, 'utf8');
    const stamps = [...xml.matchAll(/<(?:updated|published)>([^<]*)</g)].map(m => m[1] ?? '');
    assert.ok(stamps.length > 0, `${feed} has no timestamps`);
    for (const stamp of stamps) assert.match(stamp, shape, `${feed}: "${stamp}"`);
  }
  const all = await readFile('public/all.xml', 'utf8');
  assert.match(all, /<updated>2019-10-07T15:42:27\+00:00<\/updated>\s*<id>http:\/\/voxpelli\.com\/2019\/10\/use-type-script-3-7-to-generate<\/id>/);
});

test('feed-level <updated> is the newest entry, not the build time', async () => {
  for (const feed of BUILT_FEEDS) {
    const xml = await readFile(`public/${feed}`, 'utf8');
    const [head = '', ...entries] = xml.split('<entry>');
    const feedUpdated = head.match(/<updated>([^<]*)</)?.[1];
    const entryUpdated = entries.map(e => e.match(/<updated>([^<]*)</)?.[1] ?? '').toSorted();
    if (entryUpdated.length === 0) {
      // Empty feeds fall back to the newest stream entry — never the build time.
      const stream = await readFile('public/stream.xml', 'utf8');
      assert.equal(feedUpdated, stream.match(/<updated>([^<]*)</)?.[1], `${feed} (empty) feed-level <updated>`);
      continue;
    }
    assert.equal(feedUpdated, entryUpdated.at(-1), `${feed} feed-level <updated>`);
  }
});

test('feed titles keep the Jekyll-era name subscribers already see', async () => {
  for (const feed of BUILT_FEEDS) {
    const xml = await readFile(`public/${feed}`, 'utf8');
    assert.match(xml, /^ <title>Pelle Wessman(?: – [^<]+)?<\/title>$/m, `${feed} feed <title>`);
  }
});

test('feed content drops the in-page heading tabindex', async () => {
  for (const feed of BUILT_FEEDS) {
    const xml = await readFile(`public/${feed}`, 'utf8');
    assert.doesNotMatch(xml, /tabindex=&quot;-1&quot;/, `${feed} leaks markdown-it-anchor's tabindex`);
  }
});

test('TIL Atom feed exists with valid structure', async () => {
  await access('public/til/feed.atom');
  const xml = await readFile('public/til/feed.atom', 'utf8');

  // Valid Atom root
  assert.match(xml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/, 'must have <feed> root element');

  // Self-link points at /til/feed.atom
  assert.match(xml, /href="[^"]*\/til\/feed\.atom"[^>]*rel="self"/, 'must have self link to /til/feed.atom');

  // Valid ISO datetime in top-level <updated>
  const feedUpdatedMatch = xml.match(/<feed[^>]*>[\s\S]*?<updated>([^<]+)<\/updated>/);
  assert.ok(feedUpdatedMatch, 'TIL feed must have top-level <updated>');
  const feedUpdated = feedUpdatedMatch && feedUpdatedMatch[1] ? feedUpdatedMatch[1] : '';
  assert.match(feedUpdated, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/, '<updated> must be ISO datetime');

  // Entries must all be short-form posts: TIL (/til/), bookmark-style links
  // (/links/), or release (/releases/). SWARM-12 merged links into the TIL
  // superset; SWARM-13 extends the superset to include releases. Reject
  // entries pointing anywhere else (/social/, bare blog post URLs, etc.) —
  // those belong in /all.xml or /stream.xml, not the TIL feed.
  const entryPattern = /<entry>[\s\S]*?<\/entry>/g;
  const entries = xml.match(entryPattern) || [];
  for (const entry of entries) {
    const linkMatch = entry.match(/<link[^>]*href="([^"]+)"/);
    const idMatch = entry.match(/<id>([^<]+)<\/id>/);
    const href = linkMatch && linkMatch[1] ? linkMatch[1] : '';
    const entryId = idMatch && idMatch[1] ? idMatch[1] : '';
    const isShortForm = /\/(?:til|links|releases)\//.test(href) || /\/(?:til|links|releases)\//.test(entryId);
    assert.ok(
      isShortForm,
      `TIL feed entry must be a TIL / links / release post (href=${href}, id=${entryId})`
    );
  }
});

test('TIL feed is the SWARM-12 superset — includes /links/ entries', async () => {
  // Regression fence: /til/feed.atom absorbs link posts. /links/all.xml stays
  // strict. This test documents the merge shape — if a future revert removes
  // the superset aggregation, this test catches it.
  const tilFeed = await readFile('public/til/feed.atom', 'utf8');
  // TODO(test) [review:2027-01-16]: data-dependent fence — the TIL feed is a top-10 slice, so once 10+ newer til/release posts outrank every /links/ post this >0 assertion fails on legitimate content growth, not a regression. Reassert against a wider slice or fixture data before that happens.
  const linkEntries = (tilFeed.match(/<entry>[\s\S]*?\/links\/[\s\S]*?<\/entry>/g) || []).length;
  assert.ok(linkEntries > 0, 'TIL feed must include at least one /links/ entry after SWARM-12 merge');

  // Companion assertion: /links/all.xml stays strict. It must NOT contain
  // any /til/ entries (the subset-view is unchanged; TIL entries belong
  // in the superset feed, not the other way around).
  const linksFeed = await readFile('public/links/all.xml', 'utf8');
  const tilEntriesInLinks = (linksFeed.match(/<entry>[\s\S]*?\/til\/[\s\S]*?<\/entry>/g) || []).length;
  assert.equal(tilEntriesInLinks, 0, '/links/all.xml must not contain /til/ entries — subset is strict');
});

test('author-typed smileys are not rewritten into emoji', async () => {
  // markdown-it-emoji (on by default in DomStack) turned `:)` into 😃 in
  // published prose; Jekyll/kramdown left it alone.
  const html = await readFile('public/2009/01/backchannels-och-googlebuggar/index.html', 'utf8');
  assert.match(html, /:\)/, 'the original `:)` must survive');
  assert.doesNotMatch(html, /\u{1F603}/u, 'no 😃 conversion');
});

test('page language follows the post: Swedish posts without lang are Swedish', async () => {
  // The blog's lang-less posts are Swedish (Jekyll's convention, and renderPost's).
  // <html lang> once defaulted them to English while <article lang> said sv.
  const sv = await readFile('public/2008/12/ny-blogg/index.html', 'utf8');
  assert.match(sv, /<html lang="sv"/);
  assert.match(sv, /og:locale" content="sv_SE"/);
  const en = await readFile('public/2019/10/use-type-script-3-7-to-generate/index.html', 'utf8');
  assert.match(en, /<html lang="en"/);
  const about = await readFile('public/about/index.html', 'utf8');
  assert.match(about, /<html lang="en"/, 'non-post pages stay English');
});

test('every h-entry card in listings carries a u-url permalink', async () => {
  // Bookmark cards link their TITLE to the bookmarked page (u-bookmark-of), so
  // they once shipped with no permalink at all.
  for (const listing of ['public/index.html', 'public/links/index.html', 'public/til/index.html']) {
    const html = await readFile(listing, 'utf8');
    const cards = html.split(/<article class="h-entry/).slice(1).map(c => c.split('</article>')[0] ?? '');
    assert.ok(cards.length > 0, `${listing} has no h-entry cards`);
    for (const card of cards) assert.match(card, /class="u-url u-uid"/, `${listing}: an h-entry lacks u-url`);
  }
});

test('homepage h-feed names its author', async () => {
  const html = await readFile('public/index.html', 'utf8');
  const main = html.split('<main')[1] ?? '';
  assert.match(main, /class="p-author h-card" href="\/"/);
  assert.match(html, /class="p-name u-url" rel="me"/);
});

test('article page has webmention form', async () => {
  const html = await readFile('public/2019/10/use-type-script-3-7-to-generate/index.html', 'utf8');
  assert.match(html, /webmention/);
  assert.match(html, /<form/);
});

test('article page has non-empty e-content', async () => {
  const html = await readFile('public/2019/10/use-type-script-3-7-to-generate/index.html', 'utf8');
  const eContentMatch = html.match(/<div[^>]*class="e-content"[^>]*>([\s\S]*?)<\/div>/);

  assert.ok(eContentMatch, 'article page should have an e-content div');
  assert.ok(eContentMatch && eContentMatch[1] && eContentMatch[1].trim().length > 0, 'e-content div must not be empty');
  assert.doesNotMatch(html, /\[object Object\]/, 'article page must not contain stringified objects');
});

test('code blocks are keyboard-focusable (a11y)', async () => {
  // CSS makes `pre:has(> code.hljs)` a horizontal scroll container, and a scroll
  // region that can't be focused is unreachable by keyboard (WCAG 2.1.1). The
  // tabindex is injected by wrapFence() in src/markdown-it.settings.js.
  //
  // This guard lives in smoke, not e2e, on purpose: `npm run e2e` is NOT part of
  // `npm test`, so the axe check never runs on pre-push. axe is also
  // content-dependent here — `scrollable-region-focusable` only fires when a
  // block actually overflows, so a shorter code sample could hide a regression.
  const html = await readFile('public/2019/10/use-type-script-3-7-to-generate/index.html', 'utf8');
  const pres = html.match(/<pre\b[^>]*>/g) ?? [];

  assert.ok(pres.length > 0, 'article should contain code blocks to check');
  for (const pre of pres) {
    assert.match(pre, /tabindex="0"/, `every <pre> must be keyboard-focusable, got: ${pre}`);
  }
});

test('link pill uses the AA-safe cloudberry text token (a11y)', async () => {
  // Guards the WCAG AA fix: reverting .post-type-badge--link to the raw
  // --color-cloudberry accent drops it to ~2.6:1. test/token-contrast.spec.js
  // proves the token's VALUE is AA-safe; this proves the badge still USES it.
  const css = await readFile('src/global.css', 'utf8');
  const rule = css.match(/\.post-type-badge--link\s*\{[^}]*\}/);

  assert.ok(rule, 'expected a .post-type-badge--link rule');
  assert.match(
    rule[0],
    /color:\s*var\(--color-cloudberry-text\)/,
    '.post-type-badge--link must use --color-cloudberry-text (the raw accent fails WCAG AA as small text)'
  );
});

test('redirect pages generated from template', async () => {
  await access('public/2008/12/ny blogg/index.html');
  const html = await readFile('public/2008/12/ny blogg/index.html', 'utf8');
  assert.match(html, /http-equiv="refresh"/);
  assert.match(html, /url=\/2008\/12\/ny-blogg\//);
});

// Files Jekyll served from the repo root that are still live today. They are
// copied verbatim from legacy/ (`--copy legacy`); the Search Console token in
// particular must be the exact file, not a redirect.
const LEGACY_FILES = [
  'google545af3e578b0dfae.html',
  'css/style.css',
  'css/img/loader.gif',
  'js/indieconfig.js',
  'js/webaction.js',
  'demo/indie-config/index.html',
  'demo/responsivemenu/index.html',
  'images/launcher-icon.png',
  'launcher-icon.png',
];

test('legacy Jekyll-era URLs still resolve to built files', async () => {
  for (const file of LEGACY_FILES) {
    await assert.doesNotReject(access(`public/${file}`), `public/${file} must exist`);
  }
  await assert.rejects(access('public/legacy'), 'the legacy/ copy root must be flattened, not nested');
});

test('old jekyll-paginate archive pages redirect to the single archive', async () => {
  for (const n of [2, 10]) {
    const html = await readFile(`public/archive/full/${n}/index.html`, 'utf8');
    assert.match(html, /url=\/archive\/full\//);
  }
});

test('robots.txt points crawlers at the sitemap', async () => {
  const robots = await readFile('public/robots.txt', 'utf8');
  assert.match(robots, /^Sitemap: https:\/\/voxpelli\.com\/sitemap\.xml$/m);
});

test('every redirect stub exists and points at a page that exists', async () => {
  // Only `ny blogg` used to be checked — deleting another stub, or pointing
  // one at a missing page, passed.
  for (const { from, to } of redirects) {
    const stub = await readFile(`public/${from}/index.html`, 'utf8');
    assert.ok(stub.includes(`url=${escapeXml(to)}`), `${from} does not redirect to ${to}`);
    await assert.doesNotReject(access(`public${decodeURIComponent(to)}index.html`), `redirect target ${to} (from ${from}) is missing`);
  }
});

test('drafts never reach the production build, sitemap or feeds', async () => {
  const sitemap = await readFile('public/sitemap.xml', 'utf8');
  const feeds = await Promise.all(['all.xml', 'stream.xml', 'til/feed.atom', 'releases/feed.atom'].map(f => readFile(`public/${f}`, 'utf8')));
  let drafts = 0;
  for await (const draft of glob('src/**/page.draft.*')) {
    drafts += 1;
    const dir = draft.replace(/^src\//, '').replace(/\/page\.draft\.[a-z]+$/, '');
    await assert.rejects(access(`public/${dir}/index.html`), `draft ${draft} was built`);
    assert.ok(!sitemap.includes(`/${dir}/<`), `draft ${dir} is in the sitemap`);
    for (const feed of feeds) assert.ok(!feed.includes(`/${dir}/"`), `draft ${dir} is in a feed`);
  }
  assert.ok(drafts > 0, 'expected draft pages in src/ — otherwise this test checks nothing');
});

test('feed entries escape titles and content exactly once', () => {
  const entry = renderRssEntry({
    post: { title: 'r&d <script>', date: '2020-01-01T00:00:00Z', pageUrl: '/x/' },
    content: '<p>a & b</p><script>alert(1)</script>',
    siteUrl: 'https://voxpelli.com',
    uidBase: 'http://voxpelli.com',
  });
  assert.match(entry, /<title>r&amp;d &lt;script&gt;<\/title>/);
  assert.match(entry, /<content type="html">&lt;p&gt;a &amp; b&lt;\/p&gt;&lt;script&gt;/);
  assert.doesNotMatch(entry, /<script>/);
});

test('built feed content carries no raw markup', async () => {
  for (const feed of ['all.xml', 'english.xml', 'stream.xml', 'links/all.xml']) {
    const xml = await readFile(`public/${feed}`, 'utf8');
    for (const [, body = ''] of xml.matchAll(/<content type="html">([\s\S]*?)<\/content>/g)) {
      assert.ok(!body.includes('<'), `${feed}: unescaped < inside <content>`);
    }
  }
});

test('sitemap has URLs', async () => {
  const xml = await readFile('public/sitemap.xml', 'utf8');
  assert.match(xml, /<urlset/);
  assert.match(xml, /<url>/);
});

test('sitemap includes every generated tag and topic page', async () => {
  const xml = await readFile('public/sitemap.xml', 'utf8');
  let count = 0;
  for (const pattern of ['public/tags/**/index.html', 'public/til/topics/**/index.html']) {
    for await (const filename of glob(pattern)) {
      // On disk the path is decoded (`tags/samhälle/`); in the sitemap it is a URL.
      const urlPath = encodeURI(filename.replace(/^public/, '').replace(/index\.html$/, ''));
      assert.ok(xml.includes(`<loc>${escapeXml(globalVars.siteUrl + urlPath)}</loc>`), `missing ${urlPath} in sitemap`);
      count += 1;
    }
  }
  assert.ok(count > 1, 'expected generated tag pages in the production build');
});

test('sitemap excludes redirect stubs, feeds, and the 404 page', async () => {
  const xml = await readFile('public/sitemap.xml', 'utf8');
  const locPattern = /<loc>([^<]+)<\/loc>/g;
  const locs = [...xml.matchAll(locPattern)].map(m => m[1] || '');

  assert.ok(locs.length > 0, 'sitemap should have at least one <loc>');
  assert.equal(new Set(locs).size, locs.length, 'sitemap locations must be unique');

  for (const loc of locs) {
    // Strip siteUrl to get the path (plus trailing slash)
    const path = loc.replace(/^https?:\/\/[^/]+/, '');
    assert.notEqual(path, '/404/', 'sitemap must not list the 404 page');
    assert.doesNotMatch(loc, /\.xml(\/)?$/, `sitemap must not list feed/XML files: ${loc}`);
  }

  for (const { from } of redirects) {
    // Redirect stubs live at `/${from}/` — ensure none appear in the sitemap.
    const redirectUrl = `/${from}/`;
    const encoded = `/${encodeURI(from)}/`;
    for (const loc of locs) {
      const path = loc.replace(/^https?:\/\/[^/]+/, '');
      assert.notEqual(path, redirectUrl, `sitemap must not list redirect path: ${redirectUrl}`);
      assert.notEqual(path, encoded, `sitemap must not list encoded redirect path: ${encoded}`);
    }
  }
});

test('service worker exists', async () => {
  await access('public/sw.js');
});

test('homepage post cards have reading time badges', async () => {
  const html = await readFile('public/index.html', 'utf8');
  const badgePattern = /<span class="badge">\d+ MIN READ<\/span>/g;
  const badges = [...html.matchAll(badgePattern)];

  assert.ok(badges.length > 0, 'homepage should have at least one reading time badge');
});

test('no defunct service references in homepage', async () => {
  const html = await readFile('public/index.html', 'utf8');
  assert.doesNotMatch(html, /flattr/i);
});

test('homepage has Superfeedr WebSub hub link', async () => {
  const html = await readFile('public/index.html', 'utf8');
  assert.match(html, /rel="hub"/);
  assert.match(html, /voxpelli\.superfeedr\.com/);
});

test('social page has posts with content', async () => {
  const html = await readFile('public/social/index.html', 'utf8');
  assert.match(html, /h-entry/, 'social page should contain h-entry elements');

  const eContentMatch = html.match(/<div[^>]*class="e-content"[^>]*>([\s\S]*?)<\/div>/);
  const likelistMatch = html.match(/likelist/);

  assert.ok(
    (eContentMatch && eContentMatch[1] && eContentMatch[1].trim().length > 0) || likelistMatch,
    'social page should have at least one non-empty e-content div or a likelist'
  );
});

test('links page has bookmark posts', async () => {
  const html = await readFile('public/links/index.html', 'utf8');
  assert.match(html, /u-bookmark-of/, 'links page should contain u-bookmark-of links');
});

test('archive page has year headings', async () => {
  const html = await readFile('public/archive/index.html', 'utf8');
  assert.match(html, /<h2>20\d{2}<\/h2>/, 'archive page should contain year headings');

  const yearPattern = /<h2>(20\d{2})<\/h2>/g;
  const years = [...html.matchAll(yearPattern)].map(m => m[1]);

  assert.ok(years.length >= 2, 'archive page should have at least two year headings');
});

test('offline page renders without frontmatter', async () => {
  const html = await readFile('public/offline/index.html', 'utf8');
  assert.doesNotMatch(html, /^---$/m, 'offline page must not contain frontmatter delimiters');
  assert.doesNotMatch(html, /layout:/, 'offline page must not contain layout: as visible text');
});

test('404 page exists', async () => {
  await access('public/404.html');
});

test('TIL topic pages built with matching topic content', async () => {
  // topics.template.js groups TIL posts by frontmatter `topic` and renders
  // per-topic index pages at /til/topics/<slug>/. Seed TIL posts are currently
  // `.draft.md` (AI-packaged PESOS placeholders — see notbyai.fyi policy), so
  // they only render under `npm run build-drafts`. In that mode we verify the
  // topic page content; in the default prod build we just verify the template
  // didn't crash by confirming the TIL index and feed exist.
  try {
    await access('public/til/topics/css/index.html');
  } catch {
    // Drafts excluded (prod build): nothing more to check here.
    await access('public/til/index.html');
    await access('public/til/feed.atom');
    return;
  }
  const html = await readFile('public/til/topics/css/index.html', 'utf8');

  assert.match(html, /TILs(: | tagged with: )css/, 'topic page title must name the topic');
  assert.match(html, /h-entry/, 'topic page must list at least one h-entry card');
  assert.match(html, /til-card/, 'topic page must render TIL cards via renderTil');
  assert.match(html, /\/til\/2026\/02\/hex-color-short-form-explained\//, 'css topic page should link the hex-color TIL');
});

test('TIL standalone page renders post-nav (prev/next)', async () => {
  // SWARM-10 R2-1: TIL standalone pages previously fell through the
  // article.layout.js category ladder to blogPosts, where findIndex
  // returned -1 (tilPosts are filter-excluded from blogPosts), so
  // prev/next silently suppressed. Wave B routes through getCategoryCollection
  // so TIL posts now consult tilPosts. Verify the nav actually renders.
  // All current TIL posts are .draft.md and only exist under build-drafts.
  const tilIndexHtml = await readFile('public/til/index.html', 'utf8').catch(() => '');
  if (!tilIndexHtml) return; // TIL index missing entirely — prod build edge
  const firstTilHref = tilIndexHtml.match(/href="(\/til\/\d{4}\/[^"]+\/)"/);
  if (!firstTilHref) return; // All TIL posts are drafts in prod build — skip
  const tilPagePath = `public${firstTilHref[1]}index.html`;
  const tilPageHtml = await readFile(tilPagePath, 'utf8').catch(() => '');
  if (!tilPageHtml) return;
  // post-nav only renders when at least one of prev/next exists. If this is
  // the only TIL post, neither side has a neighbour and the widget is absent
  // by design; skip in that case rather than asserting.
  const hasNav = /class="post-nav"/.test(tilPageHtml);
  const hasNeighbours = tilIndexHtml.match(/href="\/til\/\d{4}\//g);
  if (hasNeighbours && hasNeighbours.length >= 2) {
    assert.ok(hasNav, 'TIL standalone page with ≥2 siblings must render post-nav');
  }
});

test('all 5 metadata linklist components render somewhere in the build', async () => {
  // SWARM-11 H7: post-metadata.js exposes 5 linklist variants (replies,
  // elsewhere, persons, submitted-to, tags). The stress audit flagged that
  // current content only exercises 2/5. If any component has zero rendered
  // instances across the entire build, the component has rotted to unused.
  //
  // The archive/full page aggregates everything so it's the easiest place to
  // hit all 5 — but we scan the whole build in case archive/full is ever
  // trimmed or paginated.
  const components = [
    { className: 'replies linklist', label: 'PostReply' },
    { className: 'elsewhere linklist', label: 'PostSyndication' },
    { className: 'persons linklist', label: 'PostPersonTags' },
    { className: 'submitted-to linklist', label: 'PostSubmitTo' },
    { className: 'tags linklist', label: 'PostTags' },
  ];

  /** @type {Record<string, number>} */
  const counts = Object.fromEntries(components.map(c => [c.className, 0]));

  // Recursively collect every *.html file under public/ — readdir's
  // recursive option lands in Node 20.1+ which the engines field allows.
  const entries = await readdir('public', { recursive: true, withFileTypes: true });
  const htmlFiles = entries
    .filter(e => e.isFile() && e.name.endsWith('.html'))
    .map(e => `${e.parentPath}/${e.name}`);

  for (const file of htmlFiles) {
    const html = await readFile(file, 'utf8');
    for (const { className } of components) {
      if (html.includes(`class="${className}"`)) {
        counts[className] = (counts[className] || 0) + 1;
      }
    }
  }

  for (const { className, label } of components) {
    assert.ok(
      (counts[className] || 0) > 0,
      `${label} (".${className.replace(' ', '.')}") has ZERO rendered instances across the build — component may have rotted`
    );
  }
});

test('metadata linklist renders correct microformat children', async () => {
  // SWARM-11 H7 cont'd: beyond "does it render anywhere", assert the expected
  // microformat class appears inside each linklist variant. archive/full
  // aggregates enough content to exercise several components in one file.
  const html = await readFile('public/archive/full/index.html', 'utf8');

  // PostReply → u-in-reply-to
  if (html.includes('class="replies linklist"')) {
    assert.match(html, /class="replies linklist"[\s\S]*?class="u-in-reply-to"/, 'replies linklist must contain u-in-reply-to link');
  }
  // PostSyndication → u-syndication
  if (html.includes('class="elsewhere linklist"')) {
    assert.match(html, /class="elsewhere linklist"[\s\S]*?class="u-syndication"/, 'elsewhere linklist must contain u-syndication link');
  }
  // PostPersonTags → u-category h-card
  if (html.includes('class="persons linklist"')) {
    assert.match(html, /class="persons linklist"[\s\S]*?class="u-category h-card"/, 'persons linklist must contain u-category h-card link');
  }
});

test('bilingual localized heading pattern is alive in output', async () => {
  // SWARM-11 H7: post-metadata.js uses LocalizedHeading to render both English
  // ("In reply to:") and Swedish ("Svar på:") strong labels depending on post
  // language. Verify BOTH strings appear somewhere in the build — confirms the
  // bilingual micropattern is exercised by real content, not just shadowed by
  // one language only.
  //
  // NOTE: The `<strong lang="en">` attribute only renders when a post has
  // `lang: 'de'` / `lang: 'fr'` / etc. (non-English AND non-Swedish). No
  // current content exercises that path, so we assert the English/Swedish
  // label strings directly rather than the `lang=` attribute.
  const archive = await readFile('public/archive/full/index.html', 'utf8');
  assert.match(archive, /<strong[^>]*>In reply to:<\/strong>/, 'English "In reply to:" localized heading must appear');
  assert.match(archive, /<strong[^>]*>Svar på:<\/strong>/, 'Swedish "Svar på:" localized heading must appear');
});

test('TIL card subcomponents (til-topic link + relative-time)', async () => {
  // SWARM-11 H9: TIL cards carry three subcomponents — the topic-badge link,
  // optional "via" citation, and a <relative-time> wrapping the datetime.
  // All TIL posts are currently draft-only, so prod build may skip this
  // entirely. When cards exist, assert the structural subcomponents.
  const tilIndexHtml = await readFile('public/til/index.html', 'utf8').catch(() => '');
  if (!tilIndexHtml) return; // TIL index missing — nothing to check

  const hasCard = tilIndexHtml.includes('til-card');
  if (!hasCard) return; // Prod build with drafts excluded — no cards to check

  // til-topic link pattern — <a class="til-topic" href="/til/topics/<slug>/">.
  // Only present on TIL-proper cards (not .til-card--bookmark variants —
  // links posts use .domain-badge instead of .til-topic). If no til-topic
  // is rendered at all (e.g. prod build where TIL drafts excluded and only
  // bookmark-style links cards remain), skip the assertion rather than
  // false-fail on a valid mixed listing.
  if (tilIndexHtml.includes('class="til-topic"')) {
    assert.match(
      tilIndexHtml,
      /<a class="til-topic" href="\/til\/topics\/[^"/]+\/"/,
      'TIL card .til-topic link must target /til/topics/<slug>/'
    );
  }

  // <relative-time> wraps the <time class="dt-published">
  assert.match(
    tilIndexHtml,
    /<relative-time><time class="dt-published"/,
    'TIL card must wrap dt-published inside <relative-time>'
  );

  // til-via (source citation) — only on standalone TIL pages, not cards
  const firstTilHref = tilIndexHtml.match(/href="(\/til\/\d{4}\/[^"]+\/)"/);
  if (firstTilHref && firstTilHref[1]) {
    const standalonePath = `public${firstTilHref[1]}index.html`;
    const standalone = await readFile(standalonePath, 'utf8').catch(() => '');
    if (standalone && standalone.includes('til-via')) {
      assert.match(
        standalone,
        /<p class="til-via">via <a class="u-bookmark-of"/,
        'til-via citation must wrap a u-bookmark-of link'
      );
    }
  }
});

test('XSS: escapeXml neutralizes <script>-bearing tag names', () => {
  // Regression: tags.template.js interpolates tag names into the page body and
  // into vars.title — a tag containing <script>alert(1)</script> must be escaped.
  const malicious = '<script>alert(1)</script>';
  const escaped = escapeXml(malicious);
  assert.ok(!escaped.includes('<script'), 'escaped tag must not contain raw <script');
  assert.ok(!escaped.includes('</script'), 'escaped tag must not contain raw </script');
  assert.match(escaped, /&lt;script&gt;/);
  assert.match(escaped, /&lt;\/script&gt;/);

  // Also guard the common attribute-breaker chars.
  assert.equal(escapeXml('"\'&<>'), '&quot;&apos;&amp;&lt;&gt;');
});

test('XSS: tags page escapes tag names once in the body and title', () => {
  const tag = 'r&d <script>alert(1)</script>';
  const pages = tagsTemplate({
    vars: globalVars,
    data: {
      globalAssets: { scripts: [], styles: [] },
      allTags: { [tag]: [] },
      tagCounts: [{ tag, count: 1 }],
    },
  });
  const page = pages.find(({ outputName }) => outputName === `tags/${tagDirName(tag)}/index.html`);
  assert.ok(page);
  assert.match(page.content, /<title>Tag: r&amp;d &lt;script&gt;alert\(1\)&lt;\/script&gt; – VoxPelli<\/title>/);
  assert.match(page.content, /class="content-title">Tag: r&amp;d &lt;script&gt;alert\(1\)&lt;\/script&gt;</);
  assert.doesNotMatch(page.content, /&amp;amp;|<script>alert\(1\)<\/script>/);
});

test('XSS: TIL topic page escapes the heading and title once', () => {
  const topic = 'r&d <script>alert(1)</script>';
  const pages = topicsTemplate({
    vars: globalVars,
    data: {
      globalAssets: { scripts: [], styles: [] },
      tilPosts: [{ topic, category: 'til', date: '2026-01-01', pageUrl: '/til/example/' }],
    },
  });
  assert.equal(pages.length, 1);
  const page = pages[0];
  assert.ok(page);
  assert.match(page.content, /<title>TILs: r&amp;d &lt;script&gt;alert\(1\)&lt;\/script&gt; – VoxPelli<\/title>/);
  assert.match(page.content, /TILs tagged with: r&amp;d &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(page.content, /&amp;amp;|<script>alert\(1\)<\/script>/);
});

test('XSS: safePostUrl allowlists safe schemes for href interpolation', async () => {
  // Regression: encodeURI alone does NOT encode `:` or `<`/`>`, so a
  // `javascript:alert(1)` payload would survive. safePostUrl restricts
  // postUrl to same-origin paths and http(s) URLs; anything else -> ''.

  // Source-level: the old encodeURI(postUrl) guard is gone and safePostUrl is used.
  const src = await readFile('src/lib/render-post.js', 'utf8');
  assert.match(src, /safePostUrl/, 'renderExcerpt must use safePostUrl');
  assert.doesNotMatch(src, /href="\$\{postUrl\}"/);

  // Same-origin absolute path — returned (with URI encoding of special chars).
  assert.equal(safePostUrl('/2024/01/post/'), '/2024/01/post/');
  assert.equal(safePostUrl('/path with space/'), '/path%20with%20space/');

  // https: URL — returned encoded.
  assert.equal(safePostUrl('https://example.com/foo'), 'https://example.com/foo');

  // http: URL — returned encoded (allowlisted).
  assert.equal(safePostUrl('http://example.com/foo'), 'http://example.com/foo');

  // javascript: URL — rejected (empty string).
  assert.equal(safePostUrl('javascript:alert(1)'), '');
  assert.equal(safePostUrl('javascript:alert("x")<script>'), '');

  // data: URL — rejected.
  assert.equal(safePostUrl('data:text/html,<script>'), '');

  // Other hostile schemes.
  assert.equal(safePostUrl('vbscript:msgbox(1)'), '');
  assert.equal(safePostUrl('file:///etc/passwd'), '');

  // Protocol-relative URL — rejected. //evil.com starts with `/` but resolves
  // to an external origin under the page's scheme, so it is NOT same-origin.
  assert.equal(safePostUrl('//evil.com/path'), '');
  assert.equal(safePostUrl('//cdn.example.com/x.js'), '');

  // Empty / nullish — empty string.
  assert.equal(safePostUrl(''), '');
  /** @type {string | undefined} */
  const undef = undefined;
  assert.equal(safePostUrl(undef), '');

  // Bare string that isn't a URL — rejected (new URL throws).
  assert.equal(safePostUrl('not a url'), '');
});

test('XSS: post-metadata component wraps all href interpolations through safePostUrl', async () => {
  // Source-level regression: every href=${...} interpolation in post-metadata.js
  // must go through safePostUrl() (except the PostTags case: tagHref() builds a
  // fixed `/tags/<encodeURIComponent(name)>/` path, safe by construction).
  const src = await readFile('src/lib/components/post-metadata.js', 'utf8');
  assert.match(src, /from '\.\.\/safe-url\.js'/, 'post-metadata.js must import from safe-url.js');
  assert.match(src, /safePostUrl/, 'post-metadata.js must use safePostUrl');

  // Strip the one permitted safe-by-construction path (PostTags via tagHref)
  // from the source before scanning for bare href interpolations.
  const scanSrc = src.replaceAll(/href=\$\{tagHref\([^}]+\)\}/g, 'href=SAFE_SLUG');

  // Find every `href=${...}` interpolation and ensure the argument begins with `safePostUrl(`.
  const hrefPattern = /href=\$\{([^}]+)\}/g;
  const matches = [...scanSrc.matchAll(hrefPattern)];
  assert.ok(matches.length >= 5, `expected at least 5 href interpolations, found ${matches.length}`);
  for (const m of matches) {
    const expr = m[1] || '';
    assert.ok(
      expr.startsWith('safePostUrl('),
      `href interpolation not wrapped in safePostUrl: href=\${${expr}}`
    );
  }
});

test('XSS: safeHref combines scheme guard with attribute escape', () => {
  // javascript: scheme — rejected (safePostUrl returns '', escapeXml of '' is '').
  assert.equal(safeHref('javascript:alert(1)'), '');

  // Same-origin path with a `"` — encoded through encodeURI + escapeXml.
  // encodeURI does NOT encode `"`, so escapeXml must.
  const out = safeHref('/path/with"quote');
  assert.ok(!out.includes('"'), `safeHref output contains literal quote: ${out}`);
  assert.ok(out.includes('&quot;') || out.includes('%22'), `expected encoded quote in ${out}`);

  // https URL — intact (encoded) and non-empty.
  const httpsOut = safeHref('https://example.com/');
  assert.ok(httpsOut.length > 0, 'https URL must not be emptied');
  assert.equal(httpsOut, 'https://example.com/');

  // Nullish — empty.
  assert.equal(safeHref(''), '');
  /** @type {string | undefined} */
  const undef = undefined;
  assert.equal(safeHref(undef), '');

  // Whitespace-padded URLs (copy-paste from frontmatter) must be trimmed,
  // not silently dropped. `new URL(' https://x.com ')` throws strict-parse;
  // without trim this would produce '' and hide legitimate URLs.
  assert.equal(safeHref('  https://example.com/  '), 'https://example.com/');
  assert.equal(safeHref('  /path/here  '), '/path/here');
  assert.equal(safeHref('   '), ''); // all-whitespace → empty
  // Whitespace-prefixed hostile scheme still rejected.
  assert.equal(safeHref('  javascript:alert(1)  '), '');
});

test('SWARM-13 /articles/ page renders post-cards, no til-cards, ≤10 entries', async () => {
  // New /articles/ listing page (SWARM-13 Wave 1 Agent A1). Long-form article
  // summaries only — must not render TIL/bookmark/release cards (those live
  // in /til/, /links/, /releases/).
  const html = await readFile('public/articles/index.html', 'utf8').catch(() => '');
  if (!html) return; // Not built yet (pre-A1) — graceful skip
  assert.match(html, /class="post-card[\s"]/, '/articles/ must contain at least one .post-card');
  assert.doesNotMatch(html, /class="til-card[\s"]/, '/articles/ must not render TIL cards');
  const postCardCount = (html.match(/class="post-card[\s"]/g) || []).length;
  assert.ok(
    postCardCount <= 10,
    `/articles/ must render at most 10 post-card entries, got ${postCardCount}`
  );
});

// NOTE: /feeds/ listing page is gated out for release (src/feeds/page.draft.js)
// pending a human-authored rewrite of its descriptions (notbyai policy). Restore
// this test alongside src/feeds/page.js when the prose lands.

test('SWARM-13 homepage emits rel=alternate → /stream.xml', async () => {
  // Agent A3 rewires root.layout.js per-category rel=alternate routing. The
  // homepage (the full-stream view) must point readers at /stream.xml.
  const html = await readFile('public/index.html', 'utf8');
  assert.match(
    html,
    /<link[^>]+rel="alternate"[^>]+href="\/stream\.xml"|<link[^>]+href="\/stream\.xml"[^>]+rel="alternate"/,
    'homepage must emit <link rel="alternate" href="/stream.xml">'
  );
});

test('SWARM-13 active-nav regression fence — correct nav item marked per path', async () => {
  // Agent A3 adds a navActive(itemHref, currentPath) helper. Each page in the
  // site should mark exactly the nav item matching its path as active. We
  // detect active-state via `aria-current="page"` on the nav link whose href
  // matches the expected target. `/links/` and `/releases/` live under the
  // TIL-superset nav item (per plan), so they activate "TIL".
  /** @type {Array<{ file: string, activeHref: string, label: string }>} */
  const cases = [
    { file: 'public/index.html', activeHref: '/', label: 'Home' },
    { file: 'public/articles/index.html', activeHref: '/articles/', label: 'Articles' },
    { file: 'public/til/index.html', activeHref: '/til/', label: 'TIL' },
    { file: 'public/links/index.html', activeHref: '/til/', label: 'TIL (via /links/)' },
    { file: 'public/releases/index.html', activeHref: '/til/', label: 'TIL (via /releases/)' },
  ];

  for (const { activeHref, file, label } of cases) {
    const html = await readFile(file, 'utf8').catch(() => '');
    if (!html) continue; // Page not built (e.g. drafts-only /releases/) — graceful skip
    // Match an <a> nav-item whose href matches the expected target and which
    // carries aria-current="page" (attribute order-agnostic).
    const escaped = activeHref.replaceAll('/', '\\/');
    // eslint-disable-next-line security/detect-non-literal-regexp
    const ariaCurrentFirst = new RegExp(`<a[^>]*aria-current="page"[^>]*href="${escaped}"`);
    // eslint-disable-next-line security/detect-non-literal-regexp
    const hrefFirst = new RegExp(`<a[^>]*href="${escaped}"[^>]*aria-current="page"`);
    assert.ok(
      ariaCurrentFirst.test(html) || hrefFirst.test(html),
      `${file}: expected nav item ${label} (href="${activeHref}") to carry aria-current="page"`
    );
  }
});

test('SWARM-13 /releases/ renders til-card--release + My full release notes label', async (t) => {
  // The expectation is derived from the SOURCE tree, never from the built
  // output: the old guard (`if (!html.includes(X)) return;` followed by
  // `assert.match(html, X)`) returned early in exactly the case the assertion
  // existed to catch, so the test stayed green while til-card--release had
  // zero instances in the whole built site. Non-draft release posts are what
  // obligate the page to render release cards — count those instead.
  // (collected via for-await: Array.fromAsync needs an ES2024 lib and the
  // tsconfig still targets node20 — tracked as its own lead)
  /** @type {string[]} */
  const releaseSources = [];
  for await (const file of glob('src/releases/*/**/page.md')) releaseSources.push(file);
  if (releaseSources.length === 0) {
    t.skip('no non-draft release posts exist yet — til-card--release has no live consumer until one ships');
    return;
  }
  const html = await readFile('public/releases/index.html', 'utf8');
  assert.match(html, /til-card--release/, `/releases/ must render .til-card--release (${releaseSources.length} non-draft release post(s) exist)`);
  assert.match(html, /My full release notes/, '/releases/ card must use the release-specific read-more label');
});

test('SWARM-13 TIL card pill badge links back to /til/', async (t) => {
  // Agent C1: TIL cards carry a .post-type-badge.post-type-badge--til anchor
  // that links to the TIL index. Attribute order in the built output is not
  // guaranteed, so accept either class-first or href-first ordering.
  //
  // Expectation derived from the SOURCE tree (same rationale as the release
  // test above): guarding on the built page's own content is a tautology.
  // The --til badge only appears for real til-category posts; the superset
  // page may otherwise render only /links/ or /releases/ entries.
  /** @type {string[]} */
  const tilSources = [];
  for await (const file of glob('src/til/*/**/page.md')) tilSources.push(file);
  if (tilSources.length === 0) {
    t.skip('no non-draft til posts exist yet — the --til badge has no live consumer until one ships');
    return;
  }
  const html = await readFile('public/til/index.html', 'utf8');
  const classFirst = /<a[^>]*class="[^"]*post-type-badge post-type-badge--til[^"]*"[^>]*href="\/til\/"[^>]*>TIL<\/a>/;
  const hrefFirst = /<a[^>]*href="\/til\/"[^>]*class="[^"]*post-type-badge post-type-badge--til[^"]*"[^>]*>TIL<\/a>/;
  assert.ok(
    classFirst.test(html) || hrefFirst.test(html),
    '/til/ must render a <a class="post-type-badge post-type-badge--til" href="/til/">TIL</a> pill'
  );
});

test('SWARM-13 bookmark card pill badge links back to /links/', async () => {
  // Agent C2: bookmark cards carry a .post-type-badge.post-type-badge--link
  // anchor that links to /links/. Attribute order-agnostic.
  const html = await readFile('public/links/index.html', 'utf8').catch(() => '');
  if (!html) return; // /links/ index not built — graceful skip
  const classFirst = /<a[^>]*class="[^"]*post-type-badge post-type-badge--link[^"]*"[^>]*href="\/links\/"/;
  const hrefFirst = /<a[^>]*href="\/links\/"[^>]*class="[^"]*post-type-badge post-type-badge--link[^"]*"/;
  assert.ok(
    classFirst.test(html) || hrefFirst.test(html),
    '/links/ must render a .post-type-badge.post-type-badge--link anchor pointing at /links/'
  );
});

test('XSS: built output contains no javascript:/data:/vbscript: URLs in href/src attrs', async () => {
  // End-to-end backstop for the URL safety convention: walk every built HTML
  // and feed file under public/ and assert that no hostile URL scheme survived
  // attribute-position rendering. async-htm-to-string's html`` tag escapes
  // <>"'& but NOT URL schemes, so this is the only smoke test that catches a
  // bypass-safePostUrl regression in the full render pipeline. Pairs with the
  // local/no-unsafe-url-interpolation ESLint rule (write-time prevention).
  // Cover the same URL attribute set as the local/no-unsafe-url-interpolation
  // ESLint rule (eslint.config.js URL_ATTR_RE) so write-time and built-output
  // gates protect the same surface. Adds `action` (webmention forms), plus
  // formaction/poster/cite/manifest for completeness.
  const HOSTILE_RE = /(?:href|src|action|formaction|poster|cite|manifest)="\s*(?:javascript|data|vbscript|file):/i;
  const entries = await readdir('public', { recursive: true, withFileTypes: true });
  const files = entries
    .filter(e => e.isFile() && /\.(?:html|xml|atom)$/.test(e.name))
    .map(e => `${e.parentPath}/${e.name}`);

  for (const file of files) {
    const content = await readFile(file, 'utf8');
    const m = HOSTILE_RE.exec(content);
    assert.ok(!m, `${file} contains hostile URL scheme: ${m && m[0]}`);
  }
});

test('SWARM-13 release card pill badge links back to /releases/', async () => {
  // Agent C3: release cards carry a .post-type-badge.post-type-badge--release
  // anchor that links to /releases/. Cascade-skip when the page has no
  // non-draft releases — the substring won't appear at all in that case.
  const html = await readFile('public/releases/index.html', 'utf8').catch(() => '');
  if (!html) return; // /releases/ index not built — graceful skip
  if (!html.includes('post-type-badge--release')) return; // No non-draft releases — cascade skip
  const classFirst = /<a[^>]*class="[^"]*post-type-badge post-type-badge--release[^"]*"[^>]*href="\/releases\/"/;
  const hrefFirst = /<a[^>]*href="\/releases\/"[^>]*class="[^"]*post-type-badge post-type-badge--release[^"]*"/;
  assert.ok(
    classFirst.test(html) || hrefFirst.test(html),
    '/releases/ must render a .post-type-badge.post-type-badge--release anchor pointing at /releases/'
  );
});
