import 'dotenv/config';
import { createTelegramClient } from '../lib/telegram-preview.js';

if (!process.env.TELEGRAM_BOT_TOKEN) {
  console.error('Укажите TELEGRAM_BOT_TOKEN в .env.');
  process.exit(1);
}

const telegram = createTelegramClient(process.env.TELEGRAM_BOT_TOKEN);
let offset = 0;
console.log('Отправьте /start своему боту из личного чата. Завершение: Ctrl+C.');

while (true) {
  let updates;
  try {
    updates = await telegram.getUpdates(offset, AbortSignal.timeout(45000));
  } catch (error) {
    console.error('Ошибка получения сообщений Telegram:', error.message);
    process.exit(1);
  }
  for (const update of updates) {
    if (!Number.isSafeInteger(update.update_id)) {
      console.error('Telegram API вернул сообщение без корректного update_id.');
      process.exit(1);
    }
    offset = update.update_id + 1;
    const message = update.message;
    if (message?.chat?.type === 'private' && message.text === '/start' &&
        Number.isSafeInteger(message.from?.id) && message.from.id === message.chat.id) {
      console.log(`Telegram user ID: ${message.from.id}`);
      console.log(`Пользователь: ${message.from.username ? '@' + message.from.username : message.from.first_name}`);
      console.log('Проверьте, что это ваш аккаунт, прежде чем добавить ID в .env.');
      process.exit(0);
    }
  }
}
