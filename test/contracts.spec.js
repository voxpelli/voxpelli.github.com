/* eslint-disable security/detect-non-literal-fs-filename */

/**
 * Public contracts: things that cannot be taken back once broken.
 *
 * - Feed identities: a changed entry <id> or <updated> makes every subscriber's
 *   reader show the post again (or twice). The ledger was captured from the
 *   live Jekyll feeds BEFORE the cutover, so it is the truth, not our build.
 * - URLs: every URL the Jekyll site served must still resolve.
 * - The service worker version: an unsubstituted version pins every visitor's
 *   cache to one build forever.
 * - Below the ledgers: the feed id scheme and timestamp shape for every entry
 *   (the ledger only holds what the live feeds show today), legacy files,
 *   redirects, robots.txt, the sitemap, and drafts staying out of production.
 *
 * The ledgers in test/contracts/ are APPEND-ONLY. If an entry legitimately
 * changes (a post gains `updated:`), edit the ledger in the same commit, so the
 * change is a reviewed diff — never regenerate it.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, glob, readFile } from 'node:fs/promises';
import { test } from 'node:test';

import globalVars from '../src/global.vars.js';
import { escapeXml } from '../src/lib/escape.js';
import { redirects } from '../src/redirects.template.js';
import { BUILT_FEEDS } from './helpers/built.js';

/** @typedef {{ id: string, title: string, entries: Array<{ id: string, updated: string }> }} LedgerFeed */

/** @type {{ feeds: Record<string, LedgerFeed> }} */
const ledger = JSON.parse(await readFile(new URL('contracts/feed-identities.json', import.meta.url), 'utf8'));

/**
 * @param {string} xml
 * @returns {Map<string, string>} entry id → updated
 */
function entryUpdatedById (xml) {
  /** @type {Map<string, string>} */
  const entries = new Map();
  for (const [, entry = ''] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<id>([^<]*)<\/id>/)?.[1];
    const updated = entry.match(/<updated>([^<]*)<\/updated>/)?.[1];
    if (id && updated) entries.set(id, updated);
  }
  return entries;
}

for (const [feed, expected] of Object.entries(ledger.feeds)) {
  test(`feed contract: ${feed} keeps its production identity`, async () => {
    const xml = await readFile(`public/${feed}`, 'utf8');
    const head = xml.split('<entry>')[0] ?? '';
    assert.equal(head.match(/<id>([^<]*)<\/id>/)?.[1], expected.id, `${feed}: feed-level <id>`);
    assert.equal(head.match(/<title>([^<]*)<\/title>/)?.[1], expected.title, `${feed}: feed-level <title>`);

    const built = entryUpdatedById(xml);
    let present = 0;
    for (const { id, updated } of expected.entries) {
      // Feeds are recent-entry slices, so an entry may drop out — but an entry
      // that is present must carry exactly the string production served.
      const actual = built.get(id);
      if (actual === undefined) continue;
      present += 1;
      assert.equal(actual, updated, `${feed}: <updated> of ${id}`);
    }
    assert.ok(present > 0, `${feed}: no ledger entry is in the built feed — the ids changed, or the ledger is stale`);
  });
}

test('URL contract: every URL the Jekyll site served still resolves', async () => {
  const inventory = await readFile(new URL('contracts/url-inventory.txt', import.meta.url), 'utf8');
  const lines = inventory.split('\n');
  const urls = lines.filter(line => line.startsWith('/'));
  assert.ok(urls.length > 100, 'the inventory looks truncated');

  /** @type {string[]} */
  const missing = [];
  for (const url of urls) {
    const candidates = url.endsWith('/') ? [`public${url}index.html`] : [`public${url}`, `public${url}/index.html`];
    let found = false;
    for (const candidate of candidates) {
      try {
        await access(candidate);
        found = true;
        break;
      } catch {}
    }
    if (!found) missing.push(url);
  }
  assert.deepEqual(missing, [], `production URLs that would 404:\n${missing.join('\n')}`);
});

test('the service worker version is substituted with this build\'s commit', async () => {
  const sw = await readFile('public/sw.js', 'utf8');
  assert.doesNotMatch(sw, /__BUILD_VERSION__/, 'an unsubstituted version pins every visitor\'s cache to one build forever');
  const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.ok(sw.includes(head), `public/sw.js should carry the build's commit (${head}) in its version`);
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
    // releases/feed.atom is legitimately empty while every release is a draft.
    if (!feedPath.includes('releases')) assert.ok(ids.length > 0, `${feedPath} has no entries — nothing was checked`);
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
