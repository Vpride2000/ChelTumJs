#!/usr/bin/env node

/**
 * Dashboard Setup Wizard
 * Interactive setup and verification
 */

import readline from 'readline';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { execSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function question(query) {
  return new Promise(resolve => rl.question(query, resolve));
}

async function main() {
  console.log('\n╔════════════════════════════════════════════════════════╗');
  console.log('║   UPSACEL Trading Dashboard - Setup Wizard             ║');
  console.log('╚════════════════════════════════════════════════════════╝\n');

  const envPath = path.join(projectRoot, '.env');
  const examplePath = path.join(projectRoot, '.env.example');

  // Step 1: Check .env file
  console.log('📋 Step 1: Configuration File\n');
  
  if (!fs.existsSync(envPath)) {
    console.log('No .env file found. Creating one...\n');
    
    if (fs.existsSync(examplePath)) {
      fs.copyFileSync(examplePath, envPath);
      console.log('✓ .env file created from .env.example\n');
    } else {
      fs.writeFileSync(envPath, 'UPSCALE_API_KEY=\nPORT=3000\n');
      console.log('✓ .env file created\n');
    }
  } else {
    console.log('✓ .env file already exists\n');
  }

  // Step 2: Check API key
  console.log('🔑 Step 2: API Key Configuration\n');
  
  dotenv.config();
  let apiKey = process.env.UPSCALE_API_KEY;

  if (!apiKey || apiKey === 'your_api_key_here' || apiKey.trim() === '') {
    console.log('No valid API key found.\n');
    console.log('Get your API key from: https://app.upscale.trade');
    console.log('Settings → API → Create API Key\n');
    
    const newKey = await question('📝 Enter your UPSACEL API key (or press Enter to skip): ');
    
    if (newKey.trim()) {
      const envContent = fs.readFileSync(envPath, 'utf8');
      const updatedContent = envContent.replace(
        /UPSCALE_API_KEY=.*/,
        `UPSCALE_API_KEY=${newKey.trim()}`
      );
      fs.writeFileSync(envPath, updatedContent);
      apiKey = newKey.trim();
      console.log('✓ API key saved to .env\n');
    } else {
      console.log('⚠️  Skipped. Update .env manually with your API key.\n');
    }
  } else {
    console.log(`✓ API key found: ${apiKey.substring(0, 10)}...${apiKey.substring(apiKey.length - 5)}\n`);
  }

  // Step 3: Check dependencies
  console.log('📦 Step 3: Dependencies\n');
  
  const packagePath = path.join(projectRoot, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  
  try {
    const nodeModulesPath = path.join(projectRoot, 'node_modules');
    if (!fs.existsSync(nodeModulesPath)) {
      console.log('Installing dependencies...\n');
      execSync('npm install', { cwd: projectRoot, stdio: 'inherit' });
      console.log('\n✓ Dependencies installed\n');
    } else {
      console.log('✓ Dependencies already installed\n');
    }
  } catch (error) {
    console.error('❌ Failed to install dependencies:', error.message);
  }

  // Step 4: Summary
  console.log('╔════════════════════════════════════════════════════════╗');
  if (!apiKey || apiKey.trim() === '') {
    console.log('║           ⚠️  Setup Incomplete - Add API Key           ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');
    console.log('Please complete setup:');
    console.log('  1. Edit .env file');
    console.log('  2. Add your UPSCALE_API_KEY');
    console.log('  3. Run: npm run server\n');
  } else {
    console.log('║              ✅ Setup Complete - Ready!               ║');
    console.log('╚════════════════════════════════════════════════════════╝\n');
    
    const startServer = await question('🚀 Start server now? (yes/no): ');
    
    if (startServer.toLowerCase() === 'yes' || startServer.toLowerCase() === 'y') {
      console.log('\n🚀 Starting server...\n');
      rl.close();
      
      try {
        execSync('npm run server', { cwd: projectRoot, stdio: 'inherit' });
      } catch (error) {
        console.error('Server error:', error.message);
      }
      return;
    } else {
      console.log('\n📖 To start the server later, run:');
      console.log('   npm run server\n');
      console.log('📊 To check system health, run:');
      console.log('   npm run diagnose\n');
    }
  }

  rl.close();
}

main().catch(error => {
  console.error('Setup error:', error);
  rl.close();
  process.exit(1);
});
