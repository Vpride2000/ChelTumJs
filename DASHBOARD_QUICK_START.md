# UPSACEL Trading Dashboard - Quick Guide

## 🚀 Getting Started (5 minutes)

### Step 1: Configure API Key

Create `.env` file in project root:
```bash
UPSCALE_API_KEY=your_api_key_here
UPSCALE_API_KEY2=optional_second_api_key
PORT=3000
```

**Get your API key:**
1. Open UPSACEL app
2. Go to Settings → API Keys
3. Create new key
4. Copy and paste into `.env`

### Step 2: Install Dependencies

```bash
npm install
```

Already done in the previous step ✓

### Step 3: Start the Server

```bash
npm run server
```

Expected output:
```
🚀 Trading UI server running at http://localhost:3000
📡 API key configured: Yes ✓
```

### Step 4: Open Dashboard

Open your browser and navigate to:
```
http://localhost:3000
```

Check **Начать работу** to connect to UPSACEL and load the dashboard. It starts
unchecked after a page load or server restart. Uncheck it to stop dashboard API
requests; this stops the server session for all dashboard tabs. Requests already
sent may have reached UPSACEL and cannot necessarily be undone. Other programs
using the same API key are not controlled by this checkbox.

You should see the trading dashboard with:
- Account balance and PnL
- Current positions
- Active orders
- Market information

---

## 📊 Dashboard Features

### Telegram requests
The **Заявки из Telegram** section is initially collapsed. A signal is
assigned to the key selected on the site when the user confirms it in Telegram,
not when the bot first receives it. Changing keys changes the visible history
without deleting it. Signals confirmed before key assignment was introduced
belong to UPSCALE 1. A signal can only be executed while its assigned key is
selected.
Confirm a valid signal in the bot, then open **Заявки из Telegram**. Enable
**Начать работу** and choose **Рассчитать** to review the current balance,
1% reserve, 5× leverage, estimated notional, signal prices and BTC/USD index.
The reserve includes fees and other expenses, so actual margin may be lower.
Confirming a calculated request sends a market order with stop-loss to the
single eligible demo account when `SIGNAL_DEMO_EXECUTION_ENABLED=true` is set
on the server. Execution is disabled by default. Slippage is not limited. The dashboard has no
authentication; anyone with access can submit orders. Other trading endpoints
are not restricted to demo accounts; do not use a key with live-account access.
Requests can be collapsed individually and permanently deleted from site history.

### Account Summary (Top)
- **Ключ UPSCALE** — UPSCALE 1 uses the first account returned for that key.
  UPSCALE 2 only uses account
  `9ad243fc-c3e3-42c8-a70e-17ecb41aa1d2`; startup fails if it is unavailable.
  `GET /api/accounts` remains available while work is enabled and returns
  account groups or an error for each configured key.
  Signal execution still requires that account to be an active API-enabled demo
  account. For UPSCALE 2, the unscoped open-position, arbitrary-order and
  stop-loss endpoints are disabled; account-scoped signal execution remains available.
- **Баланс** - Your account balance
- **Результат PnL** - Profit/Loss (green = profit, red = loss)
- **Коэффициент риска** - Risk ratio percentage
- **Открытые позиции** - Number of active positions
- **🔄 Обновить** - Manually refresh data

### Open Positions
- Shows all active trading positions
- Color-coded: Green for LONG, Red for SHORT
- Quick actions:
  - **🛑 Stop Loss** - Set stop-loss price
  - **✕ Закрыть** - Close position immediately
- **Закрыть все** - Close all positions at once (⚠️ irreversible)

Closed order history is cleared when work stops. After selecting a key and
starting work, history is loaded for that key's active account.

### Hidden submission forms
The open-position and create-order forms are hidden, but their code and server
endpoints remain. Hiding them does not restrict API access. The forms are not
compatible with the server endpoints until that integration is fixed.

### Active Orders
- Lists all pending orders
- Shows type (Market, Limit, Stop, etc.)
- Quick cancel button for each order

### Markets Information
- Shows available trading pairs
- Current price, High/Low
- Scroll through top markets

---

## 🎮 Keyboard Shortcuts & Tips

| Action | How |
|--------|-----|
| Refresh data | Click 🔄 button or wait 30 seconds |
| Close position | Find in list → Click ✕ button |
| Set stop loss | Find in list → Click 🛑 button → Enter price |
| Cancel order | Find in list → Click ✕ button |

---

## 🔄 Auto-Updates

Dashboard updates data automatically:
- **Connection status, positions & orders** - Every 30 seconds, in one refresh
- **User actions** - Immediate refresh

If UPSACEL returns HTTP 429, dashboard reads pause until `Retry-After` expires
(or for 60 seconds if it is absent). Other tabs and applications sharing the
same API key also count against its rate limit.

---

## ⚠️ Important Notes

### Risk Management
- Always set **Stop Loss** for positions
- Watch **Коэффициент риска** (risk ratio)
- Close positions if risk exceeds your limit
- **Закрыть все** closes ALL positions immediately

### Position Sizing
- Recommended: Use **Плечо** (leverage) carefully
- Higher leverage = higher risk
- Start with 1x (no leverage) if unsure

### Order Types
- **Market** - Execute immediately at current price
- **Limit** - Execute at specific price or better
- **Stop** - Trigger order at specific price
- **Stop Market** - Convert to market order at trigger price

---

## 🛠️ Development Mode

For auto-reloading server during development:
```bash
npm run dev
```

---

## 📱 Mobile Usage

Dashboard works on all devices:
- **Desktop** (1200px+) - Full layout
- **Tablet** (768px) - 2-column layout
- **Mobile** (480px) - Single column, stacked

---

## 🐛 Troubleshooting

### "Connection Error" ✗
1. Check `.env` file exists
2. Verify `UPSCALE_API_KEY` is correct
3. Check internet connection
4. Restart server: `npm run server`

### No positions shown
1. Click 🔄 Обновить button
2. Wait 30 seconds for auto-refresh
3. Check if positions are open in UPSACEL app

### Order not created
The dashboard's order submission integration is currently incompatible with
the server endpoints.

### Dashboard loads slowly
1. Reduce browser tabs/extensions
2. Clear browser cache (Ctrl+Shift+Del)
3. Close other applications
4. Restart browser

---

## 🔐 Security Reminder

- **API Key** is stored locally in `.env` file
- Never share `.env` file or API key
- API key is never sent to browser
- All trading operations go through your server
- Use HTTPS in production

---

## 📞 Need Help?

1. Check **WEB_INTERFACE.md** for complete documentation
2. Review **ARCHITECTURE.md** for SDK details
3. Check error messages in browser console (F12)
4. Verify UPSACEL API status

---

## 🎓 Learning Path

### Beginner
1. Set up dashboard
2. View your account balance
3. Try opening a position
4. Practice closing positions

### Intermediate
1. Create limit orders
2. Set stop-loss orders
3. Monitor risk ratio
4. Use different leverage

### Advanced
1. Use SDK programmatically
2. Build trading bots
3. Implement custom strategies
4. Extend dashboard features

---

## 🚀 Next Steps

After mastering the dashboard:
- Read **ARCHITECTURE.md** for SDK usage
- Try `examples/trade-manager-example.js`
- Build your own trading bot
- Deploy to production server
- Integrate with other tools

---

Enjoy trading! 📈
