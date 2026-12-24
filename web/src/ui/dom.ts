/** Finds an element that index.html is known to contain. */
export function byId<T extends Element = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`missing element #${id}`);
  return element as unknown as T;
}

/** A line must not end between a time and its am or pm. */
const joined = (content: string) => content.replace(/(\d) (?=[ap]m\b)/g, '$1\u00a0');

/** Creates an element whose content is always plain text. */
export function text(tag: string, className: string, content: string): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = joined(content);
  return element;
}

/** Creates an element around others. Strings become plain text. */
export function group(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

const SVG = 'http://www.w3.org/2000/svg';

/** One of the drawings at the top of index.html. */
export function icon(name: string): SVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

/** `key` lets the focus find its way back when the part of the page around it is drawn again. */
export function button(
  className: string,
  key: string,
  press: () => void,
  ...children: (Node | string)[]
): HTMLButtonElement {
  const element = group('button', className, ...children) as HTMLButtonElement;
  element.type = 'button';
  element.dataset.key = key;
  element.addEventListener('click', press);
  return element;
}

const drawn = new WeakMap<HTMLElement, string>();

/** Draws a part of the page again, but only if `signature` says that it would look different. */
export function redraw(box: HTMLElement, signature: string, build: () => (Node | string)[]): void {
  if (drawn.get(box) === signature) return;
  drawn.set(box, signature);
  const active = document.activeElement as HTMLElement | null;
  const key = box.contains(active) ? active?.dataset.key : undefined;
  box.replaceChildren(...build());
  if (key) box.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
