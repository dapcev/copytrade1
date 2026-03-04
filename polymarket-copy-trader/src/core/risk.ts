import { log } from "../config/logger.js";
import type {
  RiskState,
  RiskConfig,
  RiskContext,
  RiskResult,
  ExecutionIntent,
} from "../types/domain.js";

/**
 * Evaluate all pre-trade risk checks, ordered by computational cost.
 */
export function evaluateRisk(
  ctx: RiskContext,
  config: RiskConfig,
  intent: ExecutionIntent
): RiskResult {
  const reasons: string[] = [];

  // 1. Kill switch (cheapest)
  if (ctx.state === "KILLED") {
    return { allow: false, reasons: ["KILL_SWITCH_ACTIVE"], escalation: "trip_kill_switch" };
  }

  // 2. Rate limit (memory only)
  if (ctx.tradesInLastMinute >= config.maxTradesPerMinute) {
    reasons.push(
      `RATE_LIMIT: ${ctx.tradesInLastMinute}/${config.maxTradesPerMinute} trades/min`
    );
  }

  // 3. Daily loss
  const totalDailyPnl = ctx.dailyRealizedPnl + ctx.dailyUnrealizedPnl;
  if (totalDailyPnl <= -config.maxDailyLossUsd) {
    reasons.push(
      `DAILY_LOSS: ${totalDailyPnl.toFixed(2)} <= -${config.maxDailyLossUsd}`
    );
  }

  // 4. Per-trade size cap
  if (intent.usdcAmount > config.maxNotionalPerTradeUsd) {
    reasons.push(
      `TRADE_SIZE: ${intent.usdcAmount.toFixed(2)} > ${config.maxNotionalPerTradeUsd}`
    );
  }

  // 5. Per-market exposure
  const currentExposure =
    ctx.marketExposure.get(intent.conditionId)?.currentValue ?? 0;
  if (currentExposure + intent.usdcAmount > config.maxPerMarketExposureUsd) {
    reasons.push(
      `MARKET_EXPOSURE: ${(currentExposure + intent.usdcAmount).toFixed(2)} > ${config.maxPerMarketExposureUsd}`
    );
  }

  // 6. Deny/allow lists
  if (config.denyMarkets.length > 0 && config.denyMarkets.includes(intent.conditionId)) {
    reasons.push(`DENIED_MARKET: ${intent.conditionId}`);
  }
  if (config.allowMarkets.length > 0 && !config.allowMarkets.includes(intent.conditionId)) {
    reasons.push(`NOT_ALLOWED_MARKET: ${intent.conditionId}`);
  }

  // 7. Slippage (requires book data)
  if (intent.slippageBps > config.maxSlippageBps) {
    if (config.aggressiveMode && intent.slippageBps <= config.maxSlippageBps * 2) {
      log.warn("Slippage elevated but aggressive mode enabled", {
        slippage: intent.slippageBps,
        max: config.maxSlippageBps,
      });
    } else {
      reasons.push(
        `SLIPPAGE: ${intent.slippageBps}bps > ${config.maxSlippageBps}bps`
      );
    }
  }

  // 8. Liquidity depth
  if (intent.fillableDepthUsdc < config.minLiquidityUsd) {
    reasons.push(
      `LOW_LIQUIDITY: ${intent.fillableDepthUsdc.toFixed(2)} < ${config.minLiquidityUsd}`
    );
  }

  return {
    allow: reasons.length === 0,
    reasons,
    escalation: determineEscalation(reasons),
  };
}

function determineEscalation(
  reasons: string[]
): RiskResult["escalation"] {
  const critical = reasons.some(
    (r) =>
      r.startsWith("DAILY_LOSS") ||
      r.startsWith("KILL_SWITCH") ||
      r.startsWith("MARKET_EXPOSURE")
  );
  if (critical) return "trip_kill_switch";

  const alertable = reasons.some(
    (r) =>
      r.startsWith("RATE_LIMIT") ||
      r.startsWith("SLIPPAGE") ||
      r.startsWith("LOW_LIQUIDITY")
  );
  if (alertable) return "skip_and_alert";

  return "skip_and_log";
}

/**
 * Create a fresh risk context for a new session.
 */
export function createRiskContext(): RiskContext {
  return {
    state: "NORMAL" as RiskState,
    dailyRealizedPnl: 0,
    dailyUnrealizedPnl: 0,
    dailyTradeCount: 0,
    dailyVolumeUsdc: 0,
    marketExposure: new Map(),
    lastTradeTimestamp: 0,
    tradesInLastMinute: 0,
  };
}

/**
 * Update the rolling trades-per-minute counter.
 */
export function updateTradesPerMinute(ctx: RiskContext): void {
  const now = Math.floor(Date.now() / 1000);
  if (now - ctx.lastTradeTimestamp > 60) {
    ctx.tradesInLastMinute = 0;
  }
}
