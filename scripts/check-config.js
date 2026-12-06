#!/usr/bin/env node

/**
 * Configuration Checker
 * Verifies if the application is properly configured before running
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

console.log('\n╔════════════════════════════════════════════════════════╗');
console.log('║          UPSACEL Trading Dashboard - Config Check      ║');
console.log('╚════════════════════════════════════════════════════════╝\n');

let hasErrors = false;

// 1. Check .env file
console.log('📋 Checking configuration file...');
const envPath = path.join(projectRoot, '.env');
if (!fs.existsSync(envPath)) {
  console.log('  ❌ .env file not found');
  console.log('  → Create .env file from .env.example:');
  console.log('    cp .env.example .env');
  hasErrors = true;
} else {
  console.log('  ✓ .env file found');
}

// 2. Load .env
dotenv.config();

// 3. Check API key
console.log('\n🔑 Checking API key...');
const apiKey = process.env.UPSCALE_API_KEY;
if (!apiKey) {
  console.log('  ❌ UPSCALE_API_KEY is not set');
  console.log('  → Add to .env: UPSCALE_API_KEY=your_key_here');
  hasErrors = true;
} else if (apiKey === 'your_api_key_here' || apiKey.includes('example')) {
  console.log('  ❌ UPSCALE_API_KEY contains placeholder value');
  console.log('  → Replace with real API key from UPSACEL app');
  hasErrors = true;
} else {
  console.log('  ✓ UPSCALE_API_KEY is configured');
  console.log(`    Key: ${apiKey.substring(0, 10)}...${apiKey.substring(apiKey.length - 5)}`);
}

// 4. Check API key format
console.log('\n🔐 Validating API key format...');
if (apiKey && !apiKey.includes('usk_') && !apiKey.includes('sk_')) {
  console.log('  ⚠️  WARNING: API key format looks unusual');
  console.log('  → Expected format: usk_* or sk_*');
  console.log('  → Continuing anyway...');
} else {
  console.log('  ✓ API key format looks valid');
}

// 5. Check PORT
console.log('\n🚪 Checking PORT configuration...');
const port = process.env.PORT || 3000;
console.log(`  ✓ PORT is set to: ${port}`);

// 6. Check dependencies
console.log('\n📦 Checking dependencies...');
const packagePath = path.join(projectRoot, 'package.json');
if (fs.existsSync(packagePath)) {
  const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  
  const required = ['express', 'dotenv'];
  let depsOk = true;
  
  for (const dep of required) {
    if (deps[dep]) {
      console.log(`  ✓ ${dep} is installed`);
    } else {
      console.log(`  ❌ ${dep} is NOT installed`);
      depsOk = false;
    }
  }
  
  if (!depsOk) {
    console.log('\n  → Run: npm install');
    hasErrors = true;
  }
} else {
  console.log('  ❌ package.json not found');
  hasErrors = true;
}

// 7. Check required files
console.log('\n📂 Checking required files...');
const requiredFiles = [
  'server.js',
  'lib/client.js',
  'lib/trade-manager.js',
  'public/index.html',
  'public/app.js',
  'public/style.css'
];

for (const file of requiredFiles) {
  const filePath = path.join(projectRoot, file);
  if (fs.existsSync(filePath)) {
    const size = fs.statSync(filePath).size;
    console.log(`  ✓ ${file} (${(size / 1024).toFixed(1)} KB)`);
  } else {
    console.log(`  ❌ ${file} - NOT FOUND`);
    hasErrors = true;
  }
}

// Summary
console.log('\n╔════════════════════════════════════════════════════════╗');
if (hasErrors) {
  console.log('║            ❌ Configuration Issues Found              ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');
  console.log('⚠️  Please fix the issues above before running the server.\n');
  console.log('Quick fix steps:');
  console.log('  1. cp .env.example .env');
  console.log('  2. Edit .env and add your UPSCALE_API_KEY');
  console.log('  3. npm install');
  console.log('  4. npm run server\n');
  process.exit(1);
} else {
  console.log('║          ✅ All Checks Passed - Ready to Run!          ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');
  console.log('✅ Configuration is valid!\n');
  console.log('Start the server:');
  console.log('  npm run server\n');
  process.exit(0);
}
