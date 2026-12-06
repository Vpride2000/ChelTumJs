/**
 * Быстрый старт с UPSACEL API
 * 
 * Пример: открытие и закрытие позиции
 */
import { UpscaleClient, fromFp9 } from '../lib/index.js';

const API_KEY = process.env.UPSCALE_API_KEY || 'YOUR_API_KEY_HERE';

async function main() {
  const client = new UpscaleClient(API_KEY);

  try {
    console.log('📊 Загрузка счётов...');
    const accounts = await client.getAccountsWithRiskStatus();
    
    if (!accounts || accounts.length === 0) {
      console.log('❌ Нет доступных счётов');
      return;
    }

    const account = accounts[0];
    console.log(`✅ Аккаунт: ${account.accountId}`);
    console.log(`💰 Эквити: ${fromFp9(account.riskStatus.currentEquity)}`);
    console.log(`📈 Мартин-рацио: ${fromFp9(account.riskStatus.marginRatio)}`);

    console.log('\n📍 Загрузка доступных рынков...');
    const markets = await client.getMarkets(account.accountId, { limit: 5 });
    
    if (!markets || markets.length === 0) {
      console.log('❌ Нет доступных рынков');
      return;
    }

    const market = markets[0];
    console.log(`✅ Рынок: ${market.config.ticker}`);
    console.log(`💵 Цена: ${fromFp9(market.state.indexPrice)}`);
    console.log(`📊 Комиссия: ${fromFp9(market.config.takerFee)}%`);

    console.log('\n📋 Пример открытия позиции:');
    console.log(`
      const order = await client.createOrder({
        marketId: '${market.id}',
        type: 'market',
        direction: 'long',
        amount: 100,      // резерв в USD
        leverage: 10,     // 10x
      });
    `);

    console.log('\n📂 Загрузка активных позиций...');
    const positions = await client.getActivePositions(account.accountId, { limit: 5 });
    
    if (positions.length > 0) {
      console.log(`✅ Активных позиций: ${positions.length}`);
      positions.forEach(pos => {
        console.log(`  • ${pos.direction} ${fromFp9(pos.size)} (размер)`);
      });
    } else {
      console.log('ℹ️  Нет активных позиций');
    }

    console.log('\n✨ Успешно!');

  } catch (error) {
    console.error('❌ Ошибка:', error.message);
    process.exit(1);
  }
}

main();
