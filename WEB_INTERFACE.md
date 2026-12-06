# UPSACEL Trading Dashboard - Web Interface

## 🎯 Обзор

Полнофункциональная веб-панель для управления торговлей на бирже UPSACEL с использованием Trading API SDK.

**Основные возможности:**
- 📊 Просмотр баланса, PnL и статуса риска в реальном времени
- 📈 Управление открытыми позициями (открыть, закрыть)
- 🛑 Установка Stop-Loss и Take-Profit ордеров
- 📋 Создание и отмена ордеров различных типов
- 📱 Адаптивный дизайн (рабочий стол, планшет, мобильный)
- 🔒 Безопасное хранение API ключей на серверной части

---

## 🚀 Быстрый старт

### 1. Установка зависимостей
```bash
npm install
```

### 2. Настройка переменных окружения

Создайте файл `.env` в корне проекта:

```bash
UPSCALE_API_KEY=your_api_key_here
PORT=3000
```

**Получение API ключа:**
- Зайдите в приложение UPSACEL
- Перейдите в Settings → API Keys
- Создайте новый ключ и скопируйте его

### 3. Запуск сервера

```bash
npm run server
```

или для разработки с автоперезагрузкой:

```bash
npm run dev
```

### 4. Откройте в браузере

```
http://localhost:3000
```

---

## 📁 Структура проекта

```
ChelTumJs/
├── server.js                 # Express сервер с API endpoints
├── package.json              # Зависимости проекта
├── lib/
│   ├── client.js            # UpscaleClient - низкоуровневый API
│   ├── trade-manager.js     # TradeManager - высокоуровневый интерфейс
│   └── index.js             # Экспорт SDK
├── public/
│   ├── index.html           # HTML интерфейс
│   ├── app.js               # JavaScript логика фронтенда
│   └── style.css            # Стили
└── examples/
    ├── quickstart.js
    └── trade-manager-example.js
```

---

## 🔧 API endpoints

### Account & Summary

#### GET `/api/account-summary`
Получить общую информацию об аккаунте.

**Ответ:**
```json
{
  "balance": "10000.50",
  "pnl": "150.75",
  "riskRatio": 0.25,
  "positions": [...]
}
```

#### GET `/api/risk-status`
Получить статус риска по аккаунту.

---

### Positions

#### GET `/api/positions`
Получить все открытые позиции.

**Ответ:**
```json
[
  {
    "ticker": "BTC/USD",
    "side": "long",
    "quantity": "0.5",
    "entryPrice": "45000.00",
    "currentPrice": "45500.00",
    "pnl": "250.00",
    "roi": 0.0556,
    "leverage": "2"
  }
]
```

#### GET `/api/positions/:ticker`
Получить позицию по конкретному тикеру.

#### POST `/api/positions/open`
Открыть новую позицию.

**Параметры:**
```json
{
  "ticker": "BTC/USD",
  "side": "long",
  "quantity": "0.5",
  "leverage": "2"
}
```

#### POST `/api/positions/close/:ticker`
Закрыть позицию по тикеру.

#### POST `/api/positions/close-all`
Закрыть все позиции одновременно.

---

### Orders

#### GET `/api/orders`
Получить все активные ордеры.

#### POST `/api/orders`
Создать новый ордер.

**Параметры:**
```json
{
  "ticker": "BTC/USD",
  "orderType": "limit",
  "side": "long",
  "quantity": "0.5",
  "price": "44000.00",
  "leverage": "1"
}
```

**Поддерживаемые типы ордеров:**
- `market` - рыночный ордер
- `limit` - лимитный ордер
- `stop` - стоп-ордер
- `stop_market` - стоп-рыночный
- `trailing_stop` - трейлинг-стоп

#### DELETE `/api/orders/:orderId`
Отменить ордер по ID.

#### POST `/api/orders/stop-loss`
Установить Stop-Loss для позиции.

**Параметры:**
```json
{
  "ticker": "BTC/USD",
  "price": "44000.00"
}
```

---

### Markets

#### GET `/api/markets`
Получить информацию о всех доступных рынках.

