import AxeBuilder from '@axe-core/playwright';
import { expect, open, type Page, test } from './fixtures.ts';

const PHONE = { width: 360, height: 740 };

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).analyze();
  return found.map((item) => `${item.id}: ${item.nodes.map((node) => node.target).join(', ')}`);
}

test('no accessibility violations on desktop or in the info panel', async ({ page }) => {
  await open(page);
  expect(await violations(page)).toEqual([]);
  await page.locator('#open-info').click();
  await expect(page.locator('#info')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('fits a 360 px phone with the slider in reach', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await expect(page.locator('#slider')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#play')).toBeInViewport({ ratio: 1 });
  const slider = await page.locator('#slider').boundingBox();
  expect(slider?.y).toBeGreaterThan(PHONE.height / 2);
  const map = await page.locator('#map').boundingBox();
  expect(map?.height).toBeGreaterThan(200);
  await page.locator('.source').scrollIntoViewIfNeeded();
  await expect(page.locator('#slider')).toBeInViewport({ ratio: 1 });
  expect(await violations(page)).toEqual([]);
});

for (const size of [{ width: 740, height: 360 }, { width: 640, height: 400 }]) {
  test(`shows map and slider together at ${size.width} x ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    await expect(page.locator('#slider')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#play')).toBeInViewport({ ratio: 1 });
    const map = await page.locator('#map').boundingBox();
    expect(map?.height).toBe(size.height);
  });
}

test('everything works from the keyboard', async ({ page }) => {
  await open(page);
  const focusOn = async (id: string) => {
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate((wanted) => document.activeElement?.id === wanted, id)) return;
    }
    throw new Error(`#${id} cannot be reached with Tab`);
  };
  await focusOn('pin');
  const before = await page.locator('#sentence').textContent();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#sentence')).not.toHaveText(before ?? '');

  await focusOn('open-info');
  await page.keyboard.press('Enter');
  await expect(page.locator('#info')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#info')).toBeHidden();

  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('input[value=home]')).toBeChecked();

  await focusOn('from');
  await page.keyboard.type('tambaram');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#from-list [aria-selected=true]')).toContainText('Tambaram');
  await page.keyboard.press('Enter');
  await expect(page.locator('#from')).toHaveValue('Tambaram');
  await expect(page.locator('#from-list')).toBeHidden();

  await focusOn('slider');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#slider')).toHaveAttribute('aria-valuetext', '8:05 pm');
  await page.keyboard.press('End');
  await expect(page.locator('#reading')).toHaveAttribute('data-time', '12:00 am');
});

test('no accessibility violations while searching', async ({ page }) => {
  await open(page);
  await page.locator('#from').fill('adyar');
  await expect(page.locator('#from-list li').first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('nothing moves on its own', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.waitForTimeout(1000);
  await expect(page.locator('#time')).toHaveText('8:00 pm');
});

test('the info panel says who made the site', async ({ page }) => {
  await open(page);
  await page.locator('#open-info').click();
  const links = page.locator('.maker a');
  await expect(page.locator('.maker')).toContainText('Mithun Veluru');
  await expect(links).toHaveText(['GitHub', 'Portfolio', 'LinkedIn']);
  for (const link of await links.all()) await expect(link).toHaveAttribute('href', /^https:/);
});

test('the info panel lists every known limit', async ({ page }) => {
  await open(page);
  await page.locator('#open-info').click();
  for (const phrase of [
    'scheduled, not live', 'April 2026', 'one daily pattern', 'Walking ignores', 'straight lines',
    'Metro and suburban rail', 'less accurately', 'UngalSoththu / ChennaiGTFS', 'OpenStreetMap',
  ]) {
    await expect(page.locator('#info')).toContainText(phrase);
  }
});
