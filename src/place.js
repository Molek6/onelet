// Plus Codes: Google's free, open way to write a spot on the map as a short code.
// A ten-digit code names a square about 14 metres wide. https://maps.google.com/pluscodes/

const DIGITS = '23456789CFGHJMPQRVWX';
const CELLS_PER_DEGREE = 8000;
const PAIRS = 5;

/** The full code without spaces, in capitals. */
export const normalisePlace = (text) => text.replace(/\s/g, '').toUpperCase();

/** What is wrong with a map code, or undefined if it looks right. */
export function placeProblem(text) {
  const code = normalisePlace(text);
  if (/^[2-9CFGHJMPQRVWX]{4}\+[2-9CFGHJMPQRVWX]{2}/.test(code)) {
    return 'That is a short map code. Use the full one, such as 6FR5GG22+22.';
  }
  if (!/^[2-9C][2-9CFGHJMPQRV][2-9CFGHJMPQRVWX]{6}\+[2-9CFGHJMPQRVWX]{2}$/.test(code)) {
    return 'A full map code looks like 6FR5GG22+22.';
  }
  return undefined;
}

/** The code for a position in degrees, such as the one a phone reports. */
export function placeAt(latitude, longitude) {
  const row = Math.floor((latitude + 90) * CELLS_PER_DEGREE);
  const column = Math.floor((longitude + 180) * CELLS_PER_DEGREE);
  return write(Math.min(Math.max(row, 0), 180 * CELLS_PER_DEGREE - 1), column);
}

/** The eight squares that touch this one. */
export function placesAround(code) {
  const [row, column] = read(normalisePlace(code));
  const steps = [-1, 0, 1];
  return steps
    .flatMap((up) => steps.map((across) => [up, across]))
    .filter(([up, across]) => up || across)
    .filter(([up]) => row + up >= 0 && row + up < 180 * CELLS_PER_DEGREE)
    .map(([up, across]) => write(row + up, column + across));
}

// A code takes turns between a digit for the row and one for the column, in base 20.
function write(row, column) {
  const around = 360 * CELLS_PER_DEGREE;
  let north = row;
  let east = ((column % around) + around) % around;
  let code = '';
  for (let pair = 0; pair < PAIRS; pair += 1) {
    code = DIGITS[north % 20] + DIGITS[east % 20] + code;
    north = Math.floor(north / 20);
    east = Math.floor(east / 20);
  }
  return `${code.slice(0, 8)}+${code.slice(8)}`;
}

function read(code) {
  const values = [...code.replace('+', '')].map((digit) => DIGITS.indexOf(digit));
  const number = (offset) =>
    values.filter((_, index) => index % 2 === offset).reduce((sum, value) => sum * 20 + value, 0);
  return [number(0), number(1)];
}
