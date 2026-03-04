import { Command } from "commander";
import { Orchestrator } from "../../core/orchestrator.js";

export function registerStartCommand(program: Command): void {
  program
    .command("start")
    .description("Start the copy-trading bot")
    .option("--dry-run", "Run in dry-run mode (no real orders)")
    .action(async (opts) => {
      if (opts.dryRun) {
        process.env.DRY_RUN = "true";
      }

      console.log("\n🚀 Starting Polymarket Copy-Trader...\n");

      const orchestrator = new Orchestrator();

      // Graceful shutdown
      const shutdown = async () => {
        console.log("\n\nShutting down...");
        await orchestrator.stop();
        process.exit(0);
      };

      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);

      try {
        await orchestrator.start();
        console.log("Bot is running. Press Ctrl+C to stop.\n");
      } catch (err) {
        console.error(`Failed to start: ${(err as Error).message}`);
        process.exit(1);
      }
    });
}
