import { Command } from "commander";
import { getPositions, getActivity } from "../../polymarket/dataApi.js";

export function registerTargetCommands(program: Command): void {
  const target = program
    .command("target")
    .description("Manage target trader");

  target
    .command("info <wallet>")
    .description("Show target trader info and recent activity")
    .option("-l, --limit <n>", "Number of recent trades", "10")
    .action(async (wallet: string, opts) => {
      console.log(`\nFetching info for ${wallet}...\n`);

      try {
        // Get positions
        const positions = await getPositions({ user: wallet, limit: 20 });
        console.log(`Open Positions: ${positions.length}`);

        if (positions.length > 0) {
          const totalValue = positions.reduce((s, p) => s + p.currentValue, 0);
          const totalPnl = positions.reduce((s, p) => s + p.cashPnl, 0);
          console.log(`Total Position Value: $${totalValue.toFixed(2)}`);
          console.log(`Total PnL: $${totalPnl.toFixed(2)}`);
          console.log("\nTop positions:");
          for (const p of positions.slice(0, 5)) {
            console.log(`  ${p.title}`);
            console.log(`    ${p.outcome}: ${p.size.toFixed(2)} tokens @ $${p.avgPrice.toFixed(3)}`);
            console.log(`    PnL: $${p.cashPnl.toFixed(2)} (${(p.percentPnl * 100).toFixed(1)}%)`);
          }
        }

        // Get recent trades
        const trades = await getActivity({
          user: wallet,
          type: "TRADE",
          limit: parseInt(opts.limit),
          sortBy: "TIMESTAMP",
          sortDirection: "DESC",
        });

        console.log(`\nRecent Trades (${trades.length}):`);
        for (const t of trades) {
          const time = new Date(t.timestamp * 1000).toISOString();
          console.log(
            `  [${time}] ${t.side} ${t.size.toFixed(2)} ${t.outcome} @ $${t.price.toFixed(3)} — ${t.title}`
          );
        }
      } catch (err) {
        console.error(`Error: ${(err as Error).message}`);
        process.exit(1);
      }
    });

  target
    .command("set <wallet>")
    .description("Set target wallet address in config")
    .action((wallet: string) => {
      // Validate address format
      if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
        console.error("Invalid Ethereum address format");
        process.exit(1);
      }
      console.log(`Target wallet set to: ${wallet}`);
      console.log("Update TARGET_WALLET in your .env file to persist this setting.");
    });
}
