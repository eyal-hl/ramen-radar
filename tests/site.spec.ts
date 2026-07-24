import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';

test('desktop place cards keep the image column proportionate and bounded', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`
    <article class="place-card" style="width: 1000px">
      <a class="place-card__image">
        <img
          alt=""
          src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1000' height='1000'/%3E"
        >
      </a>
      <div class="place-card__body">
        <div class="place-card__heading"><h2>Example ramen</h2></div>
        <p>Short deterministic card copy.</p>
      </div>
    </article>
  `);
  await page.addStyleTag({ path: resolve('src/styles/global.css') });

  const card = await page.locator('.place-card').boundingBox();
  const imageColumn = await page.locator('.place-card__image').boundingBox();
  const image = await page.locator('.place-card__image img').boundingBox();

  expect(card).not.toBeNull();
  expect(imageColumn).not.toBeNull();
  expect(image).not.toBeNull();
  expect(imageColumn!.width / card!.width).toBeCloseTo(0.38, 2);
  expect(Math.abs(imageColumn!.height - card!.height)).toBeLessThan(4);
  expect(image!.height).toBeCloseTo(imageColumn!.height, 0);
  expect(card!.height).toBeGreaterThanOrEqual(250);
  expect(card!.height).toBeLessThan(320);
});

test('filters places, persists search, and resets cleanly', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ramen places' })).toBeVisible();

  const search = page.getByRole('searchbox', { name: 'Search the radar' });
  await search.fill('tonkotsu');
  await expect(page.getByText('No bowls on this frequency')).toBeVisible();
  await expect(page).toHaveURL(/query=tonkotsu/);

  await page.reload();
  await expect(search).toHaveValue('tonkotsu');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('link', { name: 'Moon Bowl Ramen' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('shows aggregate and individual scores across repeat visits', async ({ page }) => {
  await page.goto('/place/?id=moon-bowl-ramen');
  await expect(page.getByRole('heading', { name: 'Moon Bowl Ramen' })).toBeVisible();
  await expect(page.getByText('Fictional example · not a real venue')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Category breakdown' })).toBeVisible();

  const visitsTab = page.getByRole('tab', { name: 'Visits 2' });
  await visitsTab.click();
  await expect(visitsTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: '18 June 2026' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '10 May 2026' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Eyal' })).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'Maya' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dan' })).toBeVisible();
});

test('has no serious accessibility violations on core pages', async ({ page }) => {
  for (const path of ['/', '/place/?id=moon-bowl-ramen']) {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
  }
  await page.goto('/?view=map');
  const cluster = page.locator('.map-cluster');
  await expect(cluster).toHaveCount(1);
  await cluster.click();
  const marker = page.locator('[data-map-marker="moon-bowl-ramen"]');
  await expect(marker).toHaveCount(1);
  await expect(marker).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const mapResults = await new AxeBuilder({ page }).analyze();
  expect(mapResults.violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([]);
});

test('mobile place details expose tabs and thumb-reachable actions without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/place/?id=moon-bowl-ramen');

  const overviewTab = page.getByRole('tab', { name: 'Overview' });
  const visitsTab = page.getByRole('tab', { name: 'Visits 2' });
  const loadError = page.getByRole('heading', { name: 'Unable to load place' });
  await expect(overviewTab.or(loadError)).toBeVisible();
  test.skip(await loadError.isVisible(), 'Public Firestore was unavailable to the browser test.');
  await expect(overviewTab).toHaveAttribute('aria-selected', 'true');
  await visitsTab.click();
  await expect(visitsTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: '18 June 2026' })).toBeVisible();

  const dock = page.getByRole('navigation', { name: 'Place actions' });
  await expect(dock).toBeVisible();
  await expect(dock.getByRole('link', { name: 'Directions' })).toBeVisible();
  await expect(dock.getByRole('link', { name: 'Menu' })).toBeVisible();
  await expect(dock.getByRole('link', { name: 'Log visit' }))
    .toHaveAttribute('href', '/manage/?action=log-visit&place=moon-bowl-ramen');
  await expect(dock.getByRole('link', { name: 'Edit' }))
    .toHaveAttribute('href', '/manage/?action=edit-place&place=moon-bowl-ramen');

  const minimumActionHeight = await dock.getByRole('link').evaluateAll((links) => (
    Math.min(...links.map((link) => link.getBoundingClientRect().height))
  ));
  expect(minimumActionHeight).toBeGreaterThanOrEqual(44);

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});

