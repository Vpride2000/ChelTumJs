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

## Компоненты

### UpscaleClient — низкоуровневый клиент

Прямое взаимодействие с API UPSACEL для полного контроля.

- **Accounts**: `getAccountsWithRiskStatus()`, `getAccountRiskStatus(accountId)`, `getAccountStats(accountId)`
- **Markets**: `getMarkets(accountId, options)`, `getMarket(id)`
- **Orders**: `createOrder(order)`, `getActiveOrders(accountId)`, `cancelOrder(orderId)`, `updateOrder(orderId, updates)`
- **Positions**: `getActivePositions(accountId)`, `getPosition(positionId)`, `changeMargin(positionId, margin)`, `closeAllPositions(accountId)`

### TradeManager — высокоуровневый интерфейс

Удобные методы для типовых операций:

- `openPosition(accountId, marketId, direction, reserve, leverage)`
- `closePosition(accountId, positionId, amount?)`
- `placeStopLoss(positionId, stopPrice)`
- `placeTrailingStop(positionId, trailingDistance)`
- `getAccountSummary(accountId)` — сводка со всеми данными

## Быстрый старт

### 1. Получить API-ключ

Создайте API-ключ в приложении UPSACEL.

### 2. Простой пример

```javascript
import { UpscaleClient } from './lib/index.js';

const client = new UpscaleClient('YOUR_API_KEY');

// Загрузить счёта
const accounts = await client.getAccountsWithRiskStatus();
const account = accounts[0];

// Загрузить рынки
const markets = await client.getMarkets(account.accountId);

// Открыть позицию
await client.createOrder({
  marketId: markets[0].id,
  type: 'market',
  direction: 'long',
  amount: 100,    // резерв в USD
  leverage: 10,   // 10x
});
```

```bash
UPSCALE_API_KEY=your_key npm start
```

### 3. High-level интерфейс

```javascript
import { TradeManager } from './lib/index.js';

const manager = new TradeManager('YOUR_API_KEY');

// Получить сводку счёта
const summary = await manager.getAccountSummary(accountId);
console.log(summary); // { equity, marginRatio, positionCount, stats }

// Операции
await manager.openPosition(accountId, marketId, 'long', 100, 10);
await manager.closeAllPositions(accountId);
await manager.placeStopLoss(positionId, 45000);
```

## Работа с числами

UPSAEL использует fixed-point арифметику с 9 знаками:

```javascript
import { toFp9, fromFp9 } from './lib/index.js';

const fp = toFp9('100.5');              // 100500000000n
const str = fromFp9(100500000000n);    // "100.500000000"
```

## Тестирование

```bash
npm test
```

## Файлы проекта

- `lib/client.js` — UpscaleClient с полным API
- `lib/trade-manager.js` — TradeManager для типовых операций
- `examples/quickstart.js` — базовый пример
- `examples/trade-manager-example.js` — пример с TradeManager

## Документация

- [UPSACEL API Docs](https://docs.upscale.trade/ru/developers)

## Лицензия

MIT
