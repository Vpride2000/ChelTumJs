import { toFp9 } from './client.js';

const SIGNAL_PATTERN = /^\s*(?:(🟢|🔴)\s*)?(LONG|SHORT)\s+(BTCUSDT)\s+([1-9]\d{0,3}[mhd])\s*\r?\n\s*(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})\s+МСК\s*\r?\n\s*ТВХ:\s*(\d{1,15}(?:\.\d{1,9})?)\s*\|\s*SL:\s*(\d{1,15}(?:\.\d{1,9})?)\s*$/iu;
export const MAX_SIGNAL_AGE_MS = 24 * 60 * 60 * 1000;
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;

export class SignalError extends Error {}

export function parseTelegramSignal(text, now = Date.now()) {
  const match = typeof text === 'string' ? text.match(SIGNAL_PATTERN) : null;
  if (!match) {
    throw new SignalError('Не удалось разобрать сигнал. Нужны направление, BTCUSDT, время МСК, ТВХ и SL.');
  }

  const [, marker, rawDirection, symbol, timeframe, day, month, year, hour, minute, entry, stop] = match;
  const direction = rawDirection.toUpperCase();
  if ((marker === '🟢' && direction !== 'LONG') || (marker === '🔴' && direction !== 'SHORT')) {
    throw new SignalError('Цвет сигнала не соответствует направлению.');
  }

  const parts = [year, month, day, hour, minute].map(Number);
  const [y, m, d, h, min] = parts;
  if (y < 2000) throw new SignalError('Некорректная дата сигнала.');
  const timestamp = Date.UTC(y, m - 1, d, h, min) - MOSCOW_OFFSET_MS;
  const date = new Date(timestamp + MOSCOW_OFFSET_MS);
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 ||
      date.getUTCDate() !== d || date.getUTCHours() !== h || date.getUTCMinutes() !== min) {
    throw new SignalError('Некорректная дата сигнала.');
  }
  if (timestamp > now) throw new SignalError('Время сигнала находится в будущем.');
  if (now - timestamp > MAX_SIGNAL_AGE_MS) throw new SignalError('Сигнал старше 24 часов.');

  const entryValue = toFp9(entry);
  const stopValue = toFp9(stop);
  if (entryValue <= 0n || stopValue <= 0n ||
      (direction === 'LONG' && stopValue >= entryValue) ||
      (direction === 'SHORT' && stopValue <= entryValue)) {
    throw new SignalError('Некорректные цены входа или стоп-лосса для направления сигнала.');
  }

  return { direction, symbol: symbol.toUpperCase(), timeframe, timestamp, entry, stop };
}

export function formatSignalPreview(signal) {
  return [
    'Режим наблюдения: сделка не создаётся.',
    `Сигнал: ${signal.direction} ${signal.symbol} ${signal.timeframe}`,
    `Лимитный вход: ${signal.entry}`,
    `Стоп-лосс: ${signal.stop}`,
    'BTCUSDT в сигнале и рынок BTC в UPSACEL могут иметь разные цены.',
    'Подтверждение ниже тестовое: оно не создаёт ордер и не проверяет счёт.'
  ].join('\n');
}
