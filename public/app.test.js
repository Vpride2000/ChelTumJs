import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

async function loadApp(context, { enabled = true } = {}) {
  runInNewContext(await readFile(new URL('./app.js', import.meta.url), 'utf8'), context);
  if (enabled) runInNewContext('workEnabled = true', context);
}

test('message panel keeps errors and statuses until cleared', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.match(html, /<details class="message-panel"[^>]*>\s*<summary class="message-panel-summary">\s*<h2 id="messagePanelTitle">Сообщения<\/h2>/);
  assert.match(html, /onclick="clearMessages\(\)"/);
  assert.match(html, /id="toast" class="message-list" role="log"/);
  const log = { textContent: '' };
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { assert.equal(id, 'toast'); return log; },
    },
  };
  await loadApp(context, { enabled: false });
  context.showToast('Сбой <API>', 'error');
  context.showToast('Обновлено');
  assert.match(log.textContent, /Статус: Обновлено/);
  assert.match(log.textContent, /Ошибка: Сбой <API>/);
  assert.ok(log.textContent.indexOf('Обновлено') < log.textContent.indexOf('Сбой'));
  context.clearMessages();
  assert.equal(log.textContent, '');
});

test('closed trades and stops section is collapsible', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.match(html, /<details class="card history-card">\s*<summary><h2>Закрытые сделки и стопы — BTC<\/h2><\/summary>[\s\S]*?id="closedOrdersList"[\s\S]*?id="closedOrdersPrev"[\s\S]*?id="closedOrdersNext"[\s\S]*?<\/details>/);
});

test('account summary renders total and three-day PnL and margin usage', async () => {
  const elements = Object.fromEntries(['balance', 'pnl', 'riskRatio', 'positionCount', 'pnlLastThreeDays']
    .map(id => [id, { textContent: '', className: '' }]));
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; },
    },
  };
  await loadApp(context, { enabled: false });
  context.updateSummary({
    equity: '1000',
    marginRatio: '0.25',
    positionCount: 1,
    stats: { pnl: '-12.5', pnlLastThreeDays: '5' },
  });
  assert.equal(elements.pnl.textContent, '-$12.50');
  assert.match(elements.pnl.className, /negative/);
  assert.equal(elements.pnlLastThreeDays.textContent, '$5.00');
  assert.match(elements.pnlLastThreeDays.className, /positive/);
  assert.equal(elements.riskRatio.textContent, '25.00%');
});

test('Telegram checkboxes remain in the header with accessible tooltips', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  const header = html.match(/<header\b[\s\S]*?<\/header>/)?.[0];
  assert.ok(header);
  assert.match(header, /id="telegramDisabled"[^>]*disabled[^>]*aria-labelledby="telegramToggleTitle"[^>]*aria-describedby="telegramToggleDescription"/);
  assert.match(header, /id="autoApproval"[^>]*disabled[^>]*aria-labelledby="autoApprovalTitle"[^>]*aria-describedby="autoApprovalDescription"/);
  assert.match(header, /<span aria-hidden="true">Откл\. бота<\/span>/);
  assert.match(header, /id="telegramToggleTitle">Отключить чат-бот/);
  assert.doesNotMatch(header, /id="workEnabled"/);
  assert.match(header, /id="telegramToggleDescription">Когда переключатель включён/);
  assert.equal((html.match(/id="workEnabled"/g) || []).length, 1);
  assert.equal((html.match(/id="telegramDisabled"/g) || []).length, 1);
});

test('auto approval checkbox reads server state and requires confirmation to enable', async () => {
  const checkbox = { checked: false, disabled: true };
  const toast = { textContent: '' };
  const requests = [];
  let confirmEnable = false;
  let state = { enabled: false, available: true };
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'autoApproval' ? checkbox : toast; },
    },
    confirm: () => confirmEnable,
    fetch: async (url, options) => {
      requests.push({ url, method: options.method });
      if (options.method === 'POST') state = { ...state, enabled: JSON.parse(options.body).enabled };
      return { ok: true, json: async () => state };
    },
  };
  await loadApp(context, { enabled: false });
  await context.loadAutoApproval();
  assert.equal(checkbox.disabled, false);
  checkbox.checked = true;
  await context.setAutoApproval(checkbox);
  assert.equal(checkbox.checked, false);
  assert.equal(requests.length, 1);
  confirmEnable = true;
  checkbox.checked = true;
  await context.setAutoApproval(checkbox);
  assert.equal(checkbox.checked, true);
  assert.match(toast.textContent, /включено/);
  state = { enabled: false, available: false };
  await context.loadAutoApproval();
  assert.equal(checkbox.checked, false);
  assert.equal(checkbox.disabled, true);
});

