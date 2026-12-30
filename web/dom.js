import { fromDay } from '../src/flat.js';

/** Makes an element. Text is always added as text, never as HTML. */
export function el(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children.filter((child) => child !== undefined));
  return node;
}

export const link = (text, href) => el('a', { href, target: '_blank', rel: 'noopener' }, text);

/** Writes one of the contract's days as "6 January 2027". */
export const longDate = (day) =>
  new Date(`${fromDay(day)}T00:00:00Z`).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

/** Runs `work` with a button disabled, so nothing is sent twice. */
export async function whileBusy(button, label, work) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.textContent = before;
  }
}

/** What to tell the person when something goes wrong. */
export function explain(error) {
  if (error instanceof TypeError) return 'The Stellar testnet could not be reached. Try again.';
  return error.message;
}
