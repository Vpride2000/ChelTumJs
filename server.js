import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { TradeManager } from './lib/trade-manager.js';
import { openSignalStore } from './lib/signal-store.js';
import { toFp9 } from './lib/client.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Validate API key before starting
if (!process.env.UPSCALE_API_KEY) {
  console.error('❌ ERROR: UPSCALE_API_KEY is not set in .env file');
  console.error('\nPlease create .env file with:');
  console.error('  UPSCALE_API_KEY=your_api_key_here');
  process.exit(1);
}

const app = express();
const signals = openSignalStore();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let manager = null;
let workController = null;
let startAttempt = null;

// Middleware для обработки ошибок
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// Middleware for checking API key
function checkApiKey(req, res, next) {
  if (!manager) {
    return res.status(503).json({
      error: 'SERVICE_UNAVAILABLE',
      message: 'Работа остановлена. Включите «Начать работу».'
    });
  }
  next();
}

// API endpoints

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'UPSACEL Trading Dashboard',
    manager_initialized: manager !== null,
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

app.post('/api/work/start', asyncHandler(async (req, res) => {
  if (!manager && !startAttempt) {
    const controller = new AbortController();
    const candidate = new TradeManager(process.env.UPSCALE_API_KEY, { signal: controller.signal });
    workController = controller;
    startAttempt = (async () => {
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        await candidate.initialize();
        if (controller.signal.aborted) {
          const error = new Error('Работа остановлена во время подключения.');
          error.statusCode = 409;
          throw error;
        }
        manager = candidate;
      } finally {
        clearTimeout(timeout);
      }
    })();
  }
  if (startAttempt) {
    const attempt = startAttempt;
    try {
      await attempt;
    } finally {
      if (startAttempt === attempt) {
        startAttempt = null;
        if (!manager) workController = null;
      }
    }
  }
  res.json({ enabled: true });
}));

app.post('/api/work/stop', (req, res) => {
  const controller = workController;
  manager = null;
  startAttempt = null;
  workController = null;
  if (controller) controller.abort();
  res.json({ enabled: false });
});

app.get('/api/signals', (req, res) => {
  res.json(signals.list());
});

app.delete('/api/signals/:id', (req, res) => {
  if (!signals.deleteVisible(req.params.id)) {
    return res.status(409).json({ message: 'Заявка недоступна или уже удалена.' });
  }
  res.json({ deleted: true });
});

app.get('/api/telegram/status', (req, res) => {
  res.json({ enabled: signals.isTelegramEnabled() });
});

app.post('/api/telegram/status', (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ message: 'Укажите enabled со значением true или false.' });
  }
  res.json({ enabled: signals.setTelegramEnabled(req.body.enabled) });
});

async function signalCalculation(activeManager) {
  const accounts = await activeManager.client.getAccountsWithRiskStatus();
  const eligible = Array.isArray(accounts)
    ? accounts.filter(account => account.type === 'demo' && account.status === 'active' && account.apiTrading === true)
    : [];
  if (eligible.length !== 1 || typeof eligible[0].accountId !== 'string') {
    const error = new Error('Для расчёта требуется ровно один активный демо-счёт с доступом к API.');
    error.statusCode = 409;
    throw error;
  }
  const accountId = eligible[0].accountId;
  const [risk, markets] = await Promise.all([
    activeManager.client.getAccountRiskStatus(accountId),
    activeManager.client.getMarkets(accountId),
  ]);
  const btcMarkets = Array.isArray(markets)
    ? markets.filter(market => market.config?.baseAsset === 'BTC' && market.config?.quoteAsset === 'USD')
    : [];
  const market = btcMarkets[0];
  if (btcMarkets.length !== 1 || typeof market.id !== 'string' || typeof market.state?.indexPrice !== 'string' ||
      !/^[1-9]\d*$/.test(market.state.indexPrice)) {
    const error = new Error('Не удалось получить индексную цену единственного рынка с активами BTC и USD.');
    error.statusCode = 409;
    throw error;
  }
  if (typeof risk.currentBalance !== 'string' || !/^[1-9]\d*$/.test(risk.currentBalance)) {
    const error = new Error('Не удалось получить положительный баланс счёта.');
    error.statusCode = 409;
    throw error;
  }
  const balance = BigInt(risk.currentBalance);
  const margin = balance / 100n;
  if (margin === 0n) {
    const error = new Error('Баланс слишком мал для расчёта заявки.');
    error.statusCode = 409;
    throw error;
  }
  return {
    accountId, marketId: market.id, balance: balance.toString(), margin: margin.toString(), notional: (margin * 5n).toString(),
    marketPrice: market.state.indexPrice, marketTicker: market.config.ticker,
  };
}

