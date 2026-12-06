# UPSACEL Trading API SDK — Архитектура

## Обзор

SDK предоставляет два уровня абстракции для работы с торговой платформой UPSACEL:

1. **UpscaleClient** — низкоуровневый клиент с полным покрытием API
2. **TradeManager** — высокоуровневый интерфейс для типовых операций

## Структура проекта

```
lib/
  ├── client.js           # UpscaleClient с полным API
  ├── trade-manager.js    # TradeManager для типовых операций
  ├── index.js            # Экспорты всех компонентов
  └── index.test.js       # Юнит-тесты
examples/
  ├── quickstart.js       # Базовый пример использования
  └── trade-manager-example.js  # Пример TradeManager
```

## UpscaleClient — Низкоуровневый клиент

### Назначение
Прямое взаимодействие с UPSACEL API с полным контролем над запросами и обработкой ошибок.

### Особенности

**Аутентификация**
- Bearer-токен через заголовок `Authorization`
- API-ключ передаётся при инициализации

**Идемпотентность**
- Автоматическое добавление `x-idempotency-key` для POST/PATCH/DELETE запросов
- Генерируется с помощью `crypto.randomUUID()`

**Обработка ошибок**
- Расширенные ошибки с `statusCode`, `error`, `message`
- Не выбрасывает исключения на 2xx статусах

**Fixed-Point арифметика**
- `toFp9(value)` — строка/число → BigInt (9 decimals)
- `fromFp9(raw)` — BigInt → строка с 9 знаками после запятой
- Обеспечивает точность при работе с дробными числами

### Эндпоинты

#### Accounts API
```javascript
// Получить все счёта
const accounts = await client.getAccountsWithRiskStatus();

// Получить статус конкретного счёта
const status = await client.getAccountRiskStatus(accountId);

// История эквити
const history = await client.getAccountEquityHistory(accountId, { limit: 100 });

// Торговая статистика
const stats = await client.getAccountStats(accountId);
```

#### Markets API
```javascript
// Получить доступные рынки
const markets = await client.getMarkets(accountId, { limit: 10 });

// Получить конкретный рынок
const market = await client.getMarket(marketId);
```

#### Orders API
```javascript
// Создать ордер (market, limit, stop-loss, trailing stop)
const order = await client.createOrder({
  marketId: 'BTC-USD',
  type: 'market',          // market | limit | stop | take | trailing_stop | stop_market | stop_limit
  direction: 'long',       // long | short
  amount: toFp9('100'),    // резерв в USD
  leverage: toFp9('10'),   // рычаг (10x, 25x и т.д.)
  triggerPrice: toFp9('45000'), // для limit и stop ордеров
});

// Активные ордера
const active = await client.getActiveOrders(accountId);

// История по тикеру
const history = await client.getOrdersHistoryByTicker(accountId, 'BTC-USD');

// Обновить ордер (например, изменить triggerPrice)
const updated = await client.updateOrder(orderId, { triggerPrice: toFp9('46000') });

// Отменить ордер
await client.cancelOrder(orderId);
```

#### Positions API
```javascript
// Активные позиции
const positions = await client.getActivePositions(accountId);

// Информация о позиции
const position = await client.getPosition(positionId);

// История позиции
const events = await client.getPositionHistory(positionId);

// Изменить маржу
await client.changeMargin(positionId, toFp9('200'));

// Закрыть все позиции
await client.closeAllPositions(accountId);
```

## TradeManager — Высокоуровневый интерфейс

### Назначение
Удобные методы для типовых торговых операций с автоматической обработкой числовых значений.

### Преимущества

1. **Автоматическая конвертация чисел** — не нужно помнить о toFp9/fromFp9
2. **Комбинированные операции** — одна функция может выполнить несколько API-запросов
3. **Читаемый API** — методы названы по смыслу операций
4. **Обработка типичных ошибок** — встроенная валидация

### API методы

#### Управление позициями

```javascript
const manager = new TradeManager(apiKey);

// Открыть позицию
await manager.openPosition(accountId, marketId, 'long', 100, 10);

// Закрыть позицию (полностью или частично)
await manager.closePosition(accountId, positionId, 50);  // 50 USD от резерва

// Закрыть все позиции одной командой
await manager.closeAllPositions(accountId);
```

#### Управление маржей

```javascript
// Получить статус риска
const risk = await manager.getRiskStatus(accountId);
console.log(risk.marginRatio);  // 0.5 = 50% использовано

// Изменить маржу позиции
await manager.adjustMargin(positionId, 300);  // новая маржа 300 USD
```

#### Защитные ордера

```javascript
// Stop-loss ордер
await manager.placeStopLoss(positionId, 44000);

// Trailing stop (динамический стоп)
await manager.placeTrailingStop(positionId, 100);  // 100 USD отступ от цены
```

#### Вход по лимиту

```javascript
// Лимитный вход (не выполняется, пока цена не достигнет уровня)
await manager.limitEntry(marketId, 'short', 100, 10, 45000);
```

#### Аналитика

```javascript
// Полная сводка счёта в одном вызове
const summary = await manager.getAccountSummary(accountId);
console.log(summary);
// {
//   accountId: 'acc-123',
//   equity: '1500.500000000',
//   marginRatio: '0.500000000',
//   positionCount: 2,
//   totalVolume: '5000000000000',
//   stats: {
//     pnl: '100.500000000',
//     totalTrades: 42,
//     winRate: '64.29%'
//   }
// }
```

