/**
 * Trade Manager — высокоуровневый интерфейс для торговли
 */
import { UpscaleClient, toFp9, fromFp9 } from './client.js';

export class TradeManager {
  constructor(apiKey, options = {}) {
    this.client = new UpscaleClient(apiKey, options);
    this.accountId = null;
    this.equityHistoryCache = null;
    this.equityHistoryCacheAt = 0;
  }

  /**
   * Инициализировать manager и получить accountId
   */
  async initialize(accountId = null) {
    try {
      const accounts = await this.client.getAccountsWithRiskStatus();
      if (!accounts || accounts.length === 0) {
        throw new Error('No trading accounts found');
      }
      if (accountId !== null && !accounts.some(account => account.accountId === accountId)) {
        const error = new Error(`Trading account ${accountId} is not available for this API key`);
        error.statusCode = 409;
        throw error;
      }
      this.accountId = accountId ?? accounts[0].accountId;
      return this.accountId;
    } catch (error) {
      const initializationError = new Error(`Failed to initialize TradeManager: ${error.message}`);
      initializationError.statusCode = error.statusCode;
      initializationError.error = error.error;
      initializationError.retryAfter = error.retryAfter;
      throw initializationError;
    }
  }

  /**
   * Открыть позицию
   * @param {string} marketId - ID рынка
   * @param {'long'|'short'} direction - Направление (long/short)
   * @param {string|number} reserve - Резерв в котируемой валюте
   * @param {string|number} leverage - Кредитный рычаг (10x, 25x и т.д.)
   * @returns {Promise<Object>} Созданный ордер
   */
  async openPosition(marketId, direction, reserve, leverage) {
    return this.client.createOrder({
      marketId,
      type: 'market',
      direction,
      amount: toFp9(reserve),
      leverage: toFp9(leverage),
    });
  }

  /**
   * Закрыть позицию по рынку
   * @param {string} positionId - ID позиции
   * @param {string|number} [amount] - Размер закрываемой части в единицах базового актива
   * @returns {Promise<Object>} Созданный ордер
   */
  async closePosition(positionId, amount = null) {
    const position = await this.client.getPosition(positionId);

    if (position.trader !== this.accountId) {
      throw new Error('Position does not belong to the initialized account');
    }

    let closeAmount;
    if (amount !== null) {
      const value = String(amount);
      if (!/^(?:0|[1-9]\d*)(?:\.\d{1,9})?$/.test(value) || toFp9(value) <= 0n) {
        throw new Error('Close amount must be positive with at most 9 decimal places');
      }
      closeAmount = toFp9(value).toString();
    } else {
      const positionSize = BigInt(position.size);
      if (positionSize === 0n) {
        throw new Error('Position size must be non-zero to close');
      }
      closeAmount = (positionSize < 0n ? -positionSize : positionSize).toString();
    }

    return this.client.createOrder({
      accountId: this.accountId,
      marketId: position.market,
      positionId,
      type: 'take',
      direction: position.direction,
      triggerPrice: '0',
      amount: closeAmount,
    });
  }

  /**
   * Закрыть все позиции одной командой
   * @returns {Promise<Object>} Результат
   */
  async closeAllPositions() {
    return this.client.closeAllPositions(this.accountId);
  }

  /**
   * Получить статус позиции (проверка запаса прочности)
   * @returns {Promise<Object>} Статус риска с текущим эквити и маржой
   */
  async getRiskStatus() {
    return this.client.getAccountRiskStatus(this.accountId);
  }

  /**
   * Поменять маржу открытой позиции
   * @param {string} positionId - ID позиции
   * @param {string|number} newMargin - Новое значение маржи
   * @returns {Promise<Object>} Обновленная позиция
   */
  async adjustMargin(positionId, newMargin) {
    return this.client.changeMargin(positionId, toFp9(newMargin));
  }

  /**
   * Поместить ордер на вход по лимитной цене
   * @param {string} marketId - ID рынка
   * @param {'long'|'short'} direction - Направление
   * @param {string|number} reserve - Резерв
   * @param {string|number} leverage - Рычаг
   * @param {string|number} limitPrice - Лимитная цена входа
   * @returns {Promise<Object>} Созданный ордер
   */
  async limitEntry(marketId, direction, reserve, leverage, limitPrice) {
    return this.client.createOrder({
      marketId,
      type: 'limit',
      direction,
      amount: toFp9(reserve),
      leverage: toFp9(leverage),
      triggerPrice: toFp9(limitPrice),
    });
  }

