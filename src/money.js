// Amounts are kept as whole stroops, the smallest unit: 1 XLM is 10,000,000 stroops.

const DECIMALS = 7;
const UNIT = 10n ** BigInt(DECIMALS);

/** Turns "750.5" into stroops without going through a floating point number. */
export function toStroops(text) {
  const match = String(text).trim().match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!match) throw new Error('Enter an amount such as 750 or 750.50.');
  return BigInt(match[1]) * UNIT + BigInt((match[2] ?? '').padEnd(DECIMALS, '0'));
}

export function fromStroops(stroops) {
  const fraction = String(stroops % UNIT).padStart(DECIMALS, '0').replace(/0+$/, '');
  const whole = (stroops / UNIT).toLocaleString('en');
  return fraction ? `${whole}.${fraction}` : whole;
}
