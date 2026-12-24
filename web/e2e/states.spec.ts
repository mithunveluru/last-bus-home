import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from './fixtures.ts';
import { arrive, askFor, chooseHome, evening, HOME, night, pick, START } from './flows.ts';
import { TOY } from '../playwright.config.ts';

const heading = (page: Page) => page.locator('h1:visible');
const answer = (page: Page) => page.locator('#answer-body');
const FAILED = 'The timetable could not be loaded. Check your connection and reload the page.';

test.beforeEach(({ page }) => page.clock.setFixedTime(evening('22:12')));

test('no last bus is named when buses run to the end of the timetable', async ({ page }) => {
  await askFor(page, 'Koyambedu');
  await expect(heading(page)).toHaveText(/^Buses run past \d{1,2}\sam$/);
  await expect(answer(page)).toContainText("The timetable ends at 2 am, so later ones aren't listed.");
  await expect(answer(page)).not.toContainText(/last (direct )?bus/i);
  await page.locator('.way').last().click();
  await expect(heading(page)).toHaveText(/^The \d+:\d\d\s[ap]m bus$/);
});

test('an evening without a direct bus just leaves that row out', async ({ page }) => {
  await askFor(page, 'Marina Beach');
  await expect(heading(page)).toHaveText(/^Last bus home/);
  await expect(page.locator('.way')).toHaveCount(2);
  await expect(answer(page)).not.toContainText(/direct/i);
});

test('someone almost home is told to walk', async ({ page }) => {
  await askFor(page, HOME);
  await expect(heading(page)).toHaveText("You're a short walk from home");
  await expect(answer(page)).toContainText(/About \d+ minutes? on foot/);
});

test('a place without stops is named, with a way to change it', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 13.05, longitude: 80.45 });
  await arrive(page);
  await page.locator('#home-field').click();
  await chooseHome(page);
  await page.locator('#at-locate').click();
  await expect(heading(page)).toHaveText(/^There is no bus stop near /);
  await expect(answer(page)).toContainText(/The nearest stop with evening buses is about [\d.]+ km away/);
  await expect(page.locator('[data-key=other]')).toHaveText('Change where you are');
});

test('a home without stops is named too', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('last-bus-home:home', JSON.stringify({ lat: 13.05, lon: 80.45, name: 'The sea' })));
  await arrive(page);
  await pick(page, '#at', START);
  await expect(heading(page)).toHaveText('There is no bus stop near your home, The sea');
  await expect(page.locator('[data-key=other]')).toHaveText('Change home');
});

test('no ride at all is said plainly', async ({ page }) => {
  await askFor(page, 'Pazhaverkadu');
  await expect(heading(page)).toHaveText('No bus gets you home from here tonight');
  await expect(answer(page)).toContainText(/About \d+ km by road/);
});

test('by day there is no countdown', async ({ page }) => {
  await page.clock.setFixedTime(evening('12:00'));
  await askFor(page);
  await expect(heading(page)).toHaveText('Last bus home tonight 11:20 pm');
  await expect(page.locator('.sentence:visible')).toHaveText('Home by 11:48 pm.');
});

test('location is only asked for by the button, and a refusal is explained', async ({ page, context }) => {
  await page.addInitScript(() => {
    const ask = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...parts) => {
      document.documentElement.dataset.asked = 'yes';
      ask(...parts);
    };
  });
  await arrive(page);
  await page.locator('#home-field').click();
  await chooseHome(page);
  await page.reload();
  await expect(page.locator('#at')).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-asked');
  await page.locator('#at-locate').click();
  await expect(page.locator('#journey-message')).toHaveText('Your location is not available. Search for a stop instead.');
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 19, longitude: 72.8 });
  await page.locator('#at-locate').click();
  await expect(page.locator('#journey-message')).toHaveText('You seem to be outside Chennai. Search for a stop instead.');
  expect(new URL(page.url()).hash).toBe('#home');
});

test('a rider who allowed it before goes straight to the answer', async ({ page, context }) => {
  await arrive(page);
  await page.locator('#home-field').click();
  await chooseHome(page);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 13.03467, longitude: 80.23001 });
  await page.reload();
  await expect(heading(page)).toHaveText('Last bus home 11:20 pm');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/13\.034|80\.230/);
});

