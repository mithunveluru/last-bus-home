import { readFileSync } from 'node:fs';
import { expect, type Page, test } from './fixtures.ts';
import { arrive, askFor, chooseHome, evening, HOME, night, pick, START, wakeAt } from './flows.ts';

const COORDINATES = /\d{2}\.\d{3,}/;

test.beforeEach(({ page }) => page.clock.setFixedTime(evening('22:12')));

test('the evening from T. Nagar to Velachery is as in the timetable', async ({ page }) => {
  await askFor(page);
  await expect(page.locator('h1:visible')).toHaveText('Last bus home 11:20 pm');
  await expect(page.locator('.sentence:visible')).toHaveText('1 hour 8 minutes from now. Home by 11:48 pm.');
  const rows = page.locator('.way');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText(/10:25\spm.*V51.*Direct.*Home 10:51/);
  await expect(rows.nth(1)).toContainText(/10:50\spm.*51A.*Last direct bus.*Home 11:23/);
  await expect(rows.nth(2)).toContainText(/11:20\spm.*51A, then 570.*One change.*Home 11:48/);
  await page.locator('[data-key=all]').click();
  await expect(page.getByRole('heading', { name: 'Later tonight' })).toBeVisible();
  await expect(page.locator('.later + ul .way')).toContainText(/1:25\sam.*51A.*Direct.*Home 1:58\sam/);

  await rows.filter({ hasText: '11:20 pm' }).click();
  await expect(page.locator('h1:visible')).toHaveText('The last bus, 11:20 pm');
  await expect(page.locator('#ride-body .step').nth(2)).toContainText(/Change at Chinnamalai \/ Saidapet Court.*4 minutes.*11:30/);
  await expect(page.locator('#ride-body .step').nth(3)).toContainText(/570 towards .*11:34/);
  await expect(page.locator('#ride-body .step').last()).toContainText(/Velachery.*11:48/);
  await expect(page.locator('#ride-body .note')).toHaveText(
    'If you miss the 570 at 11:34, take the M70 at 11:55 instead. It gets you home by 12:05 am.',
  );
});

test('a first visit needs two choices and only the keyboard', async ({ page }) => {
  await arrive(page);
  await expect(page.locator('h1:visible')).toHaveText('When is your last bus home?');
  const tabTo = async (id: string) => {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate((wanted) => document.activeElement?.id === wanted, id)) return;
    }
    throw new Error(`#${id} cannot be reached with Tab`);
  };
  await tabTo('at');
  await page.keyboard.type(START);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await tabTo('home-field');
  await page.keyboard.press('Enter');
  await expect(page.locator('#home-input')).toBeFocused();
  await page.keyboard.type(HOME);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('h1:visible')).toHaveText('Last bus home 11:20 pm');
  await expect(page.locator('h1:visible')).toBeFocused();
});

test('the button says what is missing', async ({ page }) => {
  await arrive(page);
  await page.locator('#find').click();
  await expect(page.locator('#journey-message')).toHaveText('Say where you are first.');
  await expect(page.locator('#at')).toBeFocused();
  await pick(page, '#at', START);
  await page.locator('#find').click();
  await expect(page.locator('#journey-message')).toHaveText('Say where home is first.');
  await expect(page.locator('#home-field')).toBeFocused();
});

