import { expect, open, setTime, stopsInReach, test } from './fixtures.ts';

test('reach shrinks between 8 pm and 11:30 pm', async ({ page }) => {
  await open(page);
  await expect(page.locator('#percent')).toHaveText('100%');
  const early = await stopsInReach(page);
  await setTime(page, 42, '11:30 pm');
  const late = await stopsInReach(page);
  expect(late).toBeLessThan(early);
  await expect(page.locator('#percent')).not.toHaveText('100%');
  await expect(page.locator('#chart')).toHaveAttribute('aria-label', /km² at 8:00 pm.*12:00 am/);
});

test('the reachable area is painted on the map', async ({ page }) => {
  await open(page);
  const amberShare = async () => {
    const shot = await page.locator('#map').screenshot();
    return page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      if (!context) return 0;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let amber = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > data[i + 2] + 50) amber++;
      return amber / (data.length / 4);
    }, shot.toString('base64'));
  };
  await expect.poll(amberShare).toBeGreaterThan(0.1);
  const early = await amberShare();
  await setTime(page, 42, '11:30 pm');
  await expect.poll(amberShare).toBeLessThan(early * 0.7);
});

test('clicking the map moves the pin and changes the answer', async ({ page }) => {
  await open(page);
  const before = await page.locator('#sentence').textContent();
  await page.locator('#map').click({ position: { x: 250, y: 600 } });
  await expect(page.locator('#sentence')).not.toHaveText(before ?? '');
  await expect(page).toHaveURL(/#lat=1[23]\.\d+&lon=80\.\d+&time=20:00&max=90$/);
});

test('dragging the pin moves it', async ({ page }) => {
  await open(page);
  const before = await page.locator('#sentence').textContent();
  const box = await page.locator('#pin').boundingBox();
  if (!box) throw new Error('pin is not on screen');
  await page.mouse.move(box.x + box.width / 2, box.y + 16);
  await page.mouse.down();
  await page.mouse.move(box.x - 150, box.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#sentence')).not.toHaveText(before ?? '');
  const moved = await page.locator('#pin').boundingBox();
  expect(moved?.x).toBeLessThan(box.x - 100);
});

test('play runs through the evening and stops at midnight', async ({ page }) => {
  await open(page);
  await expect(page.locator('#time')).toHaveText('8:00 pm');
  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveAccessibleName('Pause');
  await expect(page.locator('#time')).toHaveText('12:00 am', { timeout: 30_000 });
  await expect(page.locator('#play')).toHaveAccessibleName('Play the evening');
  await expect(page.locator('#sentence')).toContainText('12:00 am');
});

test('pause holds the clock', async ({ page }) => {
  await open(page);
  await page.locator('#play').click();
  await expect(page.locator('#time')).not.toHaveText('8:00 pm');
  await page.locator('#play').click();
  const held = await page.locator('#time').textContent();
  await page.waitForTimeout(700);
  await expect(page.locator('#time')).toHaveText(held ?? '');
});

test('home mode and travel limit change the answer and the link', async ({ page }) => {
  await open(page, '/#time=22:30');
  const narrow = async (limit: string) => {
    await page.getByRole('radio', { name: limit }).check();
    await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#sentence')).toContainText('10:30 pm');
    return stopsInReach(page);
  };
  const hour = await narrow('60 min');
  await expect(page).toHaveURL(/max=60/);
  expect(await narrow('120 min')).toBeGreaterThan(hour);
  await page.getByRole('radio', { name: 'Get me home' }).check();
  await expect(page.locator('#sentence')).toContainText('get home within 120 minutes');
  await expect(page.locator('#buses-heading')).toHaveText('Last buses arriving near home');
  await expect(page).toHaveURL(/mode=home/);
});

test('a shared link restores the view', async ({ page }) => {
  await open(page, '/#lat=12.92490&lon=80.11660&time=23:00&max=60&mode=home');
  await expect(page.locator('#time')).toHaveText('11:00 pm');
  await expect(page.locator('input[value=home]')).toBeChecked();
  await expect(page.locator('input[value="3600"]')).toBeChecked();
  await expect(page).toHaveURL(/lat=12\.92490&lon=80\.11660&time=23:00&max=60&mode=home$/);
});

test('a broken link falls back to the defaults', async ({ page }) => {
  await open(page, '/#lat=abc&lon=999&time=25:99&max=7&mode=<script>');
  await expect(page.locator('#time')).toHaveText('8:00 pm');
  await expect(page).toHaveURL(/#lat=13\.08270&lon=80\.27570&time=20:00&max=90$/);
});

test('a pin far from every stop says so', async ({ page }) => {
  await open(page, '/#lat=13.05&lon=80.45');
  await expect(page.locator('#sentence')).toContainText(
    'No bus service within walking distance at this time',
  );
  await expect(page.locator('#percent')).toHaveText('0%');
  await expect(page.locator('#buses')).toContainText('None within a ten minute walk');
});

test('last buses list expands', async ({ page }) => {
  await open(page);
  await expect(page.locator('#buses li')).toHaveCount(5);
  await page.locator('#more-buses').click();
  expect(await page.locator('#buses li').count()).toBeGreaterThan(5);
});

test('clicking the pin itself leaves it where it is', async ({ page }) => {
  await open(page);
  await expect(page).toHaveURL(/lat=13\.08270/);
  const before = await page.locator('#pin').boundingBox();
  if (!before) throw new Error('pin is not on screen');
  await page.mouse.click(before.x + before.width / 2, before.y + 14);
  await page.waitForTimeout(600);
  expect(await page.locator('#pin').boundingBox()).toEqual(before);
  await expect(page).toHaveURL(/lat=13\.08270/);
});

test('opening a link during playback stops the clock', async ({ page }) => {
  await open(page);
  await page.locator('#play').click();
  await page.evaluate(() => (location.hash = '#lat=13.0827&lon=80.2757&time=24:00&max=90'));
  await expect(page.locator('#time')).toHaveText('12:00 am');
  await page.waitForTimeout(700);
  await expect(page.locator('#time')).toHaveText('12:00 am');
  await expect(page.locator('#play')).toHaveAccessibleName('Play the evening');
});

test('the link keeps up during playback', async ({ page }) => {
  await open(page);
  await page.locator('#play').click();
  await expect(page).not.toHaveURL(/time=20:00/, { timeout: 5000 });
  await expect(page.locator('#play')).toHaveAccessibleName('Pause');
});