test('a timetable that does not load is reported in every view', async ({ page }) => {
  await page.route('**/data/connections.bin.gz', (route) => route.fulfill({ status: 404 }));
  await page.addInitScript(() =>
    localStorage.setItem('last-bus-home:home', JSON.stringify({ lat: 12.97583, lon: 80.22087, name: 'Velachery' })));
  for (const [hash, place] of [['#home', '#journey-message'], ['#plan', '#stay-message'], ['#map', '#status']]) {
    await page.goto(`/${hash}`);
    await expect(page.locator(place)).toHaveText(FAILED);
    await expect(page.locator(place)).toBeVisible();
  }
});

test('without WebGL the answer and the plan still work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await askFor(page);
  await expect(heading(page)).toHaveText('Last bus home 11:20 pm');
  expect((await page.locator('#answer-body').boundingBox())?.y).toBeLessThan(40);
  await page.locator('#views').getByRole('link', { name: 'Plan' }).click();
  await expect(page.locator('.stay').first()).toBeVisible();
});

test('the plan lists places by how late they can be left, and opens one', async ({ page }) => {
  await arrive(page, '/#plan');
  await expect(page.locator('#stay-lead')).toContainText('First say where home is.');
  await page.locator('#stay-lead [data-key=home]').click();
  await chooseHome(page);
  await expect(page.locator('.stay').first()).toContainText('Past midnight');
  const until = await page.locator('#stay-list .stay-until').allTextContents();
  const rank = until.map((words) => {
    if (words === 'Past midnight') return 24 * 60;
    if (words === 'No bus home this evening') return -1;
    const [, hours, minutes] = /^(\d+):(\d+)/.exec(words) ?? [];
    return (Number(hours) + 12) * 60 + Number(minutes);
  });
  expect(rank.length).toBeGreaterThan(10);
  expect(rank).toEqual([...rank].sort((a, b) => b - a));
  expect(new Set(rank).size).toBeGreaterThan(2);

  await pick(page, '#stay-place', START);
  await expect(heading(page)).toHaveText(START);
  await expect(page.locator('#spot-body')).toContainText(/Last bus home 11:20\spm/);
  await expect(page.locator('#spot-body .steps li')).toHaveCount(5);
  await expect(page.locator('#spot-body')).toContainText(/After a long gap there is a night bus at 1:25\sam, direct\. It gets you home by 1:58\sam\./);
  await expect(page.locator('#spot-body')).toContainText('Want to stay later?');
  await page.locator('#spot-body [data-key=friends]').click();
  await expect(page.locator('#share-choice')).toContainText('It does not show your home');
  await page.goBack();
  await expect(heading(page)).toHaveText(START);
});

test('an invitation asks for a home, or goes straight to the answer', async ({ page }) => {
  await arrive(page, '/#meet=13.03467,80.23001');
  await expect(heading(page)).toHaveText(`You're invited to ${START} tonight`);
  await page.locator('#invite-find').click();
  await expect(page.locator('#invite-message')).toHaveText('Say where home is first.');
  await page.locator('#invite-home').click();
  await chooseHome(page);
  await expect(heading(page)).toHaveText('Last bus home 11:20 pm');
  await page.goto('/#home');
  await page.goto('/#meet=13.03467,80.23001');
  await expect(heading(page)).toHaveText('Last bus home 11:20 pm');
});

test('an old link opens the map, and a broken new one the front page', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await arrive(page, '/#lat=12.92490&lon=80.11660&time=23:00&max=60&mode=home');
  await expect(page.locator('#time')).toHaveText('11:00 pm');
  await expect(page.locator('#slider')).toBeVisible();
  await expect(page).toHaveURL(/#lat=12\.92490&lon=80\.11660&time=23:00&max=60&mode=home$/);
  for (const hash of ['#from=13,80.2&to=<script>&at=23:20', '#from=1,2&to=3,4&at=23:20', '#meet=<img src=x onerror=alert(1)>', '#to=12.9,80.1']) {
    await page.goto('about:blank');
    await arrive(page, `/${hash}`);
    await expect(heading(page)).toHaveText('When is your last bus home?');
  }
  expect(problems).toEqual([]);
});

