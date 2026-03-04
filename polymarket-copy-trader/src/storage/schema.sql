-- Polymarket Copy-Trader Schema v1

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cursor (
  id INTEGER PRIMARY KEY DEFAULT 1,
  last_seen_timestamp INTEGER NOT NULL,
  last_offset INTEGER NOT NULL DEFAULT 0,
  sequence_number INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  fingerprint TEXT PRIMARY KEY,
  target_timestamp INTEGER NOT NULL,
  target_side TEXT NOT NULL,
  target_condition_id TEXT NOT NULL,
  target_usdc_value REAL NOT NULL,
  processed_at INTEGER NOT NULL,
  copier_order_id TEXT,
  skip_reason TEXT
);

CREATE TABLE IF NOT EXISTS copier_orders (
  order_id TEXT PRIMARY KEY,
  target_fingerprint TEXT NOT NULL REFERENCES idempotency_keys(fingerprint),
  condition_id TEXT NOT NULL,
  asset TEXT NOT NULL,
  side TEXT NOT NULL,
  requested_size REAL NOT NULL,
  requested_price REAL NOT NULL,
  order_type TEXT NOT NULL,
  status TEXT NOT NULL,
  filled_size REAL DEFAULT 0,
  avg_fill_price REAL,
  submitted_at INTEGER NOT NULL,
  last_updated_at INTEGER NOT NULL,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS copier_positions (
  condition_id TEXT NOT NULL,
  outcome_index INTEGER NOT NULL,
  asset TEXT NOT NULL,
  total_tokens REAL NOT NULL DEFAULT 0,
  avg_entry_price REAL NOT NULL DEFAULT 0,
  cost_basis REAL NOT NULL DEFAULT 0,
  last_updated_at INTEGER NOT NULL,
  PRIMARY KEY (condition_id, outcome_index)
);

CREATE TABLE IF NOT EXISTS daily_stats (
  date TEXT NOT NULL PRIMARY KEY,
  realized_pnl REAL NOT NULL DEFAULT 0,
  trade_count INTEGER NOT NULL DEFAULT 0,
  volume_usdc REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS market_metadata_cache (
  condition_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  event_slug TEXT NOT NULL,
  tick_size TEXT NOT NULL,
  neg_risk INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  end_date TEXT,
  tokens_json TEXT NOT NULL,
  cached_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_idempotency_timestamp ON idempotency_keys(target_timestamp);
CREATE INDEX IF NOT EXISTS idx_orders_status ON copier_orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_fingerprint ON copier_orders(target_fingerprint);