## Fixed-Point арифметика (9 decimals)

### Почему используется?

UPSACEL использует fixed-point представление для избежания ошибок округления при работе с дробными числами.

Все числа хранятся как **BigInt** с 9 знаками после запятой:
- `100.5` → `100500000000n`
- `0.000000001` → `1n`
- `1` → `1000000000n`

### Использование

```javascript
import { toFp9, fromFp9 } from './lib/index.js';

// Строка → BigInt (для API запросов)
const amount = toFp9('100.50');      // 100500000000n
const leverage = toFp9('10');        // 10000000000n

// BigInt → Строка (при получении данных)
const price = fromFp9(45000000000000n);  // "45000.000000000"

// Арифметика (работает с BigInt)
const margin = BigInt(100000000000n);
const half = margin / 2n;             // 50000000000n
console.log(fromFp9(half));           // "50.000000000"
```

## Обработка ошибок

### UpscaleClient

```javascript
try {
  await client.createOrder({ /* ... */ });
} catch (error) {
  console.error(`HTTP ${error.statusCode}`);     // 400, 403, 429 и т.д.
  console.error(`Ошибка: ${error.error}`);       // 'INSUFFICIENT_MARGIN', 'ORDER_REJECTED'
  console.error(`Сообщение: ${error.message}`);  // Описание ошибки
}
```

### Типичные ошибки UPSACEL

- `INSUFFICIENT_MARGIN` — недостаточно маржи
- `POSITION_NOT_FOUND` — позиция не существует
- `INVALID_AMOUNT` — неверная сумма
- `MARKET_CLOSED` — рынок закрыт
- `RATE_LIMIT_EXCEEDED` — превышен лимит запросов

## Лимиты запросов

По умолчанию:
- **GET**: 10 запросов/сек, 60 запросов/мин
- **POST/PATCH/DELETE**: 10 запросов/сек, 60 запросов/мин
- Лимиты считаются **по API-ключу** и **по типу** (чтение/запись)

### Рекомендации

1. Кэшируйте `getMarkets()` результаты (они редко изменяются)
2. Пулируйте запросы для множественных позиций (`getActivePositions` вместо цикла `getPosition`)
3. Используйте `limit` и `offset` при получении истории

## Примеры использования

### Простой торговый бот

```javascript
import { TradeManager } from './lib/index.js';

const manager = new TradeManager(process.env.UPSCALE_API_KEY);

async function tradingLoop() {
  const accounts = await manager.client.getAccountsWithRiskStatus();
  const accountId = accounts[0].accountId;

  while (true) {
    try {
      // Получить сводку
      const summary = await manager.getAccountSummary(accountId);
      console.log(`Эквити: ${summary.equity}`);

      // Проверить позиции
      const positions = await manager.client.getActivePositions(accountId);
      
      // Управлять маржей
      for (const pos of positions) {
        const riskStatus = await manager.getRiskStatus(accountId);
        if (parseFloat(riskStatus.marginRatio) > 0.8) {
          // Если маржа под угрозой, закрыть позицию
          await manager.closePosition(accountId, pos.id);
        }
      }

      await new Promise(r => setTimeout(r, 60000)); // ждать 1 минуту
    } catch (error) {
      console.error('Ошибка:', error.message);
    }
  }
}

tradingLoop();
```

### Скальпинг с stop-loss

```javascript
// Открыть позицию
const order = await manager.openPosition(accountId, marketId, 'long', 100, 25);

// Немедленно поставить stop-loss
await manager.placeStopLoss(order.positionId, 44500);

// Поставить take-profit (лимитный ордер на закрытие)
await manager.client.createOrder({
  positionId: order.positionId,
  type: 'take',
  triggerPrice: toFp9('46000'),
  amount: toFp9('50'),
});
```

## Разработка и расширение

### Добавление нового эндпоинта

```javascript
// В UpscaleClient:
async getNewEndpoint(id, options = {}) {
  const params = new URLSearchParams();
  if (options.limit) params.append('limit', options.limit);
  return this.request('GET', `/v2/endpoint/${id}?${params}`);
}

// В TradeManager (опционально):
async wrapNewEndpoint(accountId) {
  const data = await this.client.getNewEndpoint(accountId);
  return {
    formatted: data.value ? fromFp9(data.value) : '0',
    raw: data
  };
}
```

### Добавление логирования

```javascript
class UpscaleClientWithLogging extends UpscaleClient {
  async request(method, path, body = null, options = {}) {
    console.log(`[${new Date().toISOString()}] ${method} ${path}`);
    const result = await super.request(method, path, body, options);
    console.log(`[${method} ${path}] ✅ OK`);
    return result;
  }
}
```

## Тестирование

Проект включает юнит-тесты:

```bash
npm test
```

Тесты покрывают:
- Fixed-point конвертацию
- Инициализацию клиента
- Валидацию API-ключа
- Базовую функциональность

Для интеграционного тестирования используйте реальный API-ключ в переменной окружения `UPSCALE_API_KEY`.

## Лицензия

MIT
