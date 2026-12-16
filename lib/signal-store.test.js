import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openSignalStore } from './signal-store.js';
import { createPreviewProcessor } from './telegram-preview.js';

test('signals use the selected key at Telegram confirmation across processes and restarts', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cheltum-key-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'signals.sqlite');
  let dashboard = openSignalStore(path);
  const bot = openSignalStore(path);
  const now = Date.now();
  const signal = { direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: now, entry: '100', stop: '90' };
  const first = bot.create(1, signal, now).id;
  dashboard.setSelectedAccountKey('2');
  const second = bot.create(2, signal, now).id;
  dashboard.setSelectedAccountKey('2');
  bot.telegramDecision(first, 1, 'confirm', now);
  dashboard.setSelectedAccountKey('1');
  bot.telegramDecision(second, 2, 'confirm', now);
  assert.deepEqual(bot.list(now, '1').map(item => item.id), [second]);
  assert.deepEqual(bot.list(now, '2').map(item => item.id), [first]);
  assert.equal(bot.deleteVisible(second, '2'), false);
  assert.equal(bot.decide(second, 'rejected', null, now, '2'), false);
  dashboard.close();
  bot.close();
  dashboard = openSignalStore(path);
  assert.equal(dashboard.list(now, '2')[0].id, first);
  assert.equal(dashboard.getSelectedAccountKey(), '1');
  dashboard.close();
});

test('legacy signals are assigned to key 1 during migration', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cheltum-legacy-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'signals.sqlite');
  let store = openSignalStore(path);
  const now = Date.now();
  const id = store.create(1, { direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: now, entry: '100', stop: '90' }, now).id;
  store.telegramDecision(id, 1, 'confirm', now);
  store.close();
  const db = new DatabaseSync(path);
  db.exec('ALTER TABLE signals DROP COLUMN key_id');
  db.close();
  store = openSignalStore(path);
  assert.equal(store.list(now, '1')[0].id, id);
  assert.deepEqual(store.list(now, '2'), []);
  store.close();
});

test('Telegram confirmation creates a persistent site request and preserves decisions', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cheltum-store-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'signals.sqlite');
  let store = openSignalStore(path);
  const now = Date.parse('2026-10-16T18:15:00Z');
  const message = {
    text: '🟢 LONG BTCUSDT 15m\n16.10.2026 21:15 МСК\nТВХ: 81283.2 | SL: 80680.9',
    from: { id: 123 }, chat: { id: 123, type: 'private' },
  };
  const sent = [], answers = [];
  const telegram = {
    sendMessage: async (id, text, markup) => sent.push({ id, text, markup }),
    answerCallbackQuery: async (id, text) => answers.push(text),
  };
  let processUpdate = createPreviewProcessor(telegram, () => now, store);
  store.setSelectedAccountKey('2');
  await processUpdate({ message });
  assert.equal(store.list(now).length, 0);
  const data = sent[0].markup.inline_keyboard[0][0].callback_data;
  assert.match(sent[0].text, /риск при стопе — 1%/);
  assert.match(sent[0].text, /ключ UPSCALE 2/);
  store.close();
  store = openSignalStore(path);
  store.setSelectedAccountKey('1');
  processUpdate = createPreviewProcessor(telegram, () => now, store);
  await processUpdate({ callback_query: { id: 'a', data, from: { id: 456 }, message: { chat: { id: 456, type: 'private' } } } });
  assert.match(answers[0], /недоступен/);
  const callback = { id: 'b', data, from: { id: 123 }, message: { chat: { id: 123, type: 'private' } } };
  await processUpdate({ callback_query: callback });
  assert.match(answers[1], /UPSCALE 1/);
  assert.match(sent.at(-1).text, /Заявка отправлена на сайт для UPSCALE 1/);
  await processUpdate({ callback_query: callback });
  assert.match(answers[2], /уже обработан/);
  assert.equal(store.list(now)[0].status, 'pending');
  assert.equal(store.list(now, '1').length, 1);
  assert.equal(store.list(now, '2').length, 0);
  await processUpdate({ message });
  assert.match(sent.at(-1).text, /уже обрабатывался/);
  const id = store.list(now)[0].id;
  assert.equal(store.decide(id, 'approved', {
    accountId: 'account', balance: '100000', risk: '1000', stopDistance: '3000',
    baseSize: '333333333', margin: '1000', notional: '5000',
  }, now), true);
  assert.equal(store.decide(id, 'rejected', null, now), false);
  store.close();
  store = openSignalStore(path);
  const record = store.list(now)[0];
  assert.equal(record.status, 'approved');
  assert.equal(record.accountId, 'account');
  assert.equal(record.balance, '100000');
  assert.equal(record.margin, '1000');
  assert.equal(record.notional, '5000');
  assert.equal(record.risk, '1000');
  assert.equal(record.stopDistance, '3000');
  assert.equal(record.baseSize, '333333333');
  store.close();
});

