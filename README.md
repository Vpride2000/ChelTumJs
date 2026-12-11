# UPSACEL Trading API SDK + Web Dashboard

Полнофункциональный JavaScript SDK для работы с торговой платформой **UPSACEL** + готовый веб-интерфейс для управления торговлей.

## Возможности

### SDK
- 🔑 **Аутентификация по API-ключу** через Bearer-токен
- 📊 **Управление счётами** — получение баланса, истории эквити и статистики
- 📍 **Управление позициями** — открытие, закрытие, изменение маржи
- 📋 **Управление ордерами** — рыночные, лимитные, стоп-ордера и trailing stop
- 💱 **Информация о рынках** — получение доступных пар, цен и комиссий
- 🎯 **High-level интерфейс** (TradeManager) для удобного выполнения типовых операций
- 🔢 **Поддержка Fixed-Point арифметики** (9 decimals) UPSACEL

### Web Dashboard
- 📊 **Дашборд** с информацией о балансе, PnL и статусе риска
- 📈 **Управление позициями** — открыть, закрыть, установить stop-loss
- 📋 **Управление ордерами** — создавать и отменять ордера разных типов
- 🔄 **Автообновление** данных каждые 30 секунд
- 📱 **Адаптивный дизайн** для рабочего стола, планшета и мобильного телефона
- 🎨 **Современный интерфейс** с dark-mode темой

## Установка

```bash
npm install
```

## Быстрый старт

### Вариант 1: Запуск Web Dashboard

```bash
# 1. Создайте .env файл
echo "UPSCALE_API_KEY=your_api_key_here" > .env

# 2. Запустите сервер
npm run server

# 3. Откройте браузер
# http://localhost:3000
```

[📖 Полная документация Web Dashboard](./WEB_INTERFACE.md)

### Предпросмотр сигналов Telegram

Можно вручную пересылать разрешённые к пересылке сигналы BTCUSDT своему
Telegram-боту. Сейчас бот только проверяет формат и показывает предпросмотр:
он **не открывает сделки** и не подключается к торговому API.
В дашборде раздел «Настройка обработки сигналов» показывает текущие правила и
отдельно отмечает запланированные ограничения; изменять настройки там нельзя.

