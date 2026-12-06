/**
 * Trade Manager — высокоуровневый интерфейс для торговли
 */
import { UpscaleClient, toFp9, fromFp9 } from './client.js';

export class TradeManager {
  constructor(apiKey) {
    this.client = new UpscaleClient(apiKey);
  }

  /**
   * Открыть позицию
   * @param {string} accountId - ID торгового счёта
   * @param {string} marketId - ID рынка
   * @param {'long'|'short'} direction - Направление (long/short)
   * @param {string|number} reserve - Резерв в котируемой валюте
   * @param {string|number} leverage - Кредитный рычаг (10x, 25x и т.д.)
   * @returns {Promise<Object>} Созданный ордер
   */
  async openPosition(accountId, marketId, direction, reserve, leverage) {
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
   * @param {string} accountId - ID счёта
   * @param {string} positionId - ID позиции
   * @param {string|number} [amount] - Часть позиции для закрытия (опционально)
   * @returns {Promise<Object>} Созданный ордер
   */
  async closePosition(accountId, positionId, amount = null) {
    const position = await this.client.getPosition(positionId);
    
    return this.client.createOrder({
      positionId,
      type: 'take',
      triggerPrice: toFp9('0'),
      amount: amount ? toFp9(amount) : toFp9(position.size),
    });
  }

  /**
   * Закрыть все позиции одной командой
   * @param {string} accountId - ID счёта
   * @returns {Promise<Object>} Результат
   */
  async closeAllPositions(accountId) {
    return this.client.closeAllPositions(accountId);
  }

  /**
   * Получить статус позиции (проверка запаса прочности)
   * @param {string} accountId - ID счёта
   * @returns {Promise<Object>} Статус риска с текущим эквити и маржой
   */
  async getRiskStatus(accountId) {
    return this.client.getAccountRiskStatus(accountId);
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
   * @param {string} accountId - ID счёта
   * @returns {Promise<Object>} Статистика с читаемыми числами
   */
  async getAccountSummary(accountId) {
    const [account, stats, positions] = await Promise.all([
      this.client.getAccountRiskStatus(accountId),
      this.client.getAccountStats(accountId),
      this.client.getActivePositions(accountId),
    ]);

    return {
      accountId,
      equity: fromFp9(account.currentEquity),
      marginRatio: fromFp9(account.marginRatio),
      positionCount: positions.length,
      totalVolume: positions.reduce((sum, p) => BigInt(sum) + BigInt(p.size), BigInt(0)).toString(),
      stats: {
        pnl: stats.pnl ? fromFp9(stats.pnl) : '0',
        totalTrades: stats.totalTrades || 0,
        winRate: stats.winRate ? (Number(stats.winRate) * 100).toFixed(2) + '%' : '0%',
      },
    };
  }
}
