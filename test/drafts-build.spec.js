/* eslint-disable security/detect-non-literal-fs-filename */

/**
 * TIL and release rendering, checked against a real `npm run build-drafts`.
 *
 * Every TIL and release post is still a `.draft.md`, so in the production
 * build these pages have no entries — and the smoke tests that covered them
 * returned early, checking nothing. One drafts build into a temp directory
 * gives them real content to assert against, with no guards.
 */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import {
  access, cp, mkdtemp, readFile, rm, symlink,
} from 'node:fs/promises';

const execFileAsync = promisify(execFile);

/** @type {string} */
let dir;
/** @type {(file: string) => Promise<string>} */
let built;

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'site-drafts-'));
  await Promise.all(['src', 'images', 'media', 'legacy'].map(name => cp(name, path.join(dir, name), { recursive: true })));
  await Promise.all(['package.json', 'sw.js'].map(name => cp(name, path.join(dir, name))));
  await symlink(path.resolve('node_modules'), path.join(dir, 'node_modules'), 'dir');
  const { stdout } = await execFileAsync('git', ['rev-parse', '--absolute-git-dir']);
  // eslint-disable-next-line n/no-process-env -- Preserve PATH and npm's environment in the isolated build.
  await execFileAsync('npm', ['run', 'build-drafts'], { cwd: dir, env: { ...process.env, GIT_DIR: stdout.trim() } });
  built = file => readFile(path.join(dir, 'public', file), 'utf8');
});

after(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

test('TIL topic pages list the TILs of their topic', async () => {
  const html = await built('til/topics/css/index.html');
  assert.match(html, /TILs: css/);
  assert.match(html, /class="h-entry til-card/);
  assert.match(html, /\/til\/2026\/02\/hex-color-short-form-explained\//);
});

test('TIL cards link their topic badge to a topic page that exists', async () => {
  const html = await built('til/index.html');
  const topics = [...html.matchAll(/<a class="til-topic" href="(\/til\/topics\/[^"]+\/)">/g)].map(m => m[1] ?? '');
  assert.ok(topics.length > 0, 'expected topic badges on /til/');
  for (const topic of topics) await access(path.join(dir, 'public', topic, 'index.html'));
  assert.match(html, /<relative-time><time class="dt-published" datetime="\d{4}-\d{2}-\d{2}/);
});

test('TIL standalone pages carry prev/next post navigation', async () => {
  const html = await built('til/2026/02/hex-color-short-form-explained/index.html');
  assert.match(html, /<nav class="post-nav"/);
  assert.match(html, /rel="prev"/);
  assert.match(html, /rel="next"/);
});

test('/releases/ renders release cards with the release read-more label', async () => {
  const html = await built('releases/index.html');
  assert.match(html, /til-card--release/);
  assert.match(html, /My full release notes/);
  assert.match(html, /<a class="post-type-badge post-type-badge--release" href="\/releases\/">RELEASE<\/a>/);
});

test('/til/ pill badges link back to their own indexes', async () => {
  const html = await built('til/index.html');
  assert.match(html, /<a class="post-type-badge post-type-badge--til" href="\/til\/">TIL<\/a>/);
  assert.match(html, /<a class="post-type-badge post-type-badge--release" href="\/releases\/">RELEASE<\/a>/);
});
