// The three forms: check a flat, list one, and rent one.

import { transactionLink } from '../src/client.js';
import { flatId, fromDay, monthsFrom, randomMeter, today } from '../src/flat.js';
import { fromStroops, toStroops } from '../src/money.js';
import { el, explain, link, longDate, whileBusy } from './dom.js';
import { currentPerson, person } from './people.js';

const $ = (id) => document.getElementById(id);
/** Matches `KEY_GRACE_DAYS` in contracts/onelet/src/lib.rs. */
const KEY_GRACE_DAYS = 3;

const good = (text) => el('p', { className: 'good' }, text);
const bad = (text) => el('p', { className: 'bad' }, text);

/** Runs `work` when a form is sent, and shows what it returns or why it failed. */
function onSubmit(form, busyLabel, work) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const answer = form.querySelector('.answer');
    const fields = Object.fromEntries(new FormData(form));
    whileBusy(form.querySelector('[type=submit]'), busyLabel, async () => {
      answer.replaceChildren();
      try {
        answer.replaceChildren(...(await work(fields)));
      } catch (error) {
        answer.replaceChildren(bad(explain(error)));
      }
    });
  });
}

export function startTools(client) {
  const tomorrow = fromDay(today() + 1);
  for (const input of document.querySelectorAll('input[type=date]')) {
    input.min = fromDay(today());
    input.value = tomorrow;
  }

  $('sample').addEventListener('click', () => {
    const meter = randomMeter();
    for (const id of ['check', 'list']) $(id).elements.meter.value = meter;
  });

  async function showPeople() {
    const lines = await Promise.all(
      ['landlord', 'tenant'].map(async (role) => {
        const account = currentPerson(role);
        if (!account) return undefined;
        const balance = await client.getBalance(account.publicKey());
        return `Your test ${role} has ${fromStroops(balance)} test XLM. `;
      }),
    );
    $('people').textContent =
      lines.filter(Boolean).join('') ||
      'You play both sides here. A test landlord and a test tenant are made for you when you need them.';
  }
  const refreshPeople = () => showPeople().catch(() => {}); // The balances are only a convenience.

  onSubmit($('check'), 'Checking…', async ({ meter, start, months }) => {
    const flat = flatId(meter);
    const period = monthsFrom(start, months);
    const [free, bookings] = await Promise.all([
      client.isFree(flat, period),
      client.getBookings(flat),
    ]);
    const taken = bookings.map(({ period: p }) =>
      el('p', {}, `Paid for from ${longDate(p.start)} until ${longDate(p.end)}.`),
    );
    return [
      free
        ? good('Nobody has paid for this flat here on those days.')
        : bad('Do not pay. This flat is taken on those days.'),
      ...taken,
    ];
  });

  onSubmit($('list'), 'Listing…', async ({ meter, start, months, rent }) => {
    const offer = {
      flat: flatId(meter),
      period: monthsFrom(start, months),
      rent: toStroops(rent),
    };
    const { listing, hash } = await client.list(await person('landlord'), offer);
    refreshPeople();
    return [
      good(`Listed as number ${listing}.`),
      el('p', {}, 'Send this link to a tenant: ', el('a', { href: `#listing=${listing}` }, `listing ${listing}`)),
      el('p', {}, link('See it on the ledger', transactionLink(hash))),
    ];
  });

  onSubmit($('open'), 'Opening…', async ({ listing }) => describe(await client.getListing(listing)));

  /** Reloads the listing after something was done to it. */
  async function afterwards(listing, message, hash) {
    refreshPeople();
    return [
      good(message),
      el('p', {}, link('See it on the ledger', transactionLink(hash))),
      ...describe(await client.getListing(listing)),
    ];
  }

  function action(label, busyLabel, work) {
    const button = el('button', { type: 'button' }, label);
    const problem = el('p', { className: 'bad' });
    button.addEventListener('click', () =>
      whileBusy(button, busyLabel, async () => {
        problem.textContent = '';
        try {
          $('open').querySelector('.answer').replaceChildren(...(await work()));
        } catch (error) {
          problem.textContent = explain(error);
        }
      }),
    );
    return [button, problem];
  }

  function describe({ listing, landlord, tenant, period, rent, status }) {
    const isMine = (role, address) => currentPerson(role)?.publicKey() === address;
    const facts = el('dl');
    for (const [name, value] of [
      ['Rent', `${fromStroops(rent)} test XLM`],
      ['From', longDate(period.start)],
      ['Until', longDate(period.end)],
      ['Status', STATUS_TEXT[status]],
    ]) {
      facts.append(el('dt', {}, name), el('dd', {}, value));
    }
    const parts = [facts];

    if (status === 'Open') {
      const meter = el('input', { inputMode: 'numeric', autocomplete: 'off' });
      parts.push(
        el('label', {}, 'Meter number you read at the flat', meter),
        ...action('Pay as tenant', 'Paying…', async () => {
          const flat = flatId(meter.value);
          const { hash } = await client.pay(await person('tenant'), listing, flat);
          return afterwards(listing, 'The rent is held and the flat is yours for those days.', hash);
        }),
      );
    }
    if (status === 'Held' && isMine('tenant', tenant)) {
      parts.push(
        ...action('I have the keys, pay the landlord', 'Paying the landlord…', async () => {
          const { hash } = await client.confirmKeys(await person('tenant'), listing);
          return afterwards(listing, 'The landlord has been paid.', hash);
        }),
      );
    }
    if (status === 'Held' && today() >= period.start + KEY_GRACE_DAYS) {
      parts.push(
        ...action('The keys never came, refund the tenant', 'Refunding…', async () => {
          const { hash } = await client.refund(await person('tenant'), listing);
          return afterwards(listing, 'The rent went back to the tenant.', hash);
        }),
      );
    }
    if ((status === 'Open' || status === 'Held') && isMine('landlord', landlord)) {
      const label = status === 'Open' ? 'Take the listing down' : 'Call it off and refund';
      parts.push(
        ...action(label, 'Working…', async () => {
          const { hash } = await client.cancel(await person('landlord'), listing);
          return afterwards(listing, 'Done.', hash);
        }),
      );
    }
    return parts;
  }

  function openFromAddress() {
    const listing = location.hash.match(/^#listing=(\d+)$/)?.[1];
    if (!listing) return;
    $('open').elements.listing.value = listing;
    $('open').requestSubmit();
    $('open').scrollIntoView({ block: 'center' });
  }
  addEventListener('hashchange', openFromAddress);

  refreshPeople();
  openFromAddress();
}

const STATUS_TEXT = {
  Open: 'Open, nobody has paid',
  Held: 'Paid, waiting for the keys',
  Let: 'Rented, landlord paid',
  Refunded: 'Refunded to the tenant',
  Withdrawn: 'Taken down',
};
