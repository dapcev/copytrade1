// ── API Base URLs ──
export const DATA_API_BASE = "https://data-api.polymarket.com";
export const CLOB_API_BASE = "https://clob.polymarket.com";
export const GAMMA_API_BASE = "https://gamma-api.polymarket.com";

// ── WebSocket URLs ──
export const USER_WS_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/user";
export const MARKET_WS_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";

// ── Data API Endpoints ──
export const ENDPOINTS = {
  activity: `${DATA_API_BASE}/activity`,
  trades: `${DATA_API_BASE}/trades`,
  positions: `${DATA_API_BASE}/positions`,
  markets: `${GAMMA_API_BASE}/markets`,
  events: `${GAMMA_API_BASE}/events`,
  midpoint: `${CLOB_API_BASE}/midpoint`,
  book: `${CLOB_API_BASE}/book`,
  order: `${CLOB_API_BASE}/order`,
  orders: `${CLOB_API_BASE}/orders`,
  cancelAll: `${CLOB_API_BASE}/cancel-all`,
} as const;

// ── Defaults ──
export const DEFAULT_POLL_LIMIT = 100;
export const MAX_POLL_LIMIT = 500;
export const DEFAULT_POSITION_SIZE_THRESHOLD = 1.0;
export const MAX_BATCH_ORDERS = 15;

// ── Timing ──
export const STALE_TRADE_THRESHOLD_SEC = 30;
export const GTD_SECURITY_OFFSET_SEC = 60;
export const KILL_SWITCH_SETTLEMENT_TIMEOUT_MS = 30_000;
export const WS_RECONNECT_BASE_MS = 1000;
export const WS_RECONNECT_MAX_MS = 30_000;
export const IDEMPOTENCY_WINDOW_SIZE = 200;

// ── Price bounds ──
export const MIN_PRICE = 0.01;
export const MAX_PRICE = 0.99;

// ── Fee (configurable, currently 0) ──
export const DEFAULT_FEE_RATE = 0;
