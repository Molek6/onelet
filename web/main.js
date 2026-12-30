import '@fontsource-variable/danfo';
import '@fontsource-variable/hanken-grotesk';
import deployment from '../deployments/testnet.json';
import { OneLetClient, contractLink } from '../src/client.js';
import { startRace } from './race.js';
import { startTools } from './tools.js';

const client = new OneLetClient(deployment.contractId);
document.getElementById('contract-link').href = contractLink(deployment.contractId);
startRace(client);
startTools(client);
