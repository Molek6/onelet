// The demo: two agents list one flat, and two tenants pay for it at the same moment.

import { ContractError, createAccount } from './client.js';
import { flatId, randomMeter, today } from './flat.js';

export const DEMO_RENT = 750_0000000n;

/**
 * Runs the whole story on testnet with new accounts, calling `tell` after each step.
 *
 * Both payments are checked and signed while the flat is still free, then sent
 * together. So the refusal comes from the ledger, not from this program or the page.
 */
export async function rentItTwice(client, tell = () => {}) {
  const meter = randomMeter();
  const flat = flatId(meter);
  const period = { start: today() + 7, end: today() + 7 + 365 };
  tell('flat', { meter, period, rent: DEMO_RENT });

  const accounts = await Promise.all([1, 2, 3, 4].map(createAccount));
  const [firstAgent, secondAgent, ada, bola] = accounts;
  tell('accounts', { firstAgent, secondAgent, ada, bola });

  const offers = await Promise.all(
    [firstAgent, secondAgent].map((agent) => client.list(agent, { flat, period, rent: DEMO_RENT })),
  );
  tell('listed', { listings: offers.map(({ listing }) => listing) });

  const tenants = [
    { name: 'Ada', account: ada, agent: firstAgent, listing: offers[0].listing },
    { name: 'Bola', account: bola, agent: secondAgent, listing: offers[1].listing },
  ];
  const before = await balances(client, tenants);
  const payments = await Promise.all(
    tenants.map(({ account, listing }) => client.preparePayment(account, listing, flat)),
  );
  tell('racing', {});

  const outcomes = await Promise.allSettled(payments.map((payment) => client.submit(payment)));
  const after = await balances(client, tenants);
  const results = tenants.map((tenant, index) => {
    const { value, reason } = outcomes[index];
    if (reason && !(reason instanceof ContractError)) throw reason;
    return {
      ...tenant,
      paid: Boolean(value),
      hash: value?.hash ?? reason.hash,
      refusal: reason?.reason,
      message: reason?.message,
      spent: before[index] - after[index],
    };
  });
  tell('paid', { results });

  const winner = results.find(({ paid }) => paid);
  if (!winner) throw new Error('Neither payment went through. Try again.');
  const keys = await client.confirmKeys(winner.account, winner.listing);
  tell('keys', { winner, hash: keys.hash });
  return { meter, results, winner, keysHash: keys.hash };
}

const balances = (client, tenants) =>
  Promise.all(tenants.map(({ account }) => client.getBalance(account.publicKey())));