  /**
   * Поместить stop-loss ордер
   * @param {string} positionId - ID позиции
   * @param {string|number} stopPrice - Цена stop-loss
   * @returns {Promise<Object>} Созданный ордер
   */
  async placeStopLoss(positionId, stopPrice) {
    return this.client.createOrder({
      positionId,
      type: 'stop',
      triggerPrice: toFp9(stopPrice),
    });
  }

  /**
   * Поместить trailing stop
   * @param {string} positionId - ID позиции
   * @param {string|number} trailingDistance - Расстояние следующего止損
   * @returns {Promise<Object>} Созданный ордер
   */
  async placeTrailingStop(positionId, trailingDistance) {
    return this.client.createOrder({
      positionId,
      type: 'trailing_stop',
      triggerPrice: toFp9(trailingDistance),
    });
  }

  /**
   * Получить удобную статистику счёта
   * @returns {Promise<Object>} Статистика с читаемыми числами
   */
  async getAccountSummary() {
    const [account, stats, positions] = await Promise.all([
      this.client.getAccountRiskStatus(this.accountId),
      this.client.getAccountStats(this.accountId),
      this.client.getActivePositions(this.accountId),
    ]);

    const statsData = stats || {};
    const statsPnl = statsData.profit ?? statsData.pnl;
    const pnl = statsPnl === undefined && Object.keys(statsData).length === 0
      ? '0' : fromFp9(statsPnl);
    const activePositions = Array.isArray(positions) ? positions : [];
    const equityRaw = account.currentEquity ?? account.currentBalance;
    const positionMarginsAvailable = activePositions.every(position =>
      typeof position.margin === 'string' && /^-?\d+$/.test(position.margin));
    const marginTotal = positionMarginsAvailable
      ? activePositions.reduce((total, position) => total + BigInt(position.margin), 0n)
      : null;
    const equityValue = typeof equityRaw === 'string' && /^-?\d+$/.test(equityRaw)
      ? BigInt(equityRaw) : null;
    const marginRatio = typeof account.marginRatio === 'string' && /^-?\d+$/.test(account.marginRatio)
      ? fromFp9(account.marginRatio)
      : marginTotal === null ? null
        : equityValue !== null && equityValue > 0n
          ? fromFp9(marginTotal * 1000000000n / equityValue)
          : activePositions.length === 0 ? '0' : null;
    const pnlLastThreeDays = await this.getPnlLastThreeDays(equityRaw);

    return {
      accountId: this.accountId,
      equity: equityRaw === undefined || equityRaw === null ? null : fromFp9(equityRaw),
      marginRatio,
      positionCount: activePositions.length,
      totalVolume: activePositions.reduce((sum, position) =>
        sum + BigInt(position.size || 0), 0n).toString(),
      stats: {
        pnl,
        pnlLastThreeDays,
        totalTrades: statsData.positionsCount ?? statsData.totalTrades ?? 0,
        winRate: statsData.winratePercent === undefined
          ? statsData.winRate || '0%'
          : `${Number(statsData.winratePercent).toFixed(2)}%`,
      },
    };
  }

  async getPnlLastThreeDays(currentEquity, now = Date.now()) {
    const period = 3 * 24 * 60 * 60 * 1000;
    if (!this.equityHistoryCache || now - this.equityHistoryCacheAt >= 5 * 60 * 1000) {
      const start = now - period;
      const history = await this.client.getAccountEquityHistory(this.accountId, {
        timestamp: start,
        duration: period,
      });
      if (!Array.isArray(history)) {
        throw new Error('UPSACEL returned invalid account equity history.');
      }
      this.equityHistoryCache = history;
      this.equityHistoryCacheAt = now;
    }

    if (typeof currentEquity !== 'string' || !/^-?\d+$/.test(currentEquity)) return null;
    const start = now - period;
    const baseline = this.equityHistoryCache
      .filter(point => point && Number.isFinite(point.timestamp) &&
        point.timestamp >= start && typeof point.volume === 'string' && /^-?\d+$/.test(point.volume))
      .sort((left, right) => left.timestamp - right.timestamp)[0];
    if (!baseline) return null;
    return fromFp9(BigInt(currentEquity) - BigInt(baseline.volume));
  }
}
