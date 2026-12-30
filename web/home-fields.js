// The questions that name a home: how its electricity is metered, and what to read there.

import { randomMeter } from '../src/flat.js';
import { MAX_ROOM } from '../src/home.js';
import { placeAt } from '../src/place.js';
import { el, whileBusy } from './dom.js';

const KINDS = [
  ['own', 'It has its own prepaid meter'],
  ['shared', 'It shares a prepaid meter'],
  ['none', 'It has no prepaid meter'],
];

/** Fields to put in a form. `read` gives the home as src/home.js describes it. */
export function homeFields() {
  const kind = el('select', {}, ...KINDS.map(([value, text]) => el('option', { value }, text)));
  const meter = el('input', { inputMode: 'numeric', autocomplete: 'off' });
  const place = el('input', { autocomplete: 'off', placeholder: '6FR5GG22+22' });
  const room = el('input', { type: 'number', min: 1, max: MAX_ROOM });
  const locate = el('button', { type: 'button', className: 'quiet' }, 'Use where I am standing');
  const problem = el('p', { className: 'bad' });

  const sample = el('button', { type: 'button', className: 'quiet' }, 'No meter to hand? Use a made-up one');
  sample.addEventListener('click', () => {
    meter.value = randomMeter();
  });

  const meterRow = el('div', { className: 'with-help' }, el('label', {}, 'Meter number', meter), sample);
  const placeRow = el(
    'div',
    { className: 'with-help' },
    el('label', {}, 'Full map code (Plus Code) at the main entrance', place),
    locate,
    problem,
  );
  const roomRow = el(
    'div',
    { className: 'with-help' },
    el('label', {}, 'Room or flat number', room),
    el('p', { className: 'hint' }, 'No number on the door? Count the doors from the main entrance, left to right.'),
  );

  function show() {
    meterRow.hidden = kind.value === 'none';
    placeRow.hidden = kind.value !== 'none';
    roomRow.hidden = kind.value === 'own';
    meter.required = !meterRow.hidden;
    place.required = !placeRow.hidden;
    room.required = !roomRow.hidden;
    room.disabled = roomRow.hidden; // A hidden number must not stop the form.
  }
  kind.addEventListener('change', show);
  show();

  locate.addEventListener('click', () =>
    whileBusy(locate, 'Finding you…', async () => {
      problem.textContent = '';
      try {
        const { latitude, longitude } = await position();
        place.value = placeAt(latitude, longitude);
      } catch {
        problem.textContent = 'Your position could not be read. Copy the code from a map app.';
      }
    }),
  );

  return {
    node: el(
      'div',
      { className: 'home' },
      el('label', {}, 'The electricity at this home', kind),
      meterRow,
      placeRow,
      roomRow,
    ),
    read: () => ({ kind: kind.value, meter: meter.value, place: place.value, room: room.value }),
  };
}

const position = () =>
  new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve(coords), reject, {
      enableHighAccuracy: true,
      timeout: 15_000,
    });
  });
