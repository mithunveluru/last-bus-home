import { TOY } from '../playwright.config.ts';
import { expect, open, test } from './fixtures.ts';

const HOSTILE_STOP = '<script>alert(1)</script>';
/** The map is centred in the space to the left of the panel, which is 33.4% of 1280 px wide. */
const PANEL_PX = -427.5;
const HOSTILE_ROUTE = '<img src=x onerror=alert(1)>';

test('markup in feed names stays plain text', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (dialog) => {
    dialogs++;
    void dialog.dismiss();
  });
  await open(page, `${TOY}/#lat=13.0&lon=80.2`);
  await page.locator('#buses-heading').click();
  await expect(page.locator('#buses')).toContainText(HOSTILE_STOP);
  await expect(page.locator('#buses .bus-route', { hasText: 'onerror' }).first()).toHaveText(
    HOSTILE_ROUTE,
  );

  // Checking a place centres the map on it and labels it. Hovering labels it again.
  await page.locator('#add-place').fill('script');
  await page.keyboard.press('Enter');
  await expect(page.locator('#places')).toContainText(HOSTILE_STOP);
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText(HOSTILE_STOP);
  await page.waitForTimeout(1500);
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('map is not on screen');
  const hover = (away: number) =>
    page.mouse.move(box.x + box.width / 2 + PANEL_PX / 2 + away, box.y + box.height / 2, { steps: 3 });
  await hover(0);
  await hover(150);
  await expect(popup).toHaveCount(0);
  await hover(0);
  await expect(popup).toContainText(HOSTILE_STOP);
  const tooltip = page.locator('.maplibregl-popup-content');
  await expect(tooltip).toHaveCSS('background-color', 'rgb(11, 43, 61)');
  await expect(tooltip).toHaveCSS('color', 'rgb(255, 255, 255)');

  await page.locator('#from').fill('script');
  await expect(page.locator('#from-list')).toContainText(HOSTILE_STOP);

  expect(await page.locator('#places script, #from-list script, #buses script, #buses img, .maplibregl-popup script').count()).toBe(0);
  expect(await page.locator('script:not([src])').count()).toBe(0);
  expect(dialogs).toBe(0);
});

test('the content security policy blocks inline script', async ({ page }) => {
  await open(page);
  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
    return 'injected' in window;
  });
  expect(ran).toBe(false);
});

test('no request carries the pin', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (request) => {
    sent.push([request.url(), JSON.stringify(request.headers()), request.postData()].join(' '));
  });
  await open(page, '/#lat=13.04321&lon=80.23456');
  await page.locator('#map').click({ position: { x: 750, y: 500 } });
  await expect(page).not.toHaveURL(/13\.04321/);
  await page.locator('#slider').fill('30');
  await page.getByRole('radio', { name: 'Get home from' }).check();
  await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
  const link = new URLSearchParams(new URL(page.url()).hash.slice(1));

  expect(sent.length).toBeGreaterThan(5);
  const pins = ['13.04321', '80.23456', link.get('lat') ?? '', link.get('lon') ?? ''];
  for (const coordinate of pins) {
    // Three decimals is about 100 m, so a rounded pin would be caught too.
    const rough = coordinate.slice(0, 6);
    expect(rough).toHaveLength(6);
    expect(sent.filter((request) => request.includes(rough))).toEqual([]);
  }
  const hosts = new Set(sent.map((request) => new URL(request.split(' ')[0]).host));
  hosts.delete('127.0.0.1:4173');
  hosts.delete('tiles.openfreemap.org');
  hosts.delete('');
  expect([...hosts]).toEqual([]);
  expect(await page.context().cookies()).toEqual([]);
});

test('missing data is reported', async ({ page }) => {
  await page.route('**/data/connections.bin.gz', (route) => route.fulfill({ status: 404 }));
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('could not be loaded');
  await expect(page.locator('#slider')).toBeDisabled();
});

test('corrupt data is reported', async ({ page }) => {
  await page.route('**/data/connections.bin.gz', (route) => route.fulfill({ body: 'nonsense' }));
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('could not be loaded');
});

test('results still work when the basemap is down', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
  await open(page);
  await expect(page.locator('#notice')).toContainText('background map did not load');
  await expect(page.locator('#answer')).toContainText('You can reach');
});