1. Создайте своего бота через [BotFather](https://t.me/BotFather).
2. Укажите его токен в `.env` как `TELEGRAM_BOT_TOKEN`. Не отправляйте токен
   в чат и не добавляйте `.env` в Git.
3. Выполните `npm run telegram:identify` и отправьте `/start` своему боту из
   личного чата. Проверьте, что показан ваш аккаунт, и укажите полученный
   числовой ID в `.env` как `TELEGRAM_ALLOWED_USER_ID`. Не запускайте
   определение ID одновременно с ботом предпросмотра.
4. Выполните `npm run telegram:preview` и отправьте боту `/start`. Сообщения
   принимаются только от указанного пользователя в его личном чате с ботом.
5. Перешлите сигнал вида и при желании нажмите тестовую кнопку подтверждения:

   ```text
   🟢 LONG BTCUSDT 15m
   16.10.2026 21:15 МСК
   ТВХ: 81283.2 | SL: 80680.9
   ```

Это пример формата: сигнал с указанным временем должен быть не старше
24 часов и не из будущего. Таймфрейм `15m` не определяет срок действия.
Бот также читает текстовую подпись к изображению, но не распознаёт текст,
написанный на самой картинке.
Выключение процесса останавливает бота; он не запускается автоматически.
Рынок BTCUSDT источника может отличаться по цене от BTC в UPSACEL.
Подтверждения и проверка повторов сохраняются только до перезапуска бота.

### Вариант 2: Использование SDK в коде

```javascript
import { UpscaleClient, TradeManager, fromFp9 } from './lib/index.js';

const manager = new TradeManager('YOUR_API_KEY');

// Получить информацию об аккаунте
const summary = await manager.getAccountSummary();
console.log(summary.balance);

// Открыть позицию
const order = await manager.openPosition({
  ticker: 'BTC/USD',
  side: 'long',
  quantity: '0.5',
  leverage: '2'
});

// Закрыть позицию
await manager.closePosition('BTC/USD');
```

// Закрыть позицию
await client.createOrder({
  positionId: order.positionId,
  type: 'take',
  triggerPrice: 0,
  amount: order.size,
});
```

```bash
UPSCALE_API_KEY=your_key npm start
```

### 3. High-level интерфейс (TradeManager)

```javascript
import { TradeManager } from './lib/index.js';

const manager = new TradeManager('YOUR_API_KEY');

// Получить сводку счёта
const summary = await manager.getAccountSummary(accountId);
console.log(summary); // { equity, marginRatio, positionCount, stats }

// Открыть позицию
await manager.openPosition(accountId, marketId, 'long', 100, 10);

// Закрыть все позиции одной командой
await manager.closeAllPositions(accountId);

// Поместить stop-loss
await manager.placeStopLoss(positionId, 45000);

// Поместить trailing stop
await manager.placeTrailingStop(positionId, 100);
```

## API Компоненты

### UpscaleClient

Низкоуровневый клиент для прямого взаимодействия с API UPSACEL.

#### Accounts API
- `getAccountsWithRiskStatus()` — все счёта текущего юзера
- `getAccountRiskStatus(accountId)` — статус конкретного счёта
- `getAccountsRiskStatus()` — статус всех счётов
- `getAccountEquityHistory(accountId, options)` — история эквити
- `getAccountStats(accountId)` — торговая статистика
- `getAccountsEvents(options)` — события счётов

#### Markets API
- `getMarkets(accountId, options)` — доступные рынки для счёта
- `getMarket(id)` — информация о конкретном рынке

#### Orders API
- `createOrder(order)` — создать ордер
- `getActiveOrders(accountId, options)` — активные ордера
- `getActiveOrdersByTicker(accountId, ticker, options)` — по тикеру
- `getOrdersHistoryByTicker(accountId, ticker, options)` — история ордеров
- `updateOrder(orderId, updates)` — изменить ордер
- `cancelOrder(orderId)` — отменить ордер
- `closeAllOrders(accountId)` — закрыть все ордера

#### Positions API
- `getActivePositions(accountId, options)` — активные позиции
- `getPosition(positionId)` — информация о позиции
- `getPositionHistory(positionId, options)` — история событий позиции
- `getPositionsPortfolioHistory(accountId, options)` — история портфеля
- `getActivePositionsByTicker(accountId, ticker, options)` — по тикеру
- `getPositionsHistoryByTicker(accountId, ticker, options)` — история по тикеру
- `getOpenNotionalByTicker(accountId, ticker)` — открытая стоимость
- `getScalpingCoefficient(accountId, ticker)` — коэффициент скальпинга
- `changeMargin(positionId, margin)` — изменить маржу
- `closeAllPositions(accountId)` — закрыть все позиции

#### User API
- `createApiKey(options)` — создать новый API-ключ

### TradeManager

Высокоуровневый интерфейс для типовых операций.

- `openPosition(accountId, marketId, direction, reserve, leverage)` — открыть позицию
- `closePosition(accountId, positionId, amount?)` — закрыть позицию
- `closeAllPositions(accountId)` — закрыть все позиции
- `getRiskStatus(accountId)` — получить статус риска
- `adjustMargin(positionId, newMargin)` — изменить маржу
- `limitEntry(marketId, direction, reserve, leverage, limitPrice)` — лимитный вход
- `placeStopLoss(positionId, stopPrice)` — stop-loss ордер
- `placeTrailingStop(positionId, trailingDistance)` — trailing stop
- `getAccountSummary(accountId)` — сводка счёта (читаемые значения)

## Работа с числами (Fixed-Point 9 decimals)

UPSACEL использует fixed-point арифметику с 9 знаками после запятой.

```javascript
import { toFp9, fromFp9 } from './lib/index.js';

// Строка → BigInt
const fp = toFp9('100.5');       // 100500000000n
const fp2 = toFp9(100.5);        // 100500000000n

// BigInt → Строка
const str = fromFp9(100500000000n);  // "100.500000000"
```

## Тестирование

```bash
npm test
```

GitHub Actions автоматически запускает тесты и проверку синтаксиса при push и создании pull request. Workflow можно запустить вручную на вкладке **Actions** репозитория.

[Инструкция по развёртыванию на VPS Ubuntu](./VPS_DEPLOY.md)

Юнит-тесты покрывают:
- Fixed-point конвертацию (toFp9, fromFp9)
- Инициализацию клиента и менеджера
- Валидацию API-ключа

## Лимиты запросов

По умолчанию (см. документацию UPSACEL):
- **GET запросы**: 10 в секунду, 60 в минуту
- **Остальные (POST, PATCH, DELETE)**: 10 в секунду, 60 в минуту
- Лимиты считаются **по API-ключу** и **по типу** (чтение/запись)

## Обработка ошибок

```javascript
try {
  await client.createOrder({ /* ... */ });
} catch (error) {
  console.error(error.statusCode);  // HTTP статус
  console.error(error.error);       // Код ошибки UPSACEL
  console.error(error.message);     // Описание
}
```

## Примеры

- [quickstart.js](./examples/quickstart.js) — базовый пример
- [trade-manager-example.js](./examples/trade-manager-example.js) — использование TradeManager

## Запуск примеров

```bash
# Быстрый старт
UPSCALE_API_KEY=your_key npm start

# TradeManager пример
UPSCALE_API_KEY=your_key node examples/trade-manager-example.js
```

## Документация

- [UPSACEL API Docs](https://docs.upscale.trade/ru/developers)
- [Описание эндпоинтов](https://docs.upscale.trade/ru/developers/operations)

## Лицензия

MIT

