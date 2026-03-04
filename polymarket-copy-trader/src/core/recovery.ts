import { log } from "../config/logger.js";
import { getTargetTrades, getPositions } from "../polymarket/dataApi.js";
import type { ClobClient } from "../polymarket/clobClient.js";
import type { CursorRepo } from "../storage/repositories/cursorRepo.js";
import type { OrderRepo } from "../storage/repositories/orderRepo.js";
import type { PositionRepo } from "../storage/repositories/positionRepo.js";
import type { ConfigRepo } from "../storage/repositories/configRepo.js";
import type { RiskContext } from "../types/domain.js";
import { RiskState } from "../types/domain.js";

export interface RecoveryDeps {
  clob: ClobClient;
  cursorRepo: CursorRepo;
  orderRepo: OrderRepo;
  positionRepo: PositionRepo;
  configRepo: ConfigRepo;
  riskCtx: RiskContext;
  targetWallet: string;
  copierWallet: string;
}

/**
 * Full startup recovery procedure:
 * 1. Load persisted state (cursor, risk state)
 * 2. Reconcile in-flight orders via REST
 * 3. Reconcile copier positions from chain
 * 4. Prepare to catch up on missed target events
 *
 * Returns the cursor timestamp to start catching up from.
 */
export async function runRecovery(deps: RecoveryDeps): Promise<number> {
  const {
    clob, cursorRepo, orderRepo, positionRepo, configRepo, riskCtx,
    targetWallet, copierWallet,
  } = deps;

  log.info("=== RECOVERY STARTED ===");

  // ── 1. Load persisted state ──
  const savedCursor = cursorRepo.get();
  const cursorTs = savedCursor?.last_seen_timestamp ?? (Math.floor(Date.now() / 1000) - 300);
  log.info("Loaded cursor", {
    lastSeenTimestamp: cursorTs,
    sequenceNumber: savedCursor?.sequence_number ?? 0,
  });

  // Restore risk state
  const savedRiskState = configRepo.get("risk_state");
  if (savedRiskState === "KILLED") {
    riskCtx.state = RiskState.KILLED;
    const reason = configRepo.get("kill_reason") ?? "unknown";
    log.warn("Kill switch was active at shutdown", { reason });
  }

  // ── 2. Reconcile in-flight orders ──
  const inFlight = orderRepo.getInFlight();
  if (inFlight.length > 0) {
    log.info(`Reconciling ${inFlight.length} in-flight orders...`);

    for (const order of inFlight) {
      try {
        const status = await clob.getOrder(order.order_id);

        if (!status) {
          // Order not found — likely cancelled/expired
          orderRepo.updateStatus(order.order_id, "CANCELLED", "Not found on recovery");
          log.info("Order not found, marked cancelled", { orderId: order.order_id });
        } else if (status.status === "CONFIRMED" || status.status === "MATCHED") {
          const filled = parseFloat(status.size_matched);
          if (filled > 0) {
            orderRepo.updateFill(order.order_id, filled, order.requested_price, "CONFIRMED");
            // Update position
            if (order.side === "BUY") {
              positionRepo.applyBuyFill(
                order.condition_id, 0, order.asset, filled, order.requested_price
              );
            } else {
              positionRepo.applySellFill(order.condition_id, 0, filled);
            }
            log.info("Order reconciled with fill", { orderId: order.order_id, filled });
          } else {
            orderRepo.updateStatus(order.order_id, "CONFIRMED");
          }
        } else if (status.status === "FAILED") {
          orderRepo.updateStatus(order.order_id, "FAILED", "Failed (discovered on recovery)");
        }
        // If still LIVE, leave as-is — User WS will pick it up
      } catch (err) {
        log.warn("Failed to reconcile order", {
          orderId: order.order_id,
          error: String(err),
        });
      }
    }
  }

  // ── 3. Reconcile copier positions ──
  try {
    const livePositions = await getPositions({ user: copierWallet, limit: 500 });
    const dbPositions = positionRepo.getAll();

    // Build lookup of DB positions
    const dbMap = new Map(
      dbPositions.map((p) => [`${p.condition_id}:${p.outcome_index}`, p])
    );

    for (const live of livePositions) {
      const key = `${live.conditionId}:${live.outcomeIndex}`;
      const dbPos = dbMap.get(key);

      if (!dbPos) {
        // Position exists on-chain but not in DB (manual trade or missed fill)
        log.warn("Discovered untracked position", {
          conditionId: live.conditionId,
          outcome: live.outcomeIndex,
          size: live.size,
        });
        positionRepo.upsert({
          condition_id: live.conditionId,
          outcome_index: live.outcomeIndex,
          asset: live.asset,
          total_tokens: live.size,
          avg_entry_price: live.avgPrice,
          cost_basis: live.initialValue,
          last_updated_at: Math.floor(Date.now() / 1000),
        });
      } else if (Math.abs(dbPos.total_tokens - live.size) > 0.01) {
        // Size mismatch — prefer on-chain data
        log.warn("Position size mismatch, using on-chain data", {
          conditionId: live.conditionId,
          dbSize: dbPos.total_tokens,
          chainSize: live.size,
        });
        positionRepo.upsert({
          ...dbPos,
          total_tokens: live.size,
          avg_entry_price: live.avgPrice,
          cost_basis: live.initialValue,
          last_updated_at: Math.floor(Date.now() / 1000),
        });
      }

      dbMap.delete(key);
    }

    // Remaining in dbMap are positions we think we have but don't on-chain
    for (const [key, pos] of dbMap) {
      log.warn("DB position not found on-chain, removing", { key, size: pos.total_tokens });
      positionRepo.delete(pos.condition_id, pos.outcome_index);
    }

    log.info("Position reconciliation complete", {
      onChain: livePositions.length,
      inDb: dbPositions.length,
    });
  } catch (err) {
    log.error("Position reconciliation failed", { error: String(err) });
  }

  // ── 4. Return catch-up timestamp ──
  // Go back 2 minutes from cursor to handle edge cases
  const catchUpFrom = cursorTs - 120;
  log.info("=== RECOVERY COMPLETE ===", { catchUpFrom });

  return catchUpFrom;
}
