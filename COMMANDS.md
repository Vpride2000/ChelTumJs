#!/bin/bash
# UPSACEL Trading Dashboard - Command Reference
# Quick reference for all available commands

# ═══════════════════════════════════════════════════════════════════
# SETUP
# ═══════════════════════════════════════════════════════════════════

# 1. Create configuration file
echo "UPSCALE_API_KEY=your_api_key_here" > .env
echo "PORT=3000" >> .env

# 2. Install dependencies (npm installed automatically)
npm install

# ═══════════════════════════════════════════════════════════════════
# RUNNING THE APPLICATION
# ═══════════════════════════════════════════════════════════════════

# Start production server
npm run server

# Start development server with auto-reload
npm run dev

# ═══════════════════════════════════════════════════════════════════
# TESTING & VALIDATION
# ═══════════════════════════════════════════════════════════════════

# Run all unit tests (7 tests included)
npm test

# Validate JavaScript syntax
npm run lint

# ═══════════════════════════════════════════════════════════════════
# GIT OPERATIONS
# ═══════════════════════════════════════════════════════════════════

# Check git status
git status

# View commit history
git log --oneline

# View latest commit
git log -1

# ═══════════════════════════════════════════════════════════════════
# PROJECT STRUCTURE
# ═══════════════════════════════════════════════════════════════════

# List all important files
find . -type f \( -name "*.js" -o -name "*.html" -o -name "*.css" -o -name "*.md" \) \
  -not -path "./node_modules/*" | sort

# ═══════════════════════════════════════════════════════════════════
# USEFUL TOOLS
# ═══════════════════════════════════════════════════════════════════

# Check Node.js version
node --version

# Check npm version
npm --version

# Check installed packages
npm list --depth=0

# View package dependencies
cat package.json

# ═══════════════════════════════════════════════════════════════════
# USAGE EXAMPLES
# ═══════════════════════════════════════════════════════════════════

# Example: Using the SDK programmatically
node examples/quickstart.js

# Example: Using TradeManager high-level API
node examples/trade-manager-example.js

# Example: Dashboard setup verification
node examples/dashboard-setup.js

# ═══════════════════════════════════════════════════════════════════
# BROWSER ACCESS
# ═══════════════════════════════════════════════════════════════════

# After running "npm run server", open:
# http://localhost:3000

# ═══════════════════════════════════════════════════════════════════
# DOCUMENTATION FILES TO READ
# ═══════════════════════════════════════════════════════════════════

# Start here - 5 minute quick start
# cat DASHBOARD_QUICK_START.md

# Project overview
# cat README.md

# Web dashboard complete guide
# cat WEB_INTERFACE.md

# SDK architecture and design
# cat ARCHITECTURE.md

# ═══════════════════════════════════════════════════════════════════
# TROUBLESHOOTING
# ═══════════════════════════════════════════════════════════════════

# Check if .env file exists
test -f .env && echo "✓ .env exists" || echo "✗ .env NOT found"

# Check if API key is configured
grep -q "UPSCALE_API_KEY" .env && echo "✓ API key configured" || echo "✗ API key NOT found"

# Check if server is running
curl http://localhost:3000 2>/dev/null | head -c 100

# ═══════════════════════════════════════════════════════════════════
# CLEANUP (if needed)
# ═══════════════════════════════════════════════════════════════════

# Remove node_modules and reinstall
# rm -rf node_modules package-lock.json && npm install

# Remove all uncommitted changes
# git checkout -- .

# Hard reset to last commit
# git reset --hard

# ═══════════════════════════════════════════════════════════════════
# DEPLOYMENT
# ═══════════════════════════════════════════════════════════════════

# Production environment setup
export NODE_ENV=production
export PORT=8080

# Run with PM2 (if installed)
# pm2 start server.js --name "trading-dashboard"

# Docker build and run
# docker build -t upsacel-dashboard .
# docker run -p 3000:3000 --env-file .env upsacel-dashboard

# ═══════════════════════════════════════════════════════════════════
# API ENDPOINTS QUICK REFERENCE
# ═══════════════════════════════════════════════════════════════════

# Account Information
# GET  /api/account-summary
# GET  /api/risk-status

# Positions
# GET  /api/positions
# GET  /api/positions/:ticker
# POST /api/positions/open
# POST /api/positions/close/:ticker
# POST /api/positions/close-all

# Orders
# GET  /api/orders
# POST /api/orders
# DELETE /api/orders/:orderId
# POST /api/orders/stop-loss

# Markets
# GET  /api/markets

# History
# GET  /api/history/positions
# GET  /api/history/positions/:ticker

# ═══════════════════════════════════════════════════════════════════
# QUICK TIPS
# ═══════════════════════════════════════════════════════════════════

# To test API without browser:
# curl http://localhost:3000/api/account-summary

# To test with custom header:
# curl -X GET http://localhost:3000/api/positions \
#   -H "Content-Type: application/json"

# To POST data:
# curl -X POST http://localhost:3000/api/positions/open \
#   -H "Content-Type: application/json" \
#   -d '{"ticker":"BTC/USD","side":"long","quantity":"0.5","leverage":"1"}'

# ═══════════════════════════════════════════════════════════════════
# More info: cat README.md | cat DASHBOARD_QUICK_START.md
# ═══════════════════════════════════════════════════════════════════
