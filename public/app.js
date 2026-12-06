// API utility
const api = {
  async request(method, endpoint, body = null) {
    const options = {
      method,
      headers: { 'Content-Type': 'application/json' }
    };
    
    if (body) {
      options.body = JSON.stringify(body);
    }
    
    try {
      const response = await fetch(`/api${endpoint}`, options);
      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.message || `HTTP ${response.status}`);
      }
      
      return data;
    } catch (error) {
      showToast(error.message, 'error');
      throw error;
    }
  },
  
  get(endpoint) {
    return this.request('GET', endpoint);
  },
  
  post(endpoint, body) {
    return this.request('POST', endpoint, body);
  },
  
  delete(endpoint) {
    return this.request('DELETE', endpoint);
  }
};

// Toast notification
function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  
  setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

// Format currency
function formatCurrency(value, decimals = 2) {
  if (!value && value !== 0) return '-';
  const num = parseFloat(value);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(num);
}

// Format percentage
function formatPercent(value, decimals = 2) {
  if (!value && value !== 0) return '-';
  const num = parseFloat(value);
  return `${(num * 100).toFixed(decimals)}%`;
}

// Update connection status
async function updateConnectionStatus() {
  try {
    await api.get('/account-summary');
    document.getElementById('connectionStatus').classList.remove('error');
    document.getElementById('statusText').textContent = 'Connected ✓';
  } catch (error) {
    document.getElementById('connectionStatus').classList.add('error');
    document.getElementById('statusText').textContent = 'Connection Error ✗';
  }
}

// Refresh all data
async function refreshData() {
  try {
    document.querySelector('[onclick="refreshData()"]').disabled = true;
    
    // Load account summary
    const summary = await api.get('/account-summary');
    updateSummary(summary);
    
    // Load positions
    const positions = await api.get('/positions');
    updatePositions(positions);
    
    // Load orders
    const orders = await api.get('/orders');
    updateOrders(orders);
    
    // Load markets
    const markets = await api.get('/markets');
    updateMarkets(markets);
    
    showToast('Data refreshed successfully ✓', 'success');
  } catch (error) {
    // Errors are shown in api.request
  } finally {
    document.querySelector('[onclick="refreshData()"]').disabled = false;
  }
}

// Update summary section
function updateSummary(data) {
  if (!data) return;
  
  const balance = document.getElementById('balance');
  const pnl = document.getElementById('pnl');
  const riskRatio = document.getElementById('riskRatio');
  const positionCount = document.getElementById('positionCount');
  
  // API returns 'equity', not 'balance'
  if (data.equity !== undefined) {
    balance.textContent = formatCurrency(data.equity);
  } else if (data.balance !== undefined) {
    balance.textContent = formatCurrency(data.balance);
  }
  
  if (data.stats && data.stats.pnl !== undefined) {
    pnl.textContent = formatCurrency(data.stats.pnl);
    pnl.className = `value ${parseFloat(data.stats.pnl) >= 0 ? 'positive' : 'negative'}`;
  } else if (data.pnl !== undefined) {
    pnl.textContent = formatCurrency(data.pnl);
    pnl.className = `value ${parseFloat(data.pnl) >= 0 ? 'positive' : 'negative'}`;
  }
  
  if (data.marginRatio !== undefined) {
    riskRatio.textContent = formatPercent(data.marginRatio);
  } else if (data.riskRatio !== undefined) {
    riskRatio.textContent = formatPercent(data.riskRatio);
  }
  
  if (data.positionCount !== undefined) {
    positionCount.textContent = data.positionCount;
  } else if (data.positions !== undefined) {
    positionCount.textContent = data.positions.length;
  }
}

