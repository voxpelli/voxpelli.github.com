/**
 * The on-disk directory name for a tag page.
 *
 * Static servers percent-DECODE the request path before looking it up, so the
 * directory must hold the decoded name: `/tags/samh%C3%A4lle/` is served from
 * `tags/samhälle/`. Writing `encodeURIComponent(tag)` to disk (as this once
 * did) creates a directory literally named `samh%C3%A4lle`, and every link to a
 * non-ASCII tag 404s. Characters that would change the path's shape on disk —
 * separators, query/fragment/escape markers, control characters, dot-segments —
 * are replaced so a hostile tag cannot escape `tags/`.
 *
 * Invariant: `decodeURIComponent(tagHref(tag))` === `/tags/${tagDirName(tag)}/`.
 *
 * @param {string} tag
 * @returns {string}
 */
export function tagDirName (tag) {
  // eslint-disable-next-line no-control-regex
  const name = String(tag).normalize('NFC').toLowerCase().replaceAll(/[/\\?#%\u0000-\u001F\u007F]/g, '-');
  return /^\.+$/.test(name) ? name.replaceAll('.', '-') : name;
}

/**
 * The URL path of a tag page.
 *
 * @param {string} tag
 * @returns {string}
 */
export function tagHref (tag) {
  return `/tags/${encodeURIComponent(tagDirName(tag))}/`;
}