---

### History

#### GET `/api/history/positions`
Получить историю всех позиций.

#### GET `/api/history/positions/:ticker`
Получить историю позиций по конкретному тикеру.

---

## 🎨 Web Interface Components

### 1. Summary Section
Показывает ключевые метрики:
- **Баланс** - текущий баланс аккаунта
- **PnL** - прибыль/убыток (green/red)
- **Коэффициент риска** - соотношение risk/balance
- **Открытые позиции** - количество активных позиций

### 2. Positions List
Таблица открытых позиций с:
- Направление (Long/Short)
- Количество и цена входа
- Текущая цена и PnL
- ROI процент
- Кнопки для установки Stop-Loss и закрытия

### 3. Open Position Form
Форма для быстрого открытия позиции:
- Выбор тикера (BTC/USD, ETH/USD и т.д.)
- Выбор направления (Long/Short)
- Ввод количества
- Ввод плеча (по умолчанию 1)

### 4. Orders Section
Список активных ордеров с информацией:
- Тип и направление ордера
- Статус (pending, partially filled и т.д.)
- Количество и цена
- Кнопка отмены

### 5. Create Order Form
Расширенная форма для создания ордеров:
- Тип ордера (market, limit, stop и т.д.)
- Параметры ордера
- Опциональная цена для лимитных ордеров

### 6. Markets Info
Список доступных рынков с информацией:
- Текущая цена
- High/Low за период
- Объем торговли

---

## 🔐 Security

### API Key Management
- API ключ хранится в переменной окружения `.env`
- Никогда не передается клиенту
- Используется только на серверной части для запросов к UPSACEL

### Request Authentication
- Все запросы к UPSACEL API включают `Authorization: Bearer <KEY>` заголовок
- Каждый POST/PATCH/DELETE запрос включает `x-idempotency-key` для предотвращения дубликатов

### CORS
По умолчанию не установлена, так как фронтенд и бэкенд на одном сервере.

---

## 📊 Real-time Updates

Dashboard автоматически обновляет данные:
- **Каждые 5 секунд** - проверка соединения
- **Каждые 30 секунд** - обновление позиций, ордеров и маркетов
- **При действии пользователя** - немедленное обновление

---

## 🛠️ Development

### Запуск в режиме разработки с авто-перезагрузкой
```bash
npm run dev
```

### Lint кода
```bash
npm run lint
```

### Запуск тестов
```bash
npm test
```

---

## 🐛 Troubleshooting

### "Connection Error" при запуске
1. Проверьте наличие файла `.env` с `UPSCALE_API_KEY`
2. Убедитесь, что API ключ валидный
3. Проверьте интернет соединение

### Позиции не обновляются
1. Нажмите кнопку "Обновить" вручную
2. Проверьте консоль браузера на ошибки (F12)
3. Перезагрузите страницу

### "Missing API key" при открытии позиции
1. Убедитесь, что `UPSCALE_API_KEY` установлен в `.env`
2. Перезагрузите сервер: `npm run server`

### Ордер не создается
1. Проверьте корректность тикера (например, "BTC/USD")
2. Убедитесь, что у вас достаточно баланса
3. Проверьте лимиты ставок по конкретному инструменту

---

## 📱 Mobile Support

Dashboard полностью адаптирован для мобильных устройств:
- **Планшет (768px)** - двухколонная сетка
- **Мобильный (480px)** - однострочный формат
- **Touch-friendly** кнопки и элементы управления

---

## 🚀 Production Deployment

### Используя PM2
```bash
npm install -g pm2

pm2 start server.js --name "trading-dashboard"
pm2 save
pm2 startup
```

### Используя Docker
```dockerfile
FROM node:18-alpine

WORKDIR /app
COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000
CMD ["npm", "run", "server"]
```

### Используя Nginx (обратный прокси)
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

---

## 📚 Additional Resources

- [UPSACEL API Documentation](https://docs.upscale.trade/ru/developers)
- [SDK Architecture Guide](./ARCHITECTURE.md)
- [Quick Start Examples](./examples/)

---

## 📝 License

MIT
