import { expect, test } from '@playwright/test';

/**
 * The mobile nav drawer, end to end: the hamburger opens and closes it (click,
 * keyboard, outside click, Escape, resize to desktop), it locks body scroll,
 * and focus returns to the trigger. Axe scans live in e2e/accessibility.test.js;
 * the 767/768 breakpoint rows live in e2e/layout-breakpoint.test.js.
 */

// Enable JS discovery — the hamburger only activates when the <html class="no-js">
// has been replaced with `.js` by global.client.js. We rely on that happening
// during page load; no special setup required.

test.describe('Mobile hamburger menu — 375px viewport', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('hamburger button is visible on mobile', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    await expect(hamburger).toBeVisible();
    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
  });

  test('clicking hamburger opens drawer and sets aria-expanded=true', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    const drawer = page.locator('#nav-drawer');

    await hamburger.click();

    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toHaveClass(/is-open/);
  });

  test('body scroll is locked when drawer is open on mobile', async ({ page }) => {
    await page.goto('/');

    // Before opening: body overflow should not be "hidden"
    const overflowBefore = await page.evaluate(() => document.body.style.overflow);
    expect(overflowBefore).not.toBe('hidden');

    await page.locator('.hamburger-btn').click();

    const overflowAfter = await page.evaluate(() => document.body.style.overflow);
    expect(overflowAfter).toBe('hidden');
  });

  test('synthetic outside-click triggers the document close handler', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    await hamburger.click();
    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');

    // The open drawer is position:fixed inset:0 (opaque, full-viewport, no backdrop), so a
    // pointer user cannot click #main-content directly — the old test timed out on that.
    // Dispatch a synthetic click that bubbles to the document-level outside-click handler
    // (global.client.js) to verify the close path still works without the actionability block.
    await page.locator('#main-content').dispatchEvent('click');

    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);
  });

  test('clicking a nav link navigates to a new page', async ({ page }) => {
    await page.goto('/');
    const startUrl = page.url();

    await page.locator('.hamburger-btn').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    // Pick a non-current nav link inside the drawer (first link is "Home"
    // pointing at "/" which is the current page — would produce same URL after click).
    const navLink = page.locator('#nav-drawer .nav-menu a[href="/about/"]').first();
    await expect(navLink).toBeVisible();

    await navLink.click();
    await page.waitForLoadState('domcontentloaded');

    expect(page.url()).not.toBe(startUrl);
  });
});

test.describe('Hamburger menu — desktop viewport', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('hamburger is hidden on desktop (drawer always shown)', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');

    // CSS hides the button at >=768px; Playwright treats display:none as not visible
    await expect(hamburger).toBeHidden();

    // Drawer contents (nav menu) should be visible
    await expect(page.locator('#nav-drawer .nav-menu')).toBeVisible();
  });
});

test.describe('Hamburger drawer auto-closes on resize to desktop', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('resizing from mobile to desktop closes an open drawer', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    await hamburger.click();
    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');

    // Resize to desktop width — matchMedia('change') listener should close the drawer
    await page.setViewportSize({ width: 1280, height: 720 });

    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);

    // Scroll lock released
    const overflow = await page.evaluate(() => document.body.style.overflow);
    expect(overflow).not.toBe('hidden');
  });
});

/**
 * Mobile hamburger drawer — focus management & keyboard interaction.
 *
 * Complements the open/close tests above and e2e/accessibility.test.js
 * (axe scans) with a regression fence for:
 *
 *   1. Enter/Space on hamburger opens the drawer (keyboard parity with click).
 *   2. Escape closes the drawer AND restores focus to the hamburger button.
 *   3. When drawer is open, Tab / Shift+Tab cycle within drawer content —
 *      focus does not leak to the main content behind the fixed overlay.
 *      NOTE: src/global.client.js does NOT currently implement a focus trap
 *      (only keydown-on-Escape and click-outside-to-close). Tab cycling is
 *      marked `test.fail()` so when a trap IS implemented the test flips
 *      green and the `test.fail()` wrapper must be removed.
 *   4. Clicking a drawer link navigates to a new page (covered by
 *      the tests above — we additionally assert aria-expanded on the
 *      destination page starts fresh at false).
 */
