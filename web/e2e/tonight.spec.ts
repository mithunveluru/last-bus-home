import { expect, open, test } from './fixtures.ts';

test('after midnight it is still tonight', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T18:50:00Z'));
  await open(page);
  await expect(page.locator('#time')).toHaveText('12:00 am');
});

test('the time keeps up with the clock until someone picks one', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-24T16:42:00Z') });
  await page.goto('/#map');
  await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#time')).toHaveText('10:15 pm');
  await page.clock.runFor('10:00');
  await expect(page.locator('#time')).toHaveText('10:25 pm');
  await expect(page.locator('#when')).toHaveText('Leave now');
  await page.locator('#slider').fill('30');
  await page.clock.runFor('20:00');
  await expect(page.locator('#time')).toHaveText('10:30 pm');
});

test('a time nobody picked is not put in the link', async ({ page }) => {
  await open(page);
  await expect(page).toHaveURL(/#lat=13\.08270&lon=80\.27570&max=90$/);
  await page.locator('#slider').fill('6');
  await expect(page).toHaveURL(/&time=20:30&max=90$/);
});
