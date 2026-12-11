import { randomBytes } from 'node:crypto';
import { toFp9 } from './client.js';
import { formatSignalPreview, MAX_SIGNAL_AGE_MS, parseTelegramSignal, SignalError } from './telegram-signal.js';

export function createPreviewProcessor(allowedUserId, telegram, now = Date.now) {
  const pending = new Map();

  return async function processUpdate(update) {
    const time = now();
    for (const [id, item] of pending) {
      if (item.expiresAt < time) pending.delete(id);
    }

    const callback = update.callback_query;
    if (callback) {
      if (typeof callback.id !== 'string') throw new Error('Некорректный callback Telegram.');
      if (callback.from?.id !== allowedUserId || callback.message?.chat?.type !== 'private' ||
          callback.message.chat.id !== allowedUserId) {
        await telegram.answerCallbackQuery(callback.id, 'Доступ запрещён.');
        return;
      }

      const match = typeof callback.data === 'string'
        ? callback.data.match(/^preview:(confirm|reject):([0-9a-f]{24})$/)
        : null;
      const item = match && pending.get(match[2]);
      if (!item || item.used) {
        await telegram.answerCallbackQuery(callback.id, 'Сигнал недоступен или уже обработан.');
        return;
      }
      item.used = true;
      const text = match[1] === 'confirm'
        ? 'Тестовое подтверждение принято. Ордер не создан.'
        : 'Сигнал отклонён. Ордер не создан.';
      await telegram.answerCallbackQuery(callback.id, text);
      await telegram.sendMessage(allowedUserId, text);
      return;
    }

    const message = update.message;
    if (!message || message.chat?.type !== 'private' ||
        message.from?.id !== allowedUserId || message.chat.id !== allowedUserId) {
      return;
    }

    if (message.text === '/start') {
      await telegram.sendMessage(message.chat.id, 'Перешлите сигнал BTCUSDT. Доступен только предпросмотр: заявки не создаются.');
      return;
    }

    const signalText = message.text ?? message.caption;
    if (message.photo && !signalText) {
      await telegram.sendMessage(message.chat.id, 'У изображения нет текстовой подписи. Текст на самой картинке пока не распознаётся.');
      return;
    }

    let signal;
    try {
      signal = parseTelegramSignal(signalText, time);
    } catch (error) {
      if (!(error instanceof SignalError)) throw error;
      await telegram.sendMessage(message.chat.id, error.message);
      return;
    }

    const fingerprint = JSON.stringify([
      signal.direction, signal.symbol, signal.timeframe.toLowerCase(), signal.timestamp,
      toFp9(signal.entry).toString(), toFp9(signal.stop).toString()
    ]);
    if ([...pending.values()].some(item => item.fingerprint === fingerprint)) {
      await telegram.sendMessage(message.chat.id, 'Этот сигнал уже обрабатывался в текущем запуске.');
      return;
    }
    if (pending.size >= 100) {
      await telegram.sendMessage(message.chat.id, 'Слишком много сигналов. Дождитесь истечения срока предыдущих.');
      return;
    }

    const id = randomBytes(12).toString('hex');
    pending.set(id, { fingerprint, expiresAt: signal.timestamp + MAX_SIGNAL_AGE_MS, used: false });
    const replyMarkup = {
      inline_keyboard: [[
        { text: 'Подтвердить (тест)', callback_data: `preview:confirm:${id}` },
        { text: 'Отклонить', callback_data: `preview:reject:${id}` }
      ]]
    };
    try {
      await telegram.sendMessage(message.chat.id, formatSignalPreview(signal), replyMarkup);
    } catch (error) {
      pending.delete(id);
      throw error;
    }
  };
}

export function createTelegramClient(token, fetchImpl = fetch) {
  async function request(method, body, signal) {
    let response;
    try {
      response = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error('Не удалось подключиться к Telegram API.');
    }

    if (!response.ok) throw new Error(`Telegram API вернул HTTP ${response.status}.`);
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('Telegram API вернул некорректный ответ.');
    }
    if (data.ok !== true) throw new Error('Telegram API отклонил запрос.');
    return data.result;
  }

  return {
    async getUpdates(offset, signal) {
      const updates = await request('getUpdates', {
        offset,
        timeout: 30,
        allowed_updates: ['message', 'callback_query']
      }, signal);
      if (!Array.isArray(updates)) throw new Error('Telegram API вернул некорректный список сообщений.');
      return updates;
    },
    sendMessage(chatId, text, replyMarkup) {
      return request('sendMessage', {
        chat_id: chatId, text, ...(replyMarkup ? { reply_markup: replyMarkup } : {})
      }, AbortSignal.timeout(15000));
    },
    answerCallbackQuery(callbackQueryId, text) {
      return request('answerCallbackQuery', {
        callback_query_id: callbackQueryId, text
      }, AbortSignal.timeout(15000));
    }
  };
}
