// Names a home in one of three ways, so that homes without their own meter work too.
//
//   { kind: 'own', meter }           the home has its own prepaid meter
//   { kind: 'shared', meter, room }  several rooms share one prepaid meter
//   { kind: 'none', place, room }    no prepaid meter, so its spot on the map is used
//
// The first one that is true is the right one. The tenant answers for themselves at the
// viewing, so a listing that names the home in another way does not match and is refused.

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { flatId, meterProblem, normaliseMeter } from './flat.js';
import { normalisePlace, placeProblem, placesAround } from './place.js';

/** Few enough that every room in and around a house can be looked up in one request. */
export const MAX_ROOM = 20;

/** What is wrong with a home's details, or undefined if they look right. */
export function homeProblem({ kind, meter, place, room }) {
  const problem = kind === 'none' ? placeProblem(place) : meterProblem(meter);
  if (problem || kind === 'own') return problem;
  if (!/^\d+$/.test(String(room).trim()) || Number(room) < 1 || Number(room) > MAX_ROOM) {
    return `The room must be a number from 1 to ${MAX_ROOM}.`;
  }
  return undefined;
}

/** The fingerprint that stands for the home on the ledger. */
export function homeId(home) {
  const problem = homeProblem(home);
  if (problem) throw new Error(problem);
  if (home.kind === 'own') return flatId(home.meter);
  const building =
    home.kind === 'shared'
      ? `shared-meter:v1:${normaliseMeter(home.meter)}`
      : `place:v1:${normalisePlace(home.place)}`;
  return sha256(utf8ToBytes(`onelet:${building}:${Number(home.room)}`));
}

export const homeHex = (home) => bytesToHex(homeId(home));

/**
 * The home on a listing, if it is the one the tenant is standing in.
 *
 * Phones place people a few metres off, so the same room one square away also counts.
 */
export function matchHome(home, flat) {
  const wanted = bytesToHex(flat);
  const candidates = [home];
  if (home.kind === 'none' && !homeProblem(home)) {
    candidates.push(...placesAround(home.place).map((place) => ({ ...home, place })));
  }
  return candidates.find((candidate) => homeHex(candidate) === wanted);
}

/**
 * Homes that could be this one under another name: the other rooms in the house, and for
 * a map code, the rooms in the squares around it too.
 */
export function lookalikes(home) {
  const rooms = (base) =>
    Array.from({ length: MAX_ROOM }, (_, index) => ({ ...base, room: index + 1 }));
  const { meter, place } = home;
  const all =
    home.kind === 'none'
      ? [place, ...placesAround(place)].flatMap((spot) => rooms({ kind: 'none', place: spot }))
      : [{ kind: 'own', meter }, ...rooms({ kind: 'shared', meter })];
  const self = homeHex(home);
  return all.filter((other) => homeHex(other) !== self);
}

/** How to describe one of the `lookalikes` of `home` to a person. */
export function describeLookalike(home, other) {
  if (other.kind === 'own') return 'The whole home on this meter';
  if (other.kind === 'shared') return `Room ${other.room} on this meter`;
  const sameSpot = normalisePlace(other.place) === normalisePlace(home.place);
  return `Room ${other.room} ${sameSpot ? 'at this spot' : 'next to this spot'}`;
}
