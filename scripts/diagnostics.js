#!/usr/bin/env node

/**
 * Server Diagnostics
 * Quick health check and status report
 */

import http from 'http';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const API_URL = 'http://localhost:3000';
const ENDPOINTS = [
  '/api/health',
  '/api/account-summary',
  '/api/positions',
  '/api/orders',
  '/api/risk-status',
  '/api/markets',
];

async function checkEndpoint(endpoint) {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const url = new URL(API_URL + endpoint);
    
    const req = http.get(url, { timeout: 5000 }, (res) => {
      const duration = Date.now() - startTime;
      resolve({
        endpoint,
        status: res.statusCode,
        duration,
        ok: res.statusCode >= 200 && res.statusCode < 300,
      });
    });
    
    req.on('error', (error) => {
      resolve({
        endpoint,
        status: 0,
        duration: Date.now() - startTime,
        ok: false,
        error: error.message,
      });
    });
    
    req.on('timeout', () => {
      req.destroy();
      resolve({
        endpoint,
        status: 0,
        duration: 5000,
        ok: false,
        error: 'timeout',
      });
    });
  });
}

async function main() {
  console.log('\n╔════════════════════════════════════════════════════════╗');
  console.log('║          UPSACEL Trading Dashboard - Diagnostics       ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');

  console.log('🔍 Checking server connectivity...');
  
  // Check if server is running
  try {
    const healthRes = await checkEndpoint('/api/health');
    if (!healthRes.ok) {
      console.log('\n❌ Server is not running!');
      console.log('\nTo start the server, run:');
      console.log('  npm run server');
      process.exit(1);
    }
  } catch (error) {
    console.log('\n❌ Server connection failed:', error.message);
    process.exit(1);
  }

  console.log('✓ Server is running\n');

  // Check all endpoints
  console.log('📊 Checking API endpoints:\n');
  
  const results = await Promise.all(ENDPOINTS.map(checkEndpoint));
  
  let allOk = true;
  for (const result of results) {
    const statusIcon = result.ok ? '✓' : '✗';
    const statusText = result.ok ? 'OK' : `FAIL (${result.status})`;
    console.log(`  ${statusIcon} ${result.endpoint.padEnd(25)} ${statusText.padEnd(15)} ${result.duration}ms`);
    
    if (!result.ok) {
      allOk = false;
      if (result.error) {
        console.log(`    Error: ${result.error}`);
      }
    }
  }

  console.log('\n╔════════════════════════════════════════════════════════╗');
  if (allOk) {
    console.log('║              ✅ All Systems Operational!               ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');
    console.log('Dashboard available at: http://localhost:3000\n');
  } else {
    console.log('║           ⚠️  Some endpoints are not working           ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');
    console.log('Check server logs for details.\n');
  }
}

main().catch(console.error);