app.get('/api/signals/:id/calculation', checkApiKey, asyncHandler(async (req, res) => {
  if (!signals.getPending(req.params.id)) return res.status(409).json({ message: 'Заявка недоступна или срок истёк.' });
  const activeManager = manager;
  const calculation = await signalCalculation(activeManager);
  if (manager !== activeManager) return res.status(409).json({ message: 'Работа остановлена. Расчёт отменён.' });
  if (!signals.getPending(req.params.id)) return res.status(409).json({ message: 'Заявка недоступна или срок истёк.' });
  res.json(calculation);
}));

app.post('/api/signals/:id/approve', checkApiKey, asyncHandler(async (req, res) => {
  if (process.env.SIGNAL_DEMO_EXECUTION_ENABLED !== 'true') {
    return res.status(403).json({ message: 'Исполнение заявок на демо-счёте не включено на сервере.' });
  }
  const signal = signals.getPending(req.params.id);
  if (!signal) return res.status(409).json({ message: 'Заявка недоступна или срок истёк.' });
  const activeManager = manager;
  const calculation = await signalCalculation(activeManager);
  if (manager !== activeManager) return res.status(409).json({ message: 'Работа остановлена. Одобрение отменено.' });
  if (req.body?.balance !== calculation.balance || req.body?.accountId !== calculation.accountId ||
      req.body?.marketId !== calculation.marketId) {
    return res.status(409).json({ message: 'Баланс, счёт или рынок изменился. Обновите расчёт и подтвердите заново.' });
  }
  const stop = toFp9(signal.stop);
  const marketPrice = BigInt(calculation.marketPrice);
  if ((signal.direction === 'LONG' && stop >= marketPrice) ||
      (signal.direction === 'SHORT' && stop <= marketPrice)) {
    return res.status(409).json({ message: 'Стоп-лосс недопустим относительно текущей цены рынка.' });
  }
  if (!signals.beginExecution(req.params.id, calculation)) {
    return res.status(409).json({ message: 'Заявка недоступна или срок истёк.' });
  }
  let order;
  try {
    order = await activeManager.client.createOrder({
      accountId: calculation.accountId,
      marketId: calculation.marketId,
      type: 'market',
      direction: signal.direction.toLowerCase(),
      amount: calculation.margin,
      leverage: '5000000000',
      stopTriggerPrice: stop.toString(),
    });
  } catch (error) {
    signals.finishExecution(req.params.id, 'execution_unknown', null, null, error.message);
    console.error('Не удалось подтвердить результат отправки заявки:', error.message);
    return res.status(502).json({ message: 'Результат отправки неизвестен. Проверьте ордера на демо-счёте; повторная отправка заблокирована.' });
  }
  const orderStatuses = ['active', 'executed', 'canceled', 'canceled_by_update', 'canceled_by_position', 'canceled_by_error'];
  if (typeof order?.id !== 'string' || !orderStatuses.includes(order.status) ||
      order.trader !== calculation.accountId || order.market !== calculation.marketId ||
      order.stopTriggerPrice !== stop.toString()) {
    signals.finishExecution(req.params.id, 'execution_unknown', null, null, 'Некорректный ответ UPSACEL.');
    return res.status(502).json({ message: 'Ответ UPSACEL неполный. Проверьте ордера на демо-счёте; повторная отправка заблокирована.' });
  }
  signals.finishExecution(req.params.id, 'submitted', order.id, order.status, null);
  res.json({ status: 'submitted', orderId: order.id, orderStatus: order.status });
}));

app.post('/api/signals/:id/reject', (req, res) => {
  if (!signals.decide(req.params.id, 'rejected', null)) {
    return res.status(409).json({ message: 'Заявка недоступна или срок истёк.' });
  }
  res.json({ status: 'rejected', orderCreated: false });
});

// Получить общую информацию об аккаунте
app.get('/api/account-summary', checkApiKey, asyncHandler(async (req, res) => {
  const summary = await manager.getAccountSummary();
  res.json(summary);
}));

