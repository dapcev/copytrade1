import { log } from "../config/logger.js";
import type { SizingConfig, NormalizedTradeEvent } from "../types/domain.js";

export interface SizingResult {
  tokenQty: number;
  usdcBudget: number;
}

/**
 * Compute copier order size based on the configured mode.
 *
 * @param event   - The normalized target trade event
 * @param config  - Sizing configuration
 * @param balance - Copier's current USDC balance (for percent mode)
 * @param targetPositionSize - Target's estimated position in this market (for mirror mode)
 */
export function computeSize(
  event: NormalizedTradeEvent,
  config: SizingConfig,
  balance: number,
  targetPositionSize?: number
): SizingResult {
  let usdcBudget: number;

  switch (config.mode) {
    case "fixed":
      usdcBudget = config.fixedSizeUsd;
      break;

    case "percent":
      usdcBudget = balance * config.percentOfBalance;
      break;

    case "mirror": {
      // Mirror the target's trade proportionally.
      // If we know the target's position value, compute ratio.
      // Otherwise, just use the USDC value directly (capped).
      if (targetPositionSize && targetPositionSize > 0) {
        const targetTradeRatio = event.usdcValue / targetPositionSize;
        usdcBudget = balance * targetTradeRatio;
      } else {
        // Fallback: use the target's USDC amount directly
        usdcBudget = event.usdcValue;
      }
      break;
    }

    default:
      log.warn("Unknown sizing mode, falling back to fixed", { mode: config.mode });
      usdcBudget = config.fixedSizeUsd;
  }

  // Clamp to available balance
  usdcBudget = Math.min(usdcBudget, balance);

  // Minimum viable order (~$0.10)
  if (usdcBudget < 0.1) {
    return { tokenQty: 0, usdcBudget: 0 };
  }

  // Convert USDC budget to token quantity at the target's execution price.
  // tokenQty = usdcBudget / price
  const tokenQty = usdcBudget / event.price;

  return {
    tokenQty: Math.floor(tokenQty * 100) / 100, // round down to 2 decimals
    usdcBudget: Math.round(usdcBudget * 100) / 100,
  };
}
