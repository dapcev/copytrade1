import { log } from "../config/logger.js";
import { getPositions } from "../polymarket/dataApi.js";
import type { PositionRepo } from "../storage/repositories/positionRepo.js";
import type { ExecutionEngine } from "./execution.js";
import type { NormalizedTradeEvent } from "../types/domain.js";

/**
 * Handles automatic exit mirroring when the target sells a position
 * that the copier also holds.
 */
export class ExitMirror {
  // Cache of target position sizes: conditionId:outcomeIndex → token qty
  private targetPositionCache: Map<string, number> = new Map();
  private cacheTimestamp = 0;
  private cacheTtlMs = 60_000;

  constructor(
    private positionRepo: PositionRepo,
    private executionEngine: ExecutionEngine,
    private targetWallet: string
  ) {}

  /**
   * Refresh the target position cache from the Data API.
   */
  async refreshTargetPositions(): Promise<void> {
    try {
      const positions = await getPositions({ user: this.targetWallet, limit: 500 });
      this.targetPositionCache.clear();
      for (const pos of positions) {
        const key = `${pos.conditionId}:${pos.outcomeIndex}`;
        this.targetPositionCache.set(key, pos.size);
      }
      this.cacheTimestamp = Date.now();
      log.debug("Target position cache refreshed", { count: positions.length });
    } catch (err) {
      log.warn("Failed to refresh target positions", { error: String(err) });
    }
  }

  /**
   * Process a target SELL event. Compute proportional exit for copier.
   */
  async processSellEvent(event: NormalizedTradeEvent): Promise<void> {
    if (event.side !== "SELL") return;

    // Check if copier has a position in this market/outcome
    const copierPos = this.positionRepo.get(event.conditionId, event.outcomeIndex);
    if (!copierPos || copierPos.total_tokens <= 0) {
      log.debug("Exit mirror: no copier position to exit", {
        conditionId: event.conditionId,
        outcome: event.outcomeIndex,
      });
      return;
    }

    // Estimate target's position before the sell
    const posKey = `${event.conditionId}:${event.outcomeIndex}`;

    // Refresh cache if stale
    if (Date.now() - this.cacheTimestamp > this.cacheTtlMs) {
      await this.refreshTargetPositions();
    }

    const targetPosBefore = this.targetPositionCache.get(posKey);
    let exitRatio: number;

    if (targetPosBefore && targetPosBefore > 0) {
      // The sell happened, so target's actual position before = current + sold amount
      const estimatedBefore = targetPosBefore + event.size;
      exitRatio = event.size / estimatedBefore;
    } else {
      // No cached position info — fall back to treating it as a significant exit
      exitRatio = 0.5; // conservative default
      log.warn("No target position data for exit ratio, using 50%", { posKey });
    }

    // If exit ratio >= 90%, treat as full exit
    if (exitRatio >= 0.9) {
      exitRatio = 1.0;
    }

    const copierExitSize = Math.min(
      copierPos.total_tokens * exitRatio,
      copierPos.total_tokens
    );

    if (copierExitSize < 0.01) {
      log.debug("Exit mirror: computed exit size too small", { copierExitSize });
      return;
    }

    // Create a synthetic sell event for the execution engine
    const exitEvent: NormalizedTradeEvent = {
      ...event,
      size: copierExitSize,
      usdcValue: copierExitSize * event.price,
      fingerprint: `exit_${event.fingerprint}`,
    };

    log.info("Exit mirror: submitting proportional exit", {
      conditionId: event.conditionId,
      exitRatio: exitRatio.toFixed(2),
      copierExitSize,
      targetSellSize: event.size,
    });

    await this.executionEngine.processEvent(exitEvent);

    // Update cache: reduce target position
    if (targetPosBefore) {
      const remaining = Math.max(0, targetPosBefore - event.size);
      this.targetPositionCache.set(posKey, remaining);
    }
  }
}
