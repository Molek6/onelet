// The page's two test wallets. They hold play money, so their keys stay in this browser.

import { Keypair } from '@stellar/stellar-sdk';
import { createAccount } from '../src/client.js';

const storageKey = (role) => `onelet:${role}`;

export function currentPerson(role) {
  const secret = localStorage.getItem(storageKey(role));
  return secret ? Keypair.fromSecret(secret) : undefined;
}

/** Returns the landlord or the tenant, creating a funded account the first time. */
export async function person(role) {
  const existing = currentPerson(role);
  if (existing) return existing;
  const created = await createAccount();
  localStorage.setItem(storageKey(role), created.secret());
  return created;
}
