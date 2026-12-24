import type { RideHome } from '../worker/messages.ts';
import { calendarFile } from './calendar.ts';
import type { Context, Reminder } from './context.ts';
import { byId, group, text } from './dom.ts';
import { clock } from './format.ts';
import { hasWalk } from './steps.ts';
import { dateOf } from './tonight.ts';
import { bound, routeNumber } from './words.ts';

const DAY_MS = 86_400_000;

const title = byId('remind-trip');
const choices = byId('remind-rides');
const early = byId<HTMLSelectElement>('remind-early');
const add = byId('remind-add');
const said = byId('remind-said');

let reminder: Reminder | undefined;
let picked: RideHome | undefined;

export const hasReminder = () => reminder !== undefined;

/** Minutes from the alert to the bus: the notice asked for, and the walk to the stop on top. */
export function noticeFor(ride: RideHome, minutes: number): number {
  return minutes + (hasWalk(ride) ? Math.ceil(ride.legs[0].walkSeconds / 60) : 0);
}

const alertAt = (ride: RideHome) => ride.legs[0].dep - noticeFor(ride, Number(early.value)) * 60;

function showChoices() {
  if (!reminder) return;
  choices.replaceChildren(
    ...reminder.rides.map(({ label, ride }, i) => {
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'remind';
      input.value = String(i);
      input.checked = ride === picked;
      return group(
        'label',
        'pick',
        input,
        group(
          'span',
          '',
          text('strong', '', label),
          text('small', '', `Reminder at ${clock(alertAt(ride))}, bus at ${clock(ride.legs[0].dep)}`),
        ),
      );
    }),
  );
}

export function setReminder(next: Reminder): void {
  reminder = next;
  picked = next.rides[0].ride;
  title.textContent = `${next.from} to ${next.to}, ${next.tomorrow ? 'tomorrow night' : 'tonight'}`;
  said.textContent = '';
  showChoices();
}

export function createReminders({ stopName }: Context): void {
  choices.addEventListener('change', (event) => {
    picked = reminder?.rides[Number((event.target as HTMLInputElement).value)].ride;
    said.textContent = '';
  });
  early.addEventListener('change', () => {
    showChoices();
    said.textContent = '';
  });

  add.addEventListener('click', () => {
    if (!reminder || !picked) return;
    const made = new Date();
    const [first] = picked.legs;
    const at = new Date(dateOf(first.dep, made).getTime() + (reminder.tomorrow ? DAY_MS : 0));
    const minutesBefore = noticeFor(picked, Number(early.value));
    if (at.getTime() - minutesBefore * 60_000 <= made.getTime()) {
      said.textContent = 'That time has already passed. Choose a shorter notice, or set off now.';
      return;
    }
    const buses = picked.legs.map(
      (leg) => `${clock(leg.dep)}: ${routeNumber(leg.route)} ${bound(leg)}, from ${stopName(leg.from)}. ` +
        `Get off at ${stopName(leg.to)} at ${clock(leg.arr)}.`,
    );
    // Calendars are often synced, so the address goes in without any places.
    const notes = [...buses, `Home by ${clock(picked.home)}.`, 'Scheduled times from April 2026, not live.', location.origin + location.pathname];
    const name = `Leave for the ${routeNumber(first.route)} at ${clock(first.dep)}`;
    const file = calendarFile({ title: name, notes: notes.join('\n'), at, minutesBefore, made });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar' }));
    link.download = 'last-bus-home.ics';
    link.click();
    // Freed later, because some phones read it only after asking what to do with it.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    said.textContent = 'Open the file to add it to your calendar.';
    reminder.chose?.(picked);
  });
}
