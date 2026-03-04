import { Command } from "commander";
import { getDb } from "../../storage/db.js";
import { ConfigRepo } from "../../storage/repositories/configRepo.js";

export function registerStopCommand(program: Command): void {
  program
    .command("stop")
    .description("Signal the running bot to stop (sets a flag in the database)")
    .action(() => {
      const dbPath = process.env.SQLITE_PATH ?? "./data/copytrader.db";

      try {
        const db = getDb(dbPath);
        const configRepo = new ConfigRepo(db);
        configRepo.set("stop_requested", "true");
        console.log("✅ Stop signal sent. The bot will shut down on next cycle.");
      } catch (err) {
        console.error(`Error: ${(err as Error).message}`);
        process.exit(1);
      }
    });
}
