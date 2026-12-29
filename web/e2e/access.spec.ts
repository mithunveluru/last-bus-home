import AxeBuilder from '@axe-core/playwright';
import { paperStyle, STREET_COLOUR, STREET_GONE } from '../src/ui/style.ts';
import { expect, open, type Page, test } from './fixtures.ts';

const PHONE = { width: 360, height: 740 };

/** The way browsers report a colour such as #d3e4ec. */
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;

async function violations(page: Page): Promise<string[]> {
  // Text that is still fading in would be measured at a contrast nobody is left with.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((move) => move.finished)));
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

test('nothing overlaps on a 360 px phone, and About opens', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page);
  const boxes = await Promise.all(
    ['#ask', '#play', '#slider'].map(async (id) => {
      const box = await page.locator(id).boundingBox();
      if (!box) throw new Error(`${id} is not on screen`);
      return { id, ...box };
    }),
  );
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const apart =
        a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart, `${a.id} and ${b.id}`).toBe(true);
    }
  }
  const sideways = await page.evaluate(() => {
    scrollTo(100, 0);
    return scrollX;
  });
  expect(sideways).toBe(0);
  await page.locator('#open-info').click();
  await expect(page.locator('#info')).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test('the panel is the colour of the water on the map', async ({ page }) => {
  await open(page);
  const water = paperStyle.layers.find((layer) => layer.id === 'water');
  const colour = water?.type === 'fill' ? water.paint?.['fill-color'] : undefined;
  if (typeof colour !== 'string') throw new Error('the water has no plain colour');
  await expect(page.locator('#panel')).toHaveCSS('background-color', rgb(colour));
});

test('the pin starts in the open map beside the panel', async ({ page }) => {
  await open(page);
  const panel = await page.locator('#panel').boundingBox();
  const pin = await page.locator('#pin').boundingBox();
  if (!panel || !pin) throw new Error('panel or pin is not on screen');
  await expect(page.locator('#pin')).toBeInViewport({ ratio: 1 });
  expect(pin.x + pin.width).toBeLessThan(panel.x);
});

test('the key names every colour of street', async ({ page }) => {
  await open(page);
  const entries = page.locator('.key li');
  await expect(entries).toHaveText([
    'Before 9 pm', 'By 10 pm', 'By 11 pm', 'After 11 pm', 'Past midnight', 'Already gone', 'Within a 10 minute walk',
  ]);
  // The key is drawn from CSS and the map from the style, so check that they agree.
  const drawn = [...STREET_COLOUR.filter((part) => /^#/.test(String(part))), STREET_GONE].map(String);
  expect(drawn).toHaveLength(6);
  const samples = await entries.locator('i').evaluateAll((all) =>
    all.map((sample) => getComputedStyle(sample, '::before').backgroundColor),
  );
  expect(samples.slice(0, 6)).toEqual(drawn.map(rgb));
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

test('a pin moved by search is never cut off by the edge of a sideways phone', async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 360 });
  await open(page, '/#lat=12.97520&lon=80.22120&mode=home');
  await page.locator('.choice label').first().click();
  await page.locator('#from').fill('T. Nagar');
  await page.locator('#from').press('Enter');
  await expect(page.locator('#from')).toHaveValue('T. Nagar');
  // The pin glides first, and only then is it known where it ends up.
  await page.waitForTimeout(2500);
  expect((await page.locator('#pin').boundingBox())?.y).toBeGreaterThanOrEqual(0);
});