// Update positions section
function updatePositions(positions) {
  const list = document.getElementById('positionsList');
  
  if (!positions || positions.length === 0) {
    list.innerHTML = '<p class="empty-state">Нет открытых позиций</p>';
    return;
  }
  
  list.innerHTML = positions.map(pos => `
    <div class="position-item ${pos.side || 'long'}">
      <div class="position-info">
        <div class="position-header">
          <span class="position-ticker">${pos.ticker}</span>
          <span class="position-side ${pos.side || 'long'}">${(pos.side || 'long').toUpperCase()}</span>
        </div>
        <div class="position-details">
          <div class="position-detail">
            <span class="label">Количество</span>
            <span class="value">${pos.quantity || '-'}</span>
          </div>
          <div class="position-detail">
            <span class="label">Цена входа</span>
            <span class="value">${formatCurrency(pos.entryPrice)}</span>
          </div>
          <div class="position-detail">
            <span class="label">Текущая цена</span>
            <span class="value">${formatCurrency(pos.currentPrice)}</span>
          </div>
          <div class="position-detail">
            <span class="label">PnL</span>
            <span class="value ${parseFloat(pos.pnl) >= 0 ? 'positive' : 'negative'}">${formatCurrency(pos.pnl)}</span>
          </div>
          <div class="position-detail">
            <span class="label">ROI</span>
            <span class="value ${parseFloat(pos.roi) >= 0 ? 'positive' : 'negative'}">${formatPercent(pos.roi)}</span>
          </div>
          <div class="position-detail">
            <span class="label">Плечо</span>
            <span class="value">${pos.leverage || '1'}x</span>
          </div>
        </div>
      </div>
      <div class="position-actions">
        <button class="btn btn-warning" onclick="placeStopLoss('${pos.ticker}')">🛑 Stop Loss</button>
        <button class="btn btn-danger" onclick="closePosition('${pos.ticker}')">✕ Закрыть</button>
      </div>
    </div>
  `).join('');
}

// Update orders section
function updateOrders(orders) {
  const list = document.getElementById('ordersList');
  
  if (!orders || orders.length === 0) {
    list.innerHTML = '<p class="empty-state">Нет активных ордеров</p>';
    return;
  }
  
  list.innerHTML = orders.map(order => `
    <div class="order-item">
      <div class="order-header">
        <div>
          <strong>${order.ticker}</strong>
          <span style="margin-left: 10px; font-size: 12px; color: var(--text-secondary);">
            ${order.orderType || 'unknown'} - ${order.side || 'unknown'}
          </span>
        </div>
        <button class="btn btn-danger" onclick="cancelOrder('${order.id}')">✕ Cancel</button>
      </div>
      <div class="order-details">
        <div class="position-detail">
          <span class="label">Статус</span>
          <span class="value">${order.status || 'pending'}</span>
        </div>
        <div class="position-detail">
          <span class="label">Количество</span>
          <span class="value">${order.quantity || '-'}</span>
        </div>
        <div class="position-detail">
          <span class="label">Цена</span>
          <span class="value">${formatCurrency(order.price)}</span>
        </div>
        <div class="position-detail">
          <span class="label">Наполнено</span>
          <span class="value">${order.filledQuantity || '0'}</span>
        </div>
      </div>
    </div>
  `).join('');
}

// Update markets section
function updateMarkets(markets) {
  const list = document.getElementById('marketsList');
  
  if (!markets || markets.length === 0) {
    list.innerHTML = '<p class="empty-state">Нет доступных рынков</p>';
    return;
  }
  
  // Show only first 10 markets
  const displayMarkets = Array.isArray(markets) ? markets.slice(0, 10) : [];
  
  list.innerHTML = displayMarkets.map(market => `
    <div class="market-item">
      <div class="market-info">
        <div style="display: flex; align-items: center; gap: 10px;">
          ${market.imageLink ? `<img src="${market.imageLink}" alt="${market.ticker}" style="width: 24px; height: 24px;">` : ''}
          <div>
            <div class="market-name">${market.ticker || market.name || 'Unknown'}</div>
            ${market.description ? `<div style="font-size: 12px; color: #888;">${market.description}</div>` : ''}
          </div>
        </div>
      </div>
      <div class="market-stats">
        <div>
          <span style="font-weight: bold;">${formatCurrency(market.lastPrice)}</span>
          <span style="color: #888; margin-left: 10px; font-size: 12px;">Last Price</span>
        </div>
        ${market.fundingRate ? `<div style="margin-top: 5px; font-size: 12px;">
          Funding: <span style="color: ${parseFloat(market.fundingRate) >= 0 ? '#4caf50' : '#f44336'}">${(parseFloat(market.fundingRate) / 1e6).toFixed(4)}%</span>
        </div>` : ''}
      </div>
    </div>
  `).join('');
}

