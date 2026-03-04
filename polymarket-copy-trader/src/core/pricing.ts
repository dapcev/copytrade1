import { MIN_PRICE, MAX_PRICE } from "../config/constants.js";
import type { BookSnapshot, PriceCheck } from "../types/domain.js";

/**
 * Compute the limit price with slippage tolerance.
 */
export function computeLimitPrice(
  side: "BUY" | "SELL",
  targetPrice: number,
  maxSlippageBps: number
): number {
  if (side === "BUY") {
    return Math.min(
      targetPrice * (1 + maxSlippageBps / 10000),
      MAX_PRICE
    );
  } else {
    return Math.max(
      targetPrice * (1 - maxSlippageBps / 10000),
      MIN_PRICE
    );
  }
}

/**
 * Analyze the current book to determine slippage, fillable depth,
 * and estimated fill price for a given order.
 */
export function analyzePriceImpact(
  side: "BUY" | "SELL",
  targetPrice: number,
  desiredQty: number,
  book: BookSnapshot
): PriceCheck {
  const levels = side === "BUY" ? book.asks : book.bids;

  if (levels.length === 0) {
    return {
      targetPrice,
      currentBestPrice: 0,
      slippageBps: Infinity,
      fillableAtDepth: 0,
      fillableDepthUsdc: 0,
      estimatedFillPrice: 0,
    };
  }

  const currentBestPrice = levels[0]!.price;

  // Walk the book to compute VWAP and fillable depth
  let filledQty = 0;
  let totalCost = 0;

  for (const level of levels) {
    const available = Math.min(level.size, desiredQty - filledQty);
    filledQty += available;
    totalCost += available * level.price;

    if (filledQty >= desiredQty) break;
  }

  const estimatedFillPrice = filledQty > 0 ? totalCost / filledQty : 0;
  const slippageBps =
    targetPrice > 0
      ? Math.abs((currentBestPrice - targetPrice) / targetPrice) * 10000
      : Infinity;

  return {
    targetPrice,
    currentBestPrice,
    slippageBps: Math.round(slippageBps),
    fillableAtDepth: filledQty,
    fillableDepthUsdc: totalCost,
    estimatedFillPrice,
  };
}

/**
 * Round a price to the market's tick size.
 */
export function roundToTick(price: number, tickSize: string): number {
  const tick = parseFloat(tickSize);
  const rounded = Math.round(price / tick) * tick;
  const decimals = tickSize === "0.001" ? 3 : 2;
  return parseFloat(rounded.toFixed(decimals));
}