test('expired signals cannot be confirmed or approved', () => {
  const store = openSignalStore(':memory:');
  const now = Date.now();
  const signal = { direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: now, entry: '100', stop: '90' };
  const { id } = store.create(1, signal, now);
  assert.equal(store.telegramDecision(id, 1, 'confirm', now + 86400001), false);
  assert.equal(store.list(now + 86400001)[0].status, 'expired');
  assert.equal(store.decide(id, 'approved', null, now + 86400001), false);
  store.close();
});

test('Telegram processing can be disabled and re-enabled through the shared store', async () => {
  const store = openSignalStore(':memory:');
  const sent = [];
  const processUpdate = createPreviewProcessor({
    sendMessage: async (id, text) => sent.push({ id, text }),
  }, Date.now, store);
  const update = { message: { text: '/start', from: { id: 123 }, chat: { id: 123, type: 'private' } } };

  assert.equal(store.isTelegramEnabled(), true);
  store.setTelegramEnabled(false);
  await processUpdate(update);
  assert.deepEqual(sent, []);

  store.setTelegramEnabled(true);
  await processUpdate(update);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Перешлите сигнал BTCUSDT/);
  store.close();
});

test('Telegram enabled state persists across store restarts', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cheltum-settings-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'signals.sqlite');
  let store = openSignalStore(path);
  store.setTelegramEnabled(false);
  store.close();

  store = openSignalStore(path);
  assert.equal(store.isTelegramEnabled(), false);
  store.close();
});

test('auto-approval tickets are scoped to new confirmations and invalidated on disable', () => {
  const store = openSignalStore(':memory:');
  const now = Date.now();
  const signal = { direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: now, entry: '100', stop: '90' };
  const old = store.create(1, signal, now).id;
  assert.deepEqual(store.telegramConfirm(old, 1, now), { accepted: true, token: null });
  store.setAutoApprovalToken('epoch');
  assert.deepEqual(store.telegramConfirm(old, 1, now), { accepted: false, token: null });
  const id = store.create(2, signal, now).id;
  assert.deepEqual(store.telegramConfirm(id, 1, now), { accepted: false, token: null });
  const { token } = store.telegramConfirm(id, 2, now, 'epoch');
  assert.ok(token);
  assert.equal(store.claimAutoApproval(old, token, 'epoch'), false);
  assert.equal(store.claimAutoApproval(id, token, 'wrong'), false);
  assert.equal(store.claimAutoApproval(id, token, 'epoch'), true);
  assert.equal(store.claimAutoApproval(id, token, 'epoch'), false);
  const other = store.create(3, signal, now).id;
  const otherToken = store.telegramConfirm(other, 3, now, 'epoch').token;
  const queued = store.create(4, signal, now).id;
  assert.deepEqual(store.telegramConfirm(queued, 4, now, null), { accepted: true, token: null });
  const changed = store.create(5, signal, now).id;
  assert.deepEqual(store.telegramConfirm(changed, 5, now, 'old-epoch'), { accepted: true, token: null });
  store.setAutoApprovalToken(null);
  assert.equal(store.claimAutoApproval(other, otherToken, 'epoch'), false);
  assert.equal(store.getPending(other, now).id, other);
  store.close();
});

