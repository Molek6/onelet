// Talks to the OneLet contract over Stellar RPC.

import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

export const TESTNET = {
  rpcUrl: 'https://soroban-testnet.stellar.org',
  passphrase: Networks.TESTNET,
  horizonUrl: 'https://horizon-testnet.stellar.org',
  friendbotUrl: 'https://friendbot.stellar.org',
};

/** Matches `Error` in contracts/onelet/src/types.rs. */
export const CONTRACT_ERRORS = {
  1: ['ListingNotFound', 'There is no listing with that number.'],
  2: ['InvalidRent', 'The rent must be more than zero.'],
  3: ['InvalidPeriod', 'Start within the next 180 days, and rent for two years at most.'],
  4: ['WrongFlat', 'What you entered is not the home on this listing. Do not pay.'],
  5: ['NotOpen', 'This listing is no longer open.'],
  6: ['DatesTaken', 'Someone has already paid for this flat on those days.'],
  7: ['NotHeld', 'No rent is being held for this listing.'],
  8: ['TooEarlyToRefund', 'The landlord still has time to hand over the keys.'],
  9: ['MoveInPassed', 'The move-in day on this listing has passed.'],
  10: ['TooManyBookings', 'This flat already has as many bookings as it can hold.'],
  11: ['ListingNumberUsed', 'That listing number is used. Try again.'],
};

export class ContractError extends Error {
  constructor(message, { code, hash } = {}) {
    super(message);
    this.name = 'ContractError';
    this.reason = CONTRACT_ERRORS[code]?.[0];
    /** Set when the refused transaction is on the ledger. */
    this.hash = hash;
  }
}

const LAB_NETWORK =
  '$=network$id=testnet&label=Testnet&horizonUrl=https:////horizon-testnet.stellar.org' +
  '&rpcUrl=https:////soroban-testnet.stellar.org' +
  '&passphrase=Test%20SDF%20Network%20/;%20September%202015;';

export const contractLink = (contractId) =>
  `https://lab.stellar.org/smart-contracts/contract-explorer?${LAB_NETWORK}&smartContracts$explorer$contractId=${contractId};;`;

/** The ledger's own record of a transaction. Unlike most explorers, it does not expire in days. */
export const transactionLink = (hash) => `${TESTNET.horizonUrl}/transactions/${hash}`;

/** The testnet contract that moves XLM. */
export const testMoney = () => Asset.native().contractId(TESTNET.passphrase);

/** Creates a testnet account holding free test XLM. */
export async function createAccount() {
  const account = Keypair.random();
  const response = await fetch(`${TESTNET.friendbotUrl}?addr=${account.publicKey()}`);
  if (!response.ok) {
    throw new Error(`The test money faucet answered ${response.status}. Try again in a minute.`);
  }
  return account;
}

const FEE = '1000000'; // The most to bid on top of the resource fee, in stroops.
const TIMEOUT_SECONDS = 60;
// Simulating needs a source account, but it is never checked or charged.
const READER = Keypair.fromRawEd25519Seed(new Uint8Array(32)).publicKey();

/** Nine digits: short enough to read out, and a clash is only refused, never overwritten. */
const randomListing = () => 100_000_000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900_000_000);

const address = (value) => Address.fromString(value).toScVal();
const u64 = (value) => nativeToScVal(BigInt(value), { type: 'u64' });
const periodToScVal = ({ start, end }) =>
  nativeToScVal({ start, end }, { type: { start: ['symbol', 'u32'], end: ['symbol', 'u32'] } });

export class OneLetClient {
  constructor(contractId, network = TESTNET) {
    this.contractId = contractId;
    this.network = network;
    this.server = new rpc.Server(network.rpcUrl);
  }

