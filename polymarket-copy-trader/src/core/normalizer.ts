import { createHash } from "node:crypto";
import type { TargetActivityTrade } from "../types/polymarket.js";
import type { NormalizedTradeEvent } from "../types/domain.js";

/**
 * Compute a SHA-256 fingerprint from the trade's composite key fields.
 */
export function computeFingerprint(event: TargetActivityTrade): string {
  const data = JSON.stringify({
    proxyWallet: event.proxyWallet,
    transactionHash: event.transactionHash,
    conditionId: event.conditionId,
    asset: event.asset,
    side: event.side,
    size: event.size,
    price: event.price,
    timestamp: event.timestamp,
  });
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Normalize a raw target activity trade into our internal event format.
 */
export function normalizeTradeEvent(
  raw: TargetActivityTrade,
  sequenceNumber: number,
  source: "rtds" | "poll" | "reconciliation",
  marketMeta?: { tickSize: string; negRisk: boolean }
): NormalizedTradeEvent {
  return {
    fingerprint: computeFingerprint(raw),
    sequenceNumber,
    proxyWallet: raw.proxyWallet,
    conditionId: raw.conditionId,
    asset: raw.asset,
    side: raw.side,
    size: raw.size,
    price: raw.price,
    usdcValue: raw.size * raw.price,
    timestamp: raw.timestamp,
    transactionHash: raw.transactionHash,
    outcome: raw.outcome,
    outcomeIndex: raw.outcomeIndex,
    title: raw.title,
    slug: raw.slug,
    eventSlug: raw.eventSlug,
    negRisk: marketMeta?.negRisk ?? false,
    tickSize: marketMeta?.tickSize ?? "0.01",
    source,
  };
}
