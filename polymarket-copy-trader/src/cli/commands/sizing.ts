import { Command } from "commander";

export function registerSizingCommands(program: Command): void {
  const sizing = program
    .command("sizing")
    .description("Configure order sizing");

  sizing
    .command("show")
    .description("Show current sizing configuration")
    .action(() => {
      const mode = process.env.SIZING_MODE ?? "fixed";
      const fixedSize = process.env.FIXED_SIZE_USD ?? "10";
      const percent = process.env.PERCENT_OF_BALANCE ?? "0.05";

      console.log("\nSizing Configuration:");
      console.log(`  Mode: ${mode}`);
      console.log(`  Fixed Size: $${fixedSize}`);
      console.log(`  Percent of Balance: ${(parseFloat(percent) * 100).toFixed(1)}%`);
      console.log("\nModes:");
      console.log("  fixed   — Trade a fixed USDC amount per copy");
      console.log("  percent — Trade a percentage of available balance");
      console.log("  mirror  — Proportionally mirror target's trade size");
    });

  sizing
    .command("set <mode>")
    .description("Set sizing mode (fixed|percent|mirror)")
    .option("--amount <usd>", "Fixed USDC amount (for fixed mode)")
    .option("--percent <pct>", "Balance percentage 0-1 (for percent mode)")
    .action((mode: string, opts) => {
      if (!["fixed", "percent", "mirror"].includes(mode)) {
        console.error("Invalid mode. Use: fixed, percent, or mirror");
        process.exit(1);
      }

      console.log(`\nSizing mode set to: ${mode}`);
      if (opts.amount) console.log(`Fixed amount: $${opts.amount}`);
      if (opts.percent) console.log(`Percent: ${(parseFloat(opts.percent) * 100).toFixed(1)}%`);
      console.log("\nUpdate your .env file to persist these settings.");
    });
}
