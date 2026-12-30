// Tries to rent one flat twice on testnet and prints what happened.

import { readFileSync } from 'node:fs';
import { OneLetClient, contractLink, transactionLink } from '../src/client.js';
import { fromDay } from '../src/flat.js';
import { fromStroops } from '../src/money.js';
import { rentItTwice } from '../src/rent-it-twice.js';

const { contractId } = JSON.parse(
  readFileSync(new URL('../deployments/testnet.json', import.meta.url)),
);
const xlm = (stroops) => `${fromStroops(stroops)} test XLM`;

const steps = {
  flat: ({ meter, period, rent }) =>
    `Flat with meter ${meter}, ${fromDay(period.start)} to ${fromDay(period.end)}, rent ${xlm(rent)}.`,
  accounts: () => 'Created two agents and two tenants, Ada and Bola.',
  listed: ({ listings }) => `Both agents listed the same flat: listings ${listings.join(' and ')}.`,
  racing: () => 'Ada and Bola are paying at the same moment...',
  paid: ({ results }) =>
    results
      .map(({ name, paid, spent, message, refusal, hash }) =>
        [
          paid
            ? `${name} paid. The contract is holding the rent.`
            : `${name} was REFUSED (${refusal}): ${message}`,
          `  Left ${name}'s account: ${xlm(spent)}${paid ? '' : ', the network fee only'}`,
          `  ${transactionLink(hash)}`,
        ].join('\n'),
      )
      .join('\n'),
  keys: ({ winner, hash }) =>
    `${winner.name} confirmed the keys, so the agent was paid.\n  ${transactionLink(hash)}`,
};

console.log(`Contract ${contractId}\n${contractLink(contractId)}\n`);
await rentItTwice(new OneLetClient(contractId), (step, details) => {
  console.log(steps[step](details));
});
