import WebSocket from "ws";
import { EventEmitter } from "node:events";
import { log } from "../config/logger.js";
import { WS_RECONNECT_BASE_MS, WS_RECONNECT_MAX_MS } from "../config/constants.js";

// RTDS WebSocket URL (from @polymarket/real-time-data-client)
const RTDS_WS_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";

/**
 * Real-Time Data Stream client that subscribes to market activity
 * and filters by target wallet address.
 *
 * Events:
 *  - "targetTrade" → raw trade data matching target wallet
 *  - "connected"
 *  - "disconnected"
 */
export class RtdsClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private targetWallet: string;
  private subscribedSlugs: Set<string> = new Set();
  private subscribedAssets: Set<string> = new Set();
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private alive = false;

  constructor(targetWallet: string) {
    super();
    this.targetWallet = targetWallet.toLowerCase();
  }

  start(): void {
    this.alive = true;
    this.connect();
  }

  stop(): void {
    this.alive = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  /**
   * Subscribe to trade events for a set of asset IDs (token IDs).
   * We subscribe at the market level and filter by target wallet.
   */
  subscribeMarkets(assetIds: string[]): void {
    for (const id of assetIds) {
      this.subscribedAssets.add(id);
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.sendSubscribe(assetIds);
    }
  }

  unsubscribeMarkets(assetIds: string[]): void {
    for (const id of assetIds) {
      this.subscribedAssets.delete(id);
    }
  }

  private connect(): void {
    if (!this.alive) return;

    log.info("Connecting to RTDS WebSocket...");
    this.ws = new WebSocket(RTDS_WS_URL);

    this.ws.on("open", () => {
      log.info("RTDS WS connected");
      this.reconnectAttempts = 0;
      if (this.subscribedAssets.size > 0) {
        this.sendSubscribe([...this.subscribedAssets]);
      }
      this.emit("connected");
    });

    this.ws.on("message", (data) => {
      try {
        const events = JSON.parse(data.toString());
        const list = Array.isArray(events) ? events : [events];
        for (const evt of list) {
          this.handleEvent(evt);
        }
      } catch {
        // ignore
      }
    });

    this.ws.on("close", () => {
      log.warn("RTDS WS disconnected");
      this.emit("disconnected");
      this.scheduleReconnect();
    });

    this.ws.on("error", (err) => {
      log.error("RTDS WS error", { error: String(err) });
    });
  }

  private handleEvent(evt: Record<string, unknown>): void {
    // The RTDS stream emits various event types. We care about trade-like events
    // that indicate activity. The exact schema varies, but we filter by owner/wallet.
    const eventType = evt.event_type as string;

    if (eventType === "last_trade_price" || eventType === "tick_size_change") {
      return; // not a trade event
    }

    // For trade events, check if the owner matches our target
    const owner = (evt.owner as string || "").toLowerCase();
    const maker = (evt.maker_address as string || "").toLowerCase();

    if (owner === this.targetWallet || maker === this.targetWallet) {
      log.debug("RTDS target trade detected", {
        eventType,
        asset: evt.asset_id,
        side: evt.side,
        size: evt.size,
      });
      this.emit("targetTrade", evt);
    }
  }

  private sendSubscribe(assetIds: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    // Subscribe to market-level events for these assets
    this.ws.send(
      JSON.stringify({
        type: "market",
        assets_ids: assetIds,
      })
    );

    log.debug("RTDS subscribed to assets", { count: assetIds.length });
  }

  private scheduleReconnect(): void {
    if (!this.alive) return;
    const delay = Math.min(
      WS_RECONNECT_BASE_MS * 2 ** this.reconnectAttempts,
      WS_RECONNECT_MAX_MS
    );
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }
}
