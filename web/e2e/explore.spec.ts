import { expect, open, setTime, stopsInReach, test } from './fixtures.ts';

test('reach shrinks between 8 pm and 11:30 pm', async ({ page }) => {
  await open(page);
  await expect(page.locator('#answer')).toContainText('km² of Chennai');
  const early = await stopsInReach(page);
  await setTime(page, 42, '11:30 pm');
  const late = await stopsInReach(page);
  expect(late).toBeLessThan(early);
  await expect(page.locator('#answer')).toContainText(/reach \d\d?% of the area/);
  await expect(page.locator('#chart')).toHaveAttribute('aria-label', /km² at 8:00 pm.*12:00 am/);
});

test('the reachable area is painted on the map', async ({ page }) => {
  await open(page);
  const panel = await page.locator('#panel').boundingBox();
  const key = await page.locator('.key').boundingBox();
  if (!panel || !key) throw new Error('panel or key is not on screen');
  // Only the open map. The key and the panel hold the same colours.
  const left = key.x + key.width;
  const clip = { x: left, y: 0, width: panel.x - left, height: panel.height };
  const streetShare = async () => {
    const shot = await page.screenshot({ clip });
    return page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      if (!context) return 0;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let street = 0;
      // Every street colour is far stronger than the land, the walking tint and lost streets.
      for (let i = 0; i < data.length; i += 4) {
        const channels = data.subarray(i, i + 3);
        if (Math.max(...channels) - Math.min(...channels) > 45) street++;
      }
      return street / (data.length / 4);
    }, shot.toString('base64'));
  };
  // The first view fits everything in reach, which leaves a lot of empty map around it.
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(streetShare).toBeGreaterThan(0.1);
  const early = await streetShare();
  await setTime(page, 42, '11:30 pm');
  await expect.poll(streetShare).toBeLessThan(early * 0.5);
});

test('clicking the map moves the pin and changes the answer', async ({ page }) => {
  await open(page);
  const before = await page.locator('#sentence').textContent();
  await page.locator('#map').click({ position: { x: 800, y: 400 } });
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
  await expect(page.locator('#reading')).toHaveAttribute('data-time', '12:00 am');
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
  await page.locator('#limit-heading').click();
  const narrow = async (limit: string) => {
    await page.getByRole('radio', { name: limit }).check();
    await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#reading')).toHaveAttribute('data-time', '10:30 pm');
    await expect(page.locator('#sentence')).toContainText(`${limit.slice(0, -4)} minutes`);
    return stopsInReach(page);
  };
  const hour = await narrow('60 min');
  await expect(page).toHaveURL(/max=60/);
  expect(await narrow('120 min')).toBeGreaterThan(hour);
  await page.getByRole('radio', { name: 'Get me home' }).check();
  await expect(page.locator('#answer')).toContainText('get home from');
  await expect(page.locator('#buses-heading')).toHaveText('Last buses into your area');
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
  await expect(page.locator('#answer')).toContainText(
    'No bus service within walking distance at this time',
  );
  await expect(page.locator('#places-section')).toBeHidden();
  await page.locator('#buses-heading').click();
  await expect(page.locator('#buses')).toContainText('No stops within a ten minute walk');
});

test('last buses list expands', async ({ page }) => {
  await open(page);
  await expect(page.locator('#more-buses')).toBeHidden();
  await page.locator('#buses-heading').click();
  await expect(page.locator('#more-buses')).toBeVisible();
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

test('searching for a place moves the pin there', async ({ page }) => {
  await open(page);
  const before = await page.locator('#sentence').textContent();
  await page.locator('#from').fill('velach');
  await page.getByRole('option', { name: /^Velachery\b/ }).first().click();
  await expect(page.locator('#from')).toHaveValue('Velachery');
  await expect(page.locator('#sentence')).not.toHaveText(before ?? '');
  await expect(page).toHaveURL(/#lat=12\.97/);
  await expect(page.locator('#pin')).toBeInViewport();
});

test('a search with no match says so and changes nothing', async ({ page }) => {
  await open(page);
  await page.locator('#from').fill('zzzz');
  await expect(page.locator('#from-list')).toContainText('No bus stop with that name');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.locator('#from')).toHaveValue('Chennai Central');
});

test('another place can be checked and shown on the map', async ({ page }) => {
  await open(page);
  await page.locator('#add-place').fill('mylapore tank');
  await page.keyboard.press('Enter');
  await expect(page.locator('#places li').first()).toContainText('Mylapore Tank');
  await expect(page.locator('.maplibregl-popup')).toContainText('there by');
});

test('the last chance is the last time that works', async ({ page }) => {
  await open(page, '/#mode=home');
  const rows = page.locator('#places li');
  await expect(rows.first()).toBeVisible();
  const mains = await page.locator('.place-main').allTextContents();
  const index = mains.findIndex((main) => main.startsWith('Leave by'));
  expect(index).toBeGreaterThanOrEqual(0);
  const [hour, minute] = (mains[index].match(/\d+/g) ?? []).map(Number);
  const step = (hour - 8) * 12 + minute / 5;
  const at = async (wanted: number) => {
    await page.locator('#slider').fill(String(wanted));
    await expect(page.locator('#reading')).toHaveAttribute('data-time', (await page.locator('#time').textContent()) ?? '');
    return rows.nth(index).locator('.place-main').textContent();
  };
  expect(await at(step)).toBe(mains[index]);
  for (let later = step + 1; later <= 48; later++) expect(await at(later)).toBe('Too late');
});

test('my location sets the pin, and only inside Chennai', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 13.0067, longitude: 80.2574 });
  await open(page);
  await page.locator('#locate').click();
  await expect(page).toHaveURL(/lat=13\.00670&lon=80\.25740/);
  await expect(page.locator('#from')).toHaveValue('Adyar');
  await context.setGeolocation({ latitude: 28.6, longitude: 77.2 });
  await page.waitForTimeout(100);
  await page.reload();
  await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
  await page.locator('#locate').click();
  await expect(page.locator('#from-message')).toContainText('outside Chennai');
});

test('opens at the present time in the evening', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T17:12:00Z'));
  await open(page);
  await expect(page.locator('#time')).toHaveText('10:45 pm');
  await expect(page.locator('#when')).toHaveText('Leave now');
});

test('the dot can be dragged and settles on the chosen time', async ({ page }) => {
  await open(page);
  const track = await page.locator('#slider').boundingBox();
  const start = await page.locator('#moon').boundingBox();
  if (!track || !start) throw new Error('no slider');
  await page.mouse.move(start.x + 14, start.y + 14);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width / 2, track.y + 30, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('#time')).toHaveText('10:00 pm');
  await expect
    .poll(async () => {
      const dot = await page.locator('#moon').boundingBox();
      return Math.abs((dot?.x ?? 0) + 14 - (track.x + track.width / 2));
    })
    .toBeLessThan(2);
});
