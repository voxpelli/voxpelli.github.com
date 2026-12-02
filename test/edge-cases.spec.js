import assert from 'node:assert/strict';
import { test } from 'node:test';

import { html, renderToStringSync } from 'async-htm-to-string';

import globalVars from '../src/global.vars.js';
import { extractExcerpt } from '../src/lib/excerpt.js';
import { filterAndSortPosts } from '../src/lib/posts.js';
import { PostFooter } from '../src/lib/render-post-footer.js';
import { safePostUrl } from '../src/lib/safe-url.js';
import { tagDirName } from '../src/lib/tag-path.js';
import tagsTemplate from '../src/tags.template.js';

// Edge cases no current post triggers. Each one used to fail silently.

/**
 * @param {Record<string, unknown>} vars
 * @returns {Array<{ pageInfo: { path: string }, vars: Record<string, unknown> }>}
 */
const article = vars => [{ pageInfo: { path: 'x' }, vars: { layout: 'article', ...vars } }];

test('excerpts never cut inside a blockquote or list', () => {
  const html = '<blockquote><p>one</p><p>two</p><p>three</p></blockquote><p>after the quote, long enough to count</p><p>and more text after that one too</p><p>a tail paragraph that is clearly long enough</p>';
  const { html: excerpt, truncated } = extractExcerpt(html);
  assert.ok(truncated);
  assert.equal((excerpt.match(/<blockquote>/g) ?? []).length, (excerpt.match(/<\/blockquote>/g) ?? []).length, 'every blockquote opened in the excerpt is closed');
});

test('a quote-heavy post still gets a truncated excerpt (and so its read-more link)', () => {
  const { html, truncated } = extractExcerpt('<p>intro</p><blockquote><p>q1</p><p>q2</p><p>q3</p></blockquote><p>commentary that runs on long enough to matter</p>');
  assert.ok(truncated, 'a closed top-level quote counts as an excerpt unit');
  assert.ok(html.endsWith('</blockquote>'), 'the cut lands right after the quote');
});

test('excerpts drop heading anchors so listings cannot repeat an id', () => {
  const { html } = extractExcerpt('<h2 id="tl%3Bdr" tabindex="-1">tl;dr</h2><p>a</p><p>b</p><p>more than twenty characters left here</p>');
  assert.equal(html.includes('id="'), false);
  assert.equal(html.includes('tabindex'), false);
  assert.match(html, /<h2>tl;dr<\/h2>/);
});

test('an invalid post date fails the build instead of becoming "now"', () => {
  assert.throws(() => filterAndSortPosts(article({ date: '2015-13-01' })), /Invalid date "2015-13-01" in x/);
});

test('an invalid `updated:` fails the build naming the post', () => {
  assert.throws(() => filterAndSortPosts(article({ date: '2015-01-01', updated: 'yesterday-ish' })), /Invalid updated "yesterday-ish" in x/);
});

test('an unquoted YAML `updated:` (parsed to a Date) is kept, not dropped', () => {
  const [post] = filterAndSortPosts(article({ date: '2015-01-01', updated: new Date('2024-06-01T10:00:00Z') }));
  assert.equal(post?.updated, '2024-06-01T10:00:00.000Z');
});

test('safePostUrl does not double-encode existing escapes', () => {
  assert.equal(safePostUrl('https://sv.wikipedia.org/wiki/Samh%C3%A4lle'), 'https://sv.wikipedia.org/wiki/Samh%C3%A4lle');
  assert.equal(safePostUrl('https://example.com/a b'), 'https://example.com/a%20b');
  assert.equal(safePostUrl('https://example.com/100%'), 'https://example.com/100%25', 'a bare % is still encoded');
  assert.equal(safePostUrl('javascript:alert(1)'), '');
});

// Changing TZ at runtime is the point of this test: Node re-reads it per Date call.
/* eslint-disable n/no-process-env */
test('rendered dates do not depend on the build machine timezone', () => {
  const original = process.env['TZ'];
  process.env['TZ'] = 'America/Los_Angeles';
  try {
    const rendered = renderToStringSync(html`${PostFooter({
      authorName: 'A',
      post: { date: '2012-07-13T01:00:00Z', pageUrl: '/x/' },
    })}`);
    assert.match(rendered, /13 July 2012/);
  } finally {
    if (original === undefined) delete process.env['TZ'];
    else process.env['TZ'] = original;
  }
});
/* eslint-enable n/no-process-env */

test('two tags that share a tag-page directory fail the build instead of overwriting', () => {
  assert.throws(() => tagsTemplate({
    vars: globalVars,
    data: { globalAssets: {}, allTags: { 'a/b': [], 'a-b': [] }, tagCounts: [{ count: 1, tag: 'a/b' }, { count: 1, tag: 'a-b' }] },
  }), /both map to \/tags\/a-b\//);
});

test('composed and decomposed spellings of a tag share one page', () => {
  assert.equal(tagDirName('samha\u0308lle'), tagDirName('samh\u00E4lle'));
});
