import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTelegramSignal, SignalError } from './telegram-signal.js';
import { createPreviewProcessor, createTelegramClient, isUndeliverableUpdate, TelegramApiError } from './telegram-preview.js';

const signal = '🟢 LONG BTCUSDT 15m\n16.10.2026 21:15 МСК\nТВХ: 81283.2 | SL: 80680.9';
const signalTime = Date.parse('2026-10-16T18:15:00Z');

test('parses a signal using Moscow time and decimal prices', () => {
  assert.deepEqual(parseTelegramSignal(signal, signalTime), {
    direction: 'LONG', symbol: 'BTCUSDT', timeframe: '15m',
    timestamp: signalTime, entry: '81283.2', stop: '80680.9'
  });
  const short = signal.replace('🟢 LONG', '🔴 SHORT').replace('80680.9', '82000');
  assert.equal(parseTelegramSignal(short, signalTime).direction, 'SHORT');
});

test('rejects expired, future and invalid dates', () => {
  assert.doesNotThrow(() => parseTelegramSignal(signal, signalTime + 15 * 60 * 1000 + 1));
  assert.doesNotThrow(() => parseTelegramSignal(signal, signalTime + 24 * 60 * 60 * 1000));
  assert.throws(() => parseTelegramSignal(signal, signalTime + 24 * 60 * 60 * 1000 + 1), /старше 24 часов/);
  assert.throws(() => parseTelegramSignal(signal, signalTime - 1), SignalError);
  assert.throws(() => parseTelegramSignal(signal.replace('16.10.2026', '31.02.2026'), signalTime), SignalError);
});

test('rejects unsupported symbols, invalid prices and conflicting markers', () => {
  for (const invalid of [
    signal.replace('BTCUSDT', 'ETHUSDT'),
    signal.replace('80680.9', '81283.2'),
    signal.replace('80680.9', '0'),
    signal.replace('🟢', '🔴'),
    signal.replace('81283.2', '81283.1234567890')
  ]) {
    assert.throws(() => parseTelegramSignal(invalid, signalTime), SignalError);
  }
});

test('responds to different users only in their own private chats', async () => {
  const sent = [];
  const telegram = { sendMessage: async (id, text, markup) => sent.push({ id, text, markup }) };
  const processUpdate = createPreviewProcessor(telegram, () => signalTime);
  const message = { text: signal, from: { id: 123 }, chat: { id: 123, type: 'private' } };
  await processUpdate({ message: { ...message, from: { id: 456 } } });
  await processUpdate({ message: { ...message, chat: { id: 123, type: 'group' } } });
  await processUpdate({ message: { ...message, chat: { id: 456, type: 'private' } } });
  assert.equal(sent.length, 0);
  await processUpdate({ message });
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /сделка не создаётся/);
  assert.match(sent[0].text, /разные цены/);
  assert.match(sent[0].markup.inline_keyboard[0][0].text, /тест/);
  await processUpdate({ message: { ...message, from: { id: 456 }, chat: { id: 456, type: 'private' } } });
  assert.equal(sent.length, 2);
  assert.equal(sent[1].id, 456);
  assert.match(sent[1].text, /LONG BTCUSDT/);
});

test('parses a signal from a forwarded photo caption', async () => {
  const sent = [];
  const telegram = { sendMessage: async (id, text, markup) => sent.push({ id, text, markup }) };
  const processUpdate = createPreviewProcessor(telegram, () => signalTime);
  const message = {
    caption: signal, photo: [{ file_id: 'photo' }],
    from: { id: 123 }, chat: { id: 123, type: 'private' }
  };
  await processUpdate({ message });
  assert.match(sent[0].text, /LONG BTCUSDT/);
  assert.match(sent[0].markup.inline_keyboard[0][0].text, /тест/);
  await processUpdate({ message: { ...message, caption: undefined } });
  assert.match(sent[1].text, /Текст на самой картинке пока не распознаётся/);
});

test('reports invalid signals and propagates delivery failures', async () => {
  const message = { text: 'не сигнал', from: { id: 123 }, chat: { id: 123, type: 'private' } };
  const sent = [];
  const processUpdate = createPreviewProcessor({
    sendMessage: async (id, text) => sent.push(text)
  }, () => signalTime);
  await processUpdate({ message });
  assert.match(sent[0], /Не удалось разобрать сигнал/);
  const failingProcessor = createPreviewProcessor({
    sendMessage: async () => { throw new Error('delivery failed'); }
  }, () => signalTime);
  await assert.rejects(() => failingProcessor({ message }), /delivery failed/);
});

