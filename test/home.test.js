import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flatHex, flatId } from '../src/flat.js';
import { homeHex, homeId, homeProblem, lookalikes, matchHome, MAX_ROOM } from '../src/home.js';
import { placeAt, placeProblem, placesAround } from '../src/place.js';

const METER = '04123456784';
const shared = { kind: 'shared', meter: METER, room: 3 };
const PLACE = placeAt(6.5244, 3.3792);
const mapped = { kind: 'none', place: PLACE, room: 3 };

test('map codes match the published examples', () => {
  // From github.com/google/open-location-code, test_data/encoding.csv.
  assert.equal(placeAt(47.0000625, 8.0000625), '8FVC2222+22');
  assert.equal(placeAt(-41.2730625, 174.7859375), '4VCPPQGP+Q9');
  assert.match(PLACE, /^6FR5/);
});

test('eight different squares surround a spot, also across the date line', () => {
  for (const place of [PLACE, placeAt(-17, 179.99999)]) {
    const around = placesAround(place);
    assert.equal(new Set([...around, place]).size, 9);
    for (const code of around) {
      assert.equal(placeProblem(code), undefined);
      assert.ok(placesAround(code).includes(place));
    }
  }
});

test('explains map codes and rooms of the wrong shape', () => {
  assert.match(placeProblem('GG22+22 Lagos'), /short map code/);
  assert.match(placeProblem('12 Allen Avenue'), /looks like/);
  for (const room of ['', 'B', '0', '1.5', MAX_ROOM + 1]) {
    assert.match(homeProblem({ ...shared, room }), /from 1 to 20/);
  }
});

test('a home with its own meter keeps the name it always had', () => {
  assert.equal(homeHex({ kind: 'own', meter: METER }), flatHex(METER));
});

test('the same room gets the same name however it is typed', () => {
  assert.equal(homeHex({ kind: 'shared', meter: '0412 3456 784', room: '03' }), homeHex(shared));
  assert.equal(homeHex({ ...mapped, place: ` ${PLACE.toLowerCase()} ` }), homeHex(mapped));
});

test('rooms, meters and spots never share a name', () => {
  const homes = [{ kind: 'own', meter: METER }, shared, { ...shared, room: 4 }, mapped];
  assert.equal(new Set(homes.map(homeHex)).size, homes.length);
});

test('a tenant one square away still matches, but not in another room or kind', () => {
  const nextDoor = { ...mapped, place: placesAround(PLACE)[0] };
  assert.equal(matchHome(nextDoor, homeId(mapped)).place, PLACE);
  assert.equal(matchHome({ ...mapped, room: 4 }, homeId(mapped)), undefined);
  assert.equal(matchHome({ kind: 'own', meter: METER }, homeId(shared)), undefined);
  assert.equal(matchHome({ kind: 'own', meter: METER }, flatId(METER)).kind, 'own');
});

test('lookalikes cover the house and fit in one request', () => {
  const inHouse = lookalikes(shared).map(homeHex);
  assert.equal(inHouse.length, MAX_ROOM);
  assert.ok(inHouse.includes(flatHex(METER)));
  assert.equal(lookalikes({ kind: 'own', meter: METER }).length, MAX_ROOM);
  assert.equal(lookalikes(mapped).length, 9 * MAX_ROOM - 1);
  assert.ok(lookalikes(mapped).length <= 200);
});
