import { Orchestrator } from "./core/orchestrator.js";
import { log } from "./config/logger.js";

async function main(): Promise<void> {
  log.info("╔══════════════════════════════════════╗");
  log.info("║   POLYMARKET COPY-TRADER v0.1.0      ║");
  log.info("╚══════════════════════════════════════╝");

  const orchestrator = new Orchestrator();

  // Graceful shutdown handlers
  const shutdown = async (signal: string) => {
    log.info(`Received ${signal}, initiating graceful shutdown...`);
    await orchestrator.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  process.on("uncaughtException", (err) => {
    log.error("Uncaught exception", { error: err.message, stack: err.stack });
    orchestrator.triggerKillSwitch(`Uncaught exception: ${err.message}`);
  });

  process.on("unhandledRejection", (reason) => {
    log.error("Unhandled rejection", { reason: String(reason) });
    orchestrator.triggerKillSwitch(`Unhandled rejection: ${String(reason)}`);
  });

  try {
    await orchestrator.start();
    log.info("Bot is running. Send SIGINT (Ctrl+C) to stop.");
  } catch (err) {
    log.error("Fatal startup error", { error: (err as Error).message });
    process.exit(1);
  }
}

main();