  /** Offers a flat under a random number, and returns that number as `listing`. */
  async list(landlord, { flat, period, rent }) {
    const listing = randomListing();
    const { hash } = await this.#call(landlord, 'list', [
      address(landlord.publicKey()),
      u64(listing),
      xdr.ScVal.scvBytes(flat),
      periodToScVal(period),
      nativeToScVal(rent, { type: 'i128' }),
    ]);
    return { listing, hash };
  }

  async pay(tenant, listing, flat) {
    return this.submit(await this.preparePayment(tenant, listing, flat));
  }

  /** Signs a payment without sending it, so that two tenants can be made to pay at once. */
  preparePayment(tenant, listing, flat) {
    return this.#prepare(
      tenant,
      this.#operation('pay', [address(tenant.publicKey()), u64(listing), xdr.ScVal.scvBytes(flat)]),
    );
  }

  confirmKeys(tenant, listing) {
    return this.#call(tenant, 'confirm_keys', [u64(listing)]);
  }

  refund(payer, listing) {
    return this.#call(payer, 'refund', [u64(listing)]);
  }

  cancel(landlord, listing) {
    return this.#call(landlord, 'cancel', [u64(listing)]);
  }

  async getListing(listing) {
    const found = await this.#read('get_listing', [u64(listing)]);
    const [name, tenant] = found.status;
    return { ...found, listing: BigInt(listing), status: name, tenant };
  }

  getBookings(flat) {
    return this.#read('get_bookings', [xdr.ScVal.scvBytes(flat)]);
  }

  isFree(flat, period) {
    return this.#read('is_free', [xdr.ScVal.scvBytes(flat), periodToScVal(period)]);
  }

  /** Which of up to 200 flats are taken on any of the days in `period`, as their positions. */
  async takenAmong(flats, period) {
    const contract = Address.fromString(this.contractId).toScAddress();
    const keys = flats.map((flat) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract,
          key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Bookings'), xdr.ScVal.scvBytes(flat)]),
          durability: xdr.ContractDataDurability.persistent,
        }),
      ),
    );
    const positions = new Map(keys.map((key, index) => [key.toXdr('base64'), index]));
    const { entries } = await this.server.getLedgerEntries(...keys);
    return entries
      .filter(({ val }) =>
        scValToNative(val.value.val).some(
          ({ period: paid }) => paid.start < period.end && period.start < paid.end,
        ),
      )
      .map(({ key }) => positions.get(key.toXdr('base64')))
      .sort((a, b) => a - b);
  }

  /** An account's test XLM, in stroops. */
  async getBalance(publicKey) {
    const entry = await this.server.getAccountEntry(publicKey);
    return BigInt(entry.balance);
  }

  async submit(transaction) {
    const sent = await this.server.sendTransaction(transaction);
    if (sent.status !== 'PENDING') {
      throw new Error(`The network did not accept the transaction: ${sent.status}`);
    }
    const result = await this.server.pollTransaction(sent.hash, { attempts: 40 });
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      const value = result.returnValue && scValToNative(result.returnValue);
      return { hash: sent.hash, value };
    }
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      const code = rpc
        .inspectDiagnosticEvents(result)
        .flatMap(({ topics, data }) => [...topics, data])
        .find((value) => value?.type === 'contract')?.code;
      throw contractError(code, 'The transaction failed.', sent.hash);
    }
    throw new Error(`Transaction ${sent.hash} was not confirmed in time.`);
  }

  async sendOperation(signer, operation) {
    return this.submit(await this.#prepare(signer, operation));
  }

  #operation(method, args) {
    return new Contract(this.contractId).call(method, ...args);
  }

  #call(signer, method, args) {
    return this.sendOperation(signer, this.#operation(method, args));
  }

  #build(source, operation) {
    return new TransactionBuilder(source, { fee: FEE, networkPassphrase: this.network.passphrase })
      .addOperation(operation)
      .setTimeout(TIMEOUT_SECONDS)
      .build();
  }

  async #simulate(transaction) {
    const simulation = await this.server.simulateTransaction(transaction);
    if (rpc.Api.isSimulationError(simulation)) {
      const code = Number(simulation.error.match(/Error\(Contract, #(\d+)\)/)?.[1]);
      throw contractError(code, simulation.error);
    }
    return simulation;
  }

  async #prepare(signer, operation) {
    const source = await this.server.getAccount(signer.publicKey());
    const transaction = this.#build(source, operation);
    const simulation = await this.#simulate(transaction);
    const prepared = rpc.assembleTransaction(transaction, simulation).build();
    prepared.sign(signer);
    return prepared;
  }

  async #read(method, args) {
    const transaction = this.#build(new Account(READER, '0'), this.#operation(method, args));
    const { result } = await this.#simulate(transaction);
    return scValToNative(result.retval);
  }
}

/** Uploads the contract code and creates a new contract that takes test XLM. */
export async function deploy(wasm, payer) {
  const client = new OneLetClient(undefined);
  const upload = await client.sendOperation(payer, Operation.uploadContractWasm({ wasm }));
  const create = await client.sendOperation(
    payer,
    Operation.createCustomContract({
      address: Address.fromString(payer.publicKey()),
      wasmHash: upload.value,
      constructorArgs: [address(testMoney())],
    }),
  );
  return { contractId: create.value, uploadHash: upload.hash, createHash: create.hash };
}

function contractError(code, fallback, hash) {
  return new ContractError(CONTRACT_ERRORS[code]?.[1] ?? fallback, { code, hash });
}
