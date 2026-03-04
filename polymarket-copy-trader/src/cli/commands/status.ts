import { Command } from "commander";
import { getDb } from "../../storage/db.js";
import { ConfigRepo } from "../../storage/repositories/configRepo.js";
import { PositionRepo } from "../../storage/repositories/positionRepo.js";
import { StatsRepo } from "../../storage/repositories/statsRepo.js";
import { OrderRepo } from "../../storage/repositories/orderRepo.js";

export function registerStatusCommand(program: Command): void {
  program
    .command("status")
    .description("Show current bot status, positions, and PnL")
    .action(() => {
      const dbPath = process.env.SQLITE_PATH ?? "./data/copytrader.db";

      try {
        const db = getDb(dbPath);
        const configRepo = new ConfigRepo(db);
        const positionRepo = new PositionRepo(db);
        const statsRepo = new StatsRepo(db);
        const orderRepo = new OrderRepo(db);

        const riskState = configRepo.get("risk_state") ?? "UNKNOWN";
        const killReason = configRepo.get("kill_reason");
        const positions = positionRepo.getAll();
        const stats = statsRepo.getToday();
        const inFlight = orderRepo.getInFlight();

        console.log("\n═══════════════════════════════════════");
        console.log("  POLYMARKET COPY-TRADER STATUS");
        console.log("═══════════════════════════════════════\n");

        // Risk state
        const stateIcon =
          riskState === "NORMAL" ? "🟢" :
          riskState === "KILLED" ? "🔴" : "⚪";
        console.log(`Risk State:     ${stateIcon} ${riskState}`);
        if (killReason) console.log(`Kill Reason:    ${killReason}`);
        console.log(`In-Flight:      ${inFlight.length} orders\n`);

        // Daily stats
        console.log("── Today's Stats ──");
        console.log(`  Realized PnL: $${(stats?.realized_pnl ?? 0).toFixed(2)}`);
        console.log(`  Trades:       ${stats?.trade_count ?? 0}`);
        console.log(`  Volume:       $${(stats?.volume_usdc ?? 0).toFixed(2)}\n`);

        // Positions
        console.log(`── Open Positions (${positions.length}) ──`);
        if (positions.length === 0) {
          console.log("  (none)");
        } else {
          let totalCost = 0;
          for (const p of positions) {
            totalCost += p.cost_basis;
            console.log(`  ${p.condition_id.slice(0, 12)}... [outcome ${p.outcome_index}]`);
            console.log(`    ${p.total_tokens.toFixed(2)} tokens @ $${p.avg_entry_price.toFixed(3)} = $${p.cost_basis.toFixed(2)}`);
          }
          console.log(`\n  Total Cost Basis: $${totalCost.toFixed(2)}`);
        }

        console.log();
        db.close();
      } catch (err) {
        console.error(`Error: ${(err as Error).message}`);
        console.log("(Is the database initialized? Run 'start' first.)");
        process.exit(1);
      }
    });
}
