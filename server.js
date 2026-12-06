import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { TradeManager } from './lib/trade-manager.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const manager = new TradeManager(process.env.UPSCALE_API_KEY);

// Middleware для обработки ошибок
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// API endpoints

// Получить общую информацию об аккаунте
app.get('/api/account-summary', asyncHandler(async (req, res) => {
  const summary = await manager.getAccountSummary();
  res.json(summary);
}));

// Получить все открытые позиции
app.get('/api/positions', asyncHandler(async (req, res) => {
  const positions = await manager.client.getActivePositions();
  res.json(positions);
}));

// Получить позицию по тикеру
app.get('/api/positions/:ticker', asyncHandler(async (req, res) => {
  const position = await manager.client.getPosition(req.params.ticker);
  res.json(position);
}));

// Получить все открытые ордеры
app.get('/api/orders', asyncHandler(async (req, res) => {
  const orders = await manager.client.getActiveOrders();
  res.json(orders);
}));

// Получить информацию по рынкам
app.get('/api/markets', asyncHandler(async (req, res) => {
  const markets = await manager.client.getMarkets();
  res.json(markets);
}));

// Открыть позицию
app.post('/api/positions/open', asyncHandler(async (req, res) => {
  const { ticker, side, quantity, leverage } = req.body;
  
  if (!ticker || !side || !quantity) {
    return res.status(400).json({ error: 'Missing required fields: ticker, side, quantity' });
  }
  
  const order = await manager.openPosition({
    ticker,
    side: side.toLowerCase(),
    quantity: quantity.toString(),
    leverage: leverage ? leverage.toString() : undefined
  });
  
  res.json(order);
}));

// Закрыть позицию
app.post('/api/positions/close/:ticker', asyncHandler(async (req, res) => {
  const result = await manager.closePosition(req.params.ticker);
  res.json(result);
}));

// Закрыть все позиции
app.post('/api/positions/close-all', asyncHandler(async (req, res) => {
  const result = await manager.closeAllPositions();
  res.json(result);
}));

// Создать ордер
app.post('/api/orders', asyncHandler(async (req, res) => {
  const { ticker, orderType, side, quantity, price, leverage } = req.body;
  
  const orderPayload = {
    ticker,
    orderType: orderType.toLowerCase(),
    side: side.toLowerCase(),
    quantity: quantity.toString(),
    leverage: leverage ? leverage.toString() : '1'
  };
  
  if (price) {
    orderPayload.price = price.toString();
  }
  
  const order = await manager.client.createOrder(orderPayload);
  res.json(order);
}));

// Отменить ордер
app.delete('/api/orders/:orderId', asyncHandler(async (req, res) => {
  const result = await manager.client.cancelOrder(req.params.orderId);
  res.json(result);
}));

// Поместить stop-loss
app.post('/api/orders/stop-loss', asyncHandler(async (req, res) => {
  const { ticker, price } = req.body;
  
  if (!ticker || !price) {
    return res.status(400).json({ error: 'Missing required fields: ticker, price' });
  }
  
  const order = await manager.placeStopLoss(ticker, price.toString());
  res.json(order);
}));

// История позиций
app.get('/api/history/positions/:ticker?', asyncHandler(async (req, res) => {
  if (req.params.ticker) {
    const history = await manager.client.getPositionsHistoryByTicker(req.params.ticker);
    res.json(history);
  } else {
    const history = await manager.client.getPositionHistory();
    res.json(history);
  }
}));

// Статус риска
app.get('/api/risk-status', asyncHandler(async (req, res) => {
  const status = await manager.getRiskStatus();
  res.json(status);
}));

// Обработка ошибок
app.use((err, req, res, next) => {
  console.error('Error:', err);
  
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
app.listen(PORT, () => {
  console.log(`🚀 Trading UI server running at http://localhost:${PORT}`);
  console.log(`📡 API key configured: ${process.env.UPSCALE_API_KEY ? 'Yes ✓' : 'No ✗'}`);
});