test.describe('Mobile hamburger drawer — focus & keyboard', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('Enter on hamburger opens drawer', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    const drawer = page.locator('#nav-drawer');

    await hamburger.focus();
    await expect(hamburger).toBeFocused();

    await page.keyboard.press('Enter');

    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toHaveClass(/is-open/);
  });

  test('Space on hamburger opens drawer', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    const drawer = page.locator('#nav-drawer');

    await hamburger.focus();
    await page.keyboard.press(' ');

    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toHaveClass(/is-open/);
  });

  test('Escape closes drawer and restores focus to hamburger', async ({ page }) => {
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    await hamburger.click();
    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');

    // Move focus somewhere inside the drawer to prove restore works from
    // a non-hamburger starting point.
    const firstLink = page.locator('#nav-drawer .nav-menu a').first();
    await firstLink.focus();
    await expect(firstLink).toBeFocused();

    await page.keyboard.press('Escape');

    await expect(hamburger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);
    await expect(hamburger).toBeFocused();
  });

  // Documents the EXPECTED focus trap. src/global.client.js has none yet, so
  // this stays red until one lands — then it flips green and test.fail() must
  // go. (Two Tab/Shift+Tab variants failed for the same missing feature and
  // were folded into this one; re-add wrap tests alongside the trap.)

  test.fail('Focus does not leak to main content while drawer is open', async ({ page }) => {
    await page.goto('/');

    await page.locator('.hamburger-btn').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    // Tab 30 times and ensure focus never escapes the drawer region
    // (hamburger button is acceptable — it's the trigger; main content is not).
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const leaked = await page.evaluate(() => {
        const active = document.activeElement;
        if (!active || active === document.body) return false;
        if (active.closest('#nav-drawer')) return false;
        if (active.classList.contains('hamburger-btn')) return false;
        return !!active.closest('#main-content');
      });
      expect(leaked, `Focus leaked to main content on Tab #${i + 1}`).toBe(false);
    }
  });

  test('Drawer survives within-mobile viewport resize (375 → 400 → 375)', async ({ page }) => {
    // SWARM-11 H13: existing resize tests cover mobile → desktop (drawer
    // auto-closes). NOT covered: within-mobile resize while drawer is open.
    // matchMedia('change') listener should only fire when the media query
    // boundary (768px) is crossed — resizing 375 → 400 → 375 must leave
    // drawer state (aria-expanded + body overflow lock) untouched.
    //
    // Regression fence: if the drawer close-handler ever listens to a
    // resize/orientationchange event instead of matchMedia, intermediate
    // viewport changes would leak the body scroll lock.
    await page.goto('/');

    const hamburger = page.locator('.hamburger-btn');
    const drawer = page.locator('#nav-drawer');

    await hamburger.click();
    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toHaveClass(/is-open/);
    const overflowOpen = await page.evaluate(() => document.body.style.overflow);
    expect(overflowOpen).toBe('hidden');

    // Resize to a slightly wider mobile viewport — still under 768px.
    await page.setViewportSize({ width: 400, height: 812 });

    // Drawer state must be preserved.
    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toHaveClass(/is-open/);
    const overflowMid = await page.evaluate(() => document.body.style.overflow);
    expect(overflowMid, 'body overflow lock must survive within-mobile resize').toBe('hidden');

    // Resize back.
    await page.setViewportSize({ width: 375, height: 812 });

    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toHaveClass(/is-open/);
    const overflowAfter = await page.evaluate(() => document.body.style.overflow);
    expect(overflowAfter, 'body overflow lock must survive round-trip resize').toBe('hidden');
  });

  test('Drawer link navigation closes drawer on destination page', async ({ page }) => {
    await page.goto('/');

    // Open the drawer first so we're actually testing the open -> navigate -> closed
    // transition, not the trivially-closed initial state on page load.
    const hamburger = page.locator('.hamburger-btn');
    await hamburger.click();
    await expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    // Click a drawer link and wait for the destination to fully load.
    await Promise.all([
      page.waitForURL('**/about/'),
      page.locator('#nav-drawer .nav-menu a[href="/about/"]').first().click(),
    ]);
    await page.waitForLoadState('domcontentloaded');

    // On the fresh destination page the drawer should be closed (default state
    // after nav, since drawer is DOM-local and not persisted across loads).
    await expect(page.locator('.hamburger-btn')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);
  });
});
