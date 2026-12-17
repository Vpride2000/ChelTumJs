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
- 📈 **Управление позициями** — просмотр и закрытие
- 📋 **Управление ордерами** — просмотр и отмена
- 📜 **Закрытые ордера BTC** — история исполнения и отмены за текущую фазу счёта
- 🔄 **Автообновление** данных каждые 30 секунд
- 💬 **Сообщения** — постоянно видимый журнал с кнопкой очистки; история сбрасывается при перезагрузке страницы
- 📱 **Адаптивный дизайн** для рабочего стола, планшета и мобильного телефона
- 🎨 **Современный интерфейс** с dark-mode темой

Формы открытия позиции и создания ордера скрыты, но их код и серверные
API-маршруты сохранены. Скрытие форм не ограничивает доступ к API.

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

### Заявки по сигналам Telegram

Можно вручную пересылать разрешённые к пересылке сигналы BTCUSDT своему
Telegram-боту. Подтверждённые в боте заявки появляются на сайте. После расчёта
и отдельного подтверждения сайт отправляет рыночный ордер со стоп-лоссом на
демо-счёт. При включённом «Автоодобрении» подтверждение на сайте не требуется.
Ключ UPSCALE для заявки определяется по выбору на сайте в момент нажатия
«Передать заявку на сайт» в Telegram; бот сообщает, на какой ключ она направлена.
Бот обращается к локальному серверу, но не подключается к торговому API. Для расчёта используется
текущий баланс единственного активного демо-счёта с API trading: риск при стопе составляет 1% баланса.
Объём BTC рассчитывается как денежный риск, делённый на дистанцию ТВХ–SL;
номинал позиции — объём BTC, умноженный на ТВХ, требуемая маржа при плече 5× —
номинал, делённый на 5. ТВХ служит ориентиром для рыночного входа, поэтому
проскальзывание, комиссии и другие расходы могут изменить фактический убыток и маржу.
К открывающему ордеру также передаётся Take Profit на расстоянии двух дистанций SL
от ТВХ: выше ТВХ для LONG и ниже для SHORT.
При автоодобрении бот также показывает время от получения подтверждения до ответа UPSACEL об ордере.
При изменении баланса
между расчётом и одобрением потребуется повторить расчёт.
Индексная цена берётся с единственного рынка с базовым активом BTC и валютой
котировки USD; название этого рынка в UPSACEL может отличаться от BTC/USD.

Сайт и бот пока открыты всем: авторизации сайта и ограничения Telegram-пользователей
нет. Любой посетитель сайта может отправлять заявки на демо-счёт и включить
автоодобрение; при включённом автоодобрении любой пользователь бота может
запустить исполнение подтверждённого им сигнала. Другие
торговые API сайта не ограничены демо-счётом. Не открывайте доступ к нему
недоверенным лицам и не используйте ключ с доступом к реальному счёту.
Исполнение по умолчанию выключено. Чтобы разрешить его, установите в окружении
сервера или `.env` значение `SIGNAL_DEMO_EXECUTION_ENABLED=true` и перезапустите
сервер. Для отключения уберите эту настройку и перезапустите сервер.

1. Создайте своего бота через [BotFather](https://t.me/BotFather).
2. Укажите его токен в `.env` как `TELEGRAM_BOT_TOKEN`. Не отправляйте токен
   в чат и не добавляйте `.env` в Git.
3. Выполните `npm run telegram:preview` и отправьте боту `/start`. Бот открыт
   всем пользователям в личных чатах; группы не поддерживаются.
4. Перешлите сигнал и нажмите **«Передать заявку на сайт»**:

   ```text
   🟢 LONG BTCUSDT 15m
   16.10.2026 21:15 МСК
   ТВХ: 81283.2 | SL: 80680.9
   ```

Это пример формата: сигнал с указанным временем должен быть не старше
24 часов и не из будущего. Таймфрейм `15m` не определяет срок действия.
Бот также читает текстовую подпись к изображению, но не распознаёт текст,
написанный на самой картинке.
Локальный запуск нужно повторять вручную; автозапуск на VPS настраивается отдельно.
Рынок BTCUSDT источника может отличаться по цене от BTC в UPSACEL.
Подтвердить сигнал в Telegram может только его автор. Заявки и решения хранятся
в `.data/signals.sqlite` между перезапусками; оба процесса должны использовать
один каталог проекта, Node.js 24 и иметь доступ к базе и её каталогу. Можно
задать одинаковый абсолютный путь через `SIGNAL_DB_PATH` обоим процессам.
Не коммитьте и не публикуйте базу: в ней есть ID отправителей. Повторы
блокируются на время действия сигнала; лимит — 100 ожидающих заявок на
пользователя и 1000 всего. На сайте показываются последние 1000 записей;
старые записи остаются в базе.

На сайте откройте «Заявки из Telegram», нажмите «СТАРТ», затем
«Рассчитать», проверьте заявку и отправьте её или отклоните. Пока работа
выключена, заявки видны без расчёта и не выполняются обращения к UPSACEL.
Переключатель «Отключить чат-бот» приостанавливает обработку сообщений и
нажатий кнопок Telegram-ботом; полученные в этот период обновления не ставятся
в очередь. Переключатель действует, пока запущен процесс
`npm run telegram:preview`, и сохраняется между перезапусками.

Для автоодобрения включите «Работа», разрешите демо-исполнение в окружении
сервера и отметьте «Автоодобрение». Сервер и бот должны работать на одном
компьютере с одинаковым `PORT` (по умолчанию 3000) и общей базой.
Режим выключается при остановке работы или перезапуске сервера. Подтверждения,
полученные при выключенном режиме или недоступном сервере, не ставятся в
очередь автоисполнения: проверьте заявку на сайте и при необходимости одобрите
вручную. Если ответ об автоотправке не получен, сначала проверьте статус заявки
и ордера на демо-счёте: отправка могла состояться.
Подтверждения, накопившиеся в Telegram, пока бот не опрашивал обновления,
обрабатываются только вручную на сайте.
Для рыночного входа ТВХ — только ориентир, а не цена исполнения. Ордер
входа и стоп-лосс передаются одним запросом. Проскальзывание не ограничено;
стоп-лосс не гарантирует цену исполнения. Дополнительные ограничения риска не
применяются. Если результат отправки неизвестен или заявка осталась в состоянии
«Отправляется или требует проверки» после перезапуска, проверьте ордера на
демо-счёте: повторная отправка этой заявки заблокирована.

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

