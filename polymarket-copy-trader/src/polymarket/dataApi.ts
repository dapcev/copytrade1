import { ENDPOINTS, DEFAULT_POLL_LIMIT } from "../config/constants.js";
import { log } from "../config/logger.js";
import type { TargetActivityTrade, TargetPosition, MarketMetadata } from "../types/polymarket.js";

interface FetchOptions {
  params?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
}

async function apiGet<T>(baseUrl: string, opts?: FetchOptions): Promise<T> {
  const url = new URL(baseUrl);
  if (opts?.params) {
    for (const [k, v] of Object.entries(opts.params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
  }

  const resp = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    signal: opts?.signal,
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`API ${resp.status} ${resp.statusText}: ${baseUrl} — ${body}`);
  }

  return resp.json() as Promise<T>;
}

// ── Target Activity ──

export interface ActivityParams {
  user: string;
  type?: string;
  market?: string;
  side?: "BUY" | "SELL";
  start?: number;
  end?: number;
  sortBy?: "TIMESTAMP" | "TOKENS" | "CASH";
  sortDirection?: "ASC" | "DESC";
  limit?: number;
  offset?: number;
}

export async function getActivity(
  params: ActivityParams,
  signal?: AbortSignal
): Promise<TargetActivityTrade[]> {
  return apiGet<TargetActivityTrade[]>(ENDPOINTS.activity, {
    params: {
      user: params.user,
      type: params.type,
      market: params.market,
      side: params.side,
      start: params.start,
      end: params.end,
      sortBy: params.sortBy,
      sortDirection: params.sortDirection,
      limit: params.limit ?? DEFAULT_POLL_LIMIT,
      offset: params.offset,
    },
    signal,
  });
}

export async function getTargetTrades(
  wallet: string,
  since?: number,
  limit?: number,
  signal?: AbortSignal
): Promise<TargetActivityTrade[]> {
  return getActivity({
    user: wallet,
    type: "TRADE",
    start: since,
    sortBy: "TIMESTAMP",
    sortDirection: "ASC",
    limit: limit ?? DEFAULT_POLL_LIMIT,
  }, signal);
}

// ── Positions ──

export interface PositionParams {
  user: string;
  market?: string;
  sizeThreshold?: number;
  limit?: number;
  offset?: number;
  sortBy?: string;
  sortDirection?: "ASC" | "DESC";
}

export async function getPositions(
  params: PositionParams,
  signal?: AbortSignal
): Promise<TargetPosition[]> {
  return apiGet<TargetPosition[]>(ENDPOINTS.positions, {
    params: {
      user: params.user,
      market: params.market,
      sizeThreshold: params.sizeThreshold,
      limit: params.limit ?? DEFAULT_POLL_LIMIT,
      offset: params.offset,
      sortBy: params.sortBy,
      sortDirection: params.sortDirection,
    },
    signal,
  });
}

// ── Market Metadata (Gamma API) ──

export async function getMarketMetadata(
  conditionId: string,
  signal?: AbortSignal
): Promise<MarketMetadata | null> {
  try {
    const results = await apiGet<MarketMetadata[]>(ENDPOINTS.markets, {
      params: { condition_id: conditionId },
      signal,
    });
    return results[0] ?? null;
  } catch (err) {
    log.warn("Failed to fetch market metadata", { conditionId, error: String(err) });
    return null;
  }
}

// ── Book & Midpoint ──

export interface BookLevel {
  price: string;
  size: string;
}

export interface RestBook {
  bids: BookLevel[];
  asks: BookLevel[];
  market: string;
  asset_id: string;
  timestamp: string;
}

export async function getBook(tokenId: string, signal?: AbortSignal): Promise<RestBook> {
  return apiGet<RestBook>(ENDPOINTS.book, {
    params: { token_id: tokenId },
    signal,
  });
}

export async function getMidpoint(tokenId: string, signal?: AbortSignal): Promise<number> {
  const resp = await apiGet<{ mid: string }>(ENDPOINTS.midpoint, {
    params: { token_id: tokenId },
    signal,
  });
  return parseFloat(resp.mid);
}
