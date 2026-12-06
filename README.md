# UPSACEL Trading API SDK

Полнофункциональный JavaScript SDK для работы с торговой платформой **UPSACEL** через публичный API.

## Возможности

- 🔑 **Аутентификация по API-ключу** через Bearer-токен
- 📊 **Управление счётами** — получение баланса, истории эквити и статистики
- 📍 **Управление позициями** — открытие, закрытие, изменение маржи
- 📋 **Управление ордерами** — рыночные, лимитные, стоп-ордера и trailing stop
- 💱 **Информация о рынках** — получение доступных пар, цен и комиссий
- 🎯 **High-level интерфейс** (TradeManager) для удобного выполнения типовых операций
- 🔢 **Поддержка Fixed-Point арифметики** (9 decimals) UPSACEL

## Установка

```bash
npm install
```

## Быстрый старт

### 1. Получить API-ключ

Создайте API-ключ в приложении UPSACEL или через `POST /user/api-keys`.

### 2. Простой пример (Quickstart)

```javascript
import { UpscaleClient, fromFp9 } from './lib/index.js';

const client = new UpscaleClient('YOUR_API_KEY');

// Загрузить счёта
const accounts = await client.getAccountsWithRiskStatus();
console.log(accounts[0].accountId);

// Загрузить рынки
const markets = await client.getMarkets(accounts[0].accountId);
console.log(markets[0].config.ticker);

// Открыть позицию
const order = await client.createOrder({
  marketId: markets[0].id,
  type: 'market',
  direction: 'long',
  amount: 100,    // резерв в USD
  leverage: 10,   // 10x
});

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

