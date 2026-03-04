// ── Data API: /activity (TRADE type) ──
export interface TargetActivityTrade {
  proxyWallet: string;
  side: "BUY" | "SELL";
  asset: string;
  conditionId: string;
  size: number;
  price: number;
  timestamp: number;
  title: string;
  slug: string;
  icon: string;
  eventSlug: string;
  outcome: string;
  outcomeIndex: number;
  name: string;
  pseudonym: string;
  bio: string;
  profileImage: string;
  profileImageOptimized: string;
  transactionHash: string;
}

// ── Data API: /positions ──
export interface TargetPosition {
  proxyWallet: string;
  asset: string;
  conditionId: string;
  size: number;
  avgPrice: number;
  initialValue: number;
  currentValue: number;
  cashPnl: number;
  percentPnl: number;
  totalBought: number;
  realizedPnl: number;
  percentRealizedPnl: number;
  curPrice: number;
  redeemable: boolean;
  title: string;
  slug: string;
  icon: string;
  eventSlug: string;
  outcome: string;
  outcomeIndex: number;
  oppositeOutcome: string;
  oppositeAsset: string;
  endDate: string;
  negativeRisk: boolean;
}

// ── CLOB: Order response ──
export interface OrderResponse {
  success: boolean;
  errorMsg: string;
  orderID: string;
  transactionsHashes: string[];
  status: string;
  takingAmount: string;
  makingAmount: string;
}

// ── User WebSocket: Trade event ──
export interface UserTradeEvent {
  event_type: "trade";
  asset_id: string;
  id: string;
  last_update: string;
  maker_orders: Array<{
    asset_id: string;
    matched_amount: string;
    order_id: string;
    outcome: string;
    owner: string;
    price: string;
  }>;
  market: string;
  matchtime: string;
  outcome: string;
  owner: string;
  price: string;
  side: string;
  size: string;
  status: "MATCHED" | "MINED" | "CONFIRMED" | "RETRYING" | "FAILED";
  taker_order_id: string;
  timestamp: string;
}

// ── User WebSocket: Order event ──
export interface UserOrderEvent {
  event_type: "order";
  asset_id: string;
  associate_trades: null | string[];
  id: string;
  market: string;
  order_owner: string;
  original_size: string;
  outcome: string;
  owner: string;
  price: string;
  side: string;
  size_matched: string;
  timestamp: string;
  type: "PLACEMENT" | "CANCELLATION" | "MATCH" | "UPDATE";
}

// ── Market WebSocket: Book event ──
export interface BookEvent {
  event_type: "book";
  asset_id: string;
  market: string;
  bids: Array<{ price: string; size: string }>;
  asks: Array<{ price: string; size: string }>;
  timestamp: string;
  hash: string;
}

// ── Market WebSocket: Last trade price ──
export interface LastTradePriceEvent {
  event_type: "last_trade_price";
  asset_id: string;
  market: string;
  price: string;
  timestamp: string;
}

// ── Gamma API: Market metadata ──
export interface MarketMetadata {
  conditionId: string;
  questionID: string;
  slug: string;
  tokens: Array<{
    token_id: string;
    outcome: string;
  }>;
  tickSize: string;
  negRisk: boolean;
  active: boolean;
  closed: boolean;
  endDateIso: string;
}

export type UserWsEvent = UserTradeEvent | UserOrderEvent;
export type MarketWsEvent = BookEvent | LastTradePriceEvent;