// Open position
async function openPosition(e) {
  e?.preventDefault?.();
  
  const ticker = document.getElementById('ticker').value;
  const side = document.getElementById('side').value;
  const quantity = document.getElementById('quantity').value;
  const leverage = document.getElementById('leverage').value;
  
  if (!ticker || !side || !quantity) {
    showToast('Все поля обязательны', 'error');
    return;
  }
  
  try {
    const btn = e?.target?.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    
    const result = await api.post('/api/positions/open', {
      ticker,
      side,
      quantity: parseFloat(quantity),
      leverage: parseFloat(leverage)
    });
    
    showToast(`Позиция открыта для ${ticker}`, 'success');
    document.getElementById('openPositionForm').reset();
    
    // Refresh data
    setTimeout(() => refreshData(), 500);
  } catch (error) {
    // Error shown in api.request
  } finally {
    if (e?.target?.querySelector('button[type="submit"]')) {
      e.target.querySelector('button[type="submit"]').disabled = false;
    }
  }
}

// Close position
async function closePosition(ticker) {
  if (!confirm(`Закрыть позицию ${ticker}?`)) return;
  
  try {
    await api.post(`/positions/close/${ticker}`);
    showToast(`Позиция ${ticker} закрыта`, 'success');
    refreshData();
  } catch (error) {
    // Error shown in api.request
  }
}

// Close all positions
async function closeAllPositions() {
  if (!confirm('Закрыть ВСЕ позиции? Это необратимо!')) return;
  
  try {
    await api.post('/positions/close-all');
    showToast('Все позиции закрыты', 'success');
    refreshData();
  } catch (error) {
    // Error shown in api.request
  }
}

// Place stop loss
async function placeStopLoss(ticker) {
  const price = prompt(`Введите цену stop-loss для ${ticker}:`);
  if (!price) return;
  
  try {
    await api.post('/orders/stop-loss', {
      ticker,
      price: parseFloat(price)
    });
    showToast(`Stop-loss установлен для ${ticker}`, 'success');
    refreshData();
  } catch (error) {
    // Error shown in api.request
  }
}

// Cancel order
async function cancelOrder(orderId) {
  if (!confirm('Отменить ордер?')) return;
  
  try {
    await api.delete(`/orders/${orderId}`);
    showToast('Ордер отменен', 'success');
    refreshData();
  } catch (error) {
    // Error shown in api.request
  }
}

// Create order
async function createOrder(e) {
  e?.preventDefault?.();
  
  const ticker = document.getElementById('orderTicker').value;
  const orderType = document.getElementById('orderType').value;
  const side = document.getElementById('orderSide').value;
  const quantity = document.getElementById('orderQuantity').value;
  const price = document.getElementById('orderPrice').value;
  
  if (!ticker || !orderType || !side || !quantity) {
    showToast('Все поля обязательны', 'error');
    return;
  }
  
  try {
    const btn = e?.target?.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    
    const payload = {
      ticker,
      orderType,
      side,
      quantity: parseFloat(quantity),
      leverage: '1'
    };
    
    if (price) {
      payload.price = parseFloat(price);
    }
    
    await api.post('/api/orders', payload);
    showToast(`Ордер создан для ${ticker}`, 'success');
    document.getElementById('createOrderForm').reset();
    
    // Refresh data
    setTimeout(() => refreshData(), 500);
  } catch (error) {
    // Error shown in api.request
  } finally {
    if (e?.target?.querySelector('button[type="submit"]')) {
      e.target.querySelector('button[type="submit"]').disabled = false;
    }
  }
}

// Event listeners
document.addEventListener('DOMContentLoaded', () => {
  // Form submissions
  document.getElementById('openPositionForm')?.addEventListener('submit', openPosition);
  document.getElementById('createOrderForm')?.addEventListener('submit', createOrder);
  
  // Initial load
  updateConnectionStatus();
  refreshData();
  
  // Auto-refresh every 30 seconds
  setInterval(() => {
    updateConnectionStatus();
  }, 5000);
  
  // Auto-refresh positions every 30 seconds
  setInterval(() => {
    refreshData();
  }, 30000);
});
