#!/usr/bin/env node

/**
 * Web Dashboard Demo
 * 
 * This script starts the UPSACEL Trading Dashboard with example data.
 * Usage: npm run server
 */

import dotenv from 'dotenv';
import { TradeManager } from '../lib/trade-manager.js';

dotenv.config();

const API_KEY = process.env.UPSCALE_API_KEY;

if (!API_KEY) {
  console.error(`
❌ ERROR: UPSCALE_API_KEY not found!

Please create a .env file in the root directory with:
  UPSCALE_API_KEY=your_api_key_here

You can get an API key from:
  - UPSACEL app: Settings → API Keys
  - Or via POST /user/api-keys endpoint
  `);
  process.exit(1);
}

// Verify API key format
if (!API_KEY.includes('sk_') && !API_KEY.includes('sk-')) {
  console.warn(`
⚠️  WARNING: API key format looks unusual.
   Make sure you've copied it correctly from UPSACEL app.
  `);
}

console.log(`
╔════════════════════════════════════════════════════════╗
║                                                        ║
║   📈  UPSACEL Trading Dashboard                       ║
║                                                        ║
║   ✓ SDK ready                                         ║
║   ✓ API key configured                                ║
║   ✓ Web server starting...                            ║
║                                                        ║
║   Open: http://localhost:3000                         ║
║                                                        ║
╚════════════════════════════════════════════════════════╝
`);

// Test connection
const manager = new TradeManager(API_KEY);

try {
  console.log('🔍 Testing API connection...\n');
  const summary = await manager.getAccountSummary();
  
  console.log('✅ Connection successful!\n');
  console.log('📊 Account Summary:');
  console.log(`   Balance:   $${summary.balance?.split('.')[0] || '—'}`);
  console.log(`   Positions: ${summary.positions?.length || 0}`);
  console.log(`   Risk:      ${(parseFloat(summary.riskRatio) * 100).toFixed(2)}%\n`);
  
  console.log('🚀 Dashboard is ready to use!\n');
} catch (error) {
  console.error(`
❌ Connection failed!

${error.message}

Troubleshooting:
  1. Check if UPSCALE_API_KEY is correct
  2. Verify your internet connection
  3. Check if UPSACEL API is accessible
  `);
  process.exit(1);
}
