import 'dotenv/config';
import { createPreviewProcessor, createTelegramClient } from '../lib/telegram-preview.js';

const token = process.env.TELEGRAM_BOT_TOKEN;
const userIdText = process.env.TELEGRAM_ALLOWED_USER_ID;
if (!token || !/^[1-9]\d*$/.test(userIdText || '') || !Number.isSafeInteger(Number(userIdText))) {
  console.error('Укажите TELEGRAM_BOT_TOKEN и числовой TELEGRAM_ALLOWED_USER_ID в .env.');
  process.exit(1);
}

const allowedUserId = Number(userIdText);
const telegram = createTelegramClient(token);
const processUpdate = createPreviewProcessor(allowedUserId, telegram);
const controller = new AbortController();
process.on('SIGINT', () => controller.abort());
process.on('SIGTERM', () => controller.abort());

let offset = 0;
console.log('Telegram-бот запущен в режиме наблюдения. Торговые заявки отключены.');
while (!controller.signal.aborted) {
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
    const updates = await telegram.getUpdates(offset, signal);
    for (const update of updates) {
      if (!Number.isSafeInteger(update.update_id)) {
        throw new Error('Telegram API вернул сообщение без корректного update_id.');
      }
      await processUpdate(update);
      offset = update.update_id + 1;
    }
  } catch (error) {
    if (controller.signal.aborted) break;
    console.error('Ошибка обработки Telegram:', error.message);
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
}
