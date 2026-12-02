import { expect, test } from '@playwright/test';

/**
 * The service worker precaches HTML only; styles and scripts are cached at
 * runtime. Before that, every page — even /offline/ — rendered unstyled once
 * the network was gone, because the hashed CSS was never in the cache.
 */
test('offline pages keep their styles', async ({ context, page }) => {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // Second load: now controlled by the worker, so its asset fetches are cached.
  await page.reload();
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
