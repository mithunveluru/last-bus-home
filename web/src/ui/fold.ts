/** A heading that opens and closes the section after it. The movement itself is in the CSS. */
export function createFold(button: HTMLElement, body: HTMLElement, onOpen?: () => void): void {
  const set = (open: boolean) => {
    button.setAttribute('aria-expanded', String(open));
    body.toggleAttribute('inert', !open);
    body.dataset.open = String(open);
    if (open) onOpen?.();
  };
  button.addEventListener('click', () => set(button.getAttribute('aria-expanded') !== 'true'));
  set(false);
}
