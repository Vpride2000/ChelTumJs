import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { TradeManager } from './lib/trade-manager.js';
import { openSignalStore } from './lib/signal-store.js';
import { UpscaleClient, toFp9 } from './lib/client.js';
import { calculateStopRiskSizing, calculateTakeProfitPrice } from './lib/risk-sizing.js';
import { randomBytes } from 'node:crypto';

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
signals.setAutoApprovalToken(null);
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let manager = null;
let workController = null;
let startAttempt = null;
let autoApprovalToken = null;
const SECOND_KEY_ACCOUNT_ID = '9ad243fc-c3e3-42c8-a70e-17ecb41aa1d2';

function getAccountKeys() {
  return [
    { id: '1', label: 'UPSCALE 1', apiKey: process.env.UPSCALE_API_KEY },
    { id: '2', label: 'UPSCALE 2', apiKey: process.env.UPSCALE_API_KEY2, accountId: SECOND_KEY_ACCOUNT_ID },
  ].filter(account => account.apiKey);
}

if (!getAccountKeys().some(account => account.id === signals.getSelectedAccountKey())) {
  console.warn('Выбранный ключ UPSCALE недоступен. Выбран UPSCALE 1.');
  signals.setSelectedAccountKey('1');
}

function disableAutoApproval() {
  autoApprovalToken = null;
  signals.setAutoApprovalToken(null);
}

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
      message: 'Работа остановлена. Нажмите «СТАРТ».'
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

app.get('/api/account-keys', (req, res) => {
  const accounts = getAccountKeys().map(({ id, label }) => ({ id, label }));
  res.json({ accounts, selected: signals.getSelectedAccountKey() });
});

app.post('/api/account-keys/active', (req, res) => {
  if (manager || startAttempt) {
    return res.status(409).json({ message: 'Остановите работу перед переключением счёта.' });
  }
  const account = getAccountKeys().find(item => item.id === req.body?.keyId);
  if (!account) {
    return res.status(400).json({ message: 'Выберите доступный счёт UPSCALE.' });
  }
  signals.setSelectedAccountKey(account.id);
  res.json({ selected: account.id });
});

