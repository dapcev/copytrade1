// ── Normalized trade event (from target) ──
export interface NormalizedTradeEvent {
  fingerprint: string;
  sequenceNumber: number;
  proxyWallet: string;
  conditionId: string;
  asset: string;
  side: "BUY" | "SELL";
  size: number;
  price: number;
  usdcValue: number;
  timestamp: number;
  transactionHash: string;
  outcome: string;
  outcomeIndex: number;
  title: string;
  slug: string;
  eventSlug: string;
  negRisk: boolean;
  tickSize: string;
  source: "rtds" | "poll" | "reconciliation";
}

// ── Poll cursor ──
export interface PollCursor {
  lastSeenTimestamp: number;
  recentHashes: Set<string>;
  lastOffset: number;
  sequenceNumber: number;
}

// ── Copier position ──
export interface CopierPosition {
  conditionId: string;
  asset: string;
  outcomeIndex: number;
  totalTokens: number;
  avgEntryPrice: number;
  costBasis: number;
  lastUpdatedAt: number;
}

// ── Execution intent ──
export interface ExecutionIntent {
  event: NormalizedTradeEvent;
  conditionId: string;
  asset: string;
  side: "BUY" | "SELL";
  tokenQty: number;
  usdcAmount: number;
  limitPrice: number;
  orderType: "FAK" | "FOK" | "GTC" | "GTD";
  tickSize: string;
  negRisk: boolean;
  slippageBps: number;
  fillableDepthUsdc: number;
}

// ── Risk ──
export enum RiskState {
  NORMAL = "NORMAL",
  WARNING = "WARNING",
  BREACHED = "BREACHED",
  KILLED = "KILLED",
}

export interface RiskConfig {
  maxDailyLossUsd: number;
  maxNotionalPerTradeUsd: number;
  maxPerMarketExposureUsd: number;
  maxSlippageBps: number;
  maxTradesPerMinute: number;
  minLiquidityUsd: number;
  denyMarkets: string[];
  allowMarkets: string[];
  aggressiveMode: boolean;
}

export interface RiskContext {
  state: RiskState;
  dailyRealizedPnl: number;
  dailyUnrealizedPnl: number;
  dailyTradeCount: number;
  dailyVolumeUsdc: number;
  marketExposure: Map<string, { netTokens: number; costBasis: number; currentValue: number }>;
  lastTradeTimestamp: number;
  tradesInLastMinute: number;
}

export interface RiskResult {
  allow: boolean;
  reasons: string[];
  escalation?: "skip_and_log" | "skip_and_alert" | "trip_kill_switch";
}

// ── Sizing ──
export type SizingMode = "fixed" | "percent" | "mirror";

export interface SizingConfig {
  mode: SizingMode;
  fixedSizeUsd: number;
  percentOfBalance: number;
}

// ── Execution config ──
export interface ExecutionConfig {
  defaultOrderType: "FAK" | "FOK" | "GTC";
  partialFillPolicy: "ACCEPT_PARTIAL" | "RETRY_REMAINDER" | "CANCEL_IF_PARTIAL";
  aggressiveMode: boolean;
  dryRun: boolean;
}

// ── Price check result ──
export interface PriceCheck {
  targetPrice: number;
  currentBestPrice: number;
  slippageBps: number;
  fillableAtDepth: number;
  fillableDepthUsdc: number;
  estimatedFillPrice: number;
}

// ── Order status tracking ──
export type CopierOrderStatus =
  | "PENDING"
  | "SUBMITTED"
  | "MATCHED"
  | "CONFIRMED"
  | "FAILED"
  | "CANCELLED";

export interface CopierOrder {
  orderId: string;
  targetFingerprint: string;
  conditionId: string;
  asset: string;
  side: "BUY" | "SELL";
  requestedSize: number;
  requestedPrice: number;
  orderType: string;
  status: CopierOrderStatus;
  filledSize: number;
  avgFillPrice: number | null;
  submittedAt: number;
  lastUpdatedAt: number;
  errorMessage: string | null;
}

// ── Daily stats ──
export interface DailyStats {
  date: string;
  realizedPnl: number;
  tradeCount: number;
  volumeUsdc: number;
}

// ── Book snapshot ──
export interface BookSnapshot {
  assetId: string;
  conditionId: string;
  bids: Array<{ price: number; size: number }>;
  asks: Array<{ price: number; size: number }>;
  timestamp: number;
}

// ── Listener state ──
export type ListenerState = "active" | "idle" | "dormant";

// ── Notification ──
export interface Notification {
  level: "info" | "warn" | "error" | "critical";
  message: string;
  data?: Record<string, unknown>;
}
