#!/usr/bin/env node

/**
 * Project Status Report
 * Shows current state and next steps
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

console.log('\n╔════════════════════════════════════════════════════════╗');
console.log('║   UPSACEL Trading Dashboard - Project Status          ║');
console.log('╚════════════════════════════════════════════════════════╝\n');

// 1. Check configuration
console.log('📋 Configuration Status:\n');

const envPath = path.join(projectRoot, '.env');
if (fs.existsSync(envPath)) {
  console.log('  ✓ .env file exists');
  dotenv.config();
  
  if (process.env.UPSCALE_API_KEY) {
    const key = process.env.UPSCALE_API_KEY;
    console.log(`  ✓ API key configured: ${key.substring(0, 10)}...${key.substring(key.length - 5)}`);
  } else {
    console.log('  ❌ API key is empty - please configure in .env');
  }
} else {
  console.log('  ❌ .env file not found - run: npm run check');
}

// 2. Check dependencies
console.log('\n📦 Dependencies Status:\n');

const packagePath = path.join(projectRoot, 'package.json');
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const nodeModulesPath = path.join(projectRoot, 'node_modules');

if (fs.existsSync(nodeModulesPath)) {
  console.log('  ✓ Dependencies installed');
  console.log(`    - express: ${pkg.dependencies.express}`);
  console.log(`    - dotenv: ${pkg.dependencies.dotenv}`);
} else {
  console.log('  ❌ Dependencies not installed - run: npm install');
}

// 3. Check project files
console.log('\n📂 Project Files:\n');

const requiredFiles = {
  'server.js': 'Main server',
  'lib/client.js': 'UPSACEL API client',
  'lib/trade-manager.js': 'Trade management',
  'public/index.html': 'Web interface',
  'public/app.js': 'Frontend app',
  'public/style.css': 'Styles',
  '.env.example': 'Config template',
};

for (const [file, description] of Object.entries(requiredFiles)) {
  const filePath = path.join(projectRoot, file);
  if (fs.existsSync(filePath)) {
    const size = fs.statSync(filePath).size;
    console.log(`  ✓ ${file.padEnd(25)} (${description})`);
  } else {
    console.log(`  ❌ ${file.padEnd(25)} MISSING`);
  }
}

// 4. Available commands
console.log('\n🚀 Available Commands:\n');

const commands = {
  'npm run setup': 'Interactive setup wizard',
  'npm run server': 'Start dashboard server',
  'npm run dev': 'Start with auto-reload',
  'npm run check': 'Verify configuration',
  'npm run diagnose': 'Check all API endpoints',
  'npm test': 'Run tests',
  'npm run lint': 'Check code style',
};

for (const [cmd, description] of Object.entries(commands)) {
  console.log(`  ${cmd.padEnd(20)} - ${description}`);
}

// 5. Quick start guide
console.log('\n📖 Quick Start Guide:\n');

const steps = [
  '1. Install dependencies:',
  '   npm install',
  '',
  '2. Configure your API key:',
  '   npm run setup',
  '',
  '3. Start the server:',
  '   npm run server',
  '',
  '4. Open in browser:',
  '   http://localhost:3000',
  '',
  '5. Check system health:',
  '   npm run diagnose',
];

for (const step of steps) {
  console.log(`  ${step}`);
}

// 6. Status summary
console.log('\n╔════════════════════════════════════════════════════════╗');

const envExists = fs.existsSync(envPath);
const depsExist = fs.existsSync(nodeModulesPath);
dotenv.config();
const keyExists = !!process.env.UPSCALE_API_KEY;

if (envExists && depsExist && keyExists) {
  console.log('║            ✅ Project Ready - Start Server!            ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');
  console.log('All systems configured. Run: npm run server\n');
} else {
  console.log('║          ⚠️  Project Needs Setup - Run Setup           ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');
  
  if (!envExists) {
    console.log('⚠️  Missing: .env configuration file\n');
  }
  if (!depsExist) {
    console.log('⚠️  Missing: Node dependencies (run: npm install)\n');
  }
  if (!keyExists) {
    console.log('⚠️  Missing: UPSCALE_API_KEY in .env file\n');
  }
  
  console.log('Run the setup wizard: npm run setup\n');
}

// 7. Documentation
console.log('📚 Documentation:\n');
console.log('  - QUICKSTART.md - Complete setup guide');
console.log('  - ARCHITECTURE.md - Project architecture');
console.log('  - WEB_INTERFACE.md - UI/UX documentation');
console.log('  - Commands reference: npm run lint | head\n');

// 8. Support
console.log('💡 Need Help?\n');
console.log('  1. Check configuration: npm run check');
console.log('  2. Diagnose endpoints: npm run diagnose');
console.log('  3. Read QUICKSTART.md for troubleshooting');
console.log('  4. Check UPSACEL docs: https://docs.upscale.trade\n');

console.log('═════════════════════════════════════════════════════════\n');
