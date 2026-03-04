import { log } from "../config/logger.js";
import { loadConfig, getRiskConfig, getSizingConfig, getExecutionConfig } from "../config/env.js";
import { getDb, initSchema, closeDb } from "../storage/db.js";
import { ConfigRepo } from "../storage/repositories/configRepo.js";
import { CursorRepo } from "../storage/repositories/cursorRepo.js";
import { IdempotencyRepo } from "../storage/repositories/idempotencyRepo.js";
import { OrderRepo } from "../storage/repositories/orderRepo.js";
import { PositionRepo } from "../storage/repositories/positionRepo.js";
import { StatsRepo } from "../storage/repositories/statsRepo.js";
import { ClobClient } from "../polymarket/clobClient.js";
import { MarketDataService } from "../polymarket/marketData.js";
import { UserStream } from "../polymarket/userStream.js";
import { DedupeEngine } from "../core/dedupe.js";
import { ExecutionEngine } from "../core/execution.js";
import { ExitMirror } from "../core/exitMirror.js";
import { createRiskContext } from "../core/risk.js";
import { activateKillSwitch } from "../core/killSwitch.js";
import { runRecovery } from "../core/recovery.js";
import { TargetListener } from "../listener/targetListener.js";
import { ReconciliationService } from "../listener/reconciliation.js";
import { TelegramBot } from "../bot/telegramBot.js";
import type { NormalizedTradeEvent, RiskContext } from "../types/domain.js";
import type { UserTradeEvent, UserOrderEvent } from "../types/polymarket.js";
import type { EnvConfig } from "../config/env.js";

/**
 * The Orchestrator wires all components together and coordinates the
 * main event loop: target listening → execution → fill tracking → risk.
 */
export class Orchestrator {
  private env: EnvConfig;
  private riskCtx: RiskContext;
  private configRepo!: ConfigRepo;
  private cursorRepo!: CursorRepo;
  private orderRepo!: OrderRepo;
  private positionRepo!: PositionRepo;
  private statsRepo!: StatsRepo;
  private idempotencyRepo!: IdempotencyRepo;
  private clob!: ClobClient;
  private marketData!: MarketDataService;
  private userStream!: UserStream;
  private targetListener!: TargetListener;
  private executionEngine!: ExecutionEngine;
  private exitMirror!: ExitMirror;
  private reconciliation!: ReconciliationService;
  private telegramBot: TelegramBot | null = null;
  private dedupe!: DedupeEngine;
  private running = false;

  constructor() {
    this.env = loadConfig();
    this.riskCtx = createRiskContext();
  }

  /**
   * Initialize all components, run recovery, start the event loop.
   */
  async start(): Promise<void> {
    log.info("Orchestrator starting...");

    // ── Database ──
    const db = getDb(this.env.SQLITE_PATH);
    initSchema(db);

    this.configRepo = new ConfigRepo(db);
    this.cursorRepo = new CursorRepo(db);
    this.idempotencyRepo = new IdempotencyRepo(db);
    this.orderRepo = new OrderRepo(db);
    this.positionRepo = new PositionRepo(db);
    this.statsRepo = new StatsRepo(db);

    // ── CLOB Client ──
    this.clob = new ClobClient({
      privateKey: this.env.POLY_PRIVATE_KEY,
      funderAddress: this.env.POLY_FUNDER_ADDRESS,
      signatureType: this.env.POLY_SIGNATURE_TYPE as 0 | 1,
    });
    await this.clob.initialize();

    // ── Market Data ──
    this.marketData = new MarketDataService();
    this.marketData.start();

    // ── Dedupe ──
    this.dedupe = new DedupeEngine(this.idempotencyRepo);

    // ── Execution Engine ──
    this.executionEngine = new ExecutionEngine(
      this.clob,
      this.marketData,
      this.dedupe,
      this.orderRepo,
      this.positionRepo,
      this.statsRepo,
      this.riskCtx,
      getRiskConfig(this.env),
      getSizingConfig(this.env),
      getExecutionConfig(this.env),
      async () => 1000 // TODO: fetch actual balance from chain
    );

    // ── Exit Mirror ──
    this.exitMirror = new ExitMirror(
      this.positionRepo,
      this.executionEngine,
      this.env.TARGET_WALLET
    );

    // ── User Stream (copier's fills) ──
    // Note: The User WS requires API creds. The SDK derives them internally.
    // For the WS we need them explicitly — derive separately.
    // TODO: Extract derived creds from ClobClient after initialize()
    this.userStream = new UserStream({
      apiKey: "",  // Will be populated from derived creds
      secret: "",
      passphrase: "",
    });

    this.userStream.on("trade", (evt: UserTradeEvent) => {
      this.handleCopierFill(evt);
    });

    this.userStream.on("order", (evt: UserOrderEvent) => {
      this.handleCopierOrderEvent(evt);
    });

    // ── Recovery ──
    const catchUpFrom = await runRecovery({
      clob: this.clob,
      cursorRepo: this.cursorRepo,
      orderRepo: this.orderRepo,
      positionRepo: this.positionRepo,
      configRepo: this.configRepo,
      riskCtx: this.riskCtx,
      targetWallet: this.env.TARGET_WALLET,
      copierWallet: this.env.POLY_FUNDER_ADDRESS,
    });

    // ── Target Listener ──
    this.targetListener = new TargetListener(
      {
        targetWallet: this.env.TARGET_WALLET,
        mode: this.env.LISTENER_MODE,
        pollIntervalActiveMs: this.env.POLL_INTERVAL_ACTIVE_MS,
        pollIntervalIdleMs: this.env.POLL_INTERVAL_IDLE_MS,
        pollIntervalDormantMs: this.env.POLL_INTERVAL_DORMANT_MS,
        reconciliationIntervalMs: this.env.RECONCILIATION_INTERVAL_MS,
        marketDiscoveryIntervalMs: this.env.MARKET_DISCOVERY_INTERVAL_MS,
      },
      this.cursorRepo
    );

    this.targetListener.on("trade", (event: NormalizedTradeEvent) => {
      this.handleTargetTrade(event);
    });

    // ── Reconciliation Service ──
    this.reconciliation = new ReconciliationService(
      this.env.POLY_FUNDER_ADDRESS,
      this.positionRepo,
      this.marketData,
      this.riskCtx
    );

    // ── Telegram Bot ──
    if (this.env.TELEGRAM_BOT_TOKEN && this.env.TELEGRAM_CHAT_ID) {
      this.telegramBot = new TelegramBot(
        this.env.TELEGRAM_BOT_TOKEN,
        this.env.TELEGRAM_CHAT_ID,
        this
      );
      this.telegramBot.start();
    }

    // ── Start everything ──
    this.userStream.start();
    await this.targetListener.start(catchUpFrom);
    this.reconciliation.start();
    this.running = true;

    log.info("Orchestrator fully started", {
      target: this.env.TARGET_WALLET.slice(0, 10) + "...",
      dryRun: this.env.DRY_RUN,
      mode: this.env.LISTENER_MODE,
    });
  }

