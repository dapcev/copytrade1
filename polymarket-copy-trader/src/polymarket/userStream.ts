import WebSocket from "ws";
import { EventEmitter } from "node:events";
import { log } from "../config/logger.js";
import { USER_WS_URL, WS_RECONNECT_BASE_MS, WS_RECONNECT_MAX_MS } from "../config/constants.js";
import type { UserTradeEvent, UserOrderEvent, UserWsEvent } from "../types/polymarket.js";

interface UserStreamAuth {
  apiKey: string;
  secret: string;
  passphrase: string;
}

/**
 * Connects to the authenticated User WS channel to receive
 * fill notifications and order lifecycle events for the copier's account.
 *
 * Events emitted:
 *  - "trade"  → UserTradeEvent
 *  - "order"  → UserOrderEvent
 *  - "connected"
 *  - "disconnected"
 */
export class UserStream extends EventEmitter {
  private ws: WebSocket | null = null;
  private auth: UserStreamAuth;
  private markets: string[];
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private alive = false;

  constructor(auth: UserStreamAuth, markets: string[] = []) {
    super();
    this.auth = auth;
    this.markets = markets;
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

  updateMarkets(markets: string[]): void {
    this.markets = markets;
    // Reconnect to apply new filter
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.sendSubscribe();
    }
  }

  private connect(): void {
    if (!this.alive) return;

    log.info("Connecting to User WebSocket...");
    this.ws = new WebSocket(USER_WS_URL);

    this.ws.on("open", () => {
      log.info("User WS connected");
      this.reconnectAttempts = 0;
      this.sendSubscribe();
      this.emit("connected");
    });

    this.ws.on("message", (data) => {
      try {
        const events = JSON.parse(data.toString());
        const list = Array.isArray(events) ? events : [events];
        for (const evt of list) {
          this.handleEvent(evt as UserWsEvent);
        }
      } catch {
        // ignore
      }
    });

    this.ws.on("close", () => {
      log.warn("User WS disconnected");
      this.emit("disconnected");
      this.scheduleReconnect();
    });

    this.ws.on("error", (err) => {
      log.error("User WS error", { error: String(err) });
    });
  }

  private handleEvent(evt: UserWsEvent): void {
    if (evt.event_type === "trade") {
      const trade = evt as UserTradeEvent;
      log.debug("User WS trade", {
        id: trade.id,
        status: trade.status,
        side: trade.side,
        size: trade.size,
      });
      this.emit("trade", trade);
    } else if (evt.event_type === "order") {
      const order = evt as UserOrderEvent;
      log.debug("User WS order", {
        id: order.id,
        type: order.type,
        sizeMatched: order.size_matched,
      });
      this.emit("order", order);
    }
  }

  private sendSubscribe(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const msg: Record<string, unknown> = {
      type: "user",
      auth: {
        apiKey: this.auth.apiKey,
        secret: this.auth.secret,
        passphrase: this.auth.passphrase,
      },
    };

    if (this.markets.length > 0) {
      msg.markets = this.markets;
    }

    this.ws.send(JSON.stringify(msg));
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
