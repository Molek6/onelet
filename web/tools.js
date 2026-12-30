// The three forms: check a flat, list one, and rent one.

import { CONTRACT_ERRORS, transactionLink } from '../src/client.js';
import { fromDay, monthsFrom, today } from '../src/flat.js';
import { describeLookalike, homeId, lookalikes, matchHome } from '../src/home.js';
import { fromStroops, toStroops } from '../src/money.js';
import { el, explain, link, longDate, whileBusy } from './dom.js';
import { homeFields } from './home-fields.js';
import { currentPerson, person } from './people.js';

const $ = (id) => document.getElementById(id);
/** Matches `KEY_GRACE_DAYS` in contracts/onelet/src/lib.rs. */
const KEY_GRACE_DAYS = 3;

const TAKE_DOWN = 'Take the listing down';
const CALL_OFF = 'Call it off and refund';

const good = (text) => el('p', { className: 'good' }, text);
const bad = (text) => el('p', { className: 'bad' }, text);

const similarNotice = (similar) =>
  similar.length === 0
    ? []
    : [
        el('p', { className: 'bad' }, 'Also taken on those days. Make sure none of these is the same home:'),
        el('ul', {}, ...similar.map((name) => el('li', {}, name))),
      ];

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

function openTab(id) {
  for (const tab of document.querySelectorAll('[role=tab]')) {
    const chosen = tab.getAttribute('aria-controls') === id;
    tab.setAttribute('aria-selected', chosen);
    $(tab.getAttribute('aria-controls')).hidden = !chosen;
  }
}

export function startTools(client) {
  const tomorrow = fromDay(today() + 1);
  for (const input of document.querySelectorAll('input[type=date]')) {
    input.min = fromDay(today());
    input.value = tomorrow;
  }

  const homes = { check: homeFields(), list: homeFields() };
  for (const [id, fields] of Object.entries(homes)) {
    $(id).querySelector('[data-home]').replaceWith(fields.node);
  }
  $('tab-check').parentElement.addEventListener('click', ({ target }) => {
    if (target.role === 'tab') openTab(target.getAttribute('aria-controls'));
  });
  openTab('check');

  /** Names the taken homes that could be this one under another room number or map code. */
  async function takenLookalikes(home, period) {
    const others = lookalikes(home);
    const taken = await client.takenAmong(others.map(homeId), period);
    return taken.map((index) => describeLookalike(home, others[index]));
  }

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

  onSubmit($('check'), 'Checking…', async ({ start, months }) => {
    const home = homes.check.read();
    const flat = homeId(home);
    const period = monthsFrom(start, months);
    const [free, bookings, similar] = await Promise.all([
      client.isFree(flat, period),
      client.getBookings(flat),
      takenLookalikes(home, period),
    ]);
    const taken = bookings.map(({ period: p }) =>
      el('p', {}, `Paid for from ${longDate(p.start)} until ${longDate(p.end)}.`),
    );
    return [
      free
        ? good('Nobody has paid for this flat here on those days.')
        : bad('Do not pay. This flat is taken on those days.'),
      ...taken,
      ...similarNotice(similar),
    ];
  });

  onSubmit($('list'), 'Listing…', async ({ start, months, rent }) => {
    const offer = {
      flat: homeId(homes.list.read()),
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
    const main = label !== TAKE_DOWN && label !== CALL_OFF;
    const button = el('button', { type: 'button', className: main ? 'go' : '' }, label);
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

  function describe({ listing, flat, landlord, tenant, period, rent, status }) {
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
      const fields = homeFields();
      const notice = el('div', { className: 'notice', role: 'status' });
      let compared; // The warning the tenant has already seen.
      parts.push(
        el('p', {}, 'Fill this in from what you see at the viewing, not from what the agent tells you.'),
        fields.node,
        notice,
        ...action('Pay as tenant', 'Paying…', async () => {
          const seen = fields.read();
          homeId(seen); // Explains anything mistyped.
          const home = matchHome(seen, flat);
          if (!home) throw new Error(CONTRACT_ERRORS[4][1]);
          const similar = await takenLookalikes(home, period);
          const warning = similar.join();
          if (similar.length > 0 && compared !== warning) {
            compared = warning;
            notice.replaceChildren(...similarNotice(similar));
            throw new Error('Nothing has been paid. If none of these is this home, press Pay again.');
          }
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
      const label = status === 'Open' ? TAKE_DOWN : CALL_OFF;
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
    openTab('open');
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
