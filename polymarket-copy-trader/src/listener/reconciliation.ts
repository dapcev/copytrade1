import { log } from "../config/logger.js";
import { getPositions } from "../polymarket/dataApi.js";
import { MarketDataService } from "../polymarket/marketData.js";
import type { PositionRepo } from "../storage/repositories/positionRepo.js";
import type { RiskContext } from "../types/domain.js";

/**
 * Periodic reconciliation service that syncs copier positions
 * with on-chain state and updates unrealized PnL.
 */
export class ReconciliationService {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private copierWallet: string,
    private positionRepo: PositionRepo,
    private marketData: MarketDataService,
    private riskCtx: RiskContext,
    private intervalMs: number = 60_000
  ) {}

  start(): void {
    this.timer = setInterval(() => this.reconcile(), this.intervalMs);
    log.info("Reconciliation service started", { intervalMs: this.intervalMs });
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Sync positions from chain and update unrealized PnL.
   */
  async reconcile(): Promise<void> {
    try {
      // 1. Fetch on-chain positions
      const livePositions = await getPositions({ user: this.copierWallet, limit: 500 });
      const dbPositions = this.positionRepo.getAll();

      // 2. Build lookup
      const liveMap = new Map(
        livePositions.map((p) => [`${p.conditionId}:${p.outcomeIndex}`, p])
      );

      const now = Math.floor(Date.now() / 1000);

      // 3. Reconcile
      for (const dbPos of dbPositions) {
        const key = `${dbPos.condition_id}:${dbPos.outcome_index}`;
        const live = liveMap.get(key);

        if (!live) {
          // Position closed externally
          log.info("Position closed externally", { key });
          this.positionRepo.delete(dbPos.condition_id, dbPos.outcome_index);
        } else if (Math.abs(dbPos.total_tokens - live.size) > 0.01) {
          // Size drift
          log.info("Position size drift corrected", {
            key,
            db: dbPos.total_tokens,
            chain: live.size,
          });
          this.positionRepo.upsert({
            condition_id: live.conditionId,
            outcome_index: live.outcomeIndex,
            asset: live.asset,
            total_tokens: live.size,
            avg_entry_price: live.avgPrice,
            cost_basis: live.initialValue,
            last_updated_at: now,
          });
        }
      }

      // 4. Update unrealized PnL for risk context
      let totalUnrealized = 0;
      const updatedPositions = this.positionRepo.getAll();

      for (const pos of updatedPositions) {
        try {
          const midpoint = await this.marketData.getMidpoint(pos.asset);
          const markValue = pos.total_tokens * midpoint;
          const unrealized = markValue - pos.cost_basis;
          totalUnrealized += unrealized;

          // Update market exposure in risk context
          this.riskCtx.marketExposure.set(pos.condition_id, {
            netTokens: pos.total_tokens,
            costBasis: pos.cost_basis,
            currentValue: markValue,
          });
        } catch {
          // Use cost basis as fallback
          this.riskCtx.marketExposure.set(pos.condition_id, {
            netTokens: pos.total_tokens,
            costBasis: pos.cost_basis,
            currentValue: pos.cost_basis,
          });
        }
      }

      this.riskCtx.dailyUnrealizedPnl = totalUnrealized;

      log.debug("Reconciliation complete", {
        positions: updatedPositions.length,
        unrealizedPnl: totalUnrealized.toFixed(2),
      });
    } catch (err) {
      log.warn("Reconciliation failed", { error: String(err) });
    }
  }
}