test('trading forms are hidden but retain their BTC/USD handlers', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('id="accountControls"') < html.indexOf('<details class="card signal-settings"'));
  assert.match(html, /<h2>Аккаунт<\/h2>\s*<div class="account-summary-actions">\s*<button class="btn btn-primary btn-compact" type="button" id="workEnabled"[^>]*>СТАРТ<\/button>\s*<fieldset id="accountControls" class="account-summary-controls" disabled>\s*<button class="btn btn-primary btn-compact" type="button" onclick="refreshData\(\)">🔄 Обновить<\/button>/);
  assert.doesNotMatch(html, /id="accountsList"|Доступные счета UPSCALE/);
  assert.doesNotMatch(html, /id="(?:ticker|orderTicker)"/);
  assert.doesNotMatch(html, /onclick="closeAllPositions\(\)"/);
  assert.match(html, /<section class="card" hidden>\s*<h2>Открыть позицию — BTC\/USD<\/h2>\s*<form id="openPositionForm"/);
  const positionsCard = html.match(/<h2>Открытые позиции<\/h2>[\s\S]*?<\/section>/)?.[0];
  assert.ok(positionsCard);
  assert.match(positionsCard, /id="positionsList"/);
  assert.doesNotMatch(positionsCard, /id="ordersList"|Активные ордеры/);
  assert.doesNotMatch(html, /<section class="card">\s*<h2>Активные ордеры<\/h2>/);
  assert.match(html, /<section class="card" hidden>\s*<h2>Создать ордер — BTC\/USD<\/h2>\s*<form id="createOrderForm"/);
  assert.match(html, /id="telegramDisabled"/);
  assert.match(html, /Отключить чат-бот/);

  const elements = {
    side: { value: 'long' }, quantity: { value: '2' }, leverage: { value: '1' },
    orderType: { value: 'limit' }, orderSide: { value: 'short' },
    orderQuantity: { value: '3' }, orderPrice: { value: '100' },
    openPositionForm: { reset() {} }, createOrderForm: { reset() {} },
    toast: { classList: { remove() {} } },
  };
  const requests = [];
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) {
        assert.ok(elements[id], `Unexpected element: ${id}`);
        return elements[id];
      },
    },
    setTimeout() {},
    recordRequest(endpoint, payload) { requests.push({ endpoint, payload }); },
  };
  await loadApp(context);
  runInNewContext('api.post = async (endpoint, payload) => recordRequest(endpoint, payload)', context);
  await context.openPosition();
  await context.createOrder();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].payload.ticker, 'BTC/USD');
  assert.equal(requests[1].payload.ticker, 'BTC/USD');
});

test('UPSCALE account selector lists configured accounts and restores selection on failure', async () => {
  const selector = { innerHTML: '', value: '', disabled: true };
  const toast = { textContent: '' };
  const signalsList = { innerHTML: '' };
  const requests = [];
  let failSwitch = false;
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'accountKey' ? selector : id === 'signalsList' ? signalsList : toast; },
    },
    fetch: async (url, options) => {
      requests.push({ url, method: options.method, body: options.body });
      if (options.method === 'POST') {
        if (failSwitch) return { ok: false, status: 409, json: async () => ({ message: 'Остановите работу.' }) };
        return { ok: true, json: async () => ({ selected: JSON.parse(options.body).keyId }) };
      }
      if (url === '/api/signals') return { ok: true, json: async () => ({ keyId: '2', items: [] }) };
      return { ok: true, json: async () => ({
        accounts: [{ id: '1', label: 'UPSCALE 1' }, { id: '2', label: 'UPSCALE 2' }],
        selected: '1',
      }) };
    },
  };
  await loadApp(context, { enabled: false });
  await context.loadAccountKeys();
  assert.match(selector.innerHTML, /UPSCALE 1/);
  assert.match(selector.innerHTML, /UPSCALE 2/);
  assert.equal(selector.value, '1');
  assert.equal(selector.disabled, false);

  selector.value = '2';
  await context.setAccountKey(selector);
  assert.deepEqual(requests[1], {
    url: '/api/account-keys/active', method: 'POST', body: JSON.stringify({ keyId: '2' }),
  });
  assert.equal(selector.value, '2');
  assert.match(toast.textContent, /Выбран UPSCALE 2/);

  failSwitch = true;
  selector.value = '1';
  await context.setAccountKey(selector);
  assert.equal(selector.value, '2');
});

test('Telegram disable checkbox reads and saves bot status while trading is stopped', async () => {
  const checkbox = { checked: false, disabled: true };
  const requests = [];
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'telegramDisabled' ? checkbox : { classList: { remove() {} } }; },
    },
    setTimeout() {},
    fetch: async (url, options) => {
      requests.push({ url, method: options.method, body: options.body });
      if (options.method === 'GET') return { ok: true, json: async () => ({ enabled: true }) };
      return { ok: true, json: async () => ({ enabled: JSON.parse(options.body).enabled }) };
    },
  };
  await loadApp(context, { enabled: false });

  await context.loadTelegramStatus();
  assert.equal(checkbox.checked, false);
  assert.equal(checkbox.disabled, false);
  checkbox.checked = true;
  await context.setTelegramDisabled(checkbox);
  assert.equal(JSON.parse(requests[1].body).enabled, false);
  assert.equal(checkbox.checked, true);
  checkbox.checked = false;
  await context.setTelegramDisabled(checkbox);
  assert.equal(JSON.parse(requests[2].body).enabled, true);
  assert.equal(checkbox.checked, false);
});

