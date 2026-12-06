import { getSiteVars } from './lib/get-site-vars.js';

/**
 * @param {{ vars: Record<string, unknown> }} options
 * @returns {string}
 */
export default function robotsTemplate ({ vars }) {
  const { siteUrl } = getSiteVars(vars);
  return `User-agent: *

Sitemap: ${siteUrl}/sitemap.xml
`;
}
