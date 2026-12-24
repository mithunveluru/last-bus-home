import { test as base, expect, type Page } from '@playwright/test';

const TILE_HOST = 'https://tiles.openfreemap.org/';

/** Tests never touch the public tile service. The map gets a valid but empty source. */
export async function stubBasemap(page: Page): Promise<void> {
  await page.route(`${TILE_HOST}**`, (route) =>
    route.request().url().endsWith('/planet')
      ? route.fulfill({
          json: { tilejson: '3.0.0', tiles: [`${TILE_HOST}t/{z}/{x}/{y}.pbf`], maxzoom: 14 },
        })
      : route.fulfill({ status: 204 }),
  );
}

export const test = base.extend<{ stub: undefined }>({
  stub: [
    async ({ page }, use) => {
      await stubBasemap(page);
      // Noon in Chennai, so that the page opens at 8 pm whenever the tests run.
      await page.clock.setFixedTime(new Date('2026-12-24T06:30:00Z'));
      await use(undefined);
    },
    { auto: true },
  ],
});

export async function open(page: Page, url = '/#map'): Promise<void> {
  await page.goto(url);
  await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#pin')).toBeVisible();
}

export async function stopsInReach(page: Page): Promise<number> {
  const sentence = (await page.locator('#sentence').textContent()) ?? '';
  const match = /([\d,]+) stops?/.exec(sentence);
  if (!match) throw new Error(`no stop count in: ${sentence}`);
  return Number(match[1].replaceAll(',', ''));
}

export async function setTime(page: Page, step: number, label: string): Promise<void> {
  await page.locator('#slider').fill(String(step));
  await expect(page.locator('#time')).toHaveText(label);
  await expect(page.locator('#reading')).toHaveAttribute('data-time', label);
}

export { expect, type Page };
