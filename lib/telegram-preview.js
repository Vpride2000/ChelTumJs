import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { toFp9 } from './client.js';
import { formatSignalPreview, MAX_SIGNAL_AGE_MS, parseTelegramSignal, SignalError } from './telegram-signal.js';

const MAX_PENDING_PER_USER = 100;
const MAX_PENDING_TOTAL = 1000;

export function createPreviewProcessor(telegram, now = Date.now, store = null, autoApprove = null,
  monotonicNow = () => performance.now()) {
  const pending = new Map();

  return async function processUpdate(update, autoEpoch = null) {
    if (store && !store.isTelegramEnabled()) return;

    const time = now();
    for (const [id, item] of pending) {
      if (item.expiresAt < time) pending.delete(id);
    }

    const callback = update.callback_query;
    if (callback) {
      if (typeof callback.id !== 'string') throw new Error('Некорректный callback Telegram.');
      const userId = callback.from?.id;
      if (!Number.isSafeInteger(userId) || userId <= 0 ||
          callback.message?.chat?.type !== 'private' || callback.message.chat.id !== userId) {
        await telegram.answerCallbackQuery(callback.id, 'Доступ запрещён.');
        return;
      }

      const match = typeof callback.data === 'string'
        ? callback.data.match(/^preview:(confirm|reject):([0-9a-f]{24})$/)
        : null;
      if (store) {
        const confirmation = match?.[1] === 'confirm' ? store.telegramConfirm(match[2], userId, time, autoEpoch) : null;
        const accepted = confirmation ? confirmation.accepted
          : match && store.telegramDecision(match[2], userId, match[1], time);
        const keyId = accepted && match[1] === 'confirm' ? store.getSignalKey(match[2]) : null;
        if (accepted && match[1] === 'confirm' && keyId !== '1' && keyId !== '2') {
          throw new Error('Не удалось определить ключ UPSCALE для подтверждённой заявки.');
        }
        const keyLabel = keyId ? ` UPSCALE ${keyId}` : '';
        const text = !accepted ? 'Сигнал недоступен или уже обработан.'
          : match[1] === 'confirm' && confirmation.token && autoApprove
            ? `Заявка подтверждена для${keyLabel}. Проверяется автоотправка на демо-счёт.`
          : match[1] === 'confirm' ? `Заявка отправлена на сайт для${keyLabel}. Ордер не создан.`
            : 'Сигнал отклонён. Ордер не создан.';
        if (accepted && confirmation?.token && autoApprove) {
          const startedAt = monotonicNow();
          try {
            await telegram.answerCallbackQuery(callback.id, text);
          } catch (error) {
            console.error('Не удалось подтвердить нажатие в Telegram:', error.message);
          }
          let result;
          try {
            result = await autoApprove(match[2], confirmation.token);
          } catch (error) {
            console.error('Ошибка автоотправки заявки:', error.message);
            await telegram.sendMessage(userId, `Автоотправка для${keyLabel} не подтверждена: ${error.message} Проверьте заявку на сайте и ордера на демо-счёте.`);
            return;
          }
          const elapsedSeconds = ((monotonicNow() - startedAt) / 1000).toFixed(2);
          await telegram.sendMessage(userId, `Ордер отправлен на демо-счёт UPSCALE ${keyId}. Статус UPSACEL: ${result.orderStatus}. От получения нажатия ботом до ответа UPSACEL: ${elapsedSeconds} с.`);
        } else if (accepted) {
          await telegram.answerCallbackQuery(callback.id, text);
          await telegram.sendMessage(userId, text);
        } else {
          await telegram.answerCallbackQuery(callback.id, text);
        }
        return;
      }
      const item = match && pending.get(match[2]);
      if (!item || item.userId !== userId || item.used) {
        await telegram.answerCallbackQuery(callback.id, 'Сигнал недоступен или уже обработан.');
        return;
      }
      item.used = true;
      const text = match[1] === 'confirm'
        ? 'Тестовое подтверждение принято. Ордер не создан.'
        : 'Сигнал отклонён. Ордер не создан.';
      await telegram.answerCallbackQuery(callback.id, text);
      await telegram.sendMessage(userId, text);
      return;
    }

    const message = update.message;
    const userId = message?.from?.id;
    if (!message || !Number.isSafeInteger(userId) || userId <= 0 ||
        message.chat?.type !== 'private' || message.chat.id !== userId) {
      return;
    }

    if (message.text === '/start') {
      await telegram.sendMessage(message.chat.id, store
        ? 'Перешлите сигнал BTCUSDT. После подтверждения заявка появится на сайте и может автоматически отправиться на демо-счёт.'
        : 'Перешлите сигнал BTCUSDT. Доступен только предпросмотр: заявки не создаются.');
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

    if (store) {
      const result = store.create(userId, signal, time);
      if (result.error) {
        await telegram.sendMessage(message.chat.id, result.error);
        return;
      }
      const replyMarkup = {
        inline_keyboard: [[
          { text: 'Передать заявку на сайт', callback_data: `preview:confirm:${result.id}` },
          { text: 'Отклонить', callback_data: `preview:reject:${result.id}` }
        ]]
      };
      try {
        await telegram.sendMessage(message.chat.id, [
          `Заявка: ${signal.direction} (${signal.symbol}) ${signal.timeframe}`,
          `Сейчас на сайте выбран ключ UPSCALE ${result.keyId}. При нажатии «Передать заявку на сайт» будет использован ключ, выбранный в этот момент.`,
          `ТВХ сигнала: ${signal.entry}; стоп-лосс: ${signal.stop}`,
          'Рыночный вход; плечо 5×; риск при стопе — 1% баланса. Размер и требуемая маржа рассчитываются на сайте по дистанции ТВХ–SL.',
          'После подтверждения заявка может автоматически отправиться на демо-счёт, если включено автоодобрение.'
        ].join('\n'), replyMarkup);
      } catch (error) {
        store.discardUnsent(result.id);
        throw error;
      }
      return;
    }

    const fingerprint = JSON.stringify([
      signal.direction, signal.symbol, signal.timeframe.toLowerCase(), signal.timestamp,
      toFp9(signal.entry).toString(), toFp9(signal.stop).toString()
    ]);
    const userPending = [...pending.values()].filter(item => item.userId === userId);
    if (userPending.some(item => item.fingerprint === fingerprint)) {
      await telegram.sendMessage(message.chat.id, 'Этот сигнал уже обрабатывался в текущем запуске.');
      return;
    }
    if (userPending.length >= MAX_PENDING_PER_USER || pending.size >= MAX_PENDING_TOTAL) {
      await telegram.sendMessage(message.chat.id, 'Слишком много сигналов. Дождитесь истечения срока предыдущих.');
      return;
    }

    const id = randomBytes(12).toString('hex');
    pending.set(id, { userId, fingerprint, expiresAt: signal.timestamp + MAX_SIGNAL_AGE_MS, used: false });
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

export class TelegramApiError extends Error {
  constructor(method, status) {
    super(`Telegram API вернул HTTP ${status} для ${method}.`);
    this.method = method;
    this.status = status;
  }
}

export function isUndeliverableUpdate(error) {
  return error instanceof TelegramApiError &&
    ((error.method === 'sendMessage' && error.status === 403) ||
     (error.method === 'answerCallbackQuery' && error.status === 400));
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

    if (!response.ok) throw new TelegramApiError(method, response.status);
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
    async getUpdates(offset, signal, timeout = 30) {
      const updates = await request('getUpdates', {
        offset,
        timeout,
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
