import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSignalStore } from './lib/signal-store.js';

test('dashboard contacts UPSACEL only after start and stops in-flight work', async (t) => {
  const moduleUrl = new URL('./server.js', import.meta.url).href;
  const directory = mkdtempSync(join(tmpdir(), 'cheltum-signals-test-'));
  const dbPath = join(directory, 'signals.sqlite');
  const store = openSignalStore(dbPath);
  const timestamp = Date.now();
  const { id } = store.create(123, {
    direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp, entry: '100', stop: '90',
  }, timestamp);
  store.telegramDecision(id, 123, 'confirm', timestamp);
  const secondId = store.create(123, {
    direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp, entry: '101', stop: '91',
  }, timestamp).id;
  store.telegramDecision(secondId, 123, 'confirm', timestamp);
  store.close();
  const childCode = `
    let delayInitialization = false;
    let balance = '10000000000000';
    let multipleAccounts = false;
    let accountType = 'demo';
    let orderFailure = false;
    let marketMode = 'normal';
    let finishInitialization;
    process.on('message', message => {
      if (message === 'delay-init') {
        delayInitialization = true;
        process.send({ delayed: true });
      } else if (message === 'finish-init') {
        delayInitialization = false;
        finishInitialization();
      } else if (message === 'change-balance') {
        balance = '20000000000000';
        process.send({ changed: true });
      } else if (message === 'multiple-accounts') {
        multipleAccounts = true;
        process.send({ multiple: true });
      } else if (message === 'single-account') {
        multipleAccounts = false;
        process.send({ single: true });
      } else if (message === 'real-account') {
        accountType = 'real';
        process.send({ real: true });
      } else if (message === 'demo-account') {
        accountType = 'demo';
        process.send({ demo: true });
      } else if (message === 'fail-order') {
        orderFailure = true;
        process.send({ orderFailure: true });
      } else if (message === 'disable-execution') {
        delete process.env.SIGNAL_DEMO_EXECUTION_ENABLED;
        process.send({ executionDisabled: true });
      } else if (message === 'enable-execution') {
        process.env.SIGNAL_DEMO_EXECUTION_ENABLED = 'true';
        process.send({ executionEnabled: true });
      } else if (message.startsWith('market:')) {
        marketMode = message.slice(7);
        process.send({ marketMode });
      }
    });
    globalThis.fetch = async (url, options) => {
      const path = new URL(url).pathname;
      process.send({ path });
      if (path === '/accounts/with-risk-status') {
        if (delayInitialization) await new Promise(resolve => { finishInitialization = resolve; });
        const accounts = [{ accountId: '00000000-0000-4000-8000-000000000001', type: accountType, status: 'active', apiTrading: true }];
        if (multipleAccounts) accounts.push({ accountId: '00000000-0000-4000-8000-000000000003', type: 'demo', status: 'active', apiTrading: true });
        return new Response(JSON.stringify(accounts), {
          headers: { 'content-type': 'application/json' }
        });
      }
      if (path.endsWith('/risk-status')) {
        return new Response(JSON.stringify({ currentBalance: balance }), { headers: { 'content-type': 'application/json' } });
      }
      if (path === '/v2/markets') {
        const market = {
          id: '00000000-0000-4000-8000-000000000004',
          config: { ticker: 'BTC/USDT', baseAsset: 'BTC', quoteAsset: 'USD' },
          state: { indexPrice: marketMode === 'bad-price' ? '0' : '100000000000000' }
        };
        const markets = marketMode === 'missing' ? [] : marketMode === 'duplicate' ? [market, market] : [
          { config: { ticker: 'BTC/EUR', baseAsset: 'BTC', quoteAsset: 'EUR' }, state: { indexPrice: '1' } },
          market
        ];
        return new Response(JSON.stringify(markets), { headers: { 'content-type': 'application/json' } });
      }
      if (path === '/orders') {
        const order = JSON.parse(options.body);
        process.send({ order });
        if (orderFailure) throw new Error('simulated network error');
        return new Response(JSON.stringify({
          id: 'order-1', status: 'executed', trader: order.accountId,
          market: order.marketId, stopTriggerPrice: order.stopTriggerPrice,
        }), {
          headers: { 'content-type': 'application/json' }
        });
      }
      if (path === '/positions/00000000-0000-4000-8000-000000000002') {
        return new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      }
      return new Response('[]', { headers: { 'content-type': 'application/json' } });
    };
    const { server } = await import(${JSON.stringify(moduleUrl)});
    if (!server.listening) await new Promise(resolve => server.once('listening', resolve));
    process.send({ port: server.address().port });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', childCode], {
    env: { ...process.env, UPSCALE_API_KEY: 'test-key', PORT: '0', SIGNAL_DB_PATH: dbPath, SIGNAL_DEMO_EXECUTION_ENABLED: 'true' },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill();
      await new Promise(resolve => child.once('exit', resolve));
    }
    rmSync(directory, { recursive: true, force: true });
  });
  const messages = [];
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.on('message', message => messages.push(message));
  async function waitForMessage(predicate) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const message = messages.find(predicate);
      if (message) return message;
      if (child.exitCode !== null) throw new Error(`Test server exited: ${stderr}`);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error(`Timed out waiting for test server: ${stderr}`);
  }

  const { port } = await waitForMessage(message => message.port);
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await (await fetch(`${base}/api/health`)).json()).manager_initialized, false);
  assert.equal((await fetch(`${base}/api/positions`)).status, 503);
  assert.equal(messages.filter(message => message.path).length, 0);
  assert.ok((await (await fetch(`${base}/api/signals`)).json()).some(item => item.id === id));
  assert.deepEqual(await (await fetch(`${base}/api/telegram/status`)).json(), { enabled: true });
  assert.equal((await fetch(`${base}/api/telegram/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: 'false' }),
  })).status, 400);
  assert.deepEqual(await (await fetch(`${base}/api/telegram/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: false }),
  })).json(), { enabled: false });
  assert.deepEqual(await (await fetch(`${base}/api/telegram/status`)).json(), { enabled: false });
  assert.deepEqual(await (await fetch(`${base}/api/telegram/status`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true }),
  })).json(), { enabled: true });
  assert.equal((await fetch(`${base}/api/signals/${id}/calculation`)).status, 503);

  assert.equal((await fetch(`${base}/api/work/start`, { method: 'POST' })).status, 200);
  await waitForMessage(message => message.path === '/accounts/with-risk-status');
  assert.deepEqual(messages.filter(message => message.path).map(message => message.path), ['/accounts/with-risk-status']);
  const calculation = await (await fetch(`${base}/api/signals/${id}/calculation`)).json();
  assert.equal(calculation.balance, '10000000000000');
  assert.equal(calculation.margin, '100000000000');
  assert.equal(calculation.notional, '500000000000');
  assert.equal(calculation.marketPrice, '100000000000000');
  assert.equal(calculation.marketTicker, 'BTC/USDT');
  child.send('disable-execution');
  await waitForMessage(message => message.executionDisabled);
  assert.equal((await fetch(`${base}/api/signals/${id}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calculation),
  })).status, 403);
  assert.equal(messages.some(message => message.path === '/orders'), false);
  child.send('enable-execution');
  await waitForMessage(message => message.executionEnabled);
  child.send('real-account');
  await waitForMessage(message => message.real);
  assert.equal((await fetch(`${base}/api/signals/${id}/calculation`)).status, 409);
  assert.equal((await fetch(`${base}/api/signals/${id}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calculation),
  })).status, 409);
  assert.equal(messages.some(message => message.path === '/orders'), false);
  child.send('demo-account');
  await waitForMessage(message => message.demo);
  for (const mode of ['missing', 'duplicate', 'bad-price']) {
    child.send(`market:${mode}`);
    await waitForMessage(message => message.marketMode === mode);
    assert.equal((await fetch(`${base}/api/signals/${id}/calculation`)).status, 409);
  }
  child.send('market:normal');
  await waitForMessage(message => message.marketMode === 'normal');
  child.send('multiple-accounts');
  await waitForMessage(message => message.multiple);
  assert.equal((await fetch(`${base}/api/signals/${id}/calculation`)).status, 409);
  child.send('single-account');
  await waitForMessage(message => message.single);
  child.send('change-balance');
  await waitForMessage(message => message.changed);
  const approval = () => fetch(`${base}/api/signals/${id}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calculation),
  });
  assert.equal((await approval()).status, 409);
  const updated = await (await fetch(`${base}/api/signals/${id}/calculation`)).json();
  const approved = await fetch(`${base}/api/signals/${id}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(updated),
  });
  assert.deepEqual(await approved.json(), { status: 'submitted', orderId: 'order-1', orderStatus: 'executed' });
  const { order } = await waitForMessage(message => message.order);
  assert.deepEqual(order, {
    accountId: '00000000-0000-4000-8000-000000000001',
    marketId: '00000000-0000-4000-8000-000000000004',
    type: 'market', direction: 'long', amount: updated.margin,
    leverage: '5000000000', stopTriggerPrice: '90000000000',
  });
  assert.equal((await approval()).status, 409);
  assert.equal((await (await fetch(`${base}/api/signals`)).json()).find(item => item.id === id).balance, updated.balance);
  assert.equal((await fetch(`${base}/api/signals/${id}`, { method: 'DELETE' })).status, 409);
  assert.equal((await (await fetch(`${base}/api/signals`)).json()).find(item => item.id === id).orderId, 'order-1');
  child.send('fail-order');
  await waitForMessage(message => message.orderFailure);
  const uncertain = () => fetch(`${base}/api/signals/${secondId}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(updated),
  });
  assert.equal((await uncertain()).status, 502);
  assert.equal((await uncertain()).status, 409);
  assert.equal((await fetch(`${base}/api/signals/${secondId}`, { method: 'DELETE' })).status, 409);
  assert.equal((await (await fetch(`${base}/api/signals`)).json()).find(item => item.id === secondId).status, 'execution_unknown');
  assert.equal((await fetch(`${base}/api/positions`)).status, 200);

  const positionPath = '/positions/00000000-0000-4000-8000-000000000002';
  const closing = fetch(`${base}/api${positionPath.replace('/positions/', '/positions/close/')}`, { method: 'POST' });
  await waitForMessage(message => message.path === positionPath);
  assert.equal((await fetch(`${base}/api/work/stop`, { method: 'POST' })).status, 200);
  assert.equal((await closing).status, 500);
  assert.equal((await fetch(`${base}/api/positions`)).status, 503);
  assert.equal(messages.filter(message => message.path === '/orders').length, 2);

  child.send('delay-init');
  await waitForMessage(message => message.delayed);
  const previousAccountCalls = messages.filter(item => item.path === '/accounts/with-risk-status').length;
  const starting = fetch(`${base}/api/work/start`, { method: 'POST' });
  await waitForMessage(message => message.path === '/accounts/with-risk-status' &&
    messages.filter(item => item.path === '/accounts/with-risk-status').length > previousAccountCalls);
  assert.equal((await fetch(`${base}/api/work/stop`, { method: 'POST' })).status, 200);
  child.send('finish-init');
  assert.equal((await starting).status, 409);
  assert.equal((await (await fetch(`${base}/api/health`)).json()).manager_initialized, false);
});
