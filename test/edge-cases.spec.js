import assert from 'node:assert/strict';
import { test } from 'node:test';

import { html, renderToStringSync } from 'async-htm-to-string';

import { filterAndSortPosts } from '../src/lib/posts.js';
import { PostFooter } from '../src/lib/render-post-footer.js';
import { safePostUrl } from '../src/lib/safe-url.js';

// Edge cases no current post triggers. Each one used to fail silently.

/**
 * @param {Record<string, unknown>} vars
 * @returns {Array<{ pageInfo: { path: string }, vars: Record<string, unknown> }>}
 */
const article = vars => [{ pageInfo: { path: 'x' }, vars: { layout: 'article', ...vars } }];

test('an invalid post date fails the build instead of becoming "now"', () => {
  assert.throws(() => filterAndSortPosts(article({ date: '2015-13-01' })), /Invalid date "2015-13-01" in x/);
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