test('home is remembered, changed and forgotten', async ({ page }) => {
  await askFor(page);
  await page.reload();
  await expect(page.locator('#home-name')).toHaveText(HOME);
  await expect(page.locator('#at')).toBeFocused();
  await expect(page.locator('#at')).toHaveValue('');

  await page.locator('#home-field').click();
  await chooseHome(page, 'Adyar');
  await page.reload();
  await expect(page.locator('#home-name')).toHaveText('Adyar');

  await page.locator('#home-field').click();
  await page.locator('#forget-home').click();
  await expect(page.locator('#home-name')).toHaveText('Search for a stop or area');
  await page.reload();
  await expect(page.locator('#home-name')).toHaveText('Search for a stop or area');
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test('home can be pointed to on the map', async ({ page }) => {
  await arrive(page);
  await page.locator('#home-field').click();
  await page.locator('#point-home').click();
  await expect(page.locator('#use-pointed')).toBeDisabled();
  await expect(page.locator('#pin')).toBeVisible();
  await page.locator('#map').click({ position: { x: 350, y: 380 } });
  await page.locator('#use-pointed').click();
  await expect(page.locator('#home-name')).toHaveText(/^Near |\w/);
  await expect(page.locator('#home-name')).not.toHaveClass(/empty/);
});

/** Everything the page sends and every address it shows, to look for places in afterwards. */
function listen(page: Page) {
  const sent: string[] = [];
  const addresses = new Set<string>();
  page.on('request', (request) => sent.push([request.url(), JSON.stringify(request.headers()), request.postData()].join(' ')));
  page.on('framenavigated', (frame) => addresses.add(frame.url()));
  return () => {
    addresses.add(page.url());
    for (const words of [...sent, ...addresses]) expect(words).not.toMatch(/12\.97|80\.22|velachery|13\.034|80\.230/i);
    expect(sent.length).toBeGreaterThan(5);
    expect(addresses.size).toBeGreaterThan(1);
  };
}

test('home is in a shared message only while the box is ticked', async ({ page, context }) => {
  const nothingLeaked = listen(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await askFor(page);
  await page.locator('.way').last().click();
  await page.locator('#ride-share').click();
  await expect(page.locator('#share-words')).toHaveValue(/11:20\spm, then the 570, should be at Velachery by 11:48\spm\./);
  const copied = async () => {
    await page.locator('#share-copy').click();
    await expect(page.locator('#share-said')).toHaveText('Copied');
    return page.evaluate(() => navigator.clipboard.readText());
  };
  const link = /#from=13\.03467,80\.23001&to=12\.97583,80\.22087&at=23:20$/;
  expect(await copied()).toMatch(link);
  await page.locator('#share-link').uncheck();
  await page.locator('#share-words').fill('On my way');
  expect(await copied()).toBe('On my way');
  nothingLeaked();
});

test('home stays out of the address and off the network in every view', async ({ page }) => {
  const nothingLeaked = listen(page);
  await askFor(page);
  for (const view of ['Plan', 'Map']) {
    await page.locator('#views').getByRole('link', { name: view }).click();
    await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
    await page.waitForTimeout(600);
  }
  await expect(page.locator('#from')).toHaveValue(HOME);
  await expect(page).toHaveURL(/#map$/);
  nothingLeaked();
});

test('a shared ride opens as it was sent, and leaves the reader their own home', async ({ page }) => {
  await arrive(page);
  await page.locator('#home-field').click();
  await chooseHome(page, 'Adyar');
  await page.goto('/#from=13.03467,80.23001&to=12.97583,80.22087&at=23:20');
  await expect(page.locator('h1:visible')).toHaveText('The last bus, 11:20 pm');
  await expect(page.locator('#ride-body')).toContainText('570 towards');
  await page.goto('/#home');
  await expect(page.locator('#home-name')).toHaveText('Adyar');
});

test('the answer moves on with the clock', async ({ page }) => {
  await page.clock.install({ time: evening('22:12') });
  await askFor(page);
  const heading = page.locator('h1:visible');
  // From here on only the test moves the clock.
  await page.clock.pauseAt(evening('22:20'));
  await page.clock.runFor('12:00');
  await expect(page.locator('.way').first()).toContainText('10:35 pm');
  await expect(heading).toHaveText('Last bus home 11:20 pm');
  await page.clock.runFor('45:00');
  await expect(heading).toHaveText('Last bus home 11:20 pm');
  await expect(page.locator('[data-key=hurry]')).toHaveText('Leave in 3 minutes');
  await page.clock.runFor('04:00');
  await expect(heading).toHaveText('The 11:20 has gone, but you can still get home.');
  await expect(page.locator('.card')).toContainText(/Home 12:05\sam.*then the M70 at 11:41\spm/);
  await page.clock.runFor('06:00');
  await expect(page.locator('.card')).toContainText(/Home 12:05\sam.*Chinnamalai \/ Saidapet Court.*M70 at 11:55\spm/);
});

test('late in the night the right screens show', async ({ page }) => {
  await page.clock.setFixedTime(evening('23:27'));
  await askFor(page);
  await expect(page.locator('.card')).toContainText(/3 km to Chinnamalai \/ Saidapet Court, then the M70 at 11:55\spm/);
  await expect(page.locator('.wait')).toContainText(/Wait at T\. Nagar.*51A at 1:25\sam, direct.*Home 1:58\sam/);
  await page.locator('[data-key=take]').click();
  await expect(page.locator('h1:visible')).toHaveText('Home by 12:05 am');
  const directions = page.locator('[data-key=directions]');
  await expect(directions).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=[\d.]+,[\d.]+$/);
  await expect(directions).toHaveAttribute('rel', /noreferrer/);

  // The plan moves on once its bus has gone.
  await wakeAt(page, evening('23:56'));
  await expect(page.locator('h1:visible')).not.toHaveText('Home by 12:05 am');
  await expect(page.locator('h1:visible')).toHaveText('Home by 1:05 am');
  await expect(page.locator('#rescue-body .note')).toHaveText('Already at Chinnamalai / Saidapet Court? The next direct bus there is at 12:04 am.');

  await wakeAt(page, night('00:30'));
  await page.goto('/#home');
  await pick(page, '#at', START);
  await expect(page.locator('h1:visible')).toHaveText('The 11:20 has gone, but you can still get home.');

  await wakeAt(page, night('03:00'));
  await expect(page.locator('h1:visible')).toHaveText("There are no more buses in tonight's timetable.");
  await expect(page.locator('#answer-body')).toContainText('It is 3:00 am');
  await expect(page.locator('#answer-body')).toContainText('It ends at 2 am.');
  await expect(page.locator('#answer-body')).toContainText('The last direct bus is at 10:50 pm, and the last with one change is at 11:20 pm.');
});

test('the calendar file has the right time and no places as numbers', async ({ page }) => {
  await askFor(page);
  await page.locator('.way', { hasText: '10:50 pm' }).click();
  await page.locator('#ride-body [data-key=remind]').click();
  await expect(page.locator('#remind-rides')).toContainText('Reminder at 10:40 pm, bus at 10:50 pm');
  const add = page.locator('#remind-add');
  const [file] = await Promise.all([page.waitForEvent('download'), add.click()]);
  await expect(page.locator('#remind-said')).toHaveText('Open the file to add it to your calendar.');
  const words = readFileSync(await file.path(), 'utf8').replaceAll('\r\n ', '');
  expect(words).toContain('DTSTART:20261224T172000Z');
  expect(words).toContain('TRIGGER:-PT10M');
  expect(words).toContain('Thiyagarayanagar Terminus');
  expect(words).not.toMatch(COORDINATES);
  expect(words).not.toContain('#');
});

test('leave now opens for a chosen ride, counts down and follows it home', async ({ page }) => {
  await page.clock.setFixedTime(evening('22:38'));
  await askFor(page);
  await page.locator('.way', { hasText: '10:50 pm' }).click();
  await expect(page.locator('#app')).toHaveAttribute('data-at', 'ride');
  await wakeAt(page, evening('22:40'));
  await expect(page.locator('h1:visible')).toHaveText('Leave now');
  await expect(page.locator('#go-body')).toContainText('10 min');
  await expect(page.locator('#go-body')).toContainText('Miss it and you still have one more, at 11:20 pm, with one change.');
  await expect(page.locator('#go-said')).toHaveText('10 minutes until your bus');
  await wakeAt(page, evening('22:43'));
  await expect(page.locator('#go-body')).toContainText('7 min');
  await expect(page.locator('#go-said')).toHaveText('10 minutes until your bus');

  // Closing it leaves a way back in, and it does not open by itself again.
  await page.locator('[data-key=close]').click();
  await expect(page.locator('#app')).toHaveAttribute('data-at', 'ride');
  await wakeAt(page, evening('22:44'));
  await expect(page.locator('#app')).toHaveAttribute('data-at', 'ride');
  await page.goBack();
  await page.locator('[data-key=hurry]').click();
  await wakeAt(page, evening('22:50'));
  await expect(page.locator('h1:visible')).toHaveText('Your bus is due now');

  await page.locator('[data-key=on]').click();
  await expect(page.locator('#riding-body')).toContainText(/Get off at.*Velachery.*Due at 11:23\spm, 14 stops/);
  await expect(page.locator('#riding-body')).toContainText('Two stops before yours');
  await page.locator('#riding-body [data-key=home]').click();
  await expect(page.locator('#app')).toHaveAttribute('data-at', 'answer');
});

test('a bus that was missed gives way to what is left', async ({ page }) => {
  await page.clock.setFixedTime(evening('23:12'));
  await askFor(page);
  await page.locator('[data-key=hurry]').click();
  await expect(page.locator('#go-body')).toContainText('Miss it and the next one is not until 1:25 am, direct.');
  await page.locator('[data-key=missed]').click();
  await expect(page.locator('h1:visible')).toHaveText(/^The 11:20 has gone, but you can still get home\.$/);
});

test('back returns through the screens, and the slider adds nothing', async ({ page }) => {
  await askFor(page);
  await page.locator('.way').first().click();
  await page.locator('#views').getByRole('link', { name: 'Map' }).click();
  await expect(page.locator('#slider')).toBeEnabled();
  await page.locator('#slider').fill('12');
  await page.waitForTimeout(600);
  await page.locator('#slider').fill('24');
  await page.waitForTimeout(600);
  await page.goBack();
  await expect(page.locator('#app')).toHaveAttribute('data-at', 'ride');
  await expect(page.locator('#ride-title')).toBeFocused();
  await page.goBack();
  await expect(page.locator('h1:visible')).toHaveText('Last bus home 11:20 pm');
});

test('a screen can be read from the first frame of its fade', async ({ page }) => {
  await arrive(page);
  const first = await page.locator('.screen:visible').evaluate((screen) => {
    const { animationName } = getComputedStyle(screen);
    const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
    const fade = rules.find((rule) => rule instanceof CSSKeyframesRule && rule.name === animationName);
    return Number((fade as CSSKeyframesRule).cssRules[0].cssText.match(/opacity: ([\d.]+)/)?.[1]);
  });
  expect(first).toBeGreaterThan(0.5);
});

test('the answer fits the narrow panel of a phone held sideways', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await askFor(page);
  for (const place of await page.locator('#journey .stack').all()) {
    const box = await place.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(740);
  }
});

test('the map credit is shown, then makes way for the ride', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/planet', (route) =>
    route.fulfill({
      json: { tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf'], maxzoom: 14, attribution: 'Map credit' },
    }),
  );
  await askFor(page);
  const credit = page.locator('.maplibregl-ctrl-attrib-inner');
  await expect(credit).toBeHidden();
  await page.locator('.maplibregl-ctrl-attrib-button').click();
  await expect(credit).toBeVisible();
});
