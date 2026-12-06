/* eslint-disable security/detect-non-literal-fs-filename */

/**
 * Content integrity: walks the production build in public/ and checks what a
 * reader, a feed reader or a crawler gets — links and assets resolve, feeds
 * are well-formed and escaped once, microformats and webmentions are present,
 * language and code blocks are right, nothing hostile or defunct leaks out.
 *
 * Needs a clean production build: `npm test` runs one first.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import {
  access, glob, readdir, readFile,
} from 'node:fs/promises';

import globalVars from '../src/global.vars.js';
import { renderRssEntry } from '../src/lib/render-rss-entry.js';
import { BUILT_FEEDS } from './helpers/built.js';

test('homepage has h-feed and DomStack assets', async () => {
  const html = await readFile('public/index.html', 'utf8');
  assert.match(html, /h-feed/);
  assert.match(html, /global-[A-Z0-9]+\.css/i);
  assert.match(html, /global\.client-[A-Z0-9]+\.js/i);
  assert.doesNotMatch(html, /\[object Object\]/, 'homepage must not contain stringified objects');
});

test('the service worker runtime-caches every bundle and font the homepage loads, and nothing unhashed', async () => {
  // sw.js caches only content-hashed bundles at runtime: an unhashed one
  // (`npm run dev`'s /global.css) would pin a stale stylesheet. If esbuild's
  // hash format ever drifts from the worker's pattern, offline pages go
  // unstyled with every test still green — so check the real build's URLs.
  const context = vm.createContext({ self: { addEventListener () {} } });
  vm.runInContext(await readFile('public/sw.js', 'utf8'), context);
  const { isHashedAsset } = /** @type {{ isHashedAsset: (url: URL) => boolean }} */ (context);
  const html = await readFile('public/index.html', 'utf8');
  const bundles = [...html.matchAll(/(?:href|src)="(\/global[^"]*\.(?:css|js))"/g)].map(m => m[1] || '');
  assert.ok(bundles.length >= 2, `expected the CSS and JS bundles on the homepage, got ${bundles.join(', ')}`);
  for (const bundle of bundles) {
    assert.ok(isHashedAsset(new URL(bundle, globalVars.siteUrl)), `${bundle} would not be cached for offline use`);
  }
  const stylesheet = bundles.find(bundle => bundle.endsWith('.css')) || '';
  const css = await readFile(`public${stylesheet}`, 'utf8');
  const fonts = [...css.matchAll(/url\("?\.\/([^")]+\.woff2)"?\)/g)].map(m => m[1] || '');
  assert.ok(fonts.length > 0, `expected self-hosted woff2 fonts in ${stylesheet}`);
  for (const font of fonts) {
    assert.ok(isHashedAsset(new URL(`/${font}`, globalVars.siteUrl)), `${font} would not be cached for offline use`);
  }
  for (const unhashed of ['/global.css', '/global.client.js', '/about/', '/avatar.jpg']) {
    assert.equal(isHashedAsset(new URL(unhashed, globalVars.siteUrl)), false, `${unhashed} must not be runtime-cached`);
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

test('every feed is well-formed: ids, titles, rendered content, both timestamps', async () => {
  // One table instead of seven single-feed checks. releases/feed.atom is
  // legitimately empty while every release is a draft.
  for (const feed of BUILT_FEEDS) {
    const xml = await readFile(`public/${feed}`, 'utf8');
    const head = xml.split('<entry>')[0] ?? '';
    assert.match(head, /<id>[^<]+<\/id>/, `${feed}: feed-level <id>`);
    assert.doesNotMatch(xml, /\[object Object\]/, `${feed}: stringified object`);
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
    if (feed !== 'releases/feed.atom') assert.ok(entries.length > 0, `${feed} has no entries`);
    const ids = new Set();
    for (const entry of entries) {
      const id = entry.match(/<id>([^<]+)<\/id>/)?.[1];
      assert.ok(id, `${feed}: entry without <id>`);
      assert.ok(!ids.has(id), `${feed}: duplicate entry <id> ${id}`);
      ids.add(id);
      assert.match(entry, /<title>[^<\s][^<]*<\/title>/, `${feed}: ${id} has an empty <title>`);
      assert.match(entry, /<content type="html">/, `${feed}: ${id} has no rendered content`);
      assert.match(entry, /<published>[^<]+<\/published>/, `${feed}: ${id} lacks <published>`);
      assert.match(entry, /<updated>[^<]+<\/updated>/, `${feed}: ${id} lacks <updated>`);
    }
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

test('listing h-entries carry their microformats: u-url, dt-published, and a name + content where expected', async () => {
  // Every element whose class includes h-entry — <article> cards and the <p>
  // compact likes — up to the next entry. An earlier version split on
  // `<article class="h-entry` and so never saw the `post-card h-entry` blog
  // cards at all.
  /** @type {Array<[string, boolean]>} [listing, entries must have p-name + content] */
  const listings = [
    ['public/index.html', true],
    ['public/articles/index.html', true],
    ['public/links/index.html', true],
    ['public/til/index.html', true],
    ['public/social/index.html', false], // notes: the name is implied by the content
  ];
  for (const [listing, named] of listings) {
    const html = await readFile(listing, 'utf8');
    const starts = [...html.matchAll(/<[a-z]+ class="[^"]*\bh-entry\b[^"]*"/g)].map(m => m.index ?? 0);
    assert.ok(starts.length > 0, `${listing} has no h-entries`);
    for (const [i, start] of starts.entries()) {
      const entry = html.slice(start, starts[i + 1] ?? html.indexOf('</main>', start));
      const where = `${listing} entry #${i + 1}`;
      assert.match(entry, /class="[^"]*\bu-url\b[^"]*"[^>]*href="\/|href="\/[^"]*"[^>]*class="[^"]*\bu-url\b/, `${where}: u-url permalink`);
      assert.match(entry, /class="[^"]*\bdt-published\b[^"]*"[^>]*datetime="\d{4}-\d{2}-\d{2}|datetime="\d{4}-\d{2}-\d{2}[^"]*"[^>]*class="[^"]*\bdt-published\b/, `${where}: dt-published`);
      if (named) {
        assert.match(entry, /\bp-name\b/, `${where}: p-name`);
        assert.match(entry, /\b(?:e-content|p-summary)\b/, `${where}: e-content or p-summary`);
      }
    }
  }
});

test('the identity h-cards: the sidebar card on every page, and the about page', async () => {
  const about = await readFile('public/about/index.html', 'utf8');
  const sidebar = about.match(/<aside class="sidebar h-card p-author">[\s\S]*?<\/aside>/)?.[0];
  assert.ok(sidebar, 'sidebar h-card');
  assert.match(sidebar, /class="[^"]*\bp-name\b/, 'sidebar h-card p-name');
  assert.match(sidebar, /class="[^"]*\bu-url\b/, 'sidebar h-card u-url');
  assert.match(sidebar, /class="[^"]*\bu-photo\b/, 'sidebar h-card u-photo');
  assert.match(sidebar, /class="[^"]*\bp-note\b/, 'sidebar h-card p-note');
  // The about page body is an h-card too (on <html>): name, photo, rel=me.
  const body = about.replace(sidebar, '');
  assert.match(about, /<html[^>]*class="[^"]*\bh-card\b/);
  assert.match(body, /class="[^"]*\bp-name\b/);
  assert.match(body, /<img class="u-photo" src="[^"]+"/);
  assert.ok((body.match(/<a [^>]*rel="[^"]*\bme\b/g) ?? []).length > 0, 'about page rel=me links');
});

