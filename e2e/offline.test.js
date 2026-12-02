import { expect, test } from '@playwright/test';

/**
 * The worker precaches the hashed CSS/JS the homepage uses at install, and
 * caches hashed bundles at runtime. Before that, every page — even /offline/ —
 * rendered unstyled once the network was gone; and with runtime caching alone,
 * still did on the very first visit.
 */
test('offline pages keep their styles', async ({ context, page }) => {
  // ONE visit, no reload: the installing page fetched its CSS before the
  // worker controlled it, so the bundles must come from the install precache.
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  await context.setOffline(true);
  try {
    // An unvisited page falls back to /offline/.
    await page.goto('/2014/10/indie-config-overview/');
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background, 'the offline page must still get the site stylesheet').not.toBe('rgba(0, 0, 0, 0)');
  } finally {
    await context.setOffline(false);
  }
});
