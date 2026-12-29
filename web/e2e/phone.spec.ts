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

const TAMBARAM = JSON.stringify({ lat: 12.9249, lon: 80.1181, name: 'Tambaram' });
const boxes = [
  { name: 'where you are', url: '/', input: '#at', list: '#at-list', shows: '#at' },
  { name: 'home', url: '/', input: '#home-input', list: '#home-list', shows: '#home-name', first: '#home-field' },
  { name: 'going to', url: '/#plan', input: '#stay-place', list: '#stay-place-list', shows: '#spot-title', home: true },
  { name: 'leaving from', url: '/#map', input: '#from', list: '#from-list', shows: '#from' },
  { name: 'another place', url: '/#map', input: '#add-place', list: '#add-place-list', shows: '#places li:first-child' },
];

for (const box of boxes) {
  test(`a tap in the list counts whatever the keyboard does: ${box.name}`, async ({ page }) => {
    const input = page.locator(box.input);
    const option = page.locator(`${box.list} [role=option]`).filter({ hasText: 'Velachery Erikarai' });
    const upset = {
      'the keyboard was closed first': () => input.evaluate((el: HTMLElement) => el.blur()),
      'the keyboard closes during the tap': () =>
        page.evaluate(([from, to]) => {
          const el = document.querySelector<HTMLElement>(from);
          document.querySelector(to)?.addEventListener('touchend', () => el?.blur(), { once: true, capture: true });
        }, [box.input, box.list]),
      'the keyboard hands over its word during the tap': () =>
        page.evaluate(([from, to]) => {
          const el = document.querySelector<HTMLInputElement>(from);
          document.querySelector(to)?.addEventListener('touchend', () => {
            if (el) el.value = 'velacheri ';
            el?.dispatchEvent(new InputEvent('input', { bubbles: true }));
          }, { once: true, capture: true });
        }, [box.input, box.list]),
    };
    await page.addInitScript(
      ([home]) => {
        localStorage.clear();
        if (home) localStorage.setItem('last-bus-home:home', home);
      },
      [box.home ? TAMBARAM : ''],
    );
    for (const [when, act] of Object.entries(upset)) {
      await test.step(when, async () => {
        await page.goto('about:blank');
        await arrive(page, box.url);
        if (box.first) await page.locator(box.first).tap();
        await input.tap();
        await page.keyboard.type('velach');
        await expect(option).toBeVisible();
        await act();
        await option.tap({ timeout: 5000 });
        const shown = page.locator(box.shows);
        if (box.shows === box.input) await expect(shown).toHaveValue('Velachery Erikarai');
        else await expect(shown).toContainText('Velachery Erikarai');
        await expect(page.locator(box.list)).toBeHidden();
      });
    }
  });
}

test('typed words outlast the keyboard and go when something else is tapped', async ({ page }) => {
  await arrive(page);
  const box = page.locator('#at');
  await box.tap();
  await page.keyboard.type('velach');
  await box.evaluate((el: HTMLElement) => el.blur());
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(box).toHaveValue('velach');
  await expect(page.locator('#at-list')).toBeVisible();
  await page.locator('#welcome-title').tap();
  await expect(page.locator('#at-list')).toBeHidden();
  await expect(box).toHaveValue('');
});