test('manage quick actions remain authentication-gated without changing live data', async ({ page }) => {
  await page.goto('/manage/?action=add-place');
  await expect(page.getByRole('heading', { name: 'Manage Ramen Radar' })).toBeVisible();
  await expect(page.getByText('Sign in with an approved Google account to add places and reviews.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expect(page).toHaveURL(/\/manage\/\?action=add-place$/);
});

test('mobile Journal and Quick add stay reachable from the primary navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const navigation = page.getByRole('navigation', { name: 'Primary mobile navigation' });
  await expect(navigation).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Radar' })).toHaveAttribute('aria-current', 'page');

  const journalLink = navigation.getByRole('link', { name: 'Journal' });
  await journalLink.click();
  await expect(page).toHaveURL(/\?view=journal$/);
  await expect(journalLink).toHaveAttribute('aria-current', 'page');
  const journalHeading = page.getByRole('heading', { name: 'Visit journal' });
  await expect(journalHeading).toBeVisible();
  await expect(journalHeading).toBeFocused();

  const quickAddButton = page.getByRole('button', { name: 'Quick add' });
  await quickAddButton.click();
  const dialog = page.getByRole('dialog', { name: 'What are you logging?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: /Save a place/ }))
    .toHaveAttribute('href', '/manage/?action=add-place');
  await expect(dialog.getByRole('link', { name: /Log a visit/ }))
    .toHaveAttribute('href', '/manage/?action=log-visit');
  await expect(dialog.getByRole('link', { name: /Add a review/ }))
    .toHaveAttribute('href', '/manage/?action=add-review');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(quickAddButton).toBeFocused();
});

test('shows a useful state for an unknown place', async ({ page }) => {
  await page.goto('/place/?id=missing-place');
  await expect(page.getByRole('heading', { name: 'Place not found' })).toBeVisible();
});

test('toggles the map, persists its URL state, and opens a selected-place card', async ({ page }) => {
  await page.goto('/');
  const mapButton = page.getByRole('button', { name: 'Map' });
  await mapButton.click();
  await expect(mapButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/view=map/);
  await expect(page.getByRole('region', { name: 'Ramen places map' })).toBeVisible();
  await expect(page.locator('[data-directory-grid]')).toBeHidden();

  await page.locator('.map-cluster').click();
  const marker = page.locator('[data-map-marker="moon-bowl-ramen"]');
  await expect(marker).toHaveAttribute('aria-pressed', 'false');
  await marker.click();
  await expect(page.getByRole('link', { name: 'View Moon Bowl Ramen' })).toBeVisible();
  await expect(page.locator('[data-map-place-sheet] h3')).toBeFocused();
  await expect(marker).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Close Moon Bowl Ramen' }).click();
  await expect(marker).toBeFocused();
  await expect(marker).toHaveAttribute('aria-pressed', 'false');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Map' })).toHaveAttribute('aria-pressed', 'true');
});

test('keeps map markers synchronized with directory filters', async ({ page }) => {
  await page.goto('/?view=map');
  await expect(page.locator('.map-cluster')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search the radar' }).fill('Moon');
  await expect(page.locator('[data-map-marker="moon-bowl-ramen"]')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search the radar' }).fill('tonkotsu');
  await expect(page.locator('[data-map-marker="moon-bowl-ramen"]')).toHaveCount(0);
  await expect(page.getByText('No bowls on this frequency')).toBeVisible();
});

test('groups nearby places into a cluster that can be expanded', async ({ page }) => {
  await page.goto('/?view=map');

  const cluster = page.locator('.map-cluster');
  await expect(cluster).toHaveCount(1);
  await expect(cluster).toContainText('2');
  await cluster.click();
  await expect(page.locator('[data-map-marker]')).toHaveCount(2);
});

test('mobile map stays above primary navigation and exposes large camera controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?view=map');

  const map = page.getByRole('region', { name: 'Ramen places map' });
  const navigation = page.getByRole('navigation', { name: 'Primary mobile navigation' });
  const showAll = page.getByRole('button', { name: 'Show all places' });
  const locate = page.getByRole('button', { name: 'Show my location' });

  await expect(map).toBeVisible();
  await expect(showAll).toBeVisible();
  await expect(locate).toBeVisible();

  const [mapBox, navigationBox, controlBoxes] = await Promise.all([
    map.boundingBox(),
    navigation.boundingBox(),
    page.locator('.map-floating-controls button').evaluateAll((buttons) => buttons.map((button) => {
      const box = button.getBoundingClientRect();
      return { width: box.width, height: box.height };
    })),
  ]);

  expect(mapBox).not.toBeNull();
  expect(navigationBox).not.toBeNull();
  expect(mapBox!.y + mapBox!.height).toBeLessThanOrEqual(navigationBox!.y + 1);
  expect(controlBoxes.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
});

test('mobile map shows the current position only after an explicit request', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 32.0708, longitude: 34.7831 });
  await page.goto('/?view=map');

  await expect(page.locator('[data-user-location]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show my location' }).click();
  await expect(page.locator('[data-user-location]')).toHaveCount(1);
  await expect(page.getByText('You are on the map.')).toBeVisible();
});
