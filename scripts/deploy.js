// Deploys a new copy of the contract to testnet and records it in deployments/testnet.json.

import { readFileSync, writeFileSync } from 'node:fs';
import { contractLink, createAccount, deploy, transactionLink } from '../src/client.js';

const project = new URL('../', import.meta.url);
const deployment = await deploy(
  readFileSync(new URL('wasm/onelet.wasm', project)),
  await createAccount(),
);
writeFileSync(
  new URL('deployments/testnet.json', project),
  `${JSON.stringify(deployment, null, 2)}\n`,
);
console.log(`Contract  ${contractLink(deployment.contractId)}`);
console.log(`Uploaded  ${transactionLink(deployment.uploadHash)}`);
console.log(`Created   ${transactionLink(deployment.createHash)}`);
