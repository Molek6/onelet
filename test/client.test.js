import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CONTRACT_ERRORS } from '../src/client.js';

test('error names and numbers match the contract', () => {
  const source = readFileSync(new URL('../contracts/onelet/src/types.rs', import.meta.url), 'utf8');
  const body = source.match(/pub enum Error \{([\s\S]*?)\n\}/)[1];
  const inContract = [...body.matchAll(/(\w+) = (\d+),/g)].map(([, name, code]) => [code, name]);
  const inClient = Object.entries(CONTRACT_ERRORS).map(([code, [name]]) => [code, name]);
  assert.deepEqual(inClient, inContract);
});
