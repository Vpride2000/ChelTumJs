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
const processUpdate = createPreviewProcessor(telegram, Date.now, store);
const controller = new AbortController();
process.on('SIGINT', () => controller.abort());
process.on('SIGTERM', () => controller.abort());

let offset = 0;
console.log('Telegram-бот запущен: подтверждённые заявки передаются на сайт. Ордера не создаются.');
while (!controller.signal.aborted) {
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
    const updates = await telegram.getUpdates(offset, signal);
    for (const update of updates) {
      if (!Number.isSafeInteger(update.update_id)) {
        throw new Error('Telegram API вернул сообщение без корректного update_id.');
      }
      store.close();
      try {
        await processUpdate(update);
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