test('Telegram requests can be collapsed and deleted from site history', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.match(html, /<details class="card signal-settings" aria-labelledby="signalsTitle">\s*<summary><h2 id="signalsTitle">Заявки из Telegram<\/h2><\/summary>/);
  const id = '0123456789abcdef01234567';
  const list = {
    innerHTML: '',
    expanded: false,
    querySelectorAll() {
      return this.expanded ? [{ dataset: { signalId: id } }] : [];
    },
  };
  const toast = { textContent: '', className: '', classList: { remove() {} } };
  const requests = [];
  const context = {
    document: {
      addEventListener() {},
      getElementById(name) { return name === 'signalsList' ? list : toast; },
    },
    confirm: () => true,
    setTimeout() {},
    fetch: async (url, options) => {
      requests.push({ url, method: options.method });
      if (options.method === 'DELETE') return { ok: true, json: async () => ({ deleted: true }) };
      return { ok: true, json: async () => ({ keyId: '1', items: [{
        id, direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', signalTime: 1700000000000,
        expiresAt: 1700086400000, entry: '100000', stop: '90000', status: 'pending',
      }] }) };
    },
  };
  await loadApp(context, { enabled: false });
  await context.loadSignals();
  assert.match(list.innerHTML, /<details class="signal-request"/);
  assert.match(list.innerHTML, /onclick="deleteSignal\('0123456789abcdef01234567'\)">Удалить/);
  assert.doesNotMatch(list.innerHTML, /data-signal-id="0123456789abcdef01234567" open/);

  list.expanded = true;
  await context.loadSignals();
  assert.match(list.innerHTML, /data-signal-id="0123456789abcdef01234567" open/);

  await context.deleteSignal(id);
  assert.deepEqual(requests.map(request => request.method), ['GET', 'GET', 'DELETE']);
  assert.equal(requests[2].url, `/api/signals/${id}`);
  assert.match(list.innerHTML, /Заявок пока нет/);
  assert.match(toast.textContent, /Статус: Заявка удалена\./);
});

test('switching keys replaces Telegram history and ignores a late previous response', async () => {
  const selector = { innerHTML: '', value: '', disabled: true };
  const list = { innerHTML: '', textContent: '' };
  const toast = { textContent: '' };
  let key = '1';
  let release;
  const signal = (id, status) => ({
    id, direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', signalTime: 1700000000000,
    expiresAt: 1700086400000, entry: '100', stop: '90', status,
  });
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'accountKey' ? selector : id === 'signalsList' ? list : toast; },
    },
    fetch: async (url, options) => {
      if (url === '/api/account-keys') return { ok: true, json: async () => ({
        accounts: [{ id: '1', label: 'UPSCALE 1' }, { id: '2', label: 'UPSCALE 2' }], selected: key,
      }) };
      if (options.method === 'POST') {
        key = JSON.parse(options.body).keyId;
        return { ok: true, json: async () => ({ selected: key }) };
      }
      const current = key;
      if (current === '1') await new Promise(resolve => { release = resolve; });
      return { ok: true, json: async () => ({
        keyId: current, items: [signal(current.repeat(24), current === '1' ? 'rejected' : 'submitted')],
      }) };
    },
  };
  await loadApp(context, { enabled: false });
  await context.loadAccountKeys();
  const old = context.loadSignals();
  selector.value = '2';
  await context.setAccountKey(selector);
  assert.match(list.innerHTML, /Ордер отправлен/);
  release();
  await old;
  assert.match(list.innerHTML, /Ордер отправлен/);
  assert.doesNotMatch(list.innerHTML, /Отклонена/);
});

test('Telegram request requires a fresh calculation before sending a demo order', async () => {
  const id = '0123456789abcdef01234567';
  const list = { innerHTML: '' };
  const toast = { classList: { remove() {} } };
  const requests = [];
  let status = 'pending';
  const calculation = {
    accountId: 'account', marketId: 'market', balance: '10000000000000',
    risk: '100000000000', stopDistance: '10000000000000', baseSize: '10000000',
    margin: '200000000000', notional: '1000000000000', leverage: '5000000000',
    takeProfitPrice: '120000000000',
    marketPrice: '100000000000000', marketTicker: 'BTC/USDT',
  };
  const context = {
    document: {
      addEventListener() {},
      getElementById(name) { return name === 'signalsList' ? list : toast; },
    },
    confirm: () => true,
    setTimeout() {},
    fetch: async (url, options) => {
      requests.push({ url, method: options.method, body: options.body });
      if (url.endsWith('/calculation')) return { ok: true, json: async () => calculation };
      if (url.endsWith('/approve')) {
        status = 'submitted';
        return { ok: true, json: async () => ({ status, orderId: 'order-1', orderStatus: 'executed' }) };
      }
      return { ok: true, json: async () => ({ keyId: '1', items: [{
        id, direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', signalTime: 1700000000000,
        expiresAt: 1700086400000, entry: '100000', stop: '90000', status,
        ...(status === 'submitted' ? calculation : {}),
      }] }) };
    },
  };
  await loadApp(context, { enabled: false });
  await context.loadSignals();
  assert.match(list.innerHTML, /Рассчитать<\/button>/);
  assert.match(list.innerHTML, /disabled>Отправить на демо-счёт/);
  assert.match(list.innerHTML, /ТВХ \(ориентир\): 100000; SL: 90000/);
  runInNewContext('workEnabled = true', context);
  await context.calculateSignal(id);
  assert.match(list.innerHTML, /риск при стопе \(1% баланса\): \$100\.00/);
  assert.match(list.innerHTML, /дистанция ТВХ–SL: \$10,000\.00/);
  assert.match(list.innerHTML, /объём позиции: 0\.01 BTC/);
  assert.match(list.innerHTML, /номинал: \$1,000\.00/);
  assert.match(list.innerHTML, /требуемая маржа при плече 5×: \$200\.00/);
  assert.match(list.innerHTML, /Take Profit \(2× дистанция SL от ТВХ\): \$120\.00/);
  assert.match(list.innerHTML, /Индексная цена рынка BTC\/USDT/);
  assert.doesNotMatch(list.innerHTML, /disabled>Отправить на демо-счёт/);
  await context.approveSignal(id);
  assert.deepEqual(JSON.parse(requests.find(request => request.url.endsWith('/approve')).body), {
    accountId: 'account', marketId: 'market', balance: '10000000000000',
  });
  assert.match(list.innerHTML, /Ордер отправлен/);
  assert.equal(requests.some(request => request.url === '/api/orders'), false);
});

