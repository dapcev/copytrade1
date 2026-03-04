import { log } from "../config/logger.js";
import { KILL_SWITCH_SETTLEMENT_TIMEOUT_MS } from "../config/constants.js";
import { RiskState } from "../types/domain.js";
import type { RiskContext } from "../types/domain.js";
import type { ClobClient } from "../polymarket/clobClient.js";
import type { ConfigRepo } from "../storage/repositories/configRepo.js";
import type { OrderRepo } from "../storage/repositories/orderRepo.js";
import type { PositionRepo } from "../storage/repositories/positionRepo.js";

export interface KillSwitchDeps {
  riskCtx: RiskContext;
  clob: ClobClient;
  configRepo: ConfigRepo;
  orderRepo: OrderRepo;
  positionRepo: PositionRepo;
  notify: (message: string) => Promise<void>;
}

/**
 * Activate the kill switch — block all new orders, cancel resting orders,
 * wait for in-flight settlements, snapshot positions.
 */
export async function activateKillSwitch(
  deps: KillSwitchDeps,
  reason: string
): Promise<void> {
  const { riskCtx, clob, configRepo, orderRepo, positionRepo, notify } = deps;

  // 1. Set state IMMEDIATELY (blocks new orders)
  riskCtx.state = RiskState.KILLED;
  configRepo.set("risk_state", "KILLED");
  configRepo.set("kill_reason", reason);
  configRepo.set("kill_timestamp", Math.floor(Date.now() / 1000).toString());

  log.error("KILL SWITCH ACTIVATED", { reason });

  // 2. Cancel all resting orders
  try {
    await clob.cancelAll();
    log.info("All resting orders cancelled");
  } catch (err) {
    log.error("Cancel-all failed during kill switch", { error: String(err) });
  }

  // 3. Wait for in-flight settlements
  const inFlight = orderRepo.getInFlight();
  if (inFlight.length > 0) {
    log.warn(`${inFlight.length} orders in-flight at kill switch time`);

    const deadline = Date.now() + KILL_SWITCH_SETTLEMENT_TIMEOUT_MS;

    // Poll for settlement until timeout
    while (Date.now() < deadline) {
      const stillPending = orderRepo.getInFlight();
      if (stillPending.length === 0) break;

      // Try to reconcile each via REST
      for (const order of stillPending) {
        try {
          const status = await clob.getOrder(order.order_id);
          if (!status) {
            orderRepo.updateStatus(order.order_id, "CANCELLED", "Not found during kill switch");
          } else if (status.status === "MATCHED" || status.status === "CONFIRMED") {
            const filled = parseFloat(status.size_matched);
            orderRepo.updateFill(order.order_id, filled, order.requested_price, "CONFIRMED");
          } else if (status.status === "FAILED") {
            orderRepo.updateStatus(order.order_id, "FAILED", "Failed during kill switch");
          }
        } catch {
          // Will retry on next iteration
        }
      }

      await sleep(2000);
    }

    // Final sweep: mark anything still pending as cancelled
    const remaining = orderRepo.getInFlight();
    for (const order of remaining) {
      orderRepo.updateStatus(order.order_id, "CANCELLED", "Kill switch timeout — status unknown");
    }

    log.warn(`Kill switch settlement complete. ${remaining.length} orders left unresolved.`);
  }

  // 4. Final position snapshot
  const positions = positionRepo.getAll();
  log.info("Kill switch position snapshot", {
    openPositions: positions.length,
    totalTokens: positions.reduce((sum, p) => sum + p.total_tokens, 0),
    totalCostBasis: positions.reduce((sum, p) => sum + p.cost_basis, 0),
  });

  // 5. Alert
  const positionSummary = positions
    .map((p) => `  ${p.condition_id.slice(0, 10)}... : ${p.total_tokens.toFixed(2)} tokens`)
    .join("\n");

  await notify(
    `🛑 KILL SWITCH ACTIVATED\n` +
    `Reason: ${reason}\n` +
    `In-flight orders: ${inFlight.length}\n` +
    `Open positions:\n${positionSummary || "  (none)"}`
  );
}

/**
 * Reset the kill switch (manual operator action).
 */
export function resetKillSwitch(deps: KillSwitchDeps): void {
  deps.riskCtx.state = RiskState.NORMAL;
  deps.configRepo.set("risk_state", "NORMAL");
  deps.configRepo.set("kill_reason", "");
  log.info("Kill switch reset to NORMAL");
}

/**
 * Check if kill switch is active.
 */
export function isKilled(riskCtx: RiskContext): boolean {
  return riskCtx.state === RiskState.KILLED;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
