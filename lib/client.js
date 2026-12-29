import { randomUUID } from 'node:crypto';

const BASE_URL = 'https://api.upscale.trade';

/**
 * Fixed-point 9 decimals converter
 */
export function toFp9(value) {
  if (typeof value === 'string') {
    const [intPart = '0', fracPart = '0'] = value.split('.');
    const paddedFrac = fracPart.padEnd(9, '0').slice(0, 9);
    return BigInt(intPart + paddedFrac);
  }
  return BigInt(value);
}

export function fromFp9(raw) {
  const value = BigInt(raw);
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(10, '0');
  return `${negative ? '-' : ''}${digits.slice(0, -9)}.${digits.slice(-9)}`;
}

/**
 * UPSACEL API Client
 */
export class UpscaleClient {
  constructor(apiKey, { signal } = {}) {
    if (!apiKey) {
      throw new Error('API key is required');
    }
    this.apiKey = apiKey;
    this.signal = signal;
  }

  async request(method, path, body = null, options = {}) {
    if (this.signal?.aborted) {
      throw new Error('Dashboard work stopped');
    }
    const url = `${BASE_URL}${path}`;
    const headers = {
      'Authorization': `Bearer ${this.apiKey}`,
      ...(body ? {
        'Content-Type': 'application/json',
        'x-idempotency-key': randomUUID(),
      } : {}),
    };

    const fetchOptions = {
      method,
      headers,
      ...(body && { body: JSON.stringify(body) }),
      ...(this.signal && { signal: this.signal }),
      timeout: options.timeout || 30000,
    };

    const response = await fetch(url, fetchOptions);
    
    // Handle responses properly
    const contentType = response.headers.get('content-type');
    let data;
    
    if (response.ok) {
      // Success response
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const text = await response.text();
        data = text ? JSON.parse(text) : {};
      }
    } else {
      // Error response
      try {
        data = await response.json();
      } catch (e) {
        const text = await response.text();
        data = text ? { raw: text } : {};
      }
    }

    if (!response.ok) {
      const error = new Error(
        `${method} ${path} -> ${response.status} ${data?.error}: ${data?.message}`
      );
      error.statusCode = response.status;
      error.error = data?.error;
      error.message = data?.message;
      if (response.status === 429) {
        error.retryAfter = response.headers.get('retry-after');
      }
      throw error;
    }

    return data;
  }

  /**
   * Accounts API
   */
  async getAccountsWithRiskStatus() {
    return this.request('GET', '/accounts/with-risk-status');
  }

  async getAccountRiskStatus(accountId) {
    return this.request('GET', `/accounts/${accountId}/risk-status`);
  }

  async getAccountsRiskStatus() {
    return this.request('GET', '/accounts/risk-status');
  }

  async getAccountEquityHistory(accountId, options = {}) {
    const params = new URLSearchParams();
    if (options.timestamp !== undefined) params.append('timestamp', options.timestamp);
    if (options.duration !== undefined) params.append('duration', options.duration);
    if (options.limit) params.append('limit', options.limit);
    if (options.offset) params.append('offset', options.offset);
    return this.request('GET', `/accounts/${accountId}/equity-history?${params}`);
  }

  async getAccountStats(accountId) {
    return this.request('GET', `/accounts/${accountId}/stats`);
  }

  async getAccountsEvents(options = {}) {
    const params = new URLSearchParams();
    if (options.limit) params.append('limit', options.limit);
    if (options.offset) params.append('offset', options.offset);
    return this.request('GET', `/accounts/events?${params}`);
  }

  /**
   * Markets API
   */
  async getMarkets(accountId, options = {}) {
    const params = new URLSearchParams({ accountId });
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/v2/markets?${params}`);
  }

  async getMarket(id) {
    return this.request('GET', `/v2/markets/${id}`);
  }

  /**
   * Orders API
   */
  async createOrder(order) {
    return this.request('POST', '/orders', order);
  }

  async getActiveOrders(accountId, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/orders/${accountId}/active?${params}`);
  }

  async getActiveOrdersByTicker(accountId, ticker, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/orders/${accountId}/${ticker}/active?${params}`);
  }

  async getOrdersHistoryByTicker(accountId, ticker, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/orders/${accountId}/${ticker}/history?${params}`);
  }

  async updateOrder(orderId, updates) {
    return this.request('PATCH', `/orders/${orderId}`, updates);
  }

  async cancelOrder(orderId) {
    return this.request('DELETE', `/orders/${orderId}`);
  }

  async closeAllOrders(accountId) {
    return this.request('POST', `/orders/${accountId}/close-all`, {});
  }

  /**
   * Positions API
   */
  async getActivePositions(accountId, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/positions/${accountId}/active?${params}`);
  }

  async getPosition(positionId) {
    return this.request('GET', `/positions/${positionId}`);
  }

  async getPositionHistory(positionId, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/positions/${positionId}/history?${params}`);
  }

  async getPositionsPortfolioHistory(accountId, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/positions/${accountId}/portfolio/history?${params}`);
  }

  async getActivePositionsByTicker(accountId, ticker, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/positions/${accountId}/${ticker}/active?${params}`);
  }

  async getPositionsHistoryByTicker(accountId, ticker, options = {}) {
    const params = new URLSearchParams();
    if (options.offset) params.append('offset', options.offset);
    if (options.limit) params.append('limit', options.limit);
    return this.request('GET', `/positions/${accountId}/${ticker}/history?${params}`);
  }

  async getOpenNotionalByTicker(accountId, ticker) {
    return this.request('GET', `/positions/${accountId}/${ticker}/open-notional`);
  }

  async getScalpingCoefficient(accountId, ticker) {
    return this.request('GET', `/positions/${accountId}/${ticker}/scalping-coefficient`);
  }

  async changeMargin(positionId, margin) {
    return this.request('PATCH', `/positions/${positionId}/margin`, { margin });
  }

  async closeAllPositions(accountId) {
    return this.request('POST', `/positions/${accountId}/close-all`, {});
  }

  /**
   * User API
   */
  async createApiKey(options = {}) {
    return this.request('POST', '/user/api-keys', options);
  }
}