test('position close button uses idx and sends it to the server', async () => {
  const list = { innerHTML: '' };
  const toast = { textContent: '', className: '', classList: { remove() {} } };
  const requests = [];
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'positionsList' ? list : toast; },
    },
    confirm: () => true,
    setTimeout() {},
    fetch: async (url, options) => {
      requests.push({ url, method: options.method });
      return { ok: true, json: async () => ({}) };
    },
  };
  await loadApp(context);
  runInNewContext('refreshData = () => {}', context);
  const id = '00000000-0000-4000-8000-000000000001';
  context.updatePositions([{ idx: id, ticker: 'BTC/USD' }]);
  assert.ok(list.innerHTML.includes(`closePosition('${id}')`));
  assert.match(list.innerHTML, /class="btn btn-danger btn-compact"/);
  assert.doesNotMatch(list.innerHTML, /Stop Loss|placeStopLoss/);
  await context.closePosition(id);
  assert.deepEqual(requests, [{ url: `/api/positions/close/${id}`, method: 'POST' }]);

  context.updatePositions([{ ticker: 'BTC/USD' }]);
  assert.match(list.innerHTML, /disabled title="Не указан корректный ID позиции"/);
  assert.doesNotMatch(list.innerHTML, /onclick="closePosition/);
});

test('positions show fp9 amounts and estimates from the account market snapshot', async () => {
  const list = { innerHTML: '' };
  const context = {
    document: { addEventListener() {}, getElementById() { return list; } },
  };
  await loadApp(context);
  const position = {
    idx: '00000000-0000-4000-8000-000000000001',
    market: 'market-id', direction: 'long', size: '500000000',
    notional: '50000000000000', margin: '10000000000000',
  };
  const market = {
    id: 'market-id',
    config: { ticker: 'BTC/USD', quoteAsset: 'USD' },
    state: { indexPrice: '110000000000000' },
  };
  context.updatePositions([position], [market]);
  assert.match(list.innerHTML, /BTC\/USD/);
  assert.match(list.innerHTML, /Количество<\/span>\s*<span class="value">0\.5/);
  assert.match(list.innerHTML, /Цена входа<\/span>\s*<span class="value">\$100,000\.00/);
  assert.match(list.innerHTML, /Индексная цена<\/span>\s*<span class="value">\$110,000\.00/);
  assert.match(list.innerHTML, /class="value positive">\$5,000\.00/);
  assert.match(list.innerHTML, /50\.00%/);

  context.updatePositions([{ ...position, direction: 'short' }], [market]);
  assert.match(list.innerHTML, /class="value negative">-\$5,000\.00/);
  assert.match(list.innerHTML, /-50\.00%/);

  context.updatePositions([{ ...position, size: '0', margin: '0' }], []);
  assert.match(list.innerHTML, /Количество<\/span>\s*<span class="value">0/);
  assert.match(list.innerHTML, /Цена входа<\/span>\s*<span class="value">-/);
  assert.match(list.innerHTML, /Индексная цена<\/span>\s*<span class="value">-/);
  assert.doesNotMatch(list.innerHTML, /NaN|Infinity|undefined/);
});

test('active orders render as position details with dollar trigger prices', async () => {
  const list = { innerHTML: '' };
  const ordersList = { innerHTML: '' };
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'ordersList' ? ordersList : list; },
    },
  };
  await loadApp(context);
  const market = { id: 'market-id', config: { ticker: 'BTC/USD', quoteAsset: 'USD' } };
  const order = {
    id: 'order-id', market: 'market-id', type: 'stop_limit', direction: 'long',
    status: 'active', sizeMode: 'quote', amount: '125500000000',
    triggerPrice: '100000000000000', limitPrice: '101000000000000',
    createdAt: '2026-01-02T03:04:05Z',
  };
  const position = {
    idx: '00000000-0000-4000-8000-000000000001',
    market: 'market-id', direction: 'long', size: '1000000000',
    notional: '100000000000000', margin: '10000000000000',
  };
  context.updatePositions([position], [market], [order]);
  assert.match(list.innerHTML, /<div class="position-detail">\s*<span class="label">stop_limit - long<\/span>\s*<span class="value">\$100,000\.00<\/span>/);
  assert.doesNotMatch(list.innerHTML, /position-linked-orders|Cancel|Подано|Статус|Цена срабатывания/);

  context.updateOrders([
    { ...order, type: 'stop', positionId: position.idx, amount: '500000000', triggerPrice: '50000000000000' },
    { ...order, id: 'take-order-id', type: 'take', positionId: position.idx, triggerPrice: '60000000000000' },
  ], [market]);
  assert.match(list.innerHTML, /<span class="label">stop - long<\/span>\s*<span class="value">\$50,000\.00<\/span>/);
  assert.match(list.innerHTML, /<span class="label">take - long<\/span>\s*<span class="value">\$60,000\.00<\/span>/);
  assert.doesNotMatch(list.innerHTML, /0\.5 BTC|Cancel|Подано|Статус|Цена срабатывания/);
  assert.ok(list.innerHTML.indexOf('take - long') < list.innerHTML.indexOf('Индексная цена'));
  assert.ok(list.innerHTML.indexOf('Индексная цена') < list.innerHTML.indexOf('stop - long'));

  context.updatePositions([{ ...position, direction: 'short' }], [market], [
    { ...order, type: 'stop', positionId: position.idx, triggerPrice: '50000000000000' },
    { ...order, type: 'take', positionId: position.idx, triggerPrice: '60000000000000' },
  ]);
  assert.ok(list.innerHTML.indexOf('stop - long') < list.innerHTML.indexOf('Индексная цена'));
  assert.ok(list.innerHTML.indexOf('Индексная цена') < list.innerHTML.indexOf('take - long'));
});