test('Telegram dispatches only enabled confirmations and reports uncertain results', async () => {
  const store = openSignalStore(':memory:');
  const now = Date.parse('2026-10-16T18:15:00Z');
  const sent = [], dispatched = [];
  const telegram = {
    sendMessage: async (id, text, markup) => sent.push({ id, text, markup }),
    answerCallbackQuery: async () => {},
  };
  const processUpdate = createPreviewProcessor(telegram, () => now, store, async (id, token) => {
    dispatched.push({ id, token });
    if (dispatched.length === 1) throw new Error('Сервер не ответил; результат может быть неизвестен.');
    return { status: 'submitted', orderStatus: 'executed' };
  });
  const message = {
    text: '🟢 LONG BTCUSDT 15m\n16.10.2026 21:15 МСК\nТВХ: 81283.2 | SL: 80680.9',
    from: { id: 123 }, chat: { id: 123, type: 'private' },
  };
  await processUpdate({ message });
  const first = sent.at(-1).markup.inline_keyboard[0][0].callback_data;
  await processUpdate({ callback_query: { id: 'a', data: first, from: { id: 123 }, message: { chat: message.chat } } });
  assert.equal(dispatched.length, 0);
  assert.match(sent.at(-1).text, /Ордер не создан/);
  store.setAutoApprovalToken('epoch');
  const secondMessage = { ...message, from: { id: 456 }, chat: { id: 456, type: 'private' } };
  await processUpdate({ message: secondMessage });
  const second = sent.at(-1).markup.inline_keyboard[0][0].callback_data;
  await processUpdate({ callback_query: { id: 'b', data: second, from: { id: 456 }, message: { chat: secondMessage.chat } } }, 'epoch');
  assert.equal(dispatched.length, 1);
  assert.match(sent.at(-1).text, /результат может быть неизвестен/);
  assert.equal(store.getPending(dispatched[0].id, now).id, dispatched[0].id);
  const thirdMessage = { ...message, from: { id: 789 }, chat: { id: 789, type: 'private' } };
  await processUpdate({ message: thirdMessage });
  const third = sent.at(-1).markup.inline_keyboard[0][0].callback_data;
  const callback = { id: 'c', data: third, from: { id: 789 }, message: { chat: thirdMessage.chat } };
  await processUpdate({ callback_query: callback }, 'epoch');
  await processUpdate({ callback_query: callback }, 'epoch');
  assert.equal(dispatched.length, 2);
  assert.match(sent.at(-1).text, /Статус UPSACEL: executed/);
  store.close();
});

test('only site-visible Telegram requests can be deleted', () => {
  const store = openSignalStore(':memory:');
  const now = Date.now();
  const signal = { direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: now, entry: '100', stop: '90' };
  const { id } = store.create(1, signal, now);

  assert.equal(store.deleteVisible(id), false);
  assert.equal(store.telegramDecision(id, 1, 'confirm', now), true);
  assert.equal(store.deleteVisible(id), true);
  assert.equal(store.deleteVisible(id), false);
  assert.deepEqual(store.list(now), []);
  store.close();
});

test('execution claims are persistent and cannot be submitted or deleted twice', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'cheltum-execution-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'signals.sqlite');
  let store = openSignalStore(path);
  const now = Date.now();
  const signal = { direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m', timestamp: now, entry: '100', stop: '90' };
  const { id } = store.create(1, signal, now);
  store.telegramDecision(id, 1, 'confirm', now);
  const calculation = {
    accountId: 'account', balance: '1000', risk: '10', stopDistance: '10',
    baseSize: '1000000000', margin: '10', notional: '50', marketPrice: '100',
  };
  assert.equal(store.beginExecution(id, calculation, now), true);
  assert.equal(store.beginExecution(id, calculation, now), false);
  assert.equal(store.deleteVisible(id), false);
  store.close();
  store = openSignalStore(path);
  assert.equal(store.list(now)[0].status, 'submitting');
  assert.equal(store.beginExecution(id, calculation, now), false);
  store.finishExecution(id, 'execution_unknown', null, null, 'network error', now);
  assert.equal(store.deleteVisible(id), false);
  store.close();
});
