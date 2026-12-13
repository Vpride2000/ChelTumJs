import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { toFp9 } from './client.js';
import { MAX_SIGNAL_AGE_MS } from './telegram-signal.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

export function openSignalStore(filename = process.env.SIGNAL_DB_PATH || join(root, '.data', 'signals.sqlite')) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS signals (
      id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, fingerprint TEXT NOT NULL,
      direction TEXT NOT NULL, symbol TEXT NOT NULL, timeframe TEXT NOT NULL,
      signal_time INTEGER NOT NULL, entry TEXT NOT NULL, stop TEXT NOT NULL,
      expires_at INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL,
      decided_at INTEGER, account_id TEXT, balance TEXT, margin TEXT, notional TEXT, market_price TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT OR IGNORE INTO settings (key, value) VALUES ('telegram_enabled', '1');
    CREATE INDEX IF NOT EXISTS signals_user_fingerprint ON signals(user_id, fingerprint, expires_at);
  `);

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function expire(now) {
    db.prepare("UPDATE signals SET status = 'expired', decided_at = ? WHERE status IN ('telegram', 'pending') AND expires_at < ?").run(now, now);
  }

  return {
    isTelegramEnabled() {
      return db.prepare("SELECT value FROM settings WHERE key = 'telegram_enabled'").get().value === '1';
    },
    setTelegramEnabled(enabled) {
      if (typeof enabled !== 'boolean') throw new TypeError('Telegram enabled state must be a boolean.');
      db.prepare(`INSERT INTO settings (key, value) VALUES ('telegram_enabled', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(enabled ? '1' : '0');
      return enabled;
    },
    create(userId, signal, now = Date.now()) {
      return transaction(() => {
        expire(now);
        const fingerprint = JSON.stringify([signal.direction, signal.symbol, signal.timeframe.toLowerCase(), signal.timestamp,
          toFp9(signal.entry).toString(), toFp9(signal.stop).toString()]);
        if (db.prepare('SELECT 1 FROM signals WHERE user_id = ? AND fingerprint = ? AND expires_at >= ?').get(userId, fingerprint, now)) {
          return { error: 'Этот сигнал уже обрабатывался.' };
        }
        const counts = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS personal FROM signals WHERE status IN ('telegram', 'pending')").get(userId);
        if (counts.total >= 1000 || counts.personal >= 100) return { error: 'Слишком много сигналов. Дождитесь истечения срока предыдущих.' };
        const id = randomBytes(12).toString('hex');
        db.prepare(`INSERT INTO signals (id,user_id,fingerprint,direction,symbol,timeframe,signal_time,entry,stop,expires_at,status,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,'telegram',?)`).run(id, userId, fingerprint, signal.direction, signal.symbol, signal.timeframe,
          signal.timestamp, signal.entry, signal.stop, signal.timestamp + MAX_SIGNAL_AGE_MS, now);
        return { id };
      });
    },
    telegramDecision(id, userId, action, now = Date.now()) {
      return transaction(() => {
        expire(now);
        const status = action === 'confirm' ? 'pending' : 'rejected';
        return db.prepare("UPDATE signals SET status = ?, decided_at = ? WHERE id = ? AND user_id = ? AND status = 'telegram'")
          .run(status, action === 'confirm' ? null : now, id, userId).changes === 1;
      });
    },
    discardUnsent(id) {
      db.prepare("DELETE FROM signals WHERE id = ? AND status = 'telegram'").run(id);
    },
    list(now = Date.now()) {
      expire(now);
      return db.prepare(`SELECT id, direction, symbol, timeframe, signal_time AS signalTime, entry, stop,
        expires_at AS expiresAt, status, created_at AS createdAt, decided_at AS decidedAt, account_id AS accountId,
        balance, margin, notional, market_price AS marketPrice
        FROM signals WHERE status != 'telegram' ORDER BY created_at DESC LIMIT 1000`).all();
    },
    deleteVisible(id) {
      return db.prepare("DELETE FROM signals WHERE id = ? AND status != 'telegram'").run(id).changes === 1;
    },
    getPending(id, now = Date.now()) {
      expire(now);
      return db.prepare("SELECT id, expires_at AS expiresAt FROM signals WHERE id = ? AND status = 'pending'").get(id);
    },
    decide(id, status, calculation, now = Date.now()) {
      return transaction(() => {
        expire(now);
        return db.prepare(`UPDATE signals SET status = ?, decided_at = ?, account_id = ?, balance = ?, margin = ?, notional = ?, market_price = ?
          WHERE id = ? AND status = 'pending'`).run(status, now, calculation?.accountId ?? null,
          calculation?.balance ?? null, calculation?.margin ?? null, calculation?.notional ?? null,
          calculation?.marketPrice ?? null, id).changes === 1;
      });
    },
    close() { db.close(); }
  };
}