test('closed BTC orders render final statuses, amounts and paginated history', async () => {
  const elements = {
    closedOrdersList: { innerHTML: '' }, closedOrdersCount: { textContent: '' },
    closedOrdersPrev: {}, closedOrdersNext: {}, toast: { textContent: '' },
  };
  const requests = [];
  const closed = {
    id: 'order-1', status: 'executed', type: 'take', direction: 'long',
    amount: '500000000', indexPrice: '100000000000000', realizedPnl: '-12500000000',
    createdAt: '2026-01-02T03:04:05Z',
  };
  const context = {
    document: { addEventListener() {}, getElementById(id) { return elements[id]; } },
    fetch: async (url) => {
      requests.push(url);
      const data = url.endsWith('offset=0') ? Array.from({ length: 20 }, () => closed)
        : [{ ...closed, status: 'canceled_by_error', errorCode: '<invalid>', indexPrice: null, realizedPnl: null }];
      return { ok: true, json: async () => ({ data, totalCount: 21 }) };
    },
  };
  await loadApp(context);
  assert.equal(await context.loadClosedOrders(), true);
  assert.match(elements.closedOrdersList.innerHTML, /Исполнен/);
  assert.match(elements.closedOrdersList.innerHTML, /Количество: 0\.5 BTC/);
  assert.match(elements.closedOrdersList.innerHTML, /\$100,000\.00/);
  assert.match(elements.closedOrdersList.innerHTML, /class="negative">PnL: -\$12\.50/);
  assert.doesNotMatch(elements.closedOrdersList.innerHTML, /ID:/);
  assert.doesNotMatch(elements.closedOrdersList.innerHTML, /cancelOrder/);
  assert.equal(elements.closedOrdersCount.textContent, '1–20 из 21');
  assert.equal(elements.closedOrdersPrev.disabled, true);
  assert.equal(elements.closedOrdersNext.disabled, false);

  await context.changeClosedOrdersPage(1);
  assert.equal(requests[1], '/api/orders/history?offset=20');
  assert.equal(elements.closedOrdersCount.textContent, '21–21 из 21');
  assert.match(elements.closedOrdersList.innerHTML, /Ошибка исполнения/);
  assert.match(elements.closedOrdersList.innerHTML, /&lt;invalid&gt;/);
  assert.equal(elements.closedOrdersPrev.disabled, false);
  assert.equal(elements.closedOrdersNext.disabled, true);

  context.fetch = async () => ({ ok: false, status: 503, json: async () => ({ message: 'История недоступна' }) });
  assert.equal(await context.loadClosedOrders(), false);
  assert.match(elements.closedOrdersList.innerHTML, /Не удалось загрузить/);
  assert.match(elements.toast.textContent, /История недоступна/);
  assert.equal(elements.closedOrdersNext.disabled, true);
  runInNewContext('workEnabled = false', context);
  assert.equal(await context.loadClosedOrders(), false);
});

test('closed order PnL is red and dollar values use two decimal places', async () => {
  const list = { innerHTML: '' };
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'closedOrdersList' ? list : {}; },
    },
  };
  await loadApp(context);
  context.renderClosedOrders([{
    id: 'order-1', status: 'executed', type: 'take', direction: 'long',
    amount: '500000000', indexPrice: '100000000000000', realizedPnl: '-12500000000',
  }]);

  assert.match(list.innerHTML, /\$100,000\.00/);
  assert.match(list.innerHTML, /class="negative">PnL: -\$12\.50/);
  assert.doesNotMatch(list.innerHTML, /USD|-12\.5 USD/);
});

test('closed trades group linked stop orders without displaying identifiers', async () => {
  const elements = {
    closedOrdersList: { innerHTML: '' }, closedOrdersCount: { textContent: '' },
    closedOrdersPrev: {}, closedOrdersNext: {}, toast: { textContent: '' },
  };
  const entry = {
    id: 'entry-order-id', status: 'executed', type: 'market', direction: 'short',
    amount: '3086000000000', stopTriggerPrice: '47063000000000',
    indexPrice: '46760000000000', realizedPnl: null, createdAt: '2026-01-02T03:04:05Z',
  };
  const stop = {
    id: 'stop-order-id', parentOrderId: entry.id, positionId: 'position-id',
    status: 'executed', type: 'stop', direction: 'short', amount: '330000000',
    triggerPrice: '47063000000000', indexPrice: '47070000000000',
    realizedPnl: '-100000000000', createdAt: '2026-01-02T04:04:05Z',
  };
  const context = {
    document: { addEventListener() {}, getElementById(id) { return elements[id]; } },
    fetch: async () => ({ ok: true, json: async () => ({ data: [stop, entry], totalCount: 2 }) }),
  };
  await loadApp(context);
  assert.equal(await context.loadClosedOrders(), true);
  assert.equal((elements.closedOrdersList.innerHTML.match(/class="closed-order-item"/g) || []).length, 1);
  assert.match(elements.closedOrdersList.innerHTML, /Стоп-лосс · Исполнен/);
  assert.match(elements.closedOrdersList.innerHTML, /SL \$47,063\.00/);
  assert.match(elements.closedOrdersList.innerHTML, /class="negative">PnL -\$100\.00/);
  assert.doesNotMatch(elements.closedOrdersList.innerHTML, /entry-order-id|stop-order-id|position-id/);
});

