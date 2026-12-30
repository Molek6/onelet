// The "Rent it twice" demo at the top of the page.

import { transactionLink } from '../src/client.js';
import { fromStroops } from '../src/money.js';
import { rentItTwice } from '../src/rent-it-twice.js';
import { el, explain, link, longDate, whileBusy } from './dom.js';

const $ = (id) => document.getElementById(id);
const NAMES = ['Ada', 'Bola'];

function showTenant(index, plan, result) {
  const card = $(`tenant-${index}`);
  const plate = card.querySelector('.says');
  const parts = [el('h3', {}, NAMES[index]), el('p', {}, plan)];
  if (result) {
    card.dataset.result = result.paid ? 'paid' : 'refused';
    parts.push(
      el('p', { className: 'verdict' }, result.paid ? 'Got the flat' : 'Payment refused'),
      el('p', {}, result.paid ? 'The rent was held for the keys.' : 'Kept the rent. Paid only a tiny network fee.'),
      el('p', {}, link('See it on the ledger', transactionLink(result.hash))),
    );
  } else {
    delete card.dataset.result;
  }
  plate.replaceChildren(...parts);
}

function reset() {
  $('demo-error').textContent = '';
  $('log').replaceChildren();
  NAMES.forEach((_, index) => showTenant(index, `Found the flat through agent ${index + 1}.`));
}

const addToLog = (...content) => $('log').append(el('li', {}, ...content));
/** Moves the picture on, and says in words what it shows. */
const show = (step, text) => {
  $('stage').dataset.step = step;
  $('demo-state').textContent = text;
};

const onStep = {
  flat({ meter, period, rent }) {
    $('demo-meter').textContent = meter;
    show('waiting', 'Setting up two agents and two tenants.');
    addToLog(
      `The flat is free from ${longDate(period.start)} for a year, at ${fromStroops(rent)} test XLM.`,
    );
  },
  accounts() {
    show('waiting', 'Both agents are listing the same flat.');
  },
  listed({ listings }) {
    addToLog(`Two agents each listed this flat, as listings ${listings.join(' and ')}.`);
  },
  racing() {
    show('racing', 'Ada and Bola are paying at the same moment.');
    addToLog('Both payments were signed while the flat was free, then sent together.');
  },
  paid({ results }) {
    results.forEach((result, index) =>
      showTenant(index, `${result.paid ? 'Paid' : 'Tried to pay'} agent ${index + 1} for a year.`, result),
    );
    const loser = results.find(({ paid }) => !paid);
    show('paid', 'Taken. One payment was accepted and one was refused.');
    addToLog(`The contract refused ${loser.name}: ${loser.message}`);
  },
  keys({ winner, hash }) {
    addToLog(
      `${winner.name} confirmed the keys, and only then was the agent paid. `,
      link('See the payment', transactionLink(hash)),
    );
  },
};

export function startRace(client) {
  document.querySelector('.keys').append(...Array.from({ length: 12 }, () => el('i')));
  reset();
  const button = $('run');
  button.addEventListener('click', () =>
    whileBusy(button, 'Renting it twice…', async () => {
      reset();
      $('stage').scrollIntoView({ block: 'nearest' });
      try {
        await rentItTwice(client, (step, details) => onStep[step](details));
      } catch (error) {
        $('demo-error').textContent = explain(error);
        show('idle', 'The demo stopped early.');
      }
    }),
  );
}