// Получить все открытые позиции
app.get('/api/positions', checkApiKey, asyncHandler(async (req, res) => {
  const positions = await manager.client.getActivePositions(manager.accountId);
  res.json(positions);
}));

// Получить позицию по ID
app.get('/api/positions/:positionId', checkApiKey, asyncHandler(async (req, res) => {
  const position = await manager.client.getPosition(req.params.positionId);
  res.json(position);
}));

// Получить все открытые ордеры
app.get('/api/orders', checkApiKey, asyncHandler(async (req, res) => {
  const orders = await manager.client.getActiveOrders(manager.accountId);
  res.json(orders);
}));

// Получить рынки и текущие цены для аккаунта
app.get('/api/markets', checkApiKey, asyncHandler(async (req, res) => {
  const markets = await manager.client.getMarkets(manager.accountId);
  res.json(markets);
}));

// Открыть позицию
app.post('/api/positions/open', checkApiKey, asyncHandler(async (req, res) => {
  const { marketId, direction, reserve, leverage } = req.body;
  
  if (!marketId || !direction || !reserve) {
    return res.status(400).json({ error: 'Missing required fields: marketId, direction, reserve' });
  }
  
  const order = await manager.openPosition(
    marketId,
    direction.toLowerCase(),
    reserve,
    leverage || '1'
  );
  
  res.json(order);
}));

// Закрыть позицию
app.post('/api/positions/close/:positionId', checkApiKey, asyncHandler(async (req, res) => {
  const result = await manager.closePosition(req.params.positionId);
  res.json(result);
}));

// Закрыть все позиции
app.post('/api/positions/close-all', checkApiKey, asyncHandler(async (req, res) => {
  const result = await manager.closeAllPositions();
  res.json(result);
}));

// Создать ордер
app.post('/api/orders', checkApiKey, asyncHandler(async (req, res) => {
  const order = await manager.client.createOrder(req.body);
  res.json(order);
}));

// Отменить ордер
app.delete('/api/orders/:orderId', checkApiKey, asyncHandler(async (req, res) => {
  const result = await manager.client.cancelOrder(req.params.orderId);
  res.json(result);
}));

// Поместить stop-loss
app.post('/api/orders/stop-loss', checkApiKey, asyncHandler(async (req, res) => {
  const { positionId, stopPrice } = req.body;
  
  if (!positionId || !stopPrice) {
    return res.status(400).json({ error: 'Missing required fields: positionId, stopPrice' });
  }
  
  const order = await manager.placeStopLoss(positionId, stopPrice);
  res.json(order);
}));

// История позиций по ID
app.get('/api/history/positions/:positionId', checkApiKey, asyncHandler(async (req, res) => {
  const history = await manager.client.getPositionHistory(req.params.positionId);
  res.json(history);
}));

// Статус риска
app.get('/api/risk-status', checkApiKey, asyncHandler(async (req, res) => {
  const status = await manager.getRiskStatus();
  res.json(status);
}));

// Обработка ошибок
app.use((err, req, res, next) => {
  console.error('❌ Error:', err.message);
  
  // Проверка на JWT ошибки
  if (err.message && err.message.includes('JWT') || err.message.includes('token')) {
    return res.status(401).json({
      statusCode: 401,
      error: 'UNAUTHORIZED',
      message: 'Invalid or expired API key. Please check your UPSCALE_API_KEY in .env file.'
    });
  }
  
  const statusCode = err.statusCode || 500;
  const errorCode = err.error || 'UNKNOWN_ERROR';
  const message = err.message || 'Internal server error';
  
  if (statusCode === 429 && err.retryAfter) {
    res.set('Retry-After', err.retryAfter);
  }

  res.status(statusCode).json({
    statusCode,
    error: errorCode,
    message
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

const PORT = process.env.PORT || 3000;

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Shutting down gracefully...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n👋 Shutting down gracefully...');
  process.exit(0);
});

export const server = app.listen(PORT, () => {
  console.log(`\n🚀 Trading UI server running at http://localhost:${PORT}`);
  console.log(`📡 API key configured: ${process.env.UPSCALE_API_KEY ? 'Yes ✓' : 'No ✗'}`);
  console.log('📡 Работа остановлена до включения в дашборде.\n');
});

// Prevent handle closing assertion errors
server.on('connection', (socket) => {
  socket.setTimeout(60000);
});