test('history from an old work session cannot overwrite a restarted session', async () => {
  const elements = {
    closedOrdersList: { innerHTML: '' }, closedOrdersCount: { textContent: '' },
    closedOrdersPrev: {}, closedOrdersNext: {}, toast: { textContent: '' },
  };
  let release;
  let calls = 0;
  const context = {
    document: { addEventListener() {}, getElementById(id) { return elements[id]; } },
    fetch: async () => {
      calls++;
      if (calls === 1) {
        await new Promise(resolve => { release = resolve; });
        return { ok: true, json: async () => ({ data: [{ id: 'old', status: 'canceled' }], totalCount: 1 }) };
      }
      return { ok: true, json: async () => ({ data: [{ id: 'new', status: 'executed' }], totalCount: 1 }) };
    },
  };
  await loadApp(context);
  const old = context.loadClosedOrders();
  runInNewContext('workEnabled = false; workGeneration++; workEnabled = true; workGeneration++;', context);
  assert.equal(await context.loadClosedOrders(), true);
  release();
  assert.equal(await old, false);
  assert.match(elements.closedOrdersList.innerHTML, /Исполнен/);
  assert.doesNotMatch(elements.closedOrdersList.innerHTML, /Отменён/);
  assert.doesNotMatch(elements.closedOrdersList.innerHTML, /ID:/);
});

test('stopping clears history and switching keys loads the new account from page one', async () => {
  const elements = Object.fromEntries([
    'balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount', 'positionsList', 'ordersList', 'toast',
    'connectionStatus', 'statusText', 'accountControls', 'workControls', 'closedOrdersList',
    'closedOrdersCount', 'closedOrdersPrev', 'closedOrdersNext',
  ].map(id => [id, { innerHTML: '', textContent: '', classList: { add() {}, remove() {} } }]));
  elements.accountKey = { value: '1', disabled: false };
  const requests = [];
  let activeKey = '1';
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; },
      querySelector() { return {}; },
    },
    fetch: async (url, options) => {
      requests.push({ url, body: options.body });
      if (url === '/api/account-keys/active') {
        activeKey = JSON.parse(options.body).keyId;
        return { ok: true, json: async () => ({ selected: activeKey }) };
      }
      if (url.startsWith('/api/orders/history')) {
        return { ok: true, json: async () => ({
          data: [{ status: activeKey === '1' ? 'canceled' : 'executed' }], totalCount: 21,
        }) };
      }
      return { ok: true, json: async () => url === '/api/positions' || url === '/api/orders' ? [] : {} };
    },
  };
  await loadApp(context);
  runInNewContext("accountKeys = [{ id: '1', label: 'UPSCALE 1' }, { id: '2', label: 'UPSCALE 2' }]; selectedAccountKeyId = '1'; loadAutoApproval = () => {};", context);
  await context.loadClosedOrders(20);
  assert.match(elements.closedOrdersList.innerHTML, /Отменён/);
  assert.equal(elements.closedOrdersCount.textContent, '21–21 из 21');
  await context.setWorkEnabled({});
  assert.match(elements.closedOrdersList.innerHTML, /Включите работу/);
  assert.equal(elements.closedOrdersCount.textContent, '');
  assert.equal(elements.closedOrdersPrev.disabled, true);
  assert.equal(elements.closedOrdersNext.disabled, true);
  elements.accountKey.value = '2';
  await context.setAccountKey(elements.accountKey);
  assert.match(elements.closedOrdersList.innerHTML, /Включите работу/);
  await context.setWorkEnabled({});
  assert.match(elements.closedOrdersList.innerHTML, /Исполнен/);
  assert.doesNotMatch(elements.closedOrdersList.innerHTML, /Отменён/);
  assert.equal(requests.filter(item => item.url.startsWith('/api/orders/history')).at(-1).url, '/api/orders/history?offset=0');
});

test('a stopped refresh cannot block history loading for a restarted session', async () => {
  const elements = Object.fromEntries([
    'balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount', 'positionsList', 'ordersList', 'toast',
    'connectionStatus', 'statusText', 'accountControls', 'workControls', 'closedOrdersList',
    'closedOrdersCount', 'closedOrdersPrev', 'closedOrdersNext',
  ].map(id => [id, { innerHTML: '', textContent: '', classList: { add() {}, remove() {} } }]));
  let release;
  let summaryCalls = 0;
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; },
      querySelector() { return {}; },
    },
    fetch: async url => {
      if (url === '/api/account-summary' && ++summaryCalls === 1) {
        await new Promise(resolve => { release = resolve; });
      }
      return { ok: true, json: async () => url.startsWith('/api/orders/history')
        ? { data: [{ status: 'executed' }], totalCount: 1 }
        : url === '/api/positions' || url === '/api/orders' ? [] : {} };
    },
  };
  await loadApp(context);
  runInNewContext('loadAutoApproval = () => {}', context);
  const oldRefresh = context.refreshData();
  await context.setWorkEnabled({});
  await context.setWorkEnabled({});
  assert.match(elements.closedOrdersList.innerHTML, /Исполнен/);
  release();
  await oldRefresh;
  assert.match(elements.closedOrdersList.innerHTML, /Исполнен/);
});

