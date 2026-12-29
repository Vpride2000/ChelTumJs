import test from 'node:test';
import assert from 'node:assert/strict';
import { toFp9, fromFp9, UpscaleClient, TradeManager } from '../lib/index.js';

test('Fixed-point conversion: toFp9', () => {
  assert.equal(toFp9('100.5').toString(), '100500000000');
  assert.equal(toFp9('0.000000001').toString(), '1');
  assert.equal(toFp9('1').toString(), '1000000000');
});

test('Fixed-point conversion: fromFp9', () => {
  assert.equal(fromFp9(100500000000n), '100.500000000');
  assert.equal(fromFp9(1n), '0.000000001');
  assert.equal(fromFp9(1000000000n), '1.000000000');
  assert.equal(fromFp9(-1n), '-0.000000001');
  assert.equal(fromFp9(-100500000000n), '-100.500000000');
});

test('UpscaleClient requires API key', () => {
  assert.throws(
    () => new UpscaleClient(''),
    { message: 'API key is required' }
  );
});

test('UpscaleClient initializes with valid key', () => {
  const client = new UpscaleClient('test-key-12345');
  assert.ok(client);
  assert.equal(client.apiKey, 'test-key-12345');
});

test('TradeManager initializes successfully', () => {
  const manager = new TradeManager('test-key-12345');
  assert.ok(manager);
  assert.ok(manager.client);
});

test('getMarkets requests the account-specific market snapshot', async (t) => {
  const client = new UpscaleClient('test-key');
  const request = t.mock.method(client, 'request', async () => []);
  await client.getMarkets('account-id');
  assert.equal(request.mock.calls[0].arguments[1], '/v2/markets?accountId=account-id');
});

test('equity history requests a timestamped three-day window', async (t) => {
  const client = new UpscaleClient('test-key');
  const request = t.mock.method(client, 'request', async () => []);
  await client.getAccountEquityHistory('account-id', { timestamp: 1000, duration: 2000 });
  assert.equal(request.mock.calls[0].arguments[1],
    '/accounts/account-id/equity-history?timestamp=1000&duration=2000');
});

test('account summary uses net profit, derives margin usage and calculates three-day equity change', async () => {
  const manager = new TradeManager('test-key');
  manager.accountId = 'account-id';
  const now = Date.now();
  manager.client.getAccountRiskStatus = async () => ({ currentEquity: '990000000000' });
  manager.client.getAccountStats = async () => ({
    profit: '-1250000000', sumPnl: '5000000000', positionsCount: 8, winratePercent: 62.5,
  });
  manager.client.getActivePositions = async () => [
    { size: '1000000000', margin: '25000000000' },
  ];
  manager.client.getAccountEquityHistory = async (accountId, options) => {
    assert.equal(accountId, 'account-id');
    assert.ok(Math.abs(options.timestamp - (now - 3 * 24 * 60 * 60 * 1000)) < 1000);
    assert.equal(options.duration, 3 * 24 * 60 * 60 * 1000);
    return [{ timestamp: options.timestamp, volume: '1000000000000' }];
  };

  const summary = await manager.getAccountSummary();
  assert.equal(summary.stats.pnl, '-1.250000000');
  assert.equal(summary.stats.pnlLastThreeDays, '-10.000000000');
  assert.equal(summary.marginRatio, '0.025252525');
  assert.equal(summary.stats.totalTrades, 8);
  assert.equal(summary.stats.winRate, '62.50%');
});

test('rate limit errors retain the upstream Retry-After header', async (t) => {
  const client = new UpscaleClient('test-key');
  t.mock.method(globalThis, 'fetch', async () => new Response(
    JSON.stringify({ error: 'api_key_rate_limit_exceeded', message: 'Rate limit exceeded' }),
    { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '45' } },
  ));
  await assert.rejects(client.getAccountsWithRiskStatus(), {
    statusCode: 429,
    message: 'Rate limit exceeded',
    retryAfter: '45',
  });
});

test('closePosition sends a take order with the position fields and raw size', async (t) => {
  const manager = new TradeManager('test-key');
  manager.accountId = 'account-id';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    const data = options.method === 'GET'
      ? { trader: 'account-id', market: 'market-id', direction: 'short', size: '-123456789' }
      : { status: 'filled' };
    return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
  });

  await manager.closePosition('position-id');
  assert.equal(calls[0].url, 'https://api.upscale.trade/positions/position-id');
  assert.equal(calls[1].url, 'https://api.upscale.trade/orders');
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    accountId: 'account-id',
    marketId: 'market-id',
    positionId: 'position-id',
    type: 'take',
    direction: 'short',
    triggerPrice: '0',
    amount: '123456789',
  });
});

test('closePosition converts partial amounts and rejects invalid amounts or another account', async (t) => {
  const manager = new TradeManager('test-key');
  manager.accountId = 'account-id';
  t.mock.method(manager.client, 'getPosition', async () => ({
    trader: 'account-id', market: 'market-id', direction: 'long', size: '5000000000',
  }));
  const createOrder = t.mock.method(manager.client, 'createOrder', async (order) => order);

  assert.equal((await manager.closePosition('position-id', 1.5)).amount, '1500000000');
  await assert.rejects(manager.closePosition('position-id', 0), /Close amount must be positive/);
  await assert.rejects(manager.closePosition('position-id', '0.0000000001'), /Close amount must be positive/);
  manager.accountId = 'other-account';
  await assert.rejects(manager.closePosition('position-id'), /does not belong/);
  assert.equal(createOrder.mock.calls.length, 1);
});
