/* eslint-disable no-console, unicorn/no-process-exit, security/detect-non-literal-fs-filename -- a local CLI script */

/**
 * Mutation gate for the test suite: `npm run test:mutations`.
 *
 * Each entry in test/mutations.json is a small, realistic bug (an exact
 * `from` → `to` replacement in one file) plus the suites expected to catch it.
 * A mutation "survives" if every listed suite still passes with the bug in —
 * meaning nothing protects that behaviour. Before deleting or merging tests,
 * run this: the set of killed mutations must not shrink.
 *
 * Local only (slow: one build per mutation). Refuses to start on a dirty tree
 * and restores every file in `finally`.
 *
 * Usage: npm run test:mutations [-- id …]
 * e2e suites need a browser; set PLAYWRIGHT_CHROMIUM_EXECUTABLE where
 * Playwright's own download is unavailable.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

/**
 * @typedef Mutation
 * @property {string} id
 * @property {string} description
 * @property {string} file
 * @property {string} from - exact substring, must occur exactly once
 * @property {string} to
 * @property {Array<'check' | 'node' | 'e2e'>} suites
 * @property {string[]} [e2e] - e2e files to run (default: all)
 */

/** @type {Mutation[]} */
const mutations = JSON.parse(readFileSync(new URL('../test/mutations.json', import.meta.url), 'utf8'));

const only = process.argv.slice(2);
const selected = only.length ? mutations.filter(m => only.includes(m.id)) : mutations;

/** @returns {string} */
const gitStatus = () => execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim();

if (gitStatus()) {
  console.error('Refusing to run on a dirty tree: commit or stash first.');
  process.exit(2);
}

/**
 * @param {string} command
 * @param {string[]} args
 * @returns {boolean} true when the command passed
 */
function passes (command, args) {
  return spawnSync(command, args, { stdio: 'ignore', shell: false }).status === 0;
}

/** @type {Record<string, () => boolean>} */
const suites = {
  check: () => passes('npm', ['run', 'check']),
  node: () => passes('node', ['--test', 'test/**/*.spec.js']),
};

/** @type {string[]} */
const survivors = [];

for (const mutation of selected) {
  const original = readFileSync(mutation.file, 'utf8');
  const occurrences = original.split(mutation.from).length - 1;
  if (occurrences !== 1) {
    console.error(`✗ ${mutation.id}: 'from' occurs ${occurrences}× in ${mutation.file} — fix the entry`);
    survivors.push(mutation.id);
    continue;
  }

  /** @type {string[]} */
  const killedBy = [];
  try {
    writeFileSync(mutation.file, original.replace(mutation.from, mutation.to));
    const built = passes('npm', ['run', 'prod-build']);
    if (!built) killedBy.push('build');
    for (const suite of mutation.suites) {
      if (!built && suite !== 'check') continue;
      const ok = suite === 'e2e'
        ? passes('npx', ['playwright', 'test', '--project=chromium', '--trace', 'off', '--reporter=dot', ...(mutation.e2e ?? [])])
        : suites[suite]?.() ?? true;
      if (!ok) killedBy.push(suite);
    }
  } finally {
    writeFileSync(mutation.file, original);
  }

  if (killedBy.length) {
    console.log(`✓ ${mutation.id} — killed by ${killedBy.join(', ')}`);
  } else {
    console.log(`✗ ${mutation.id} — SURVIVED: ${mutation.description}`);
    survivors.push(mutation.id);
  }
}

// Leave public/ as a clean production build for whatever runs next.
passes('npm', ['run', 'prod-build']);

if (gitStatus()) {
  console.error('Tree not clean after restoring — investigate before committing.');
  process.exit(2);
}

console.log(`\n${selected.length - survivors.length}/${selected.length} mutations killed.`);
if (survivors.length) {
  console.error(`Survivors: ${survivors.join(', ')}`);
  process.exit(1);
}
