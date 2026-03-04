import { Command } from "commander";
import { Orchestrator } from "../../core/orchestrator.js";

export function registerDryrunCommand(program: Command): void {
  program
    .command("dryrun")
    .description("Start in dry-run mode (simulates trades without executing)")
    .action(async () => {
      process.env.DRY_RUN = "true";

      console.log("\n🧪 Starting Polymarket Copy-Trader in DRY RUN mode...");
      console.log("   No real orders will be placed.\n");

      const orchestrator = new Orchestrator();

      const shutdown = async () => {
        console.log("\n\nShutting down...");
        await orchestrator.stop();
        process.exit(0);
      };

      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);

      try {
        await orchestrator.start();
        console.log("Dry-run bot is running. Press Ctrl+C to stop.\n");
      } catch (err) {
        console.error(`Failed to start: ${(err as Error).message}`);
        process.exit(1);
      }
    });
}
