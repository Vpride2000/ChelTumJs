import 'dotenv/config';
import { createPreviewProcessor, createTelegramClient, isUndeliverableUpdate } from '../lib/telegram-preview.js';
import { openSignalStore } from '../lib/signal-store.js';

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error('Укажите TELEGRAM_BOT_TOKEN в .env.');
  process.exit(1);
}

const telegram = createTelegramClient(token);
const store = openSignalStore();
async function autoApprove(id, token) {
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/signals/${id}/auto-approve`, {
      method: 'POST',
      headers: { 'x-auto-approval-token': token },
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('Сервер не ответил; результат может быть неизвестен.');
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('Сервер вернул некорректный ответ; результат может быть неизвестен.');
  }
  if (!response.ok) throw new Error(result.message || `HTTP ${response.status}`);
  if (result.status !== 'submitted' || typeof result.orderStatus !== 'string') {
    throw new Error('Сервер вернул неполный ответ; результат может быть неизвестен.');
  }
  return result;
}
const processUpdate = createPreviewProcessor(telegram, Date.now, store, autoApprove);
const controller = new AbortController();
process.on('SIGINT', () => controller.abort());
process.on('SIGTERM', () => controller.abort());

let offset = 0;
console.log('Telegram-бот запущен: подтверждённые заявки передаются на сайт и могут отправляться на демо-счёт при включённом автоодобрении.');
while (!controller.signal.aborted) {
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
    const epoch = store.getAutoApprovalToken();
    const queued = await telegram.getUpdates(offset, signal, 0);
    const updates = queued.length ? queued : await telegram.getUpdates(offset, signal);
    for (const update of updates) {
      if (!Number.isSafeInteger(update.update_id)) {
        throw new Error('Telegram API вернул сообщение без корректного update_id.');
      }
      try {
        await processUpdate(update, queued.length ? null : epoch);
      } catch (error) {
        if (!isUndeliverableUpdate(error)) throw error;
        console.error('Не удалось доставить ответ пользователю:', error.message);
      }
      offset = update.update_id + 1;
    }
  } catch (error) {
    if (controller.signal.aborted) break;
    console.error('Ошибка обработки Telegram:', error.message);
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
}
store.close();
