// Names a flat by its electricity meter, and turns calendar dates into the contract's days.

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
/** Keeps these fingerprints apart from any other use of SHA-256. */
const PREFIX = 'onelet:meter:v1:';

/** The meter number without the spaces and dashes people type to make it readable. */
export function normaliseMeter(text) {
  return text.replace(/[\s-]/g, '');
}

/**
 * What is wrong with a meter number, or undefined if it looks right.
 *
 * Prepaid meters that follow the STS standard have 11 or 13 digits, and the last one
 * is a Luhn check digit, so most typing mistakes are caught before any money moves.
 * https://www.sts.org.za/wiki/what-is-a-meter-number/
 */
export function meterProblem(text) {
  const meter = normaliseMeter(text);
  if (!/^\d+$/.test(meter)) return 'A meter number has only digits.';
  if (meter.length !== 11 && meter.length !== 13) {
    return `A prepaid meter number has 11 or 13 digits. This one has ${meter.length}.`;
  }
  if (!passesLuhn(meter)) return 'One of the digits looks wrong. Check it against the meter.';
  return undefined;
}

function passesLuhn(digits) {
  let sum = 0;
  [...digits].reverse().forEach((character, index) => {
    const doubled = Number(character) * (index % 2 === 0 ? 1 : 2);
    sum += doubled > 9 ? doubled - 9 : doubled;
  });
  return sum % 10 === 0;
}

/** The fingerprint that stands for the flat on the ledger. */
export function flatId(text) {
  const problem = meterProblem(text);
  if (problem) throw new Error(problem);
  return sha256(utf8ToBytes(PREFIX + normaliseMeter(text)));
}

export const flatHex = (text) => bytesToHex(flatId(text));

/** A valid, made-up meter number for demos. Code 00 is used so it does not look like a maker's. */
export function randomMeter(random = Math.random) {
  const body = `00${String(Math.floor(random() * 1e8)).padStart(8, '0')}`;
  const check = [...'0123456789'].find((digit) => passesLuhn(body + digit));
  return body + check;
}

/** Turns "2027-01-31" into whole days since 1 January 1970, as the contract counts them. */
export function toDay(isoDate) {
  const time = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(time)) throw new Error('Enter a date.');
  return time / MS_PER_DAY;
}

export const fromDay = (day) => new Date(day * MS_PER_DAY).toISOString().slice(0, 10);

export const today = () => Math.floor(Date.now() / MS_PER_DAY);

/** The days from `start` for whole calendar months, such as a year from 31 January. */
export function monthsFrom(start, months) {
  const end = new Date(toDay(start) * MS_PER_DAY);
  const dayOfMonth = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + Number(months));
  // 31 January plus a month would spill into March, so step back to the end of February.
  if (end.getUTCDate() !== dayOfMonth) end.setUTCDate(0);
  return { start: toDay(start), end: end.getTime() / MS_PER_DAY };
}
