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
 *
 * The ledgers in test/contracts/ are APPEND-ONLY. If an entry legitimately
 * changes (a post gains `updated:`), edit the ledger in the same commit, so the
 * change is a reviewed diff — never regenerate it.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { test } from 'node:test';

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