test('refresh displays positions and orders before requesting account markets', async () => {
  const elements = Object.fromEntries([
    'balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount', 'positionsList', 'ordersList', 'toast',
    'connectionStatus', 'statusText', 'closedOrdersList', 'closedOrdersCount', 'closedOrdersPrev', 'closedOrdersNext',
  ].map(id => [id, { innerHTML: '', classList: { add() {}, remove() {} } }]));
  const button = {};
  const requests = [];
  const responses = {
    '/api/account-summary': {},
    '/api/positions': [{ market: 'market-id', size: '1000000000', notional: '1000000000', direction: 'long' }],
    '/api/orders': [],
    '/api/markets': [{ id: 'market-id', config: { ticker: 'BTC/USD', quoteAsset: 'USD' }, state: { indexPrice: '2000000000' } }],
    '/api/orders/history?offset=0': { data: [], totalCount: 0 },
  };
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; },
      querySelector() { return button; },
    },
    setTimeout() {},
    fetch: async (url) => {
      requests.push(url);
      return { ok: true, json: async () => responses[url] };
    },
  };
  await loadApp(context);
  await context.refreshData();
  assert.deepEqual(requests, ['/api/account-summary', '/api/positions', '/api/orders', '/api/markets', '/api/orders/history?offset=0']);
  assert.match(elements.positionsList.innerHTML, /BTC\/USD/);
  assert.match(elements.positionsList.innerHTML, /\$2\.00/);
  assert.match(elements.indexPrice.textContent, /\$2\.00/);
  assert.equal(button.disabled, false);

  context.fetch = async (url) => {
    if (url === '/api/markets') {
      return { ok: false, json: async () => ({ message: 'Markets unavailable' }) };
    }
    return { ok: true, json: async () => responses[url] };
  };
  await context.refreshData();
  assert.match(elements.positionsList.innerHTML, /Количество<\/span>\s*<span class="value">1/);
  assert.match(elements.positionsList.innerHTML, /Индексная цена<\/span>\s*<span class="value">-/);
  assert.match(elements.toast.textContent, /Ошибка: Markets unavailable/);
  assert.equal(button.disabled, false);
});

test('automatic refresh uses one 30-second timer and does not overlap', async () => {
  let onReady;
  const timers = [];
  let release;
  const requests = [];
  const button = {};
  const elements = Object.fromEntries([
    'balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount', 'positionsList', 'ordersList', 'toast',
    'connectionStatus', 'statusText', 'accountControls', 'workControls', 'closedOrdersList', 'closedOrdersCount', 'closedOrdersPrev', 'closedOrdersNext',
  ].map(id => [id, { innerHTML: '', classList: { add() {}, remove() {} } }]));
  let onWorkClick;
  const workButton = { textContent: 'СТАРТ', addEventListener(event, callback) {
    assert.equal(event, 'click');
    onWorkClick = callback;
  } };
  elements.workEnabled = workButton;
  elements.telegramDisabled = { checked: false, disabled: true, addEventListener() {} };
  elements.autoApproval = { checked: false, disabled: true, addEventListener() {} };
  elements.accountKey = { value: '1', disabled: true, addEventListener() {} };
  const context = {
    document: {
      addEventListener(event, callback) { if (event === 'DOMContentLoaded') onReady = callback; },
      getElementById(id) { return elements[id]; },
      querySelector() { return button; },
    },
    setTimeout() {},
    setInterval(callback, delay) { timers.push({ callback, delay }); },
    fetch: async (url) => {
      requests.push(url);
      if (url === '/api/account-summary') {
        await new Promise(resolve => { release = resolve; });
      }
      return { ok: true, json: async () => url === '/api/account-summary' ? {}
        : url.startsWith('/api/orders/history') ? { data: [], totalCount: 0 } : [] };
    },
  };
  await loadApp(context, { enabled: false });
  runInNewContext('loadAccountKeys = () => {}; loadTelegramStatus = () => {}; loadSignals = () => {}; loadAutoApproval = () => {};', context);
  onReady();
  assert.deepEqual(timers.map(timer => timer.delay), [30000]);
  await timers[0].callback();
  assert.deepEqual(requests, []);
  const activation = onWorkClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(workButton.textContent, 'СТОП');
  assert.deepEqual(requests, ['/api/work/start', '/api/account-summary']);
  await timers[0].callback();
  assert.deepEqual(requests, ['/api/work/start', '/api/account-summary']);
  release();
  await activation;
  assert.deepEqual(requests, ['/api/work/start', '/api/account-summary', '/api/positions', '/api/orders', '/api/markets', '/api/orders/history?offset=0']);
  assert.equal(elements.statusText.textContent, 'Connected ✓');
  assert.equal(elements.accountControls.disabled, false);
  assert.equal(button.disabled, false);
  await onWorkClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(workButton.textContent, 'СТАРТ');
  assert.equal(elements.accountControls.disabled, true);
  assert.equal(elements.workControls.disabled, true);
  assert.equal(elements.statusText.textContent, 'Остановлено');
  await timers[0].callback();
  assert.equal(requests[requests.length - 1], '/api/work/stop');
});

