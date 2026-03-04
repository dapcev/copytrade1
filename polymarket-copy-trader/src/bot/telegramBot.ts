import { Telegraf } from "telegraf";
import { log } from "../config/logger.js";
import { formatStatus, formatPositions, formatDailyStats } from "./formatters.js";
import type { Orchestrator } from "../core/orchestrator.js";

/**
 * Telegram bot for monitoring and basic control of the copy-trader.
 *
 * Commands:
 *  /status  — Show current status, risk state, PnL
 *  /positions — Show open positions
 *  /stats   — Show daily statistics
 *  /kill    — Activate kill switch
 *  /start   — Resume from killed state
 *  /help    — Show available commands
 */
export class TelegramBot {
  private bot: Telegraf;
  private chatId: string;
  private orchestrator: Orchestrator;

  constructor(token: string, chatId: string, orchestrator: Orchestrator) {
    this.bot = new Telegraf(token);
    this.chatId = chatId;
    this.orchestrator = orchestrator;

    this.registerCommands();
  }

  start(): void {
    this.bot.launch().catch((err) => {
      log.error("Telegram bot failed to start", { error: String(err) });
    });
    log.info("Telegram bot started");
  }

  stop(): void {
    this.bot.stop("Orchestrator shutdown");
  }

  async sendMessage(text: string): Promise<void> {
    try {
      await this.bot.telegram.sendMessage(this.chatId, text, { parse_mode: "HTML" });
    } catch (err) {
      log.warn("Failed to send Telegram message", { error: String(err) });
    }
  }

  private registerCommands(): void {
    // Auth guard: only respond to configured chat
    this.bot.use((ctx, next) => {
      if (ctx.chat?.id.toString() !== this.chatId) {
        return; // ignore messages from other chats
      }
      return next();
    });

    this.bot.command("status", (ctx) => {
      const status = this.orchestrator.getStatus();
      ctx.replyWithHTML(formatStatus(status));
    });

    this.bot.command("positions", (ctx) => {
      const positions = this.orchestrator.getPositions();
      ctx.replyWithHTML(formatPositions(positions));
    });

    this.bot.command("stats", (ctx) => {
      const stats = this.orchestrator.getDailyStats();
      ctx.replyWithHTML(formatDailyStats(stats));
    });

    this.bot.command("kill", async (ctx) => {
      const reason = ctx.message.text.replace("/kill", "").trim() || "Manual kill via Telegram";
      await this.orchestrator.triggerKillSwitch(reason);
      ctx.reply("🛑 Kill switch activated.");
    });

    this.bot.command("help", (ctx) => {
      ctx.replyWithHTML(
        "<b>Copy-Trader Bot Commands</b>\n\n" +
        "/status — Current status & risk state\n" +
        "/positions — Open positions\n" +
        "/stats — Daily statistics\n" +
        "/kill [reason] — Activate kill switch\n" +
        "/help — This message"
      );
    });
  }
}
