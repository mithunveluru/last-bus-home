export interface Reminder {
  title: string;
  /** Shown under the title. May have several lines. */
  notes: string;
  /** When the bus leaves. The alert comes `minutesBefore` this. */
  at: Date;
  minutesBefore: number;
  /** Made once, so the date stamp does not change between calls. */
  made: Date;
}

const utc = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
const escaped = (text: string) =>
  text.replace(/[\\;,]/g, (mark) => `\\${mark}`).replace(/\r?\n/g, '\\n');

/** Lines may be 75 bytes long at most, and go on after a line break and a space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let part = '';
  for (const letter of line) {
    if (encoder.encode(part + letter).length > (parts.length === 0 ? 75 : 74)) {
      parts.push(part);
      part = '';
    }
    part += letter;
  }
  return [...parts, part].join('\r\n ');
}

/** A calendar event with an alert, as a file any phone can open. Nothing leaves the device. */
export function calendarFile({ title, notes, at, minutesBefore, made }: Reminder): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Last Bus Home//EN',
    'BEGIN:VEVENT',
    `UID:${utc(at)}-${minutesBefore}@last-bus-home`,
    `DTSTAMP:${utc(made)}`,
    `DTSTART:${utc(at)}`,
    'DURATION:PT5M',
    `SUMMARY:${escaped(title)}`,
    `DESCRIPTION:${escaped(notes)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escaped(title)}`,
    `TRIGGER:-PT${minutesBefore}M`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}
