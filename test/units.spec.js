/**
 * Units: the source functions behind the risks, called directly with inputs
 * no current post contains — edge cases that used to fail silently, and the
 * escaping and URL-scheme guards that keep frontmatter from becoming XSS.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { html, renderToStringSync } from 'async-htm-to-string';

import globalVars from '../src/global.vars.js';
import { escapeXml } from '../src/lib/escape.js';
import { extractExcerpt } from '../src/lib/excerpt.js';
import { filterAndSortPosts } from '../src/lib/posts.js';
import { PostFooter } from '../src/lib/render-post-footer.js';
import { safeHref, safePostUrl } from '../src/lib/safe-url.js';
import { tagDirName } from '../src/lib/tag-path.js';
import tagsTemplate from '../src/tags.template.js';
import topicsTemplate from '../src/til/topics.template.js';

// Edge cases no current post triggers. Each one used to fail silently.

/**
 * @param {Record<string, unknown>} vars
 * @param {string|undefined} [path]
 * @returns {import('../src/global-types.d.ts').PageData[]}
 */
const article = (vars, path = 'x') => {
  const page = /** @type {import('../src/global-types.d.ts').PageData} */ (/** @type {unknown} */ ({
    sourceId: path, pageInfo: { path }, vars: { layout: 'article', ...vars },
  }));
  return [page];
};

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

test('posts with the same date keep the published (Jekyll) order: later path first', () => {
  // Two real posts share 2016-01-03T10:00Z. Their order is in the live feeds
  // and the post navigation, so it must not depend on the order the pages
  // were read in.
  const [review] = article({ date: '2016-01-03T10:00:00.000Z' }, '2016/01/2015-in-review');
  const [freelance] = article({ date: '2016-01-03T10:00:00.000Z' }, '2016/01/my-2015-in-freelance');
  assert.ok(review && freelance);
  for (const input of [[review, freelance], [freelance, review]]) {
    assert.deepEqual(filterAndSortPosts(input).map(p => p.path), ['2016/01/my-2015-in-freelance', '2016/01/2015-in-review']);
  }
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

test('XSS: safePostUrl allowlists safe schemes for href interpolation', () => {
  // Regression: encodeURI alone does NOT encode `:` or `<`/`>`, so a
  // `javascript:alert(1)` payload would survive. safePostUrl restricts
  // postUrl to same-origin paths and http(s) URLs; anything else -> ''.
  // (Where it is *applied* is pinned by behaviour in hostile-input.spec.js.)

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
