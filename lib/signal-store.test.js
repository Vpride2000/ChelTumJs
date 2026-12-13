import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSignalStore } from './signal-store.js';
import { createPreviewProcessor } from './telegram-preview.js';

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
  await processUpdate({ message });
  assert.equal(store.list(now).length, 0);
  const data = sent[0].markup.inline_keyboard[0][0].callback_data;
  assert.match(sent[0].text, /резерв 1%/);
  store.close();
  store = openSignalStore(path);
  processUpdate = createPreviewProcessor(telegram, () => now, store);
  await processUpdate({ callback_query: { id: 'a', data, from: { id: 456 }, message: { chat: { id: 456, type: 'private' } } } });
  assert.match(answers[0], /недоступен/);
  const callback = { id: 'b', data, from: { id: 123 }, message: { chat: { id: 123, type: 'private' } } };
  await processUpdate({ callback_query: callback });
  assert.match(answers[1], /на сайт/);
  await processUpdate({ callback_query: callback });
  assert.match(answers[2], /уже обработан/);
  assert.equal(store.list(now)[0].status, 'pending');
  await processUpdate({ message });
  assert.match(sent.at(-1).text, /уже обрабатывался/);
  const id = store.list(now)[0].id;
  assert.equal(store.decide(id, 'approved', { accountId: 'account', balance: '100000', margin: '1000', notional: '5000' }, now), true);
  assert.equal(store.decide(id, 'rejected', null, now), false);
  store.close();
  store = openSignalStore(path);
  const record = store.list(now)[0];
  assert.equal(record.status, 'approved');
  assert.equal(record.accountId, 'account');
  assert.equal(record.balance, '100000');
  assert.equal(record.margin, '1000');
  assert.equal(record.notional, '5000');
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
  const calculation = { accountId: 'account', balance: '1000', margin: '10', notional: '50', marketPrice: '100' };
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