test('stopping during a refresh prevents further requests and keeps the stopped status', async () => {
  let release;
  const requests = [];
  const button = {};
  const elements = Object.fromEntries([
    'balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount', 'positionsList', 'ordersList', 'toast',
    'connectionStatus', 'statusText', 'accountControls', 'workControls', 'closedOrdersList', 'closedOrdersCount', 'closedOrdersPrev', 'closedOrdersNext',
  ].map(id => [id, { innerHTML: '', classList: { add() {}, remove() {} } }]));
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; },
      querySelector() { return button; },
    },
    setTimeout() {},
    fetch: async (url) => {
      requests.push(url);
      if (url === '/api/account-summary') await new Promise(resolve => { release = resolve; });
      return { ok: true, json: async () => url === '/api/account-summary'
        ? { balance: '200', pnl: '20', riskRatio: '0.5', positionCount: 2 } : {} };
    },
  };
  await loadApp(context);
  runInNewContext('loadAutoApproval = () => {}', context);
  context.updateSummary({ balance: '100', pnl: '-10', riskRatio: '0.2', positionCount: 1 });
  assert.match(elements.pnl.className, /negative/);
  const refresh = context.refreshData();
  const workButton = {};
  await context.setWorkEnabled(workButton);
  for (const id of ['balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount']) {
    assert.equal(elements[id].textContent, '-');
  }
  assert.equal(elements.pnl.className, 'value');
  release();
  await refresh;
  for (const id of ['balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount']) {
    assert.equal(elements[id].textContent, '-');
  }
  assert.deepEqual(requests, ['/api/account-summary', '/api/work/stop']);
  assert.equal(elements.statusText.textContent, 'Остановлено');
  assert.equal(elements.accountControls.disabled, true);
  assert.equal(elements.workControls.disabled, true);
  await assert.rejects(runInNewContext('api.get("/positions")', context), /Работа остановлена/);
  assert.equal(requests.length, 2);
});

test('failed activation leaves work and controls disabled', async () => {
  const elements = {
    accountControls: { disabled: true },
    workControls: { disabled: true },
    statusText: {},
    connectionStatus: { classList: { add() {} } },
    toast: { classList: { remove() {} } },
  };
  const requests = [];
  const context = {
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; },
    },
    setTimeout() {},
    fetch: async (url) => {
      requests.push(url);
      return { ok: false, status: 503, json: async () => ({ message: 'Unavailable' }) };
    },
  };
  await loadApp(context, { enabled: false });
  const workButton = {};
  await context.setWorkEnabled(workButton);
  assert.deepEqual(requests, ['/api/work/start']);
  assert.equal(workButton.textContent, 'СТАРТ');
  assert.equal(workButton.disabled, false);
  assert.equal(elements.accountControls.disabled, true);
  assert.equal(elements.workControls.disabled, true);
  assert.match(elements.toast.textContent, /Ошибка: Unavailable/);
});

test('read refresh waits for Retry-After after a 429', async () => {
  let now = 1000000;
  const requests = [];
  const button = {};
  const elements = Object.fromEntries([
    'balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount', 'positionsList', 'ordersList', 'toast',
    'connectionStatus', 'statusText', 'closedOrdersList', 'closedOrdersCount', 'closedOrdersPrev', 'closedOrdersNext',
  ].map(id => [id, { innerHTML: '', classList: { add() {}, remove() {} } }]));
  class Clock extends Date {
    static now() { return now; }
  }
  const context = {
    Date: Clock,
    document: {
      addEventListener() {},
      getElementById(id) { return elements[id]; },
      querySelector() { return button; },
    },
    setTimeout() {},
    fetch: async (url) => {
      requests.push(url);
      if (requests.length === 1) {
        return {
          ok: false, status: 429, headers: { get: () => '120' },
          json: async () => ({ message: 'Rate limit exceeded' }),
        };
      }
      return { ok: true, json: async () => url === '/api/account-summary' ? {}
        : url.startsWith('/api/orders/history') ? { data: [], totalCount: 0 } : [] };
    },
  };
  await loadApp(context);
  await context.refreshData({ automatic: true });
  assert.match(elements.toast.textContent, /Ошибка: Rate limit exceeded/);
  assert.equal(elements.statusText.textContent, 'Connection Error ✗');
  now += 119000;
  await context.refreshData({ automatic: true });
  assert.equal(requests.length, 1);
  await context.refreshData();
  assert.match(elements.toast.textContent, /1 сек/);
  assert.equal(requests.length, 1);
  now += 1000;
  await context.refreshData({ automatic: true });
  assert.equal(requests.length, 6);
  assert.equal(elements.statusText.textContent, 'Connected ✓');
});

test('a 429 without Retry-After pauses reads for 60 seconds', async () => {
  let now = 1000000;
  let requests = 0;
  class Clock extends Date {
    static now() { return now; }
  }
  const element = { classList: { add() {}, remove() {} } };
  const context = {
    Date: Clock,
    document: {
      addEventListener() {},
      getElementById() { return element; },
      querySelector() { return {}; },
    },
    setTimeout() {},
    fetch: async () => {
      requests += 1;
      return { ok: false, status: 429, headers: { get: () => null }, json: async () => ({ message: 'Rate limit exceeded' }) };
    },
  };
  await loadApp(context);
  await context.refreshData({ automatic: true });
  now += 59000;
  await context.refreshData({ automatic: true });
  assert.equal(requests, 1);
  now += 1000;
  await context.refreshData({ automatic: true });
  assert.equal(requests, 2);
});
