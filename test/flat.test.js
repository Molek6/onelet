import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flatHex, flatId, fromDay, meterProblem, monthsFrom, randomMeter, toDay } from '../src/flat.js';

const METER = '04123456784';

test('accepts 11 and 13 digit meters with a right check digit', () => {
  assert.equal(meterProblem(METER), undefined);
  assert.equal(meterProblem('0600412345677'), undefined);
});

test('the same meter gives the same flat however it is typed', () => {
  assert.equal(flatHex('0412 3456 784'), flatHex(METER));
  assert.equal(flatHex(' 0412-3456-784 '), flatHex(METER));
  assert.equal(flatId(METER).length, 32);
});

test('every single wrong digit is caught', () => {
  for (let place = 0; place < METER.length; place += 1) {
    for (const digit of '0123456789') {
      if (digit === METER[place]) continue;
      const typo = METER.slice(0, place) + digit + METER.slice(place + 1);
      assert.match(meterProblem(typo), /looks wrong/);
    }
  }
});

test('explains meters of the wrong shape', () => {
  assert.match(meterProblem('1234'), /This one has 4/);
  assert.match(meterProblem('0412345678A'), /only digits/);
  assert.throws(() => flatId('1234'), /11 or 13 digits/);
});

test('made-up meters are valid', () => {
  for (const value of [0, 0.123456789, 0.99999999]) {
    assert.equal(meterProblem(randomMeter(() => value)), undefined);
  }
});

test('dates become days and back', () => {
  assert.equal(toDay('1970-01-02'), 1);
  assert.equal(fromDay(toDay('2028-02-29')), '2028-02-29');
  assert.throws(() => toDay(''), /Enter a date/);
});

test('months follow the calendar', () => {
  const lastDay = (start, months) => fromDay(monthsFrom(start, months).end);
  assert.equal(lastDay('2027-01-15', 12), '2028-01-15');
  assert.equal(lastDay('2027-01-31', 1), '2027-02-28');
  assert.equal(monthsFrom('2027-01-15', 12).start, toDay('2027-01-15'));
});
