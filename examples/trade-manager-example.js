/**
 * Пример использования TradeManager — высокоуровневого интерфейса
 */
import { TradeManager } from '../lib/index.js';

const API_KEY = process.env.UPSCALE_API_KEY || 'YOUR_API_KEY_HERE';

async function main() {
  const manager = new TradeManager(API_KEY);

  try {
    console.log('🚀 Инициализация TradeManager...\n');

    // Получить счёта
    const accounts = await manager.client.getAccountsWithRiskStatus();
    if (!accounts || accounts.length === 0) {
      throw new Error('Нет доступных счётов');
    }

    const accountId = accounts[0].accountId;
    console.log(`📊 Работаю со счётом: ${accountId}`);

    // Получить сводку
    const summary = await manager.getAccountSummary(accountId);
    console.log('\n💼 Сводка счёта:');
    console.log(`  Эквити: ${summary.equity}`);
    console.log(`  Мартин-рацио: ${summary.marginRatio}`);
    console.log(`  Открытых позиций: ${summary.positionCount}`);
    console.log(`  PnL: ${summary.stats.pnl}`);
    console.log(`  Волатильность: ${summary.stats.winRate}`);

    // Получить рынки
    const markets = await manager.client.getMarkets(accountId, { limit: 3 });
    if (markets.length > 0) {
      console.log(`\n🏪 Первые 3 рынка:`);
      markets.forEach(m => {
        const price = manager.client.constructor.prototype.constructor === UpscaleClient
          ? parseFloat(manager.client.constructor.fromFp9?.(m.state.indexPrice) || '0')
          : 0;
        console.log(`  • ${m.config.ticker} - цена: $${price}`);
      });
    }

    // Получить активные позиции
    const positions = await manager.client.getActivePositions(accountId);
    if (positions.length > 0) {
      console.log(`\n📍 Активные позиции (${positions.length}):`);
      positions.forEach(pos => {
        console.log(`  • ${pos.direction.toUpperCase()} размер: ${pos.size}`);
      });
    } else {
      console.log('\n📍 Нет активных позиций');
    }

    console.log('\n✨ Готово!');
    
  } catch (error) {
    console.error('❌ Ошибка:', error.message);
    process.exit(1);
  }
}

main();
