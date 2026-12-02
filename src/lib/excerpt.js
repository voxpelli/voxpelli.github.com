/**
 * @typedef {object} ExcerptResult
 * @property {string} html — The excerpt HTML (may be full content)
 * @property {boolean} truncated — true if content was cut short
 */

/**
 * Extract first N paragraphs from rendered HTML.
 * Scans for closing </p> tags. Includes any leading headings naturally.
 * If fewer paragraphs exist than the limit, returns full content as non-truncated.
 *
 * @param {string} html
 * @param {number} [paragraphLimit]
 * @returns {ExcerptResult}
 */
export function extractExcerpt (html, paragraphLimit = 2) {
  let count = 0;
  let depth = 0;
  let pos = -1;

  // Count only TOP-LEVEL paragraphs (and whole top-level containers). Cutting after a </p> nested in a
  // blockquote or list left that container open, so the card's fade <div> and
  // closing tags landed inside it — invalid nesting the browser had to guess at.
  for (const match of html.matchAll(CONTAINER_OR_P)) {
    const [, closing, tag] = match;
    if (tag === 'p') {
      if (closing && depth === 0 && ++count === paragraphLimit) {
        pos = (match.index ?? 0) + match[0].length;
        break;
      }
    } else {
      depth = Math.max(0, depth + (closing ? -1 : 1));
      // A top-level quote or list counts as one excerpt unit once it closes,
      // so a quote-heavy post is still truncated (keeping its read-more link)
      // and the cut still lands outside the container.
      if (closing && depth === 0 && ++count === paragraphLimit) {
        pos = (match.index ?? 0) + match[0].length;
        break;
      }
    }
  }

  if (pos === -1) return { html: stripHeadingAnchors(html), truncated: false };

  // If we're near the end of the full content, show it all
  const remaining = html.slice(pos).trim();
  if (!remaining || remaining.length < 20) return { html: stripHeadingAnchors(html), truncated: false };

  return { html: stripHeadingAnchors(html.slice(0, pos)), truncated: true };
}

const CONTAINER_OR_P = /<(\/?)(p|blockquote|ul|ol|dl|div|figure|table|details|section|aside)(?=[\s>])[^>]*>/gi;

/**
 * Excerpts are shown many per page; the markdown-it-anchor ids they carry
 * (and their in-page `tabindex="-1"`) collide when two posts share a heading,
 * e.g. two "tl;dr" sections on one listing. Anchors belong to the post page.
 *
 * @param {string} html
 * @returns {string}
 */
function stripHeadingAnchors (html) {
  return html.replaceAll(/<(h[1-6])\b([^>]*)>/gi, (_, tag, attrs) =>
    `<${tag}${String(attrs).replaceAll(/\s(?:id="[^"]*"|tabindex="-1")/g, '')}>`
  );
}
