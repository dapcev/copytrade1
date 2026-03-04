import { EventEmitter } from "node:events";
import { log } from "../config/logger.js";
import { getTargetTrades, getPositions } from "../polymarket/dataApi.js";
import { RtdsClient } from "../polymarket/rtdsClient.js";
import { normalizeTradeEvent, computeFingerprint } from "../core/normalizer.js";
import type { CursorRepo } from "../storage/repositories/cursorRepo.js";
import type { TargetActivityTrade } from "../types/polymarket.js";
import type { NormalizedTradeEvent, ListenerState, PollCursor } from "../types/domain.js";

export interface TargetListenerConfig {
  targetWallet: string;
  mode: "hybrid" | "polling";
  pollIntervalActiveMs: number;
  pollIntervalIdleMs: number;
  pollIntervalDormantMs: number;
  reconciliationIntervalMs: number;
  marketDiscoveryIntervalMs: number;
}

/**
 * Monitors target trader activity using either:
 * - Hybrid: RTDS WebSocket (primary) + polling (reconciliation)
 * - Polling only: adaptive interval polling
 *
 * Emits "trade" events with NormalizedTradeEvent payloads.
 */
export class TargetListener extends EventEmitter {
  private config: TargetListenerConfig;
  private cursorRepo: CursorRepo;
  private rtds: RtdsClient | null = null;
  private cursor: PollCursor;
  private state: ListenerState = "idle";
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private reconcileTimer: ReturnType<typeof setInterval> | null = null;
  private discoveryTimer: ReturnType<typeof setInterval> | null = null;
  private alive = false;
  private lastTradeTime = 0;
  private subscribedMarketAssets: Set<string> = new Set();

  constructor(config: TargetListenerConfig, cursorRepo: CursorRepo) {
    super();
    this.config = config;
    this.cursorRepo = cursorRepo;

    // Initialize cursor
    const savedCursor = cursorRepo.get();
    this.cursor = {
      lastSeenTimestamp: savedCursor?.last_seen_timestamp ?? Math.floor(Date.now() / 1000) - 60,
      recentHashes: new Set(),
      lastOffset: savedCursor?.last_offset ?? 0,
      sequenceNumber: savedCursor?.sequence_number ?? 0,
    };
  }

  /**
   * Start listening. If catchUpFrom is provided, replay events from that time first.
   */
  async start(catchUpFrom?: number): Promise<void> {
    this.alive = true;

    // Catch up on missed events first
    if (catchUpFrom) {
      await this.catchUp(catchUpFrom);
    }

    if (this.config.mode === "hybrid") {
      await this.startHybrid();
    } else {
      this.startPolling();
    }

    // Periodic reconciliation
    this.reconcileTimer = setInterval(
      () => this.reconcile(),
      this.config.reconciliationIntervalMs
    );

    // Market discovery
    this.discoveryTimer = setInterval(
      () => this.discoverNewMarkets(),
      this.config.marketDiscoveryIntervalMs
    );

    log.info("Target listener started", { mode: this.config.mode });
  }

  stop(): void {
    this.alive = false;

    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    if (this.discoveryTimer) {
      clearInterval(this.discoveryTimer);
      this.discoveryTimer = null;
    }
    if (this.rtds) {
      this.rtds.stop();
      this.rtds = null;
    }

    // Persist cursor
    this.cursorRepo.save(
      this.cursor.lastSeenTimestamp,
      this.cursor.lastOffset,
      this.cursor.sequenceNumber
    );

    log.info("Target listener stopped");
  }

  // ── Hybrid Mode ──

  private async startHybrid(): Promise<void> {
    // 1. Get target's active markets
    const positions = await getPositions({ user: this.config.targetWallet, limit: 500 });
    const assetIds = positions.map((p) => p.asset);

    // 2. Start RTDS client
    this.rtds = new RtdsClient(this.config.targetWallet);
    this.rtds.on("targetTrade", (raw: Record<string, unknown>) => {
      this.handleRtdsEvent(raw);
    });
    this.rtds.start();

    // 3. Subscribe to active markets
    if (assetIds.length > 0) {
      this.rtds.subscribeMarkets(assetIds);
      for (const id of assetIds) this.subscribedMarketAssets.add(id);
      log.info("RTDS subscribed to target markets", { count: assetIds.length });
    }

    // 4. Also start a slow poll as backup
    this.schedulePoll();
  }

  // ── Polling Mode ──

  private startPolling(): void {
    this.schedulePoll();
  }

  private schedulePoll(): void {
    if (!this.alive) return;

    const interval = this.getPollInterval();
    this.pollTimer = setTimeout(() => this.poll(), interval);
  }

  private getPollInterval(): number {
    const now = Date.now() / 1000;
    const elapsed = now - this.lastTradeTime;

    if (elapsed < 300) {
      this.state = "active";
      return this.config.pollIntervalActiveMs;
    } else if (elapsed < 1800) {
      this.state = "idle";
      return this.config.pollIntervalIdleMs;
    } else {
      this.state = "dormant";
      return this.config.pollIntervalDormantMs;
    }
  }

  private async poll(): Promise<void> {
    if (!this.alive) return;

    try {
      const trades = await getTargetTrades(
        this.config.targetWallet,
        this.cursor.lastSeenTimestamp - 60, // overlap window
        100
      );

      for (const trade of trades) {
        this.processRawTrade(trade, "poll");
      }
    } catch (err) {
      log.warn("Poll failed", { error: String(err) });
    }

    this.schedulePoll();
  }