test('homepage h-feed names its author', async () => {
  const html = await readFile('public/index.html', 'utf8');
  const main = html.split('<main')[1] ?? '';
  assert.match(main, /class="p-author h-card" href="\/"/);
  assert.match(html, /class="p-name u-url" rel="me"/);
});

test('article pages advertise and accept webmentions', async () => {
  const html = await readFile('public/2019/10/use-type-script-3-7-to-generate/index.html', 'utf8');
  const endpoint = `${globalVars.webmentionEndpoint}/api/webmention`;
  // Discovery: exactly one rel=webmention link, to the endpoint.
  const links = [...html.matchAll(/<link rel="webmention" href="([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(links, [endpoint]);
  // The manual form posts the fields the endpoint expects.
  assert.ok(html.includes(`<form action="${endpoint}" method="post">`), 'form posts to the endpoint');
  assert.match(html, /<label[^>]*for="webmention-source"/);
  assert.match(html, /<input id="webmention-source" name="source" type="url"/);
  assert.match(html, /<input name="target" value="https:\/\/voxpelli\.com\/2019\/10\/use-type-script-3-7-to-generate\/" type="hidden"/);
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
  // This guard lives in node:test, not e2e, on purpose: `npm run test:e2e` is NOT part of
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

test('links page has bookmark posts', async () => {
  const html = await readFile('public/links/index.html', 'utf8');
  assert.match(html, /u-bookmark-of/, 'links page should contain u-bookmark-of links');
});

test('offline page renders without frontmatter', async () => {
  const html = await readFile('public/offline/index.html', 'utf8');
  assert.doesNotMatch(html, /^---$/m, 'offline page must not contain frontmatter delimiters');
  assert.doesNotMatch(html, /layout:/, 'offline page must not contain layout: as visible text');
});

test('404 page exists', async () => {
  await access('public/404.html');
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

  // Each variant is present in today's content; check the child INSIDE each
  // block (a lazy match across the whole page could find it anywhere).
  for (const [variant, child] of [['replies', 'u-in-reply-to'], ['elsewhere', 'u-syndication'], ['persons', 'u-category h-card']]) {
    const blocks = html.split(`class="${variant} linklist"`).slice(1).map(b => b.split('</div>')[0] ?? '');
    assert.ok(blocks.length > 0, `no ${variant} linklist in the archive`);
    for (const block of blocks) assert.ok(block.includes(`class="${child}"`), `a ${variant} linklist lacks ${child}`);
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

test('SWARM-13 /articles/ page renders post-cards, no til-cards, ≤10 entries', async () => {
  // New /articles/ listing page (SWARM-13 Wave 1 Agent A1). Long-form article
  // summaries only — must not render TIL/bookmark/release cards (those live
  // in /til/, /links/, /releases/).
  const html = await readFile('public/articles/index.html', 'utf8');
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

test('post navigation links each article to its true neighbours, both ways', async () => {
  // Pinned: the newest article's older neighbour, and no newer one.
  const newest = await readFile('public/2019/10/use-type-script-3-7-to-generate/index.html', 'utf8');
  assert.match(newest, /<a class="post-nav-link post-nav-prev" href="\/2017\/06\/nar-tagtrafiken-kollapsar\/" rel="prev">/);
  assert.doesNotMatch(newest, /rel="next"/);

  // Every prev/next pair must be mutual: if A says B is prev, B says A is next.
  // A flipped index or a mismatched collection breaks the symmetry somewhere.
  /** @type {Map<string, { prev?: string | undefined, next?: string | undefined }>} */
  const nav = new Map();
  for await (const page of glob('public/**/index.html')) {
    const html = await readFile(page, 'utf8');
    const block = html.match(/<nav class="post-nav"[\s\S]*?<\/nav>/)?.[0];
    if (!block) continue;
    nav.set(page.slice('public'.length, -'index.html'.length), {
      next: block.match(/<a[^>]*href="([^"]+)"[^>]*rel="next"/)?.[1],
      prev: block.match(/<a[^>]*href="([^"]+)"[^>]*rel="prev"/)?.[1],
    });
  }
  assert.ok(nav.size > 50, `expected post navigation on the articles, found ${nav.size} pages`);
  for (const [url, { next, prev }] of nav) {
    if (prev && nav.has(prev)) assert.equal(nav.get(prev)?.next, url, `${url} → prev ${prev} does not point back`);
    if (next && nav.has(next)) assert.equal(nav.get(next)?.prev, url, `${url} → next ${next} does not point back`);
  }
});

test('the nav marks exactly the right item as current', async () => {
  // At most one current item on every page…
  for await (const page of glob('public/**/*.html')) {
    if (page.startsWith('public/demo/')) continue;
    const html = await readFile(page, 'utf8');
    const current = html.match(/aria-current="page"/g) ?? [];
    assert.ok(current.length <= 1, `${page}: ${current.length} nav items marked current`);
  }
  // …and the expected one, with the class forced-colors styles key off.
  // /links/ and /releases/ are subsets of the TIL superset, so they activate TIL.
  /** @type {Array<[string, string]>} */
  const cases = [
    ['public/index.html', '/'],
    ['public/articles/index.html', '/articles/'],
    ['public/til/index.html', '/til/'],
    ['public/links/index.html', '/til/'],
    ['public/releases/index.html', '/til/'],
    ['public/about/index.html', '/about/'],
  ];
  for (const [file, href] of cases) {
    const html = await readFile(file, 'utf8');
    const items = [...html.matchAll(/<a href="([^"]*)" class="nav-item( active)?"( aria-current="page")?>/g)];
    assert.ok(items.length >= 5, `${file}: nav items not found — the markup pattern rotted`);
    for (const [, itemHref, active, current] of items) {
      const expected = itemHref === href;
      assert.equal(Boolean(active), expected, `${file}: ${itemHref} .active`);
      assert.equal(Boolean(current), expected, `${file}: ${itemHref} aria-current`);
    }
  }
});

test('SWARM-13 bookmark card pill badge links back to /links/', async () => {
  // Agent C2: bookmark cards carry a .post-type-badge.post-type-badge--link
  // anchor that links to /links/. Attribute order-agnostic.
  const html = await readFile('public/links/index.html', 'utf8');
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
  // <>"'& but NOT URL schemes, so this is the only built-output test that catches a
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
  assert.ok(files.length > 100, `expected the whole build, found ${files.length} files`);

  for (const file of files) {
    const content = await readFile(file, 'utf8');
    const m = HOSTILE_RE.exec(content);
    assert.ok(!m, `${file} contains hostile URL scheme: ${m && m[0]}`);
  }
});
