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
      decided_at INTEGER, account_id TEXT, balance TEXT, margin TEXT, notional TEXT, market_price TEXT,
      risk TEXT, stop_distance TEXT, base_size TEXT, key_id TEXT NOT NULL DEFAULT '1'
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT OR IGNORE INTO settings (key, value) VALUES ('telegram_enabled', '1');
    INSERT OR IGNORE INTO settings (key, value) VALUES ('selected_account_key', '1');
    CREATE TABLE IF NOT EXISTS auto_approval_tickets (
      signal_id TEXT PRIMARY KEY, token TEXT NOT NULL, epoch TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS signal_executions (
      signal_id TEXT PRIMARY KEY, order_id TEXT, order_status TEXT, error TEXT
    );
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

  transaction(() => {
    const signalColumns = new Set(db.prepare('PRAGMA table_info(signals)').all().map(column => column.name));
    for (const column of ['risk', 'stop_distance', 'base_size']) {
      if (!signalColumns.has(column)) db.exec(`ALTER TABLE signals ADD COLUMN ${column} TEXT`);
    }
    if (!signalColumns.has('key_id')) {
      db.exec("ALTER TABLE signals ADD COLUMN key_id TEXT NOT NULL DEFAULT '1'");
    }
  });

  function expire(now) {
    db.prepare("UPDATE signals SET status = 'expired', decided_at = ? WHERE status IN ('telegram', 'pending') AND expires_at < ?").run(now, now);
  }

  return {
    getSelectedAccountKey() {
      return db.prepare("SELECT value FROM settings WHERE key = 'selected_account_key'").get().value;
    },
    setSelectedAccountKey(keyId) {
      if (keyId !== '1' && keyId !== '2') throw new TypeError('Invalid account key.');
      db.prepare("UPDATE settings SET value = ? WHERE key = 'selected_account_key'").run(keyId);
    },
    isTelegramEnabled() {
      return db.prepare("SELECT value FROM settings WHERE key = 'telegram_enabled'").get().value === '1';
    },
    setTelegramEnabled(enabled) {
      if (typeof enabled !== 'boolean') throw new TypeError('Telegram enabled state must be a boolean.');
      db.prepare(`INSERT INTO settings (key, value) VALUES ('telegram_enabled', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(enabled ? '1' : '0');
      return enabled;
    },
    getAutoApprovalToken() {
      return db.prepare("SELECT value FROM settings WHERE key = 'auto_approval_token'").get()?.value ?? null;
    },
    setAutoApprovalToken(token) {
      if (token === null) {
        transaction(() => {
          db.prepare("DELETE FROM settings WHERE key = 'auto_approval_token'").run();
          db.prepare('DELETE FROM auto_approval_tickets').run();
        });
      } else {
        db.prepare(`INSERT INTO settings (key, value) VALUES ('auto_approval_token', ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(token);
      }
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
        const keyId = db.prepare("SELECT value FROM settings WHERE key = 'selected_account_key'").get().value;
        db.prepare(`INSERT INTO signals (id,user_id,fingerprint,direction,symbol,timeframe,signal_time,entry,stop,expires_at,status,created_at,key_id)
          VALUES (?,?,?,?,?,?,?,?,?,?,'telegram',?,?)`).run(id, userId, fingerprint, signal.direction, signal.symbol, signal.timeframe,
          signal.timestamp, signal.entry, signal.stop, signal.timestamp + MAX_SIGNAL_AGE_MS, now, keyId);
        return { id, keyId };
      });
    },
    telegramDecision(id, userId, action, now = Date.now()) {
      return transaction(() => {
        expire(now);
        const status = action === 'confirm' ? 'pending' : 'rejected';
        return db.prepare(`UPDATE signals SET status = ?, decided_at = ?,
          key_id = CASE WHEN ? = 'confirm' THEN (SELECT value FROM settings WHERE key = 'selected_account_key') ELSE key_id END
          WHERE id = ? AND user_id = ? AND status = 'telegram'`)
          .run(status, action === 'confirm' ? null : now, action, id, userId).changes === 1;
      });
    },
    telegramConfirm(id, userId, now = Date.now(), expectedEpoch = null) {
      return transaction(() => {
        expire(now);
        const accepted = db.prepare(`UPDATE signals SET status = 'pending', decided_at = NULL,
          key_id = (SELECT value FROM settings WHERE key = 'selected_account_key')
          WHERE id = ? AND user_id = ? AND status = 'telegram'`)
          .run(id, userId).changes === 1;
        const epoch = accepted
          ? db.prepare("SELECT value FROM settings WHERE key = 'auto_approval_token'").get()?.value ?? null
          : null;
        const token = epoch && expectedEpoch === epoch
          ? randomBytes(32).toString('hex') : null;
        if (token) {
          db.prepare('INSERT INTO auto_approval_tickets (signal_id, token, epoch) VALUES (?, ?, ?)')
            .run(id, token, epoch);
        }
        return { accepted, token };
      });
    },
    getSignalKey(id) {
      return db.prepare('SELECT key_id AS keyId FROM signals WHERE id = ?').get(id)?.keyId ?? null;
    },
    claimAutoApproval(id, token, epoch) {
      return db.prepare('DELETE FROM auto_approval_tickets WHERE signal_id = ? AND token = ? AND epoch = ?')
        .run(id, token, epoch).changes === 1;
    },
    discardUnsent(id) {
      db.prepare("DELETE FROM signals WHERE id = ? AND status = 'telegram'").run(id);
    },
    list(now = Date.now(), keyId = null) {
      expire(now);
      return db.prepare(`SELECT s.id, s.direction, s.symbol, s.timeframe, s.signal_time AS signalTime, s.entry, s.stop,
        s.expires_at AS expiresAt, s.status, s.created_at AS createdAt, s.decided_at AS decidedAt, s.account_id AS accountId, s.key_id AS keyId,
        s.balance, s.margin, s.notional, s.market_price AS marketPrice,
        s.risk, s.stop_distance AS stopDistance, s.base_size AS baseSize,
        e.order_id AS orderId, e.order_status AS orderStatus
        FROM signals s LEFT JOIN signal_executions e ON e.signal_id = s.id
        WHERE s.status != 'telegram' AND (? IS NULL OR s.key_id = ?) ORDER BY s.created_at DESC LIMIT 1000`).all(keyId, keyId);
    },
    deleteVisible(id, keyId = null) {
      return db.prepare("DELETE FROM signals WHERE id = ? AND (? IS NULL OR key_id = ?) AND status NOT IN ('telegram', 'submitting', 'execution_unknown', 'submitted')").run(id, keyId, keyId).changes === 1;
    },
    getPending(id, now = Date.now()) {
      expire(now);
      return db.prepare("SELECT id, direction, entry, stop, expires_at AS expiresAt, key_id AS keyId FROM signals WHERE id = ? AND status = 'pending'").get(id);
    },
    beginExecution(id, calculation, now = Date.now()) {
      return transaction(() => {
        expire(now);
        const result = db.prepare(`UPDATE signals SET status = 'submitting', account_id = ?, balance = ?, margin = ?, notional = ?, market_price = ?,
          risk = ?, stop_distance = ?, base_size = ? WHERE id = ? AND status = 'pending'`).run(calculation.accountId, calculation.balance,
          calculation.margin, calculation.notional, calculation.marketPrice, calculation.risk, calculation.stopDistance,
          calculation.baseSize, id);
        if (result.changes !== 1) return false;
        db.prepare('INSERT INTO signal_executions (signal_id) VALUES (?)').run(id);
        return true;
      });
    },
    finishExecution(id, status, orderId, orderStatus, error, now = Date.now()) {
      return transaction(() => {
        const changed = db.prepare("UPDATE signals SET status = ?, decided_at = ? WHERE id = ? AND status = 'submitting'")
          .run(status, now, id).changes;
        if (changed !== 1) throw new Error('Не удалось сохранить результат исполнения заявки.');
        db.prepare('UPDATE signal_executions SET order_id = ?, order_status = ?, error = ? WHERE signal_id = ?')
          .run(orderId, orderStatus, error, id);
      });
    },
    decide(id, status, calculation, now = Date.now(), keyId = null) {
      return transaction(() => {
        expire(now);
        return db.prepare(`UPDATE signals SET status = ?, decided_at = ?, account_id = ?, balance = ?, margin = ?, notional = ?, market_price = ?,
          risk = ?, stop_distance = ?, base_size = ? WHERE id = ? AND status = 'pending' AND (? IS NULL OR key_id = ?)`).run(status, now, calculation?.accountId ?? null,
          calculation?.balance ?? null, calculation?.margin ?? null, calculation?.notional ?? null,
          calculation?.marketPrice ?? null, calculation?.risk ?? null, calculation?.stopDistance ?? null,
          calculation?.baseSize ?? null, id, keyId, keyId).changes === 1;
      });
    },
    close() { db.close(); }
  };
}