app.post('/api/work/start', asyncHandler(async (req, res) => {
  if (!manager && !startAttempt) {
    const controller = new AbortController();
    const account = getAccountKeys().find(item => item.id === signals.getSelectedAccountKey());
    if (!account) {
      return res.status(503).json({ message: 'Выбранный ключ UPSCALE недоступен.' });
    }
    const candidate = new TradeManager(account.apiKey, { signal: controller.signal });
    candidate.keyId = account.id;
    candidate.restrictedAccountId = account.accountId || null;
    workController = controller;
    startAttempt = (async () => {
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        await candidate.initialize(candidate.restrictedAccountId);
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
  disableAutoApproval();
  res.json({ enabled: false });
});

app.get('/api/signals', (req, res) => {
  const keyId = signals.getSelectedAccountKey();
  res.json({ keyId, items: signals.list(Date.now(), keyId) });
});

app.delete('/api/signals/:id', (req, res) => {
  if (!signals.deleteVisible(req.params.id, signals.getSelectedAccountKey())) {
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

app.get('/api/auto-approval', (req, res) => {
  res.json({
    enabled: autoApprovalToken !== null,
    available: manager !== null && process.env.SIGNAL_DEMO_EXECUTION_ENABLED === 'true',
  });
});

app.post('/api/auto-approval', (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ message: 'Укажите enabled со значением true или false.' });
  }
  if (req.body.enabled) {
    if (!manager || process.env.SIGNAL_DEMO_EXECUTION_ENABLED !== 'true') {
      return res.status(409).json({ message: 'Включите работу и разрешите исполнение демо-заявок на сервере.' });
    }
    if (!autoApprovalToken) {
      const token = randomBytes(32).toString('hex');
      signals.setAutoApprovalToken(token);
      autoApprovalToken = token;
    }
  } else {
    disableAutoApproval();
  }
  res.json({ enabled: autoApprovalToken !== null, available: manager !== null && process.env.SIGNAL_DEMO_EXECUTION_ENABLED === 'true' });
});

async function signalCalculation(activeManager, signal) {
  const accounts = await activeManager.client.getAccountsWithRiskStatus();
  const eligible = Array.isArray(accounts)
    ? accounts.filter(account => account.type === 'demo' && account.status === 'active' && account.apiTrading === true &&
      (!activeManager.restrictedAccountId || account.accountId === activeManager.restrictedAccountId))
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
  const sizing = calculateStopRiskSizing(
    balance.toString(),
    toFp9(signal.entry).toString(),
    toFp9(signal.stop).toString()
  );
  const takeProfitPrice = calculateTakeProfitPrice(
    toFp9(signal.entry).toString(),
    toFp9(signal.stop).toString(),
    signal.direction
  );
  return {
    accountId, marketId: market.id, balance: balance.toString(), ...sizing,
    takeProfitPrice,
    marketPrice: market.state.indexPrice, marketTicker: market.config.ticker,
  };
}

app.get('/api/signals/:id/calculation', checkApiKey, asyncHandler(async (req, res) => {
  const signal = signals.getPending(req.params.id);
  const activeManager = manager;
  if (!signal || signal.keyId !== activeManager.keyId) return res.status(409).json({ message: 'Заявка недоступна для выбранного ключа или срок истёк.' });
  const calculation = await signalCalculation(activeManager, signal);
  if (manager !== activeManager) return res.status(409).json({ message: 'Работа остановлена. Расчёт отменён.' });
  if (!signals.getPending(req.params.id)) return res.status(409).json({ message: 'Заявка недоступна или срок истёк.' });
  res.json(calculation);
}));

function signalError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function executeSignal(id, expected, epoch = null) {
  if (process.env.SIGNAL_DEMO_EXECUTION_ENABLED !== 'true') {
    throw signalError('Исполнение заявок на демо-счёте не включено на сервере.', 403);
  }
  const activeManager = manager;
  if (!activeManager) throw signalError('Работа остановлена. Заявка доступна для ручного подтверждения.', 503);
  const signal = signals.getPending(id);
  if (!signal || signal.keyId !== activeManager.keyId) {
    throw signalError('Заявка недоступна для выбранного ключа или срок истёк.', 409);
  }
  const canceled = () => manager !== activeManager || (epoch !== null && epoch !== autoApprovalToken) ||
    process.env.SIGNAL_DEMO_EXECUTION_ENABLED !== 'true';
  let calculation;
  try {
    calculation = await signalCalculation(activeManager, signal);
  } catch (error) {
    if (canceled()) throw signalError('Работа или автоодобрение остановлены. Заявка доступна для ручного подтверждения.', 409);
    throw error;
  }
  if (canceled()) {
    throw signalError('Работа или автоодобрение остановлены. Заявка доступна для ручного подтверждения.', 409);
  }
  if (expected !== null && (expected.balance !== calculation.balance || expected.accountId !== calculation.accountId ||
      expected.marketId !== calculation.marketId)) {
    throw signalError('Баланс, счёт или рынок изменился. Обновите расчёт и подтвердите заново.', 409);
  }
  const stop = toFp9(signal.stop);
  const marketPrice = BigInt(calculation.marketPrice);
  if ((signal.direction === 'LONG' && stop >= marketPrice) ||
      (signal.direction === 'SHORT' && stop <= marketPrice)) {
    throw signalError('Стоп-лосс недопустим относительно текущей цены рынка.', 409);
  }
  if (!signals.beginExecution(id, calculation)) {
    throw signalError('Заявка недоступна или срок истёк.', 409);
  }
  let order;
  try {
    order = await activeManager.client.createOrder({
      accountId: calculation.accountId,
      marketId: calculation.marketId,
      type: 'market',
      direction: signal.direction.toLowerCase(),
      amount: calculation.margin,
      leverage: calculation.leverage,
      stopTriggerPrice: stop.toString(),
      takeTriggerPrice: calculation.takeProfitPrice,
    });
  } catch (error) {
    signals.finishExecution(id, 'execution_unknown', null, null, error.message);
    console.error('Не удалось подтвердить результат отправки заявки:', error.message);
    throw signalError('Результат отправки неизвестен. Проверьте ордера на демо-счёте; повторная отправка заблокирована.', 502);
  }
  const orderStatuses = ['active', 'executed', 'canceled', 'canceled_by_update', 'canceled_by_position', 'canceled_by_error'];
  if (typeof order?.id !== 'string' || !orderStatuses.includes(order.status) ||
      order.trader !== calculation.accountId || order.market !== calculation.marketId ||
      order.stopTriggerPrice !== stop.toString()) {
    signals.finishExecution(id, 'execution_unknown', null, null, 'Некорректный ответ UPSACEL.');
    throw signalError('Ответ UPSACEL неполный. Проверьте ордера на демо-счёте; повторная отправка заблокирована.', 502);
  }
  signals.finishExecution(id, 'submitted', order.id, order.status, null);
  return { status: 'submitted', orderId: order.id, orderStatus: order.status };
}

app.post('/api/signals/:id/approve', checkApiKey, asyncHandler(async (req, res) => {
  res.json(await executeSignal(req.params.id, req.body || {}));
}));

app.post('/api/signals/:id/auto-approve', asyncHandler(async (req, res) => {
  const supplied = req.get('x-auto-approval-token');
  if (!autoApprovalToken || typeof supplied !== 'string' || !/^[0-9a-f]{64}$/.test(supplied) ||
      !signals.claimAutoApproval(req.params.id, supplied, autoApprovalToken)) {
    return res.status(403).json({ message: 'Автоодобрение недоступно; проверьте заявку на сайте.' });
  }
  res.json(await executeSignal(req.params.id, null, autoApprovalToken));
}));

app.post('/api/signals/:id/reject', (req, res) => {
  if (!signals.decide(req.params.id, 'rejected', null, Date.now(), signals.getSelectedAccountKey())) {
    return res.status(409).json({ message: 'Заявка недоступна или срок истёк.' });
  }
  res.json({ status: 'rejected', orderCreated: false });
});

// Получить общую информацию об аккаунте
app.get('/api/account-summary', checkApiKey, asyncHandler(async (req, res) => {
  const summary = await manager.getAccountSummary();
  res.json(summary);
}));

app.get('/api/accounts', checkApiKey, asyncHandler(async (req, res) => {
  const activeManager = manager;
  const signal = workController.signal;
  const groups = await Promise.all(getAccountKeys().map(async ({ id, label, apiKey, accountId }) => {
    try {
      const accounts = await new UpscaleClient(apiKey, { signal }).getAccountsWithRiskStatus();
      if (!Array.isArray(accounts) || accounts.some(account =>
        !account || typeof account.accountId !== 'string' || !account.accountId)) {
        throw new Error('Invalid accounts response');
      }
      return {
        keyId: id, label,
        accounts: accounts.filter(item => !accountId || item.accountId === accountId).map(({ accountId, type, status, apiTrading }) => ({
          accountId, type, status, apiTrading,
        })),
      };
    } catch (error) {
      console.error(`❌ Не удалось загрузить счета ${label}.`);
      return {
        keyId: id, label, error: 'Не удалось загрузить счета UPSCALE.',
        ...(error.statusCode === 429 ? { rateLimited: true, retryAfter: error.retryAfter } : {}),
      };
    }
  }));
  if (manager !== activeManager || signal.aborted) {
    return res.status(409).json({ message: 'Работа остановлена. Загрузка счетов отменена.' });
  }
  res.json({ groups });
}));

// Получить все открытые позиции
app.get('/api/positions', checkApiKey, asyncHandler(async (req, res) => {
  const positions = await manager.client.getActivePositions(manager.accountId);
  res.json(positions);
}));

// Получить позицию по ID
app.get('/api/positions/:positionId', checkApiKey, asyncHandler(async (req, res) => {
  const activeManager = manager;
  const position = await activeManager.client.getPosition(req.params.positionId);
  if (manager !== activeManager) return res.status(409).json({ message: 'Работа остановлена.' });
  if (activeManager.restrictedAccountId && position?.trader !== activeManager.restrictedAccountId) {
    return res.status(403).json({ message: 'Позиция не принадлежит разрешённому счёту.' });
  }
  res.json(position);
}));

// Получить все открытые ордеры
app.get('/api/orders', checkApiKey, asyncHandler(async (req, res) => {
  const orders = await manager.client.getActiveOrders(manager.accountId);
  res.json(orders);
}));

app.get('/api/orders/history', checkApiKey, asyncHandler(async (req, res) => {
  const rawOffset = req.query.offset ?? '0';
  if (typeof rawOffset !== 'string' || !/^\d+$/.test(rawOffset) ||
      !Number.isSafeInteger(Number(rawOffset)) || Number(rawOffset) > Number.MAX_SAFE_INTEGER - 20) {
    return res.status(400).json({ message: 'Некорректное смещение истории ордеров.' });
  }
  const activeManager = manager;
  const history = await activeManager.client.getOrdersHistoryByTicker(activeManager.accountId, 'BTC', {
    limit: 20, offset: Number(rawOffset),
  });
  if (manager !== activeManager) {
    return res.status(409).json({ message: 'Работа остановлена. Загрузка истории отменена.' });
  }
  if (!Array.isArray(history?.data) || history.data.length > 20 || !Number.isSafeInteger(history.totalCount) ||
      history.totalCount < history.data.length ||
      history.data.some(order => !order || typeof order.status !== 'string' || order.status === 'active')) {
    return res.status(502).json({ message: 'UPSACEL вернул некорректную историю ордеров.' });
  }
  res.json(history);
}));

// Получить рынки и текущие цены для аккаунта
app.get('/api/markets', checkApiKey, asyncHandler(async (req, res) => {
  const markets = await manager.client.getMarkets(manager.accountId);
  res.json(markets);
}));

// Открыть позицию
app.post('/api/positions/open', checkApiKey, asyncHandler(async (req, res) => {
  if (manager.restrictedAccountId) {
    return res.status(403).json({ message: 'Открытие позиции через этот API для второго ключа недоступно.' });
  }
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
  if (manager.restrictedAccountId) {
    return res.status(403).json({ message: 'Создание произвольных ордеров для второго ключа недоступно.' });
  }
  const order = await manager.client.createOrder(req.body);
  res.json(order);
}));

// Отменить ордер
app.delete('/api/orders/:orderId', checkApiKey, asyncHandler(async (req, res) => {
  const activeManager = manager;
  if (activeManager.restrictedAccountId) {
    const orders = await activeManager.client.getActiveOrders(activeManager.restrictedAccountId);
    if (manager !== activeManager) return res.status(409).json({ message: 'Работа остановлена.' });
    if (!Array.isArray(orders) || !orders.some(order => order.id === req.params.orderId)) {
      return res.status(403).json({ message: 'Ордер не найден на разрешённом счёте.' });
    }
  }
  const result = await activeManager.client.cancelOrder(req.params.orderId);
  res.json(result);
}));

// Поместить stop-loss
app.post('/api/orders/stop-loss', checkApiKey, asyncHandler(async (req, res) => {
  if (manager.restrictedAccountId) {
    return res.status(403).json({ message: 'Установка стоп-лосса через этот API для второго ключа недоступна.' });
  }
  const { positionId, stopPrice } = req.body;
  
  if (!positionId || !stopPrice) {
    return res.status(400).json({ error: 'Missing required fields: positionId, stopPrice' });
  }
  
  const order = await manager.placeStopLoss(positionId, stopPrice);
  res.json(order);
}));

// История позиций по ID
app.get('/api/history/positions/:positionId', checkApiKey, asyncHandler(async (req, res) => {
  const activeManager = manager;
  if (activeManager.restrictedAccountId) {
    const position = await activeManager.client.getPosition(req.params.positionId);
    if (manager !== activeManager) return res.status(409).json({ message: 'Работа остановлена.' });
    if (position?.trader !== activeManager.restrictedAccountId) {
      return res.status(403).json({ message: 'Позиция не принадлежит разрешённому счёту.' });
    }
  }
  const history = await activeManager.client.getPositionHistory(req.params.positionId);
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
