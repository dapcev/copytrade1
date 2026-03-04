import WebSocket from "ws";
import { log } from "../config/logger.js";
import { MARKET_WS_URL, WS_RECONNECT_BASE_MS, WS_RECONNECT_MAX_MS } from "../config/constants.js";
import { getBook, getMidpoint } from "./dataApi.js";
import type { BookSnapshot } from "../types/domain.js";
import type { BookEvent } from "../types/polymarket.js";

/**
 * Maintains a live orderbook cache via Market WebSocket,
 * with REST fallback for cache misses.
 */
export class MarketDataService {
  private ws: WebSocket | null = null;
  private books: Map<string, BookSnapshot> = new Map();
  private subscribedAssets: Set<string> = new Set();
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private alive = false;

  // ── Lifecycle ──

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

  // ── Subscriptions ──

  subscribeAsset(assetId: string, conditionId: string): void {
    this.subscribedAssets.add(assetId);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.sendSubscribe([assetId]);
    }
  }

  unsubscribeAsset(assetId: string): void {
    this.subscribedAssets.delete(assetId);
    this.books.delete(assetId);
  }

  // ── Book Access ──

  getBookFromCache(assetId: string): BookSnapshot | null {
    return this.books.get(assetId) ?? null;
  }

  async getBookFresh(assetId: string): Promise<BookSnapshot> {
    try {
      const rest = await getBook(assetId);
      const snap: BookSnapshot = {
        assetId,
        conditionId: rest.market,
        bids: rest.bids.map((b) => ({ price: parseFloat(b.price), size: parseFloat(b.size) })),
        asks: rest.asks.map((a) => ({ price: parseFloat(a.price), size: parseFloat(a.size) })),
        timestamp: Date.now(),
      };
      this.books.set(assetId, snap);
      return snap;
    } catch (err) {
      log.warn("REST book fetch failed", { assetId, error: String(err) });
      throw err;
    }
  }

  /**
   * Get best book, preferring WS cache < 5s old, else REST.
   */
  async getBook(assetId: string): Promise<BookSnapshot> {
    const cached = this.books.get(assetId);
    if (cached && Date.now() - cached.timestamp < 5000) {
      return cached;
    }
    return this.getBookFresh(assetId);
  }

  async getMidpoint(assetId: string): Promise<number> {
    const book = await this.getBook(assetId);
    const bestBid = book.bids[0]?.price ?? 0;
    const bestAsk = book.asks[0]?.price ?? 1;
    if (bestBid === 0 && bestAsk === 1) {
      // Fallback to REST midpoint
      return getMidpoint(assetId);
    }
    return (bestBid + bestAsk) / 2;
  }

  // ── WebSocket ──

  private connect(): void {
    if (!this.alive) return;

    log.info("Connecting to Market WebSocket...");
    this.ws = new WebSocket(MARKET_WS_URL);

    this.ws.on("open", () => {
      log.info("Market WS connected");
      this.reconnectAttempts = 0;
      if (this.subscribedAssets.size > 0) {
        this.sendSubscribe([...this.subscribedAssets]);
      }
    });

    this.ws.on("message", (data) => {
      try {
        const events = JSON.parse(data.toString());
        const list = Array.isArray(events) ? events : [events];
        for (const evt of list) {
          if (evt.event_type === "book") {
            this.handleBookEvent(evt as BookEvent);
          }
        }
      } catch {
        // ignore parse errors
      }
    });

    this.ws.on("close", () => {
      log.warn("Market WS disconnected");
      this.scheduleReconnect();
    });

    this.ws.on("error", (err) => {
      log.error("Market WS error", { error: String(err) });
    });
  }

  private handleBookEvent(evt: BookEvent): void {
    this.books.set(evt.asset_id, {
      assetId: evt.asset_id,
      conditionId: evt.market,
      bids: evt.bids.map((b) => ({ price: parseFloat(b.price), size: parseFloat(b.size) })),
      asks: evt.asks.map((a) => ({ price: parseFloat(a.price), size: parseFloat(a.size) })),
      timestamp: Date.now(),
    });
  }

  private sendSubscribe(assets: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: "market",
        assets_ids: assets,
      })
    );
  }

  private scheduleReconnect(): void {
    if (!this.alive) return;
    const delay = Math.min(
      WS_RECONNECT_BASE_MS * 2 ** this.reconnectAttempts,
      WS_RECONNECT_MAX_MS
    );
    this.reconnectAttempts++;
    log.info(`Market WS reconnecting in ${delay}ms`);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }
}