  // ── RTDS Event Handling ──

  private handleRtdsEvent(raw: Record<string, unknown>): void {
    // Convert RTDS event to TargetActivityTrade shape
    // RTDS events have a slightly different format — normalize here
    try {
      const trade: TargetActivityTrade = {
        proxyWallet: (raw.owner as string) ?? "",
        side: (raw.side as string)?.toUpperCase() as "BUY" | "SELL",
        asset: (raw.asset_id as string) ?? "",
        conditionId: (raw.market as string) ?? "",
        size: parseFloat(raw.size as string) || 0,
        price: parseFloat(raw.price as string) || 0,
        timestamp: Math.floor(Date.now() / 1000), // RTDS doesn't always include timestamp
        title: "",
        slug: "",
        icon: "",
        eventSlug: "",
        outcome: (raw.outcome as string) ?? "",
        outcomeIndex: parseInt(raw.outcome_index as string) || 0,
        name: "",
        pseudonym: "",
        bio: "",
        profileImage: "",
        profileImageOptimized: "",
        transactionHash: (raw.transaction_hash as string) ?? `rtds_${Date.now()}`,
      };

      if (trade.size > 0 && trade.price > 0) {
        this.processRawTrade(trade, "rtds");
      }
    } catch (err) {
      log.debug("Failed to parse RTDS event", { error: String(err) });
    }
  }

  // ── Core Processing ──

  private processRawTrade(trade: TargetActivityTrade, source: "rtds" | "poll" | "reconciliation"): void {
    const fingerprint = computeFingerprint(trade);

    // Dedup via in-memory hash set
    if (this.cursor.recentHashes.has(fingerprint)) {
      return;
    }

    // Advance cursor
    if (trade.timestamp > this.cursor.lastSeenTimestamp) {
      this.cursor.lastSeenTimestamp = trade.timestamp;
      this.cursor.lastOffset = 0;
    }

    this.cursor.sequenceNumber++;
    this.cursor.recentHashes.add(fingerprint);

    // Evict old hashes (keep window of 200)
    if (this.cursor.recentHashes.size > 200) {
      const iter = this.cursor.recentHashes.values();
      this.cursor.recentHashes.delete(iter.next().value!);
    }

    // Persist cursor periodically (every 10 events)
    if (this.cursor.sequenceNumber % 10 === 0) {
      this.cursorRepo.save(
        this.cursor.lastSeenTimestamp,
        this.cursor.lastOffset,
        this.cursor.sequenceNumber
      );
    }

    // Update activity timestamp
    this.lastTradeTime = Date.now() / 1000;

    // Normalize and emit
    const normalized = normalizeTradeEvent(trade, this.cursor.sequenceNumber, source);

    log.info("Target trade detected", {
      side: normalized.side,
      title: normalized.title || normalized.conditionId.slice(0, 12),
      size: normalized.size,
      price: normalized.price,
      usdc: normalized.usdcValue.toFixed(2),
      source,
    });

    this.emit("trade", normalized);
  }

  // ── Reconciliation ──

  private async reconcile(): Promise<void> {
    if (!this.alive) return;

    try {
      const trades = await getTargetTrades(
        this.config.targetWallet,
        this.cursor.lastSeenTimestamp - 60,
        100
      );

      let newCount = 0;
      for (const trade of trades) {
        const fp = computeFingerprint(trade);
        if (!this.cursor.recentHashes.has(fp)) {
          this.processRawTrade(trade, "reconciliation");
          newCount++;
        }
      }

      if (newCount > 0) {
        log.info("Reconciliation found missed events", { count: newCount });
      }
    } catch (err) {
      log.debug("Reconciliation poll failed", { error: String(err) });
    }
  }

  // ── Market Discovery ──

  private async discoverNewMarkets(): Promise<void> {
    if (!this.alive || !this.rtds) return;

    try {
      const positions = await getPositions({ user: this.config.targetWallet, limit: 500 });
      const currentAssets = new Set(positions.map((p) => p.asset));

      // Subscribe new markets
      const newAssets: string[] = [];
      for (const asset of currentAssets) {
        if (!this.subscribedMarketAssets.has(asset)) {
          newAssets.push(asset);
          this.subscribedMarketAssets.add(asset);
        }
      }

      if (newAssets.length > 0) {
        this.rtds.subscribeMarkets(newAssets);
        log.info("Discovered new target markets", { count: newAssets.length });
      }

      // Unsubscribe exited markets
      for (const asset of this.subscribedMarketAssets) {
        if (!currentAssets.has(asset)) {
          this.rtds.unsubscribeMarkets([asset]);
          this.subscribedMarketAssets.delete(asset);
        }
      }
    } catch (err) {
      log.debug("Market discovery failed", { error: String(err) });
    }
  }

  // ── Catch-up ──

  private async catchUp(fromTimestamp: number): Promise<void> {
    log.info("Catching up on missed target events", { from: fromTimestamp });

    try {
      const trades = await getTargetTrades(this.config.targetWallet, fromTimestamp, 500);
      let count = 0;
      for (const trade of trades) {
        this.processRawTrade(trade, "reconciliation");
        count++;
      }
      log.info("Catch-up complete", { eventsProcessed: count });
    } catch (err) {
      log.error("Catch-up failed", { error: String(err) });
    }
  }
}