  /**
   * Graceful shutdown.
   */
  async stop(): Promise<void> {
    log.info("Orchestrator stopping...");
    this.running = false;

    this.targetListener?.stop();
    this.userStream?.stop();
    this.marketData?.stop();
    this.reconciliation?.stop();
    this.telegramBot?.stop();

    closeDb();
    log.info("Orchestrator stopped");
  }

  // ── Event Handlers ──

  private async handleTargetTrade(event: NormalizedTradeEvent): Promise<void> {
    if (!this.running) return;

    if (event.side === "SELL") {
      // Check if this is an exit we should mirror
      await this.exitMirror.processSellEvent(event);
    } else {
      // BUY — run through execution pipeline
      await this.executionEngine.processEvent(event);
    }
  }

  private handleCopierFill(evt: UserTradeEvent): void {
    const filledSize = parseFloat(evt.size);
    const avgPrice = parseFloat(evt.price);

    this.executionEngine.handleFillUpdate(
      evt.taker_order_id,
      filledSize,
      avgPrice,
      evt.status === "CONFIRMED" ? "CONFIRMED" :
        evt.status === "FAILED" ? "FAILED" : "MATCHED"
    );
  }

  private handleCopierOrderEvent(evt: UserOrderEvent): void {
    if (evt.type === "CANCELLATION") {
      this.orderRepo.updateStatus(evt.id, "CANCELLED");
    }
  }

  // ── Public Control Methods (used by CLI/Telegram) ──

  async triggerKillSwitch(reason: string): Promise<void> {
    await activateKillSwitch(
      {
        riskCtx: this.riskCtx,
        clob: this.clob,
        configRepo: this.configRepo,
        orderRepo: this.orderRepo,
        positionRepo: this.positionRepo,
        notify: (msg) => this.sendNotification(msg),
      },
      reason
    );
  }

  getStatus(): {
    running: boolean;
    riskState: string;
    dryRun: boolean;
    positions: number;
    dailyPnl: number;
    dailyTrades: number;
  } {
    const positions = this.positionRepo?.getAll() ?? [];
    const stats = this.statsRepo?.getToday();
    return {
      running: this.running,
      riskState: this.riskCtx.state,
      dryRun: this.env.DRY_RUN,
      positions: positions.length,
      dailyPnl: (stats?.realized_pnl ?? 0) + this.riskCtx.dailyUnrealizedPnl,
      dailyTrades: stats?.trade_count ?? 0,
    };
  }

  getPositions() {
    return this.positionRepo?.getAll() ?? [];
  }

  getDailyStats() {
    return this.statsRepo?.getToday();
  }

  async sendNotification(message: string): Promise<void> {
    if (this.telegramBot) {
      await this.telegramBot.sendMessage(message);
    }
    log.info("Notification", { message });
  }
}