test('markup in feed names stays plain text in the new screens', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (dialog) => {
    dialogs++;
    void dialog.dismiss();
  });
  await arrive(page, `${TOY}/`);
  await page.locator('#home-field').click();
  await chooseHome(page, 'script');
  await expect(page.locator('#home-name')).toContainText('<script>alert(1)</script>');
  await pick(page, '#at', 'script');
  await expect(answer(page)).toContainText('<script>alert(1)</script> to <script>alert(1)</script>');
  expect(await page.locator('#panel script, #panel img').count()).toBe(0);
  expect(dialogs).toBe(0);
});

for (const [name, size] of [['phone', { width: 360, height: 740 }], ['wide screen', { width: 1280, height: 800 }]] as const) {
  test.describe(`on a ${name}`, () => {
    test.use({ viewport: size, contextOptions: { reducedMotion: 'reduce' } });

    /** Checks the screen that is open, and that nothing sticks out at the side. */
    async function check(page: Page, screen: string) {
      await expect(page.locator('#app')).toHaveAttribute('data-at', screen);
      await expect(page.locator('h1:visible')).toHaveCount(1);
      await page.evaluate(() => Promise.allSettled(document.getAnimations().map((move) => move.finished)));
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((item) => `${screen} ${item.id}: ${item.nodes.map((node) => node.target).join(', ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), screen).toBeLessThanOrEqual(0);
    }

    test('the screens before and during a ride are accessible', async ({ page }) => {
      await page.clock.setFixedTime(evening('22:38'));
      await arrive(page);
      await check(page, 'welcome');
      await page.locator('#home-field').click();
      await check(page, 'choose');
      await page.locator('#point-home').click();
      await check(page, 'point');
      await page.goBack();
      await chooseHome(page);
      await pick(page, '#at', START);
      await expect(page.locator('.way')).toHaveCount(3);
      await check(page, 'answer');
      await page.locator('.way', { hasText: '10:50 pm' }).click();
      await check(page, 'ride');
      await page.locator('#ride-body [data-key=remind]').click();
      await check(page, 'remind');
      await page.locator('.dialog-head [data-back]:visible').click();
      await page.locator('#ride-share').click();
      await check(page, 'share');
      await page.clock.setFixedTime(evening('22:42'));
      await page.locator('.dialog-head [data-back]:visible').click();
      await check(page, 'go');
      await page.locator('[data-key=on]').click();
      await check(page, 'riding');
    });

    test('the late screens and the plan are accessible', async ({ page }) => {
      await page.clock.setFixedTime(evening('23:27'));
      await arrive(page, '/#meet=13.03467,80.23001');
      await check(page, 'invite');
      await page.locator('#invite-home').click();
      await chooseHome(page);
      await expect(page.locator('.card')).toBeVisible();
      await check(page, 'answer');
      await page.locator('[data-key=take]').click();
      await check(page, 'rescue');
      await page.goto('/#plan');
      await expect(page.locator('.stay').first()).toBeVisible();
      await check(page, 'stay');
      await page.locator('.stay').last().click();
      await expect(page.locator('#spot-body [data-key=friends]')).toBeVisible();
      await check(page, 'spot');
      await page.clock.setFixedTime(night('02:05'));
      await page.goto('/#home');
      if (await page.locator('#at').isVisible()) await pick(page, '#at', START);
      await expect(heading(page)).toContainText('There are no more buses');
      await check(page, 'answer');
    });
  });
}

test('the map is not called ready before its first answer', async ({ page }) => {
  await page.addInitScript(() => {
    new MutationObserver((_, watcher) => {
      const app = document.querySelector<HTMLElement>('#app');
      if (app?.getAttribute('aria-busy') !== 'false') return;
      app.dataset.saidFirst = document.querySelector('#sentence')?.textContent ?? '';
      watcher.disconnect();
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['aria-busy'] });
  });
  await page.goto('/#map');
  await expect(page.locator('#app')).toHaveAttribute('data-said-first', /stops/);
});
