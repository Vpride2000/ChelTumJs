# UPSACEL Trading Dashboard 🚀

Полнофункциональное веб-приложение для управления торговлей на платформе UPSACEL с поддержкой REST API.

**Статус проекта:** ✅ **Готово к использованию**

## 🌟 Возможности

- 📊 **Real-time Dashboard** - отслеживание позиций и баланса
- 📈 **Account Summary** - статистика торговли и риск-статус
- 🎯 **Position Management** - открытие/закрытие позиций
- 📋 **Order Management** - создание, отмена ордеров
- 🛡️ **Risk Management** - контроль маржи и стоп-лоссов
- 💻 **REST API** - полный API для программного управления
- 🔐 **Secure** - Bearer token аутентификация

## 📋 Требования

- **Node.js** 16.0 или выше
- **UPSACEL API Key** (получить на https://app.upscale.trade)
- Интернет-соединение

## 🚀 Быстрый старт

### 1. Установка зависимостей

```bash
npm install
```

### 2. Настройка конфигурации

Создайте файл `.env` на основе `.env.example`:

```bash
cp .env.example .env
```

Отредактируйте `.env` и добавьте ваш API ключ:

```env
UPSCALE_API_KEY=usk_1_your_api_key_here
PORT=3000
```

Получить API ключ можно в приложении UPSACEL:
1. Перейдите в Settings → API
2. Создайте новый ключ
3. Скопируйте его полностью (начинается с `usk_1_`)

### 3. Проверка конфигурации

```bash
npm run check
```

Скрипт проверит:
- ✓ Наличие файла `.env`
- ✓ Корректность API ключа
- ✓ Установку зависимостей
- ✓ Наличие всех необходимых файлов

### 4. Запуск сервера

```bash
npm run server
```

Сервер запустится на **http://localhost:3000**

**Вывод:**
```
🚀 Trading UI server running at http://localhost:3000
📡 API key configured: Yes ✓
📡 Работа остановлена до включения в дашборде.
```

### 5. Проверка здоровья системы

В отдельном терминале:

```bash
npm run diagnose
```

Это покажет статус всех API endpoints. Для проверки торговых endpoints сначала
нажмите **«СТАРТ»** в дашборде; иначе они ответят HTTP 503.

## 🌐 Доступ к приложению

Откройте браузер и перейдите на:
```
http://localhost:3000
```

Нажмите **«СТАРТ»** в блоке «Аккаунт», чтобы подключиться к UPSACEL.

## 📡 REST API

### Health Check
```bash
curl http://localhost:3000/api/health
```

**Ответ:**
```json
{
  "status": "ok",
  "service": "UPSACEL Trading Dashboard",
  "manager_initialized": false,
  "uptime": 123.456,
  "timestamp": "2026-12-06T18:00:00.000Z"
}
```

До включения работы значение `manager_initialized` равно `false`.

### Account Summary
```bash
curl http://localhost:3000/api/account-summary
```

**Ответ:**
```json
{
  "accountId": "275bc769-2f90-483e-b16d-5ce047d6ba90",
  "equity": "10000.000000000",
  "marginRatio": "0.000000000",
  "positionCount": 0,
  "totalVolume": "0",
  "stats": {
    "pnl": "0.000000000",
    "pnlLastThreeDays": "0.000000000",
    "totalTrades": 0,
    "winRate": "0.00%"
  }
}
```

`stats.pnl` — чистый результат закрытых сделок по статистике UPSACEL; `stats.pnlLastThreeDays` — изменение эквити за последние 72 часа. `marginRatio` — доля использованной маржи относительно эквити, рассчитанная по открытым позициям.

### Позиции
```bash
# Получить все позиции
curl http://localhost:3000/api/positions

# Получить конкретную позицию
curl http://localhost:3000/api/positions/{positionId}
```

### Ордеры
```bash
# Получить все ордеры
curl http://localhost:3000/api/orders

# Создать ордер
curl -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "marketId": "BTC/USD",
    "type": "market",
    "direction": "long",
    "amount": "1000000000000"
  }'

# Отменить ордер
curl -X DELETE http://localhost:3000/api/orders/{orderId}
```

### Риск-статус
```bash
curl http://localhost:3000/api/risk-status
```

## 🔧 Разработка

### Режим с автоперезагрузкой
```bash
npm run dev
```

Сервер будет автоматически перезагружаться при изменении файлов.

### Запуск тестов
```bash
npm test
```

### Проверка кода
```bash
npm run lint
```

## 📁 Структура проекта

```
├── server.js              # Express сервер
├── lib/
│   ├── client.js          # UPSACEL API клиент
│   ├── trade-manager.js   # Высокоуровневый интерфейс
│   └── ...
├── public/
│   ├── index.html         # HTML интерфейс
│   ├── app.js             # JavaScript приложение
│   ├── style.css          # Стили
│   └── ...
├── scripts/
│   ├── check-config.js    # Проверка конфигурации
│   ├── diagnostics.js     # Диагностика системы
│   └── ...
├── examples/
│   └── quickstart.js      # Пример использования
├── .env.example           # Шаблон конфигурации
├── package.json
└── README.md
```

## 🐛 Решение проблем

### Ошибка: "UPSCALE_API_KEY is not set"
```
❌ UPSCALE_API_KEY is not set in .env file

Решение:
1. Убедитесь, что файл .env существует
2. Добавьте ваш API ключ:
   UPSCALE_API_KEY=usk_1_your_key_here
3. Перезапустите сервер
```

### Ошибка: "Jwt token verification failed"
```
❌ Invalid or expired API key

Решение:
1. Проверьте формат API ключа (должен начинаться с usk_1_)
2. Убедитесь, что ключ не истёк
3. Получите новый ключ в приложении UPSACEL
4. Обновите .env файл
```

### Сервер не запускается

```bash
# 1. Проверьте конфигурацию
npm run check

# 2. Запустите диагностику (если сервер работает)
npm run diagnose

# 3. Проверьте логи консоли на ошибки
npm run server
```

### Эндпоинты возвращают 500 ошибок

1. Проверьте консоль сервера на ошибки
2. Убедитесь, что API ключ валидный
3. Проверьте интернет-соединение
4. Убедитесь, что UPSACEL API доступен

## 📚 Документация

- [UPSACEL API Docs](https://docs.upscale.trade/ru/developers)
- [Architecture](./ARCHITECTURE.md)
- [Commands Reference](./COMMANDS.md)
- [Web Interface Guide](./WEB_INTERFACE.md)

## 🔐 Безопасность

- API ключи хранятся в локальном файле `.env`
- **Никогда** не коммитьте `.env` файл в репозиторий
- Используйте переменные окружения в production
- Генерируйте новые ключи регулярно
- Удаляйте неиспользуемые ключи

## 📝 Лицензия

MIT License - см. LICENSE файл для деталей

## 🤝 Поддержка

Если у вас есть вопросы или проблемы:

1. Проверьте [документацию UPSACEL](https://docs.upscale.trade)
2. Запустите `npm run check` и `npm run diagnose`
3. Проверьте логи консоли
4. Создайте issue в репозитории

## 🚀 Следующие шаги

- [ ] Добавить WebSocket для real-time обновлений
- [ ] Расширить функциональность управления ордерами
- [ ] Добавить сохранение истории в БД
- [ ] Импортировать торговые стратегии
- [ ] Добавить уведомления о событиях

---

**Версия:** 1.0.0  
**Последнее обновление:** 2026-12-06  
**Статус:** ✅ Работает
