import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { TradeManager } from './lib/trade-manager.js';
import { fromFp9 } from './lib/client.js';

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
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let manager = null;
try {
  manager = new TradeManager(process.env.UPSCALE_API_KEY);
} catch (error) {
  console.error('❌ Failed to initialize TradeManager:', error.message);
  manager = null;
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
      message: 'TradeManager not initialized. Check API key configuration.'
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

// Получить информацию по рынкам
app.get('/api/markets', checkApiKey, asyncHandler(async (req, res) => {
  const rawMarkets = await manager.client.getMarkets(manager.accountId);
  
  // Transform API response to frontend-friendly format
  const markets = Array.isArray(rawMarkets) ? rawMarkets.map(m => ({
    id: m.id,
    ticker: m.config?.ticker || m.config?.name || 'Unknown',
    name: m.config?.name,
    baseAsset: m.config?.baseAsset,
    quoteAsset: m.config?.quoteAsset,
    description: m.config?.description,
    lastPrice: m.state?.indexPrice ? fromFp9(m.state.indexPrice) : '0',
    high: m.state?.maxPrice ? fromFp9(m.state.maxPrice) : '0',
    low: m.state?.minPrice ? fromFp9(m.state.minPrice) : '0',
    fundingRate: m.state?.fundingRate,
    imageLink: m.config?.imageLink
  })) : [];
  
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

const server = app.listen(PORT, async () => {
  console.log(`\n🚀 Trading UI server running at http://localhost:${PORT}`);
  console.log(`📡 API key configured: ${process.env.UPSCALE_API_KEY ? 'Yes ✓' : 'No ✗'}`);
  
  // Initialize manager with account ID
  if (manager) {
    try {
      await manager.initialize();
      console.log(`📡 Manager initialized: Yes ✓ (Account: ${manager.accountId})\n`);
    } catch (error) {
      console.error('❌ Failed to initialize manager with account ID:', error.message);
      manager = null;
      console.log(`📡 Manager initialized: No ✗\n`);
    }
  } else {
    console.log(`📡 Manager initialized: No ✗\n`);
    console.warn('⚠️  WARNING: TradeManager not initialized. API calls will fail.');
    console.warn('   Check your UPSCALE_API_KEY in .env file.\n');
  }
});

// Prevent handle closing assertion errors
server.on('connection', (socket) => {
  socket.setTimeout(60000);
});
