let readCooldownUntil = 0;
let refreshInProgressGeneration = null;
let workEnabled = false;
let workGeneration = 0;
let autoApprovalGeneration = 0;
let autoApprovalUpdating = false;
let signalItems = [];
let signalsLoadGeneration = 0;
let closedOrdersOffset = 0;
let closedOrdersTotal = 0;
let closedOrdersLoadingGeneration = null;
let accountKeys = [];
let selectedAccountKeyId = null;
let activePositions = [];
let activeOrders = [];
let activeMarkets = [];
const signalCalculations = new Map();

function setReadCooldown(retryAfter) {
  const seconds = typeof retryAfter === 'string' && /^\d+$/.test(retryAfter) ? Number(retryAfter) : NaN;
  const retryDate = typeof retryAfter === 'string' && Number.isNaN(seconds) ? Date.parse(retryAfter) : NaN;
  const delay = Number.isFinite(seconds) ? seconds * 1000
    : Number.isFinite(retryDate) ? retryDate - Date.now() : 60000;
  readCooldownUntil = Math.max(readCooldownUntil, Date.now() + Math.max(1000, delay));
}

// API utility
const api = {
  async request(method, endpoint, body = null) {
    const localControlRequest = endpoint === '/signals' || endpoint === '/telegram/status' || endpoint === '/auto-approval' ||
      endpoint === '/account-keys' || endpoint === '/account-keys/active' ||
      /^\/signals\/[0-9a-f]{24}(?:\/reject)?$/.test(endpoint);
    if (!workEnabled && endpoint !== '/work/start' && endpoint !== '/work/stop' && !localControlRequest) {
      const error = new Error('Работа остановлена. Нажмите «СТАРТ».');
      showToast(error.message, 'error');
      throw error;
    }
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
        if (method === 'GET' && response.status === 429) {
          setReadCooldown(response.headers?.get('Retry-After'));
        }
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

function showToast(message, type = 'success') {
  const log = document.getElementById('toast');
  const time = new Date().toLocaleTimeString('ru-RU');
  const prefix = type === 'error' ? 'Ошибка' : 'Статус';
  const entry = `[${time}] ${prefix}: ${message}`;
  log.textContent = log.textContent ? `${entry}\n\n${log.textContent}` : entry;
  log.scrollTop = 0;
}

function clearMessages() {
  document.getElementById('toast').textContent = '';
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

const FP9_SCALE = 1000000000n;
const TRADE_TICKER = 'BTC/USD';

function parseFp9(value) {
  return typeof value === 'string' && /^-?\d+$/.test(value) ? BigInt(value) : null;
}

function fp9Decimal(value) {
  if (value === null) return null;
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(10, '0');
  const fraction = digits.slice(-9).replace(/0+$/, '');
  return `${negative ? '-' : ''}${digits.slice(0, -9)}${fraction ? `.${fraction}` : ''}`;
}

function formatQuotedFp9(value, quoteAsset, maxDecimals = 9) {
  if (value === null) return '-';
  if (quoteAsset === 'USD') return formatCurrency(fp9Decimal(value), 2);
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDecimals
  }).format(Number(fp9Decimal(value)));
  return quoteAsset ? `${formatted} ${escapeHtml(quoteAsset)}` : formatted;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function formatSubmittedAt(value) {
  if (value === null || value === undefined || value === '') return '-';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString('ru-RU');
}

// Format percentage
function formatPercent(value, decimals = 2) {
  if (!value && value !== 0) return '-';
  const num = parseFloat(value);
  return `${(num * 100).toFixed(decimals)}%`;
}

function renderSignals() {
  const list = document.getElementById('signalsList');
  if (!list) return;
  if (!signalItems.length) {
    list.innerHTML = '<p class="empty-state">Заявок пока нет</p>';
    return;
  }
  const expandedIds = new Set();
  if (typeof list.querySelectorAll === 'function') {
    for (const item of list.querySelectorAll('details[open]')) {
      expandedIds.add(item.dataset.signalId);
    }
  }
  const labels = {
    pending: 'Ожидает одобрения', approved: 'Одобрена без ордера', rejected: 'Отклонена', expired: 'Срок истёк',
    submitting: 'Отправляется или требует проверки', submitted: 'Ордер отправлен',
    execution_unknown: 'Результат неизвестен — проверьте счёт',
  };
  list.innerHTML = signalItems.map(item => {
    const validId = typeof item.id === 'string' && /^[0-9a-f]{24}$/.test(item.id);
    const calculation = ['approved', 'submitting', 'submitted', 'execution_unknown'].includes(item.status)
      ? item : signalCalculations.get(item.id);
    const amount = value => fp9Decimal(parseFp9(value)) ?? '—';
    const dollars = value => formatQuotedFp9(parseFp9(value), 'USD');
    return `<details class="signal-request" data-signal-id="${validId ? item.id : ''}" ${expandedIds.has(item.id) ? 'open' : ''}>
      <summary>
        <h3>${escapeHtml(item.direction)} BTC/USD</h3>
        <span class="signal-request-status">${escapeHtml(labels[item.status] || item.status)}</span>
      </summary>
      <div class="signal-request-content">
      <p>Источник: ${escapeHtml(item.symbol)}, таймфрейм: ${escapeHtml(item.timeframe)}</p>
      <p>Заявка подана: ${escapeHtml(formatSubmittedAt(item.createdAt))}</p>
      <p>Время сигнала: ${escapeHtml(new Date(item.signalTime).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }))} МСК;
      срок до: ${escapeHtml(new Date(item.expiresAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }))} МСК</p>
      <p>Вход: рыночный; ТВХ (ориентир): ${escapeHtml(item.entry)}; SL: ${escapeHtml(item.stop)}</p>
      <p>Расчёт: риск при стопе (1% баланса): ${dollars(calculation?.risk)}; дистанция ТВХ–SL: ${dollars(calculation?.stopDistance)}; объём позиции: ${amount(calculation?.baseSize)} BTC; номинал: ${dollars(calculation?.notional)}; требуемая маржа при плече 5×: ${dollars(calculation?.margin)}.</p>
      ${calculation?.takeProfitPrice ? `<p>Take Profit (2× дистанция SL от ТВХ): ${dollars(calculation.takeProfitPrice)}.</p>` : ''}
      <p>Счёт: ${escapeHtml(calculation?.accountId || 'не рассчитан')};
      баланс: ${dollars(calculation?.balance)}</p>
      ${calculation?.marketPrice ? `<p>Индексная цена рынка ${escapeHtml(calculation.marketTicker || 'BTC/USD')} на момент расчёта: ${dollars(calculation.marketPrice)}</p>` : ''}
      ${item.orderId ? `<p>ID ордера: ${escapeHtml(item.orderId)}; статус UPSACEL: ${escapeHtml(item.orderStatus)}</p>` : ''}
      ${item.status === 'submitting' || item.status === 'execution_unknown' ? '<p>Проверьте ордера на демо-счёте. Повторная отправка заблокирована.</p>' : ''}
      ${item.status === 'pending' && validId ? `
        <button class="btn btn-primary" type="button" onclick="calculateSignal('${item.id}')" ${workEnabled ? '' : 'disabled'}>Рассчитать</button>
        <button class="btn btn-success" type="button" onclick="approveSignal('${item.id}')" ${workEnabled && calculation ? '' : 'disabled'}>Отправить на демо-счёт</button>
        <button class="btn btn-danger" type="button" onclick="rejectSignal('${item.id}')">Отклонить</button>
      ` : ''}
      ${validId && !['submitting', 'submitted', 'execution_unknown'].includes(item.status) ? `<button class="btn btn-danger" type="button" onclick="deleteSignal('${item.id}')">Удалить</button>` : ''}
      </div>
    </details>`;
  }).join('');
}

async function loadSignals() {
  if (!document.getElementById('signalsList')) return;
  const generation = ++signalsLoadGeneration;
  try {
    const state = await api.get('/signals');
    if (generation !== signalsLoadGeneration) return;
    if (!state || !Array.isArray(state.items) || !['1', '2'].includes(state.keyId)) {
      throw new Error('Сервер вернул некорректную историю заявок.');
    }
    if (selectedAccountKeyId !== null && state.keyId !== selectedAccountKeyId) {
      signalItems = [];
      signalCalculations.clear();
      throw new Error('Ключ изменён в другой вкладке. Обновите страницу.');
    }
    signalItems = state.items;
    renderSignals();
  } catch (error) {
    if (generation === signalsLoadGeneration) {
      document.getElementById('signalsList').textContent = `Не удалось загрузить заявки: ${error.message}`;
    }
  }
}

async function calculateSignal(id) {
  try {
    const calculation = await api.get(`/signals/${id}/calculation`);
    signalCalculations.set(id, calculation);
    renderSignals();
  } catch (error) {
    signalCalculations.delete(id);
    renderSignals();
  }
}

async function approveSignal(id) {
  const calculation = signalCalculations.get(id);
  if (!calculation || !confirm(`Отправить рыночный ордер со стоп-лоссом и Take Profit ${fp9Decimal(parseFp9(calculation.takeProfitPrice))} на демо-счёт? Расчётный убыток при срабатывании SL: ${formatCurrency(fp9Decimal(parseFp9(calculation.risk)))}; требуемая маржа: ${formatCurrency(fp9Decimal(parseFp9(calculation.margin)))}. Проскальзывание может изменить результат.`)) return;
  if (!calculation || !confirm(`Отправить рыночный ордер со стоп-лоссом и Take Profit ${fp9Decimal(parseFp9(calculation.takeProfitPrice))} на демо-счёт? Расчётный убыток при срабатывании SL: ${formatCurrency(fp9Decimal(parseFp9(calculation.risk)))}; требуемая маржа: ${formatCurrency(fp9Decimal(parseFp9(calculation.margin)))}. Проскальзывание может изменить результат.`)) return;
  try {
    const result = await api.post(`/signals/${id}/approve`, { accountId: calculation.accountId, marketId: calculation.marketId, balance: calculation.balance });
    signalCalculations.delete(id);
    await loadSignals();
    showToast(`Ордер отправлен. Статус UPSACEL: ${result.orderStatus}`,
      ['active', 'executed'].includes(result.orderStatus) ? 'success' : 'error');
  } catch (error) {
    signalCalculations.delete(id);
    await loadSignals();
  }
}

async function rejectSignal(id) {
  if (!confirm('Отклонить заявку?')) return;
  try {
    await api.post(`/signals/${id}/reject`);
    signalCalculations.delete(id);
    await loadSignals();
    showToast('Заявка отклонена.');
  } catch (error) {
    // Error shown in api.request.
  }
}

async function deleteSignal(id) {
  if (!confirm('Удалить заявку из истории? Это действие нельзя отменить.')) return;
  try {
    await api.delete(`/signals/${id}`);
    signalCalculations.delete(id);
    signalItems = signalItems.filter(item => item.id !== id);
    renderSignals();
    showToast('Заявка удалена.');
  } catch (error) {
    // Error shown in api.request.
  }
}

async function loadTelegramStatus() {
  const checkbox = document.getElementById('telegramDisabled');
  try {
    const { enabled } = await api.get('/telegram/status');
    checkbox.checked = !enabled;
    checkbox.disabled = false;
  } catch (error) {
    checkbox.disabled = true;
  }
}

async function setTelegramDisabled(checkbox) {
  const disabled = checkbox.checked;
  checkbox.disabled = true;
  try {
    const { enabled } = await api.post('/telegram/status', { enabled: !disabled });
    checkbox.checked = !enabled;
  } catch (error) {
    checkbox.checked = !disabled;
  } finally {
    checkbox.disabled = false;
  }
}

async function loadAutoApproval() {
  if (autoApprovalUpdating) return;
  const checkbox = document.getElementById('autoApproval');
  const generation = ++autoApprovalGeneration;
  try {
    const { enabled, available } = await api.get('/auto-approval');
    if (generation !== autoApprovalGeneration) return;
    checkbox.checked = enabled;
    checkbox.disabled = !available && !enabled;
  } catch (error) {
    if (generation === autoApprovalGeneration) checkbox.disabled = true;
  }
}

async function setAutoApproval(checkbox) {
  const enabled = checkbox.checked;
  if (enabled && !confirm('Подтверждённые в Telegram заявки всех пользователей будут сразу отправляться на демо-счёт без проверки на сайте. Включить автоодобрение?')) {
    checkbox.checked = false;
    return;
  }
  ++autoApprovalGeneration;
  autoApprovalUpdating = true;
  checkbox.disabled = true;
  try {
    const state = await api.post('/auto-approval', { enabled });
    checkbox.checked = state.enabled;
    checkbox.disabled = !state.available && !state.enabled;
    showToast(state.enabled ? 'Автоодобрение включено для всех пользователей бота.' : 'Автоодобрение выключено.');
  } catch (error) {
    // Error shown in api.request.
  } finally {
    autoApprovalUpdating = false;
    await loadAutoApproval();
  }
}

async function loadAccountKeys() {
  const selector = document.getElementById('accountKey');
  if (!selector) return;
  selector.disabled = true;
  try {
    const state = await api.get('/account-keys');
    if (!state || !Array.isArray(state.accounts) || !state.accounts.length ||
        state.accounts.some(account => !account || typeof account.id !== 'string' ||
          !/^[12]$/.test(account.id) || typeof account.label !== 'string') ||
        !state.accounts.some(account => account.id === state.selected)) {
      showToast('Сервер вернул некорректный список счетов UPSCALE.', 'error');
      return;
    }
    accountKeys = state.accounts;
    selectedAccountKeyId = state.selected;
    selector.innerHTML = accountKeys.map(account =>
      `<option value="${escapeHtml(account.id)}">${escapeHtml(account.label)}</option>`
    ).join('');
    selector.value = selectedAccountKeyId;
    selector.disabled = workEnabled || accountKeys.length < 2;
  } catch (error) {
    selector.disabled = true;
    if (!(error && error.message)) throw error;
  }
}

async function setAccountKey(selector) {
  const previous = selectedAccountKeyId;
  selector.disabled = true;
  try {
    const result = await api.post('/account-keys/active', { keyId: selector.value });
    if (!result || !accountKeys.some(account => account.id === result.selected)) {
      showToast('Сервер выбрал неизвестный счёт UPSCALE.', 'error');
      if (previous !== null) selector.value = previous;
      return;
    }
    selectedAccountKeyId = result.selected;
    selector.value = selectedAccountKeyId;
    ++signalsLoadGeneration;
    signalItems = [];
    signalCalculations.clear();
    renderSignals();
    await loadSignals();
    const account = accountKeys.find(item => item.id === selectedAccountKeyId);
    showToast(`Выбран ${account.label}. Включите работу для подключения.`);
  } catch (error) {
    if (previous !== null) selector.value = previous;
  } finally {
    selector.disabled = workEnabled || accountKeys.length < 2;
  }
}

// Refresh all data
async function refreshData({ automatic = false } = {}) {
  if (!workEnabled) {
    if (!automatic) showToast('Работа остановлена. Нажмите «СТАРТ».', 'error');
    return;
  }
  if (refreshInProgressGeneration === workGeneration) return;
  if (Date.now() < readCooldownUntil) {
    if (!automatic) {
      const seconds = Math.ceil((readCooldownUntil - Date.now()) / 1000);
      showToast(`Лимит API исчерпан. Повторите через ${seconds} сек.`, 'error');
    }
    return;
  }
  const generation = workGeneration;
  refreshInProgressGeneration = generation;
  try {
    document.querySelector('[onclick="refreshData()"]').disabled = true;
    
    // Load account summary
    const summary = await api.get('/account-summary');
    if (generation !== workGeneration) return;
    updateSummary(summary);
    
    // Load positions
    const positions = await api.get('/positions');
    if (generation !== workGeneration) return;
    updatePositions(positions);
    
    // Load orders
    const orders = await api.get('/orders');
    if (generation !== workGeneration) return;
    updateOrders(orders);

    const markets = await api.get('/markets');
    if (generation !== workGeneration) return;
    updateAccountIndexPrice(markets);
    updatePositions(positions, markets);
    updateOrders(orders, markets);

    document.getElementById('connectionStatus').classList.remove('error');
    document.getElementById('statusText').textContent = 'Connected ✓';
    
    const historyLoaded = await loadClosedOrders();
    if (generation === workGeneration && historyLoaded) showToast('Data refreshed successfully ✓', 'success');
  } catch (error) {
    if (generation === workGeneration) {
      document.getElementById('connectionStatus').classList.add('error');
      document.getElementById('statusText').textContent = workEnabled ? 'Connection Error ✗' : 'Остановлено';
    }
  } finally {
    if (refreshInProgressGeneration === generation) {
      document.querySelector('[onclick="refreshData()"]').disabled = false;
      refreshInProgressGeneration = null;
    }
  }
}

async function setWorkEnabled(button) {
  const accountControls = document.getElementById('accountControls');
  const controls = document.getElementById('workControls');
  const accountKeySelector = document.getElementById('accountKey');
  const generation = ++workGeneration;
  button.disabled = true;
  if (accountKeySelector) accountKeySelector.disabled = true;
  if (!workEnabled) {
    document.getElementById('statusText').textContent = 'Подключение...';
    try {
      await api.post('/work/start');
      workEnabled = true;
      button.textContent = 'СТОП';
      accountControls.disabled = false;
      controls.disabled = false;
      renderSignals();
      button.disabled = false;
      await loadAutoApproval();
      await refreshData({ automatic: true });
    } catch (error) {
      button.textContent = 'СТАРТ';
      accountControls.disabled = true;
      controls.disabled = true;
      if (accountKeySelector) accountKeySelector.disabled = accountKeys.length < 2;
      document.getElementById('connectionStatus').classList.add('error');
      document.getElementById('statusText').textContent = 'Остановлено';
    } finally {
      if (generation === workGeneration) button.disabled = false;
    }
  } else {
    workEnabled = false;
    button.textContent = 'СТАРТ';
    for (const id of ['balance', 'pnl', 'riskRatio', 'indexPrice', 'positionCount']) {
      const element = document.getElementById(id);
      if (element) element.textContent = '-';
    }
    document.getElementById('pnl').className = 'value';
    closedOrdersOffset = 0;
    closedOrdersTotal = 0;
    activePositions = [];
    activeOrders = [];
    activeMarkets = [];
    document.getElementById('positionsList').innerHTML = '<p class="empty-state">Нет открытых позиций</p>';
    document.getElementById('closedOrdersList').innerHTML = '<p class="empty-state">Включите работу для загрузки истории.</p>';
    document.getElementById('closedOrdersCount').textContent = '';
    document.getElementById('closedOrdersPrev').disabled = true;
    document.getElementById('closedOrdersNext').disabled = true;
    signalCalculations.clear();
    renderSignals();
    accountControls.disabled = true;
    controls.disabled = true;
    if (accountKeySelector) accountKeySelector.disabled = accountKeys.length < 2;
    document.getElementById('connectionStatus').classList.add('error');
    document.getElementById('statusText').textContent = 'Остановлено';
    try {
      await api.post('/work/stop');
      await loadAutoApproval();
    } catch (error) {
      document.getElementById('statusText').textContent = 'Не удалось остановить сервер';
    } finally {
      button.disabled = false;
    }
  }
}

// Update summary section
function updateAccountIndexPrice(markets) {
  const element = document.getElementById('indexPrice');
  if (!element) return;
  if (!Array.isArray(markets)) {
    element.textContent = '-';
    return;
  }
  const market = markets.find(item =>
    item?.config?.ticker === TRADE_TICKER ||
    item?.config?.ticker === 'BTCUSDT') || markets.find(item =>
    item?.config?.ticker?.toUpperCase().startsWith('BTC'));
  const price = parseFp9(market?.state?.indexPrice);
  element.textContent = formatQuotedFp9(price !== null && price > 0n ? price : null,
    market?.config?.quoteAsset || 'USD');
}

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
function updatePositions(positions, markets = activeMarkets, orders = activeOrders) {
  activePositions = Array.isArray(positions) ? positions : [];
  activeMarkets = Array.isArray(markets) ? markets : [];
  if (arguments.length >= 3) activeOrders = Array.isArray(orders) ? orders : [];
  const list = document.getElementById('positionsList');
  
  if (!activePositions.length) {
    const unlinkedOrders = activeOrders.length
      ? `<div class="position-linked-orders"><h4>Активные ордеры</h4>${activeOrders.map(order => renderActiveOrder(order, activeMarkets)).join('')}</div>`
      : '<p class="empty-state">Нет открытых позиций</p>';
    list.innerHTML = unlinkedOrders;
    return;
  }
  
  const positionIds = new Set(activePositions
    .map(pos => typeof pos.idx === 'string' ? pos.idx : null)
    .filter(Boolean));
  list.innerHTML = activePositions.map(pos => {
    const positionId = typeof pos.idx === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pos.idx)
      ? pos.idx : null;
    const positionKey = typeof pos.idx === 'string' ? pos.idx : null;
    const market = activeMarkets.find(item => item.id === pos.market);
    const ticker = market?.config?.ticker || pos.ticker || pos.market || '-';
    const direction = pos.direction === 'long' || pos.direction === 'short' ? pos.direction : '';
    const size = parseFp9(pos.size);
    const notional = parseFp9(pos.notional);
    const margin = parseFp9(pos.margin);
    const price = parseFp9(market?.state?.indexPrice);
    const entryPrice = size > 0n && notional !== null && notional >= 0n
      ? notional * FP9_SCALE / size : null;
    const currentPrice = price !== null && price > 0n ? price : null;
    const pnl = size > 0n && notional !== null && currentPrice !== null && direction
      ? (size * currentPrice / FP9_SCALE - notional) * (direction === 'long' ? 1n : -1n)
      : null;
    const roi = pnl !== null && margin > 0n ? pnl * FP9_SCALE / margin : null;
    return `
    <div class="position-item ${direction}">
      <div class="position-info">
        <div class="position-header">
          <span class="position-ticker">${escapeHtml(ticker)}</span>
          <span class="position-side ${direction}">${direction ? direction.toUpperCase() : '-'}</span>
        </div>
        <div class="position-details">
          <div class="position-detail">
            <span class="label">Количество</span>
            <span class="value">${fp9Decimal(size) ?? '-'}</span>
          </div>
          <div class="position-detail">
            <span class="label">Цена входа</span>
            <span class="value">${formatQuotedFp9(entryPrice, market?.config?.quoteAsset)}</span>
          </div>
          <div class="position-detail">
            <span class="label">Индексная цена</span>
            <span class="value">${formatQuotedFp9(currentPrice, market?.config?.quoteAsset)}</span>
          </div>
          <div class="position-detail">
            <span class="label" title="Оценка по индексной цене без комиссий и funding">PnL (оценка)</span>
            <span class="value ${pnl === null ? '' : pnl >= 0n ? 'positive' : 'negative'}">${formatQuotedFp9(pnl, market?.config?.quoteAsset, 2)}</span>
          </div>
          <div class="position-detail">
            <span class="label" title="Оценка PnL относительно текущей маржи">ROI (оценка)</span>
            <span class="value ${roi === null ? '' : roi >= 0n ? 'positive' : 'negative'}">${formatPercent(fp9Decimal(roi))}</span>
          </div>
          <div class="position-detail">
            <span class="label">Плечо</span>
            <span class="value">${pos.leverage == null ? '-' : `${fp9Decimal(parseFp9(pos.leverage)) ?? '-'}x`}</span>
          </div>
        </div>
      </div>
      <div class="position-actions">
        <button class="btn btn-warning" onclick="placeStopLoss('${pos.ticker || ''}')">🛑 Stop Loss</button>
        ${positionId
          ? `<button class="btn btn-danger" onclick="closePosition('${positionId}')">✕ Закрыть</button>`
          : '<button class="btn btn-danger" disabled title="Не указан корректный ID позиции">✕ Закрыть</button>'}
      </div>
      ${positionKey ? (() => {
        const linkedOrders = activeOrders.filter(order => order.positionId === positionKey);
        return linkedOrders.length
          ? `<div class="position-linked-orders"><h4>Связанные ордеры</h4>${linkedOrders.map(order => renderActiveOrder(order, activeMarkets)).join('')}</div>`
          : '';
      })() : ''}
    </div>
  `;
  }).join('');

  const unlinkedOrders = activeOrders.filter(order =>
    typeof order.positionId !== 'string' || !positionIds.has(order.positionId));
  if (unlinkedOrders.length) {
    list.innerHTML += `<div class="position-linked-orders unlinked-orders"><h4>Другие активные ордеры</h4>${unlinkedOrders.map(order => renderActiveOrder(order, activeMarkets)).join('')}</div>`;
  }
}

// Update orders section
function updateOrders(orders, markets = []) {
  activeOrders = Array.isArray(orders) ? orders : [];
  activeMarkets = Array.isArray(markets) ? markets : activeMarkets;
  if (activePositions.length) {
    updatePositions(activePositions, activeMarkets, activeOrders);
  }
  const list = document.getElementById('ordersList');
  if (!list) return;
  
  if (!activeOrders.length) {
    list.innerHTML = '<p class="empty-state">Нет активных ордеров</p>';
    return;
  }
  
  list.innerHTML = activeOrders.map(order => renderActiveOrder(order, activeMarkets)).join('');
}

function renderActiveOrder(order, markets = []) {
  const market = markets.find(item => item.id === order.market);
  const ticker = market?.config?.ticker || order.market || '-';
  const triggerPrice = parseFp9(order.triggerPrice);
  const submittedAt = formatSubmittedAt(order.createdAt ?? order.submittedAt);
  return `
    <div class="order-item">
      <div class="order-header">
        <div>
          <strong>${escapeHtml(ticker)}</strong>
          <span style="margin-left: 10px; font-size: 12px; color: var(--text-secondary);">
            ${escapeHtml(order.type || '-')} - ${escapeHtml(order.direction || '-')}
          </span>
        </div>
        <button class="btn btn-danger" onclick="cancelOrder('${order.id}')">✕ Cancel</button>
      </div>
      <div class="order-details">
        <div class="position-detail">
          <span class="label">Подано</span>
          <span class="value">${escapeHtml(submittedAt)}</span>
        </div>
        <div class="position-detail">
          <span class="label">Статус</span>
          <span class="value">${escapeHtml(order.status || '-')}</span>
        </div>
        <div class="position-detail">
          <span class="label">Цена срабатывания</span>
          <span class="value">${formatQuotedFp9(triggerPrice > 0n ? triggerPrice : null, market?.config?.quoteAsset)}</span>
        </div>
      </div>
    </div>
  `;
}

function orderAmount(order) {
  const closingOrder = ['stop', 'take', 'trailing_stop'].includes(order.type);
  return {
    baseAmount: closingOrder || order.sizeMode === 'base',
    amount: parseFp9(!closingOrder && order.sizeMode === 'base' ? order.baseSize : order.amount),
  };
}

function renderClosedOrders(orders) {
  const list = document.getElementById('closedOrdersList');
  if (!orders.length) {
    list.innerHTML = '<p class="empty-state">На этой странице закрытых ордеров нет.</p>';
    return;
  }
  const statuses = {
    executed: 'Исполнен', canceled: 'Отменён', canceled_by_position: 'Отменён при закрытии позиции',
    canceled_by_error: 'Ошибка исполнения', canceled_by_update: 'Заменён',
  };
  const orderById = new Map(orders.filter(order => typeof order.id === 'string').map(order => [order.id, order]));
  const linkedOrders = new Map();
  for (const order of orders) {
    if (typeof order.parentOrderId !== 'string' || !orderById.has(order.parentOrderId)) continue;
    const children = linkedOrders.get(order.parentOrderId) || [];
    children.push(order);
    linkedOrders.set(order.parentOrderId, children);
  }
  const typeLabels = { stop: 'Стоп-лосс', take: 'Тейк-профит', trailing_stop: 'Трейлинг-стоп' };
  const renderLinkedOrder = order => {
    const status = Object.hasOwn(statuses, order.status) ? statuses[order.status] : order.status;
    const { amount } = orderAmount(order);
    const trigger = [order.triggerPrice, order.stopPrice, order.stopTriggerPrice]
      .map(parseFp9)
      .find(price => price !== null && price > 0n) ?? null;
    const executionPrice = parseFp9(order.indexPrice);
    const pnl = parseFp9(order.realizedPnl);
    const label = typeLabels[order.type] || order.type || 'Ордер';
    return `<div class="closed-order-linked">
      <strong>${escapeHtml(label)} · ${escapeHtml(status || '-')}</strong>
      <span>${trigger === null ? '' : `SL ${formatQuotedFp9(trigger, 'USD')} · `}
      исполнение ${formatQuotedFp9(executionPrice, 'USD')} · объём ${fp9Decimal(amount) ?? '-'} BTC
      · <span class="${pnl === null ? '' : pnl < 0n ? 'negative' : 'positive'}">PnL ${pnl === null ? '-' : formatQuotedFp9(pnl, 'USD')}</span></span>
      ${order.errorCode ? `<span>Ошибка: ${escapeHtml(order.errorCode)}</span>` : ''}
      ${order.reason ? `<span>Причина отмены: ${escapeHtml(order.reason)}</span>` : ''}
    </div>`;
  };
  list.innerHTML = orders.filter(order => !order.parentOrderId || !orderById.has(order.parentOrderId)).map(order => {
    const { baseAmount, amount } = orderAmount(order);
    const date = typeof order.createdAt === 'string' ? new Date(order.createdAt) : null;
    const created = date && !Number.isNaN(date.getTime()) ? date.toLocaleString('ru-RU') : '-';
    const price = formatQuotedFp9(parseFp9(order.indexPrice), 'USD');
    const pnl = parseFp9(order.realizedPnl);
    const status = Object.hasOwn(statuses, order.status) ? statuses[order.status] : order.status;
    const stopPrice = parseFp9(order.stopTriggerPrice);
    return `
      <div class="closed-order-item">
        <div class="closed-order-header">
          <div><strong>BTC</strong> <span>${escapeHtml(order.type || '-')} · ${escapeHtml(order.direction || '-')}</span></div>
          <span>${escapeHtml(status || '-')} · ${escapeHtml(created)}</span>
        </div>
        <div class="closed-order-summary">
          <span>${baseAmount ? `Количество: ${fp9Decimal(amount) ?? '-'} BTC` : `Сумма: ${formatQuotedFp9(amount, 'USD')}`}</span>
          <span>Исполнение: ${price}</span>
          ${stopPrice !== null && stopPrice > 0n ? `<span>SL: ${formatQuotedFp9(stopPrice, 'USD')}</span>` : ''}
          <span class="${pnl === null ? '' : pnl < 0n ? 'negative' : 'positive'}">PnL: ${pnl === null ? '-' : formatQuotedFp9(pnl, 'USD')}</span>
        </div>
        ${(linkedOrders.get(order.id) || []).map(renderLinkedOrder).join('')}
        ${order.errorCode ? `<div class="closed-order-note">Ошибка: ${escapeHtml(order.errorCode)}</div>` : ''}
        ${order.reason ? `<div class="closed-order-note">Причина отмены: ${escapeHtml(order.reason)}</div>` : ''}
      </div>`;
  }).join('');
}

async function loadClosedOrders(offset = closedOrdersOffset) {
  if (!workEnabled || closedOrdersLoadingGeneration === workGeneration) return false;
  if (Date.now() < readCooldownUntil) {
    const seconds = Math.ceil((readCooldownUntil - Date.now()) / 1000);
    showToast(`Лимит API исчерпан. Повторите через ${seconds} сек.`, 'error');
    return false;
  }
  const generation = workGeneration;
  const previous = document.getElementById('closedOrdersPrev');
  const next = document.getElementById('closedOrdersNext');
  const count = document.getElementById('closedOrdersCount');
  closedOrdersLoadingGeneration = generation;
  previous.disabled = true;
  next.disabled = true;
  let loaded = false;
  try {
    const history = await api.get(`/orders/history?offset=${offset}`);
    if (generation !== workGeneration) return false;
    closedOrdersOffset = offset;
    closedOrdersTotal = history.totalCount;
    renderClosedOrders(history.data);
    count.textContent = history.data.length
      ? `${offset + 1}–${offset + history.data.length} из ${history.totalCount}`
      : `Всего: ${history.totalCount}`;
    loaded = true;
    return true;
  } catch (error) {
    if (generation === workGeneration) {
      document.getElementById('closedOrdersList').innerHTML = '<p class="empty-state">Не удалось загрузить историю ордеров.</p>';
      count.textContent = '';
    }
    return false;
  } finally {
    if (closedOrdersLoadingGeneration === generation) closedOrdersLoadingGeneration = null;
    if (generation === workGeneration && loaded) {
      previous.disabled = closedOrdersOffset === 0;
      next.disabled = closedOrdersOffset + 20 >= closedOrdersTotal;
    }
  }
}

function changeClosedOrdersPage(direction) {
  const offset = closedOrdersOffset + direction * 20;
  if ((direction === -1 || direction === 1) && offset >= 0 && offset < closedOrdersTotal) {
    return loadClosedOrders(offset);
  }
}

// Open position
async function openPosition(e) {
  e?.preventDefault?.();
  
  const side = document.getElementById('side').value;
  const quantity = document.getElementById('quantity').value;
  const leverage = document.getElementById('leverage').value;
  
  if (!side || !quantity) {
    showToast('Все поля обязательны', 'error');
    return;
  }
  
  try {
    const btn = e?.target?.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    
    const result = await api.post('/api/positions/open', {
      ticker: TRADE_TICKER,
      side,
      quantity: parseFloat(quantity),
      leverage: parseFloat(leverage)
    });
    
    showToast(`Позиция открыта для ${TRADE_TICKER}`, 'success');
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
async function closePosition(positionId) {
  if (!confirm(`Закрыть позицию ${positionId}?`)) return;
  
  try {
    await api.post(`/positions/close/${encodeURIComponent(positionId)}`);
    showToast('Запрос на закрытие позиции отправлен', 'success');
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
  
  const orderType = document.getElementById('orderType').value;
  const side = document.getElementById('orderSide').value;
  const quantity = document.getElementById('orderQuantity').value;
  const price = document.getElementById('orderPrice').value;
  
  if (!orderType || !side || !quantity) {
    showToast('Все поля обязательны', 'error');
    return;
  }
  
  try {
    const btn = e?.target?.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    
    const payload = {
      ticker: TRADE_TICKER,
      orderType,
      side,
      quantity: parseFloat(quantity),
      leverage: '1'
    };
    
    if (price) {
      payload.price = parseFloat(price);
    }
    
    await api.post('/api/orders', payload);
    showToast(`Ордер создан для ${TRADE_TICKER}`, 'success');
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
  const workButton = document.getElementById('workEnabled');
  workButton.addEventListener('click', () => setWorkEnabled(workButton));
  const telegramCheckbox = document.getElementById('telegramDisabled');
  telegramCheckbox.addEventListener('change', () => setTelegramDisabled(telegramCheckbox));
  const autoCheckbox = document.getElementById('autoApproval');
  autoCheckbox.addEventListener('change', () => setAutoApproval(autoCheckbox));
  const accountKeySelector = document.getElementById('accountKey');
  accountKeySelector.addEventListener('change', () => setAccountKey(accountKeySelector));
  Promise.resolve(loadAccountKeys()).then(loadSignals);
  loadTelegramStatus();
  loadAutoApproval();
  loadAutoApproval();
  
  // Auto-refresh positions every 30 seconds
  setInterval(() => {
    refreshData({ automatic: true });
    loadSignals();
  }, 30000);
});
