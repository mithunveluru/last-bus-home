import type { Context } from './context.ts';
import { button, group, text } from './dom.ts';
import { clock } from './format.ts';

export const FAILED = 'The timetable could not be loaded. Check your connection and reload the page.';

/** The line under every answer. */
export function sourceLine(context: Context, more = ''): HTMLElement {
  return group(
    'p', 'fine',
    `Scheduled times from April 2026, not live.${more} `,
    button('quiet small', 'about', () => context.openAbout(), 'About'),
  );
}

/** A time with the figures large and the rest small. */
export function bigTime(label: string, time: number, tag = 'h1'): HTMLElement {
  const [figures, half] = clock(time).split(' ');
  const heading = group(
    tag, 'big',
    text('span', 'big-label', `${label} `),
    group('span', 'big-time', figures, text('small', '', ` ${half}`)),
  );
  heading.tabIndex = -1;
  heading.dataset.key = 'heading';
  return heading;
}

/** Where the focus goes when a screen opens. */
export function heading(content: string, className = 'title', tag = 'h1'): HTMLElement {
  const element = text(tag, className, content);
  element.tabIndex = -1;
  element.dataset.key = 'heading';
  return element;
}
