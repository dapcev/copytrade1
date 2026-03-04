import { Command } from "commander";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createKeystore, unlockKeystore, keystoreExists } from "../../security/keystore.js";

const DEFAULT_KEYSTORE_PATH = "./data/keystore.json";

export function registerAuthCommands(program: Command): void {
  const auth = program
    .command("auth")
    .description("Manage API key encryption");

  auth
    .command("create")
    .description("Create an encrypted keystore for API credentials")
    .option("-p, --path <path>", "Keystore file path", DEFAULT_KEYSTORE_PATH)
    .action(async (opts) => {
      const rl = createInterface({ input: stdin, output: stdout });

      try {
        if (keystoreExists(opts.path)) {
          const confirm = await rl.question("Keystore already exists. Overwrite? (y/N): ");
          if (confirm.toLowerCase() !== "y") {
            console.log("Aborted.");
            return;
          }
        }

        const apiKey = await rl.question("CLOB API Key: ");
        const apiSecret = await rl.question("CLOB API Secret: ");
        const passphrase = await rl.question("CLOB Passphrase: ");
        const privateKey = await rl.question("Wallet Private Key (optional, press Enter to skip): ");
        const password = await rl.question("Encryption password: ");
        const confirmPw = await rl.question("Confirm password: ");

        if (password !== confirmPw) {
          console.error("Passwords do not match.");
          process.exit(1);
        }

        createKeystore(
          {
            apiKey,
            apiSecret,
            passphrase,
            privateKey: privateKey || undefined,
          },
          password,
          opts.path
        );

        console.log(`✅ Keystore created at ${opts.path}`);
      } finally {
        rl.close();
      }
    });

  auth
    .command("verify")
    .description("Verify keystore can be unlocked")
    .option("-p, --path <path>", "Keystore file path", DEFAULT_KEYSTORE_PATH)
    .action(async (opts) => {
      const rl = createInterface({ input: stdin, output: stdout });

      try {
        const password = await rl.question("Encryption password: ");
        const keys = unlockKeystore(password, opts.path);

        console.log("✅ Keystore unlocked successfully.");
        console.log(`   API Key: ${keys.apiKey.slice(0, 8)}...`);
        console.log(`   Has Private Key: ${!!keys.privateKey}`);
      } catch (err) {
        console.error(`❌ ${(err as Error).message}`);
        process.exit(1);
      } finally {
        rl.close();
      }
    });
}
