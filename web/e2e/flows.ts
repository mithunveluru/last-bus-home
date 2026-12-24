import { expect, type Page } from './fixtures.ts';

export const START = 'T. Nagar';
export const HOME = 'Velachery';

/** A time of the evening of 24 December in Chennai, as the UTC time that a browser is set to. */
export const evening = (time: string) => new Date(`2026-12-24T${time}:00+05:30`);
/** The hours after midnight still belong to that evening. */
export const night = (time: string) => new Date(`2026-12-25T${time}:00+05:30`);

export async function pick(page: Page, field: string, words: string): Promise<void> {
  const input = page.locator(field);
  await input.fill(words);
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await input.press('ArrowDown');
  await input.press('Enter');
}

/** Opens the page and waits for the timetable. */
export async function arrive(page: Page, url = '/'): Promise<void> {
  await page.goto(url);
  await expect(page.locator('#app')).toHaveAttribute('aria-busy', 'false');
}

export async function chooseHome(page: Page, words = HOME): Promise<void> {
  await pick(page, '#home-input', words);
  await expect(page.locator('#home-input')).toBeHidden();
}

/** A whole first visit, up to the answer. */
export async function askFor(page: Page, start = START, home = HOME, url = '/'): Promise<void> {
  await arrive(page, url);
  await page.locator('#home-field').click();
  await chooseHome(page, home);
  await pick(page, '#at', start);
  await expect(page.locator('#app')).toHaveAttribute('data-at', 'answer');
  await expect(page.locator('#app')).not.toHaveAttribute('data-kind', 'wait');
}

/** Moves the clock, and tells the page as a phone does when it wakes. */
export async function wakeAt(page: Page, time: Date): Promise<void> {
  await page.clock.setFixedTime(time);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}
