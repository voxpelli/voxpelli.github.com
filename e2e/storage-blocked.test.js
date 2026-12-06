import { expect, test } from '@playwright/test';

/**
 * Browsers that block site data make `localStorage` THROW a SecurityError on
 * access. The theme code once read it unguarded at module load, so the throw
 * stopped global.client.js before the drawer and web components were wired —
 * and since the `no-js` → `js` swap had already happened, mobile visitors got a
 * hidden drawer and a dead hamburger. The theme choice must degrade to "not
 * remembered", never to "no navigation".
 */
test.describe('with site storage blocked', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get () { throw new DOMException('The operation is insecure.', 'SecurityError'); },
      });
    });
  });

  test('the premise holds: localStorage access throws', async ({ page }) => {
    await page.goto('/');
    const threw = await page.evaluate(() => {
      try {
        // eslint-disable-next-line no-unused-expressions
        globalThis.localStorage;
        return false;
      } catch {
        return true;
      }
    });
    expect(threw).toBe(true);
  });

  test('no uncaught errors, and the mobile drawer still opens', async ({ page }) => {
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', error => { errors.push(error.message); });

    await page.goto('/');
    await page.locator('.hamburger-btn').click();

    await expect(page.locator('.hamburger-btn')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);
    expect(errors).toEqual([]);
  });

  test('the theme toggle still renders and still switches the theme', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await page.locator('theme-toggle').locator('button[data-theme="dark"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
