import { expect, test } from './fixtures.ts';
import { arrive, askFor, evening } from './flows.ts';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
test.beforeEach(({ page }) => page.clock.setFixedTime(evening('22:12')));

test('typing in a box that holds a place replaces it, wherever the cursor lands', async ({ page }) => {
  await askFor(page);
  await page.locator('[data-key=change]').tap();
  const box = page.locator('#at');
  await box.tap();
  // An iPhone drops the selection after a tap and leaves the cursor in the old name.
  await box.evaluate((input: HTMLInputElement) => input.setSelectionRange(3, 3));
  await page.keyboard.type('adyar');
  await expect(box).toHaveValue('adyar');
  await page.locator('#at-list [role=option]').first().tap();
  await expect(page.locator('#answer-body')).toContainText('Adyar to Velachery');
});

test('leaving the box without typing keeps the place', async ({ page }) => {
  await askFor(page);
  await page.locator('[data-key=change]').tap();
  const box = page.locator('#at');
  await box.tap();
  await expect(box).toHaveAttribute('placeholder', 'T. Nagar');
  await page.locator('#welcome-title').tap();
  await box.blur();
  await expect(box).toHaveValue('T. Nagar');
  await expect(box).toHaveAttribute('placeholder', 'Search for a stop or area');
});

test('a tap on the map of the first screen says where the rider is', async ({ page }) => {
  await arrive(page);
  await expect(page.locator('#map canvas')).toBeVisible();
  // The map listens a moment after its canvas is there.
  await expect(async () => {
    await page.touchscreen.tap(195, 170);
    await expect(page.locator('#at')).not.toHaveValue('', { timeout: 500 });
  }).toPass();
  await expect(page.locator('#at')).toHaveValue(/^Near |^Pin on the map$/);
  await expect(page.locator('#welcome-title')).toBeVisible();
});

test('waiting for the location is said, on both screens that ask for it', async ({ page }) => {
  // A phone indoors can take seconds to answer.
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = () => undefined;
  });
  await arrive(page);
  await page.locator('#at-locate').tap();
  await expect(page.locator('#journey-message')).toHaveText('Finding where you are.');
  await arrive(page, '/#map');
  await page.reload();
  await expect(page.locator('#from')).toBeEnabled();
  await page.locator('#locate').tap();
  await expect(page.locator('#from-message')).toHaveText('Finding where you are.');
});
