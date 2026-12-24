import type { Message } from './context.ts';
import { byId } from './dom.ts';

const words = byId<HTMLTextAreaElement>('share-words');
const choice = byId('share-choice');
const addLink = byId<HTMLInputElement>('share-link');
const label = byId('share-label');
const more = byId('share-more');
const send = byId<HTMLButtonElement>('share-send');
const copy = byId<HTMLButtonElement>('share-copy');
const said = byId('share-said');

let message: Message = { words: '' };

export function setMessage(next: Message): void {
  message = next;
  words.value = next.words;
  said.textContent = '';
  choice.hidden = !next.link;
  addLink.checked = Boolean(next.link);
  label.textContent = next.link?.label ?? '';
  more.textContent = next.link?.more ?? '';
  // Older browsers lack this, whatever the types say.
  const sheet = 'share' in navigator;
  send.hidden = !sheet;
  copy.classList.toggle('main', !sheet);
}

export const hasMessage = () => message.words !== '';

function written(): string {
  const link = message.link && addLink.checked ? `\n${location.origin}${location.pathname}${message.link.hash}` : '';
  return words.value.trim() + link;
}

send.addEventListener('click', () => {
  // Closing the phone's sheet without choosing anyone is not a failure.
  navigator.share({ text: written() }).catch(() => undefined);
});

copy.addEventListener('click', () => {
  const done = (worked: boolean) => {
    said.textContent = worked ? 'Copied' : 'This browser would not copy it. Select the message and copy it yourself.';
    if (!worked) words.select();
  };
  // Missing on pages without a secure connection.
  if (!('clipboard' in navigator)) done(false);
  else navigator.clipboard.writeText(written()).then(() => done(true), () => done(false));
});
