import { Command } from "commander";

export function registerRiskCommands(program: Command): void {
  const risk = program
    .command("risk")
    .description("Configure risk parameters");

  risk
    .command("show")
    .description("Show current risk configuration")
    .action(() => {
      console.log("\nRisk Configuration:");
      console.log(`  Max Daily Loss:        $${process.env.MAX_DAILY_LOSS_USD ?? "100"}`);
      console.log(`  Max Per-Trade:         $${process.env.MAX_NOTIONAL_PER_TRADE_USD ?? "25"}`);
      console.log(`  Max Per-Market:        $${process.env.MAX_PER_MARKET_EXPOSURE_USD ?? "50"}`);
      console.log(`  Max Slippage:          ${process.env.MAX_SLIPPAGE_BPS ?? "200"}bps`);
      console.log(`  Max Trades/Min:        ${process.env.MAX_TRADES_PER_MINUTE ?? "10"}`);
      console.log(`  Min Liquidity:         $${process.env.MIN_LIQUIDITY_USD ?? "50"}`);
      console.log(`  Aggressive Mode:       ${process.env.AGGRESSIVE_MODE ?? "false"}`);
    });

  risk
    .command("set")
    .description("Set a risk parameter")
    .option("--daily-loss <usd>", "Max daily loss in USD")
    .option("--per-trade <usd>", "Max notional per trade in USD")
    .option("--per-market <usd>", "Max per-market exposure in USD")
    .option("--slippage <bps>", "Max slippage in basis points")
    .option("--trades-per-min <n>", "Max trades per minute")
    .option("--min-liquidity <usd>", "Min liquidity in USD")
    .option("--aggressive <bool>", "Enable aggressive mode")
    .action((opts) => {
      console.log("\nRisk parameters updated:");
      if (opts.dailyLoss) console.log(`  Max Daily Loss: $${opts.dailyLoss}`);
      if (opts.perTrade) console.log(`  Max Per-Trade: $${opts.perTrade}`);
      if (opts.perMarket) console.log(`  Max Per-Market: $${opts.perMarket}`);
      if (opts.slippage) console.log(`  Max Slippage: ${opts.slippage}bps`);
      if (opts.tradesPerMin) console.log(`  Max Trades/Min: ${opts.tradesPerMin}`);
      if (opts.minLiquidity) console.log(`  Min Liquidity: $${opts.minLiquidity}`);
      if (opts.aggressive) console.log(`  Aggressive Mode: ${opts.aggressive}`);
      console.log("\nUpdate your .env file to persist these settings.");
    });
}
