import type { PositionRow } from "../storage/repositories/positionRepo.js";
import type { StatsRow } from "../storage/repositories/statsRepo.js";

export function formatStatus(status: {
  running: boolean;
  riskState: string;
  dryRun: boolean;
  positions: number;
  dailyPnl: number;
  dailyTrades: number;
}): string {
  const stateEmoji =
    status.riskState === "NORMAL" ? "🟢" :
    status.riskState === "WARNING" ? "🟡" :
    status.riskState === "KILLED" ? "🔴" : "⚪";

  const modeTag = status.dryRun ? " [DRY RUN]" : "";

  return (
    `<b>📊 Copy-Trader Status${modeTag}</b>\n\n` +
    `State: ${stateEmoji} ${status.riskState}\n` +
    `Running: ${status.running ? "Yes" : "No"}\n` +
    `Open Positions: ${status.positions}\n` +
    `Daily PnL: $${status.dailyPnl.toFixed(2)}\n` +
    `Daily Trades: ${status.dailyTrades}`
  );
}

export function formatPositions(positions: PositionRow[]): string {
  if (positions.length === 0) {
    return "<b>📦 Positions</b>\n\nNo open positions.";
  }

  const lines = positions.map((p) => {
    const pnl = (p.total_tokens * p.avg_entry_price) - p.cost_basis;
    const pnlEmoji = pnl >= 0 ? "📈" : "📉";
    return (
      `${pnlEmoji} <code>${p.condition_id.slice(0, 10)}...</code>\n` +
      `   Tokens: ${p.total_tokens.toFixed(2)} @ $${p.avg_entry_price.toFixed(3)}\n` +
      `   Cost: $${p.cost_basis.toFixed(2)}`
    );
  });

  const totalCost = positions.reduce((s, p) => s + p.cost_basis, 0);

  return (
    `<b>📦 Open Positions (${positions.length})</b>\n\n` +
    lines.join("\n\n") +
    `\n\n<b>Total Cost Basis: $${totalCost.toFixed(2)}</b>`
  );
}

export function formatDailyStats(stats: StatsRow | undefined): string {
  if (!stats) {
    return "<b>📅 Daily Stats</b>\n\nNo data for today.";
  }

  const pnlEmoji = stats.realized_pnl >= 0 ? "📈" : "📉";

  return (
    `<b>📅 Daily Stats — ${stats.date}</b>\n\n` +
    `${pnlEmoji} Realized PnL: $${stats.realized_pnl.toFixed(2)}\n` +
    `Trades: ${stats.trade_count}\n` +
    `Volume: $${stats.volume_usdc.toFixed(2)}`
  );
}

export function formatKillSwitch(reason: string, inFlightCount: number): string {
  return (
    `🛑 <b>KILL SWITCH ACTIVATED</b>\n\n` +
    `Reason: ${reason}\n` +
    `In-flight orders: ${inFlightCount}`
  );
}
