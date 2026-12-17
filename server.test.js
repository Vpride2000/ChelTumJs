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
  store.setAutoApprovalToken('old-server-token');
  store.close();
  const childCode = `
    let delayInitialization = false;
    let balance = '10000000000000';
    let multipleAccounts = false;
    let accountType = 'demo';
    let orderFailure = false;
    let marketMode = 'normal';
    let accountListMode = 'normal';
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
      } else if (message.startsWith('account-list:')) {
        accountListMode = message.slice(13);
        process.send({ accountListMode });
      } else if (message === 'real-account') {
        accountType = 'real';
        process.send({ real: true });
      } else if (message === 'demo-account') {
        accountType = 'demo';
        process.send({ demo: true });
      } else if (message === 'fail-order') {
        orderFailure = true;
        process.send({ orderFailure: true });
      } else if (message === 'reset-order') {
        orderFailure = false;
        process.send({ orderReset: true });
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
      process.send({ path, authorization: options.headers?.Authorization });
      if (path === '/accounts/with-risk-status') {
        if (delayInitialization) await new Promise(resolve => { finishInitialization = resolve; });
        if (options.headers.Authorization === 'Bearer test-key-2' && accountListMode === 'fail') {
          throw new Error('simulated failure');
        }
        if (options.headers.Authorization === 'Bearer test-key-2' && accountListMode === 'rate-limit') {
          return new Response(JSON.stringify({ message: 'Too many requests' }), {
            status: 429, headers: { 'content-type': 'application/json', 'retry-after': '120' }
          });
        }
        if (options.headers.Authorization === 'Bearer test-key-2' && accountListMode === 'invalid') {
          return new Response('{}', { headers: { 'content-type': 'application/json' } });
        }
        if (options.headers.Authorization === 'Bearer test-key-2' && accountListMode === 'empty') {
          return new Response('[]', { headers: { 'content-type': 'application/json' } });
        }
        const accounts = [{ accountId: '00000000-0000-4000-8000-000000000001', type: accountType, status: 'active', apiTrading: true }];
        if (multipleAccounts) accounts.push({ accountId: '00000000-0000-4000-8000-000000000003', type: 'demo', status: 'active', apiTrading: true });
        if (options.headers.Authorization === 'Bearer test-key-2' && accountListMode !== 'missing-target') {
          accounts.push({ accountId: '9ad243fc-c3e3-42c8-a70e-17ecb41aa1d2', type: accountType, status: 'active', apiTrading: true });
        }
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
      if (path === '/orders/00000000-0000-4000-8000-000000000001/BTC/history' ||
          path === '/orders/9ad243fc-c3e3-42c8-a70e-17ecb41aa1d2/BTC/history') {
        const query = new URL(url).searchParams;
        process.send({ historyLimit: query.get('limit'), historyOffset: query.get('offset') });
        const result = query.get('offset') === '40'
          ? { data: [{ status: 'active' }], totalCount: 1 }
          : { data: [{ id: 'closed-id', status: 'executed' }], totalCount: 21 };
        return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } });
      }
      if (path === '/orders') {
        const order = JSON.parse(options.body);
        process.send({ order });
        if (orderFailure) throw new Error('simulated network error');
        return new Response(JSON.stringify({
          id: 'order-1', status: 'executed', trader: order.accountId,
          market: order.marketId, stopTriggerPrice: order.stopTriggerPrice,
          takeTriggerPrice: order.takeTriggerPrice,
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
    env: {
      ...process.env, UPSCALE_API_KEY: 'test-key', UPSCALE_API_KEY2: 'test-key-2',
      PORT: '0', SIGNAL_DB_PATH: dbPath, SIGNAL_DEMO_EXECUTION_ENABLED: 'true',
    },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let botStore;
  t.after(async () => {
    if (botStore) botStore.close();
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
  botStore = openSignalStore(dbPath);
  assert.equal(botStore.getAutoApprovalToken(), null);
  assert.deepEqual(await (await fetch(`${base}/api/account-keys`)).json(), {
    accounts: [{ id: '1', label: 'UPSCALE 1' }, { id: '2', label: 'UPSCALE 2' }],
    selected: '1',
  });
  assert.equal((await fetch(`${base}/api/account-keys/active`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keyId: '3' }),
  })).status, 400);
  assert.deepEqual(await (await fetch(`${base}/api/auto-approval`)).json(), { enabled: false, available: false });
  const toggleAuto = enabled => fetch(`${base}/api/auto-approval`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }),
  });
  const autoRequest = (signalId, ticket) => fetch(`${base}/api/signals/${signalId}/auto-approve`, {
    method: 'POST', headers: { 'x-auto-approval-token': ticket },
  });
  assert.equal((await toggleAuto(true)).status, 409);
  assert.equal((await (await fetch(`${base}/api/health`)).json()).manager_initialized, false);
  assert.equal((await fetch(`${base}/api/positions`)).status, 503);
  assert.equal((await fetch(`${base}/api/accounts`)).status, 503);
  assert.equal((await fetch(`${base}/api/orders/history`)).status, 503);
  assert.equal(messages.filter(message => message.path).length, 0);
  assert.ok((await (await fetch(`${base}/api/signals`)).json()).items.some(item => item.id === id));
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
  assert.equal((await fetch(`${base}/api/account-keys/active`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keyId: '2' }),
  })).status, 409);
  assert.deepEqual(messages.filter(message => message.path).map(message => message.path), ['/accounts/with-risk-status']);
  child.send('multiple-accounts');
  await waitForMessage(message => message.multiple);
  const accountResponse = await (await fetch(`${base}/api/accounts`)).json();
  assert.deepEqual(accountResponse.groups.map(group => [group.keyId, group.accounts.length]), [['1', 2], ['2', 1]]);
  assert.equal(accountResponse.groups[0].accounts[0].accountId, '00000000-0000-4000-8000-000000000001');
  assert.equal(accountResponse.groups[1].accounts[0].accountId, '9ad243fc-c3e3-42c8-a70e-17ecb41aa1d2');
  assert.equal(JSON.stringify(accountResponse).includes('test-key'), false);
  assert.ok(messages.some(message => message.authorization === 'Bearer test-key-2'));
  child.send('single-account');
  await waitForMessage(message => message.single);
  for (const mode of ['fail', 'invalid', 'empty', 'rate-limit']) {
    child.send(`account-list:${mode}`);
    await waitForMessage(message => message.accountListMode === mode);
    const groups = (await (await fetch(`${base}/api/accounts`)).json()).groups;
    assert.equal(groups[0].accounts.length, 1);
    if (mode === 'empty') assert.deepEqual(groups[1].accounts, []);
    else assert.match(groups[1].error, /Не удалось загрузить/);
    if (mode === 'rate-limit') {
      assert.equal(groups[1].rateLimited, true);
      assert.equal(groups[1].retryAfter, '120');
    }
  }
  child.send('account-list:normal');
  await waitForMessage(message => message.accountListMode === 'normal');
  messages.length = 0;
  assert.equal((await fetch(`${base}/api/orders/history?offset=-1`)).status, 400);
  assert.equal((await fetch(`${base}/api/orders/history?offset=9007199254740991`)).status, 400);
  const historyResponse = await fetch(`${base}/api/orders/history?offset=20`);
  assert.deepEqual(await historyResponse.json(), { data: [{ id: 'closed-id', status: 'executed' }], totalCount: 21 });
  const historyCall = await waitForMessage(message => message.historyOffset === '20');
  assert.equal(historyCall.historyLimit, '20');
  assert.equal((await fetch(`${base}/api/orders/history?offset=40`)).status, 502);
  const calculation = await (await fetch(`${base}/api/signals/${id}/calculation`)).json();
  assert.equal(calculation.balance, '10000000000000');
  assert.equal(calculation.risk, '100000000000');
  assert.equal(calculation.stopDistance, '10000000000');
  assert.equal(calculation.baseSize, '10000000000');
  assert.equal(calculation.notional, '1000000000000');
  assert.equal(calculation.margin, '200000000000');
  assert.equal(calculation.takeProfitPrice, '120000000000');
  assert.equal(calculation.marketPrice, '100000000000000');
  assert.equal(calculation.marketTicker, 'BTC/USDT');
  child.send('disable-execution');
  await waitForMessage(message => message.executionDisabled);
  assert.equal((await toggleAuto(true)).status, 409);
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
  assert.equal(updated.risk, '200000000000');
  assert.equal(updated.margin, '400000000000');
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
    takeTriggerPrice: '120000000000',
  });
  assert.equal((await approval()).status, 409);
  assert.equal((await (await fetch(`${base}/api/signals`)).json()).items.find(item => item.id === id).balance, updated.balance);
  assert.equal((await fetch(`${base}/api/signals/${id}`, { method: 'DELETE' })).status, 409);
  assert.equal((await (await fetch(`${base}/api/signals`)).json()).items.find(item => item.id === id).orderId, 'order-1');
  child.send('fail-order');
  await waitForMessage(message => message.orderFailure);
  const uncertain = () => fetch(`${base}/api/signals/${secondId}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(updated),
  });
  assert.equal((await uncertain()).status, 502);
  assert.equal((await uncertain()).status, 409);
  assert.equal((await fetch(`${base}/api/signals/${secondId}`, { method: 'DELETE' })).status, 409);
  assert.equal((await (await fetch(`${base}/api/signals`)).json()).items.find(item => item.id === secondId).status, 'execution_unknown');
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

  messages.length = 0;
  child.send('reset-order');
  await waitForMessage(message => message.orderReset);
  assert.equal((await fetch(`${base}/api/work/start`, { method: 'POST' })).status, 200);
  assert.deepEqual(await (await toggleAuto(true)).json(), { enabled: true, available: true });
  const makeConfirmation = (user, entry) => {
    const time = Date.now();
    const result = botStore.create(user, {
      direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: time, entry, stop: '90',
    }, time);
    const confirmation = botStore.telegramConfirm(result.id, user, time, botStore.getAutoApprovalToken());
    assert.ok(confirmation.token);
    return { id: result.id, ticket: confirmation.token };
  };
  const realAccount = makeConfirmation(456, '102');
  assert.equal((await autoRequest(id, realAccount.ticket)).status, 403);
  child.send('real-account');
  await waitForMessage(message => message.real);
  assert.equal((await autoRequest(realAccount.id, realAccount.ticket)).status, 409);
  assert.equal((await autoRequest(realAccount.id, realAccount.ticket)).status, 403);
  assert.equal(botStore.getPending(realAccount.id).id, realAccount.id);
  child.send('demo-account');
  await waitForMessage(message => message.demo);
  const simultaneous = makeConfirmation(789, '103');
  const fresh = await (await fetch(`${base}/api/signals/${simultaneous.id}/calculation`)).json();
  const countBefore = messages.filter(message => message.order).length;
  const [automatic, manual] = await Promise.all([
    autoRequest(simultaneous.id, simultaneous.ticket),
    fetch(`${base}/api/signals/${simultaneous.id}/approve`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fresh),
    }),
  ]);
  assert.deepEqual([automatic.status, manual.status].sort(), [200, 409]);
  assert.equal(messages.filter(message => message.order).length, countBefore + 1);
  assert.equal((await autoRequest(simultaneous.id, simultaneous.ticket)).status, 403);

  messages.length = 0;
  child.send('fail-order');
  await waitForMessage(message => message.orderFailure);
  const uncertainAuto = makeConfirmation(123, '104');
  assert.equal((await autoRequest(uncertainAuto.id, uncertainAuto.ticket)).status, 502);
  assert.equal((await autoRequest(uncertainAuto.id, uncertainAuto.ticket)).status, 403);
  assert.equal(botStore.list().find(item => item.id === uncertainAuto.id).status, 'execution_unknown');

  messages.length = 0;
  child.send('delay-init');
  await waitForMessage(message => message.delayed);
  const interrupted = makeConfirmation(123, '105');
  const pendingAuto = autoRequest(interrupted.id, interrupted.ticket);
  await waitForMessage(message => message.path === '/accounts/with-risk-status');
  assert.equal((await fetch(`${base}/api/work/stop`, { method: 'POST' })).status, 200);
  child.send('finish-init');
  assert.equal((await pendingAuto).status, 409);
  assert.equal(botStore.getPending(interrupted.id).id, interrupted.id);
  assert.deepEqual(await (await fetch(`${base}/api/auto-approval`)).json(), { enabled: false, available: false });
  assert.equal((await autoRequest(interrupted.id, interrupted.ticket)).status, 403);
  const fallbackTime = Date.now();
  const fallbackId = botStore.create(456, {
    direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: fallbackTime, entry: '106', stop: '90',
  }, fallbackTime).id;
  assert.deepEqual(botStore.telegramConfirm(fallbackId, 456, fallbackTime), { accepted: true, token: null });
  assert.equal((await fetch(`${base}/api/work/start`, { method: 'POST' })).status, 200);
  assert.equal((await toggleAuto(true)).status, 200);
  assert.equal((await autoRequest(fallbackId, interrupted.ticket)).status, 403);
  assert.equal(botStore.getPending(fallbackId).id, fallbackId);
  const olderUnconfirmed = botStore.create(456, {
    direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: Date.now(), entry: '108', stop: '90',
  }).id;
  assert.equal((await fetch(`${base}/api/work/stop`, { method: 'POST' })).status, 200);
  assert.deepEqual(await (await fetch(`${base}/api/account-keys/active`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keyId: '2' }),
  })).json(), { selected: '2' });
  assert.equal((await (await fetch(`${base}/api/account-keys`)).json()).selected, '2');
  assert.equal(botStore.getSelectedAccountKey(), '2');
  const secondId2 = botStore.create(456, {
    direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: Date.now(), entry: '107', stop: '90',
  }).id;
  assert.equal(botStore.telegramDecision(secondId2, 456, 'confirm'), true);
  const secondHistory = await (await fetch(`${base}/api/signals`)).json();
  assert.equal(secondHistory.keyId, '2');
  assert.ok(secondHistory.items.some(item => item.id === secondId2));
  assert.ok(!secondHistory.items.some(item => item.id === fallbackId));
  assert.equal((await fetch(`${base}/api/signals/${fallbackId}`, { method: 'DELETE' })).status, 409);
  assert.equal((await fetch(`${base}/api/signals/${fallbackId}/reject`, { method: 'POST' })).status, 409);
  child.send('account-list:missing-target');
  await waitForMessage(message => message.accountListMode === 'missing-target');
  const missingTarget = await fetch(`${base}/api/work/start`, { method: 'POST' });
  assert.equal(missingTarget.status, 409);
  assert.match((await missingTarget.json()).message, /9ad243fc-c3e3-42c8-a70e-17ecb41aa1d2/);
  assert.equal((await (await fetch(`${base}/api/health`)).json()).manager_initialized, false);
  messages.length = 0;
  child.send('account-list:normal');
  await waitForMessage(message => message.accountListMode === 'normal');
  assert.equal((await fetch(`${base}/api/work/start`, { method: 'POST' })).status, 200);
  const secondAccountCall = await waitForMessage(message =>
    message.path === '/accounts/with-risk-status' && message.authorization === 'Bearer test-key-2');
  assert.equal(secondAccountCall.authorization, 'Bearer test-key-2');
  const target = '9ad243fc-c3e3-42c8-a70e-17ecb41aa1d2';
  assert.equal((await fetch(`${base}/api/orders/history?offset=0`)).status, 200);
  assert.ok(messages.some(message => message.path === `/orders/${target}/BTC/history` &&
    message.authorization === 'Bearer test-key-2'));
  assert.equal((await fetch(`${base}/api/signals/${fallbackId}/calculation`)).status, 409);
  assert.equal((await fetch(`${base}/api/signals/${fallbackId}/approve`, { method: 'POST' })).status, 409);
  assert.equal((await toggleAuto(true)).status, 200);
  child.send('reset-order');
  await waitForMessage(message => message.orderReset);
  messages.length = 0;
  const oldTicket = botStore.telegramConfirm(olderUnconfirmed, 456, Date.now(), botStore.getAutoApprovalToken()).token;
  assert.ok(oldTicket);
  assert.equal(botStore.getPending(olderUnconfirmed).keyId, '2');
  assert.equal((await autoRequest(olderUnconfirmed, oldTicket)).status, 200);
  assert.equal((await waitForMessage(message => message.order)).order.accountId, target);
  assert.ok(messages.some(message => message.path === '/orders' && message.authorization === 'Bearer test-key-2'));
  assert.equal((await autoRequest(olderUnconfirmed, oldTicket)).status, 403);
  const secondCalculation = await (await fetch(`${base}/api/signals/${secondId2}/calculation`)).json();
  assert.equal(secondCalculation.accountId, target);
  child.send('real-account');
  await waitForMessage(message => message.real);
  assert.equal((await fetch(`${base}/api/signals/${secondId2}/calculation`)).status, 409);
  child.send('demo-account');
  await waitForMessage(message => message.demo);
  child.send('reset-order');
  await waitForMessage(message => message.orderReset);
  messages.length = 0;
  const secondApproval = await fetch(`${base}/api/signals/${secondId2}/approve`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(secondCalculation),
  });
  assert.equal(secondApproval.status, 200);
  assert.equal((await waitForMessage(message => message.order)).order.accountId, target);
  assert.equal((await fetch(`${base}/api/positions/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/api/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accountId: 'other' }) })).status, 403);
  assert.equal((await fetch(`${base}/api/orders/stop-loss`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/api/orders/foreign`, { method: 'DELETE' })).status, 403);
  assert.equal((await fetch(`${base}/api/positions/foreign`)).status, 403);
  assert.equal((await fetch(`${base}/api/history/positions/foreign`)).status, 403);
  assert.ok(messages.some(message => message.path === `/accounts/${target}/risk-status`));
  assert.equal((await fetch(`${base}/api/work/stop`, { method: 'POST' })).status, 200);
  botStore.close();
  botStore = null;
});
