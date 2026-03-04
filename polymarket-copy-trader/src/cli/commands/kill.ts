import { Command } from "commander";
import { getDb } from "../../storage/db.js";
import { ConfigRepo } from "../../storage/repositories/configRepo.js";

export function registerKillCommand(program: Command): void {
  program
    .command("kill")
    .description("Activate the kill switch (blocks all new trades)")
    .argument("[reason]", "Reason for kill switch", "Manual kill via CLI")
    .action((reason: string) => {
      const dbPath = process.env.SQLITE_PATH ?? "./data/copytrader.db";

      try {
        const db = getDb(dbPath);
        const configRepo = new ConfigRepo(db);

        configRepo.set("risk_state", "KILLED");
        configRepo.set("kill_reason", reason);
        configRepo.set("kill_timestamp", Math.floor(Date.now() / 1000).toString());

        console.log(`\n🛑 Kill switch activated.`);
        console.log(`   Reason: ${reason}`);
        console.log(`   The bot will stop executing new trades immediately.`);
        console.log(`   Existing resting orders will be cancelled on next cycle.`);
        console.log(`\n   To reset, update risk_state to NORMAL in the database.\n`);

        db.close();
      } catch (err) {
        console.error(`Error: ${(err as Error).message}`);
        process.exit(1);
      }
    });
}