test('test confirmation is restricted, single-use and creates no order', async () => {
  const sent = [];
  const answers = [];
  let time = signalTime;
  const telegram = {
    sendMessage: async (id, text, markup) => sent.push({ id, text, markup }),
    answerCallbackQuery: async (id, text) => answers.push({ id, text })
  };
  const processUpdate = createPreviewProcessor(telegram, () => time);
  await processUpdate({ message: { text: signal, from: { id: 123 }, chat: { id: 123, type: 'private' } } });
  const data = sent[0].markup.inline_keyboard[0][0].callback_data;
  time += 16 * 60 * 1000;
  const callback = { id: 'query', data, from: { id: 456 }, message: { chat: { id: 123, type: 'private' } } };
  await processUpdate({ callback_query: callback });
  assert.match(answers[0].text, /Доступ запрещён/);
  callback.message.chat.id = 456;
  await processUpdate({ callback_query: callback });
  assert.match(answers[1].text, /недоступен/);
  callback.from.id = 123;
  callback.message.chat.id = 123;
  await processUpdate({ callback_query: callback });
  assert.match(answers[2].text, /Ордер не создан/);
  await processUpdate({ callback_query: callback });
  assert.match(answers[3].text, /уже обработан/);
  assert.equal(sent.length, 2);
});

test('auto-approval message reports elapsed time until UPSACEL responds', async () => {
  const sent = [];
  let elapsed = 0;
  const telegram = {
    sendMessage: async (id, text) => sent.push(text),
    answerCallbackQuery: async () => {},
  };
  const store = {
    isTelegramEnabled: () => true,
    telegramConfirm: () => ({ accepted: true, token: 'approval-token' }),
    getSignalKey: () => '2',
  };
  const processUpdate = createPreviewProcessor(
    telegram,
    () => signalTime,
    store,
    async () => {
      elapsed = 2340;
      return { status: 'submitted', orderStatus: 'active' };
    },
    () => elapsed,
  );

  await processUpdate({ callback_query: {
    id: 'query',
    data: 'preview:confirm:0123456789abcdef01234567',
    from: { id: 123 },
    message: { chat: { id: 123, type: 'private' } },
  } }, 'epoch');

  assert.match(sent[0], /Ордер отправлен на демо-счёт UPSCALE 2/);
  assert.match(sent[0], /Статус UPSACEL: active/);
  assert.match(sent[0], /2\.34 с/);
});

test('test confirmation expires and duplicate signal is not reissued', async () => {
  const sent = [];
  const answers = [];
  let time = signalTime;
  const telegram = {
    sendMessage: async (id, text, markup) => sent.push({ id, text, markup }),
    answerCallbackQuery: async (id, text) => answers.push({ id, text })
  };
  const processUpdate = createPreviewProcessor(telegram, () => time);
  const message = { text: signal, from: { id: 123 }, chat: { id: 123, type: 'private' } };
  await processUpdate({ message });
  const data = sent[0].markup.inline_keyboard[0][0].callback_data;
  await processUpdate({ message: { ...message, text: signal.replace('81283.2', '81283.20') } });
  assert.match(sent[1].text, /уже обрабатывался/);
  time += 24 * 60 * 60 * 1000 + 1;
  await processUpdate({ callback_query: {
    id: 'query', data, from: { id: 123 }, message: { chat: { id: 123, type: 'private' } }
  } });
  assert.match(answers[0].text, /недоступен/);
});

test('per-user pending limit does not block another user', async () => {
  const sent = [];
  const telegram = { sendMessage: async (id, text) => sent.push({ id, text }) };
  const processUpdate = createPreviewProcessor(telegram, () => signalTime);
  const message = { text: signal, from: { id: 123 }, chat: { id: 123, type: 'private' } };
  for (let i = 0; i < 100; i++) {
    await processUpdate({ message: { ...message, text: signal.replace('81283.2', String(81284 + i)) } });
  }
  await processUpdate({ message: { ...message, text: signal.replace('81283.2', '90000') } });
  assert.match(sent.at(-1).text, /Слишком много сигналов/);
  await processUpdate({ message: { ...message, from: { id: 456 }, chat: { id: 456, type: 'private' } } });
  assert.match(sent.at(-1).text, /LONG BTCUSDT/);
});

test('only permanent user-delivery errors are skipped', async () => {
  const client = createTelegramClient('secret-token', async () => ({ ok: false, status: 403 }));
  await assert.rejects(client.sendMessage(123, 'test'), error => isUndeliverableUpdate(error));
  assert.equal(isUndeliverableUpdate(new TelegramApiError('answerCallbackQuery', 400)), true);
  assert.equal(isUndeliverableUpdate(new TelegramApiError('getUpdates', 403)), false);
  assert.equal(isUndeliverableUpdate(new TelegramApiError('sendMessage', 429)), false);
});

test('Telegram client does not expose tokens in network errors', async () => {
  const client = createTelegramClient('secret-token', async () => {
    throw new Error('secret-token');
  });
  await assert.rejects(client.getUpdates(0), error => {
    assert.doesNotMatch(error.message, /secret-token/);
    return true;
  });
});
