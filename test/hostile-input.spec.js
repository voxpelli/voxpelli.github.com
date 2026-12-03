import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderToStringSync } from 'async-htm-to-string';

import globalVars from '../src/global.vars.js';
import { renderPostLike } from '../src/lib/render-post-like.js';
import { renderPost } from '../src/lib/render-post.js';
import { renderTil } from '../src/lib/render-til.js';
import redirectsTemplate from '../src/redirects.template.js';
import rootLayout from '../src/root.layout.js';
import tagsTemplate from '../src/tags.template.js';

/** @import { PostVars } from '../src/lib/render-post.js' */

/**
 * Every place a frontmatter-derived value reaches an href, rendered with a
 * hostile value. These are BEHAVIOUR tests: they pin what the output contains,
 * whichever helper produced it. A mutation pass showed that lint (html``
 * templates only) and the built-output scan (fires only if real content is
 * hostile) left these sinks unguarded — removing the safety call from any of
 * them made nothing go red.
 */

const EVIL = 'javascript:alert(1)';
const HOSTILE = /(?:href|src|action)="\s*javascript:/i;
const base = { authorName: 'A', siteUrl: 'https://x', webmentionEndpoint: 'https://wm' };
const long = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i} ${'word '.repeat(40)}</p>`).join('');

/**
 * @param {unknown} value
 * @returns {string}
 */
const str = value => typeof value === 'string'
  ? value
  : renderToStringSync(/** @type {Parameters<typeof renderToStringSync>[0]} */ (value));

test('blog cards and excerpts drop a hostile pageUrl — title link and read-more alike', () => {
  const card = str(renderPost({ ...base, post: { title: 't', date: '2020-01-01', pageUrl: EVIL }, content: long, excerpt: true }));
  assert.doesNotMatch(card, HOSTILE);
  const ok = str(renderPost({ ...base, post: { title: 't', date: '2020-01-01', pageUrl: '/a"b/' }, content: long, excerpt: true }));
  assert.match(ok, /class="post-read-more" href="\/a(?:%22|&quot;)b\/"/);
});

test('a standalone article drops a hostile pageUrl in its footer permalink', () => {
  const article = str(renderPost({ ...base, post: { title: 't', date: '2020-01-01', pageUrl: EVIL }, content: '<p>x</p>', standalone: true }));
  assert.doesNotMatch(article, HOSTILE);
});

test('bookmark cards drop a hostile bookmark-of or pageUrl', () => {
  /** @type {PostVars[]} */
  const posts = [
    { title: 't', date: '2020-01-01', category: 'links', pageUrl: '/ok/', 'mf-bookmark-of': [EVIL] },
    { title: 't', date: '2020-01-01', category: 'links', pageUrl: EVIL, 'mf-bookmark-of': [] },
  ];
  for (const post of posts) assert.doesNotMatch(str(renderPost({ ...base, post, content: long })), HOSTILE);
});

test('a compact like drops a hostile permalink', () => {
  assert.doesNotMatch(str(renderPostLike({ authorName: 'A', compact: true, post: { date: '2020-01-01', pageUrl: EVIL, 'mf-like-of': ['https://e.com/'] } })), HOSTILE);
});

test('TIL cards drop a hostile via or pageUrl, compact and standalone', () => {
  /** @type {PostVars[]} */
  const posts = [
    { title: 't', date: '2020-01-01', category: 'til', topic: 'x', via: EVIL, pageUrl: '/ok/' },
    { title: 't', date: '2020-01-01', category: 'til', topic: 'x', pageUrl: EVIL },
  ];
  for (const post of posts) {
    assert.doesNotMatch(str(renderTil({ ...base, compact: true, content: long, post })), HOSTILE);
    assert.doesNotMatch(str(renderTil({ ...base, content: long, post })), HOSTILE);
  }
});

test('redirect stubs attribute-escape their target', () => {
  for (const { content } of redirectsTemplate()) {
    for (const [, value = ''] of content.matchAll(/(?:href|content)="([^"]*)"/g)) assert.doesNotMatch(value, /[<>']/);
  }
});

test('the tag index escapes tag names in link text', () => {
  const tag = 'r&d <script>alert(1)</script>"x';
  const pages = tagsTemplate({
    vars: globalVars,
    data: { globalAssets: { scripts: [], styles: [] }, allTags: { [tag]: [] }, tagCounts: [{ count: 1, tag }] },
  });
  const index = pages.find(({ outputName }) => outputName === 'tags/index.html');
  assert.ok(index);
  assert.doesNotMatch(index.content, /<script>alert\(1\)/);
  assert.match(index.content, /r&amp;d &lt;script&gt;alert\(1\)&lt;\/script&gt;&quot;x <span>\(1\)<\/span>/);
});

test('the root layout attribute-escapes a hostile lang', () => {
  const out = rootLayout({ children: '', page: { url: '/x/', path: 'x' }, vars: { ...globalVars, lang: 'en"><script>alert(1)</script>' } });
  assert.match(out, /<html lang="en&quot;&gt;&lt;script&gt;/);
});
