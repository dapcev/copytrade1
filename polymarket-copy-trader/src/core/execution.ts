import { log } from "../config/logger.js";
import { STALE_TRADE_THRESHOLD_SEC } from "../config/constants.js";
import { computeLimitPrice, analyzePriceImpact, roundToTick } from "./pricing.js";
import { computeSize } from "./sizing.js";
import { evaluateRisk, updateTradesPerMinute } from "./risk.js";
import type { ClobClient } from "../polymarket/clobClient.js";
import type { MarketDataService } from "../polymarket/marketData.js";
import type { OrderRepo } from "../storage/repositories/orderRepo.js";
import type { PositionRepo } from "../storage/repositories/positionRepo.js";
import type { StatsRepo } from "../storage/repositories/statsRepo.js";
import type { DedupeEngine } from "./dedupe.js";
import type {
  NormalizedTradeEvent,
  ExecutionIntent,
  ExecutionConfig,
  SizingConfig,
  RiskConfig,
  RiskContext,
  CopierOrderStatus,
} from "../types/domain.js";

export class ExecutionEngine {
  constructor(
    private clob: ClobClient,
    private marketData: MarketDataService,
    private dedupe: DedupeEngine,
    private orderRepo: OrderRepo,
    private positionRepo: PositionRepo,
    private statsRepo: StatsRepo,
    private riskCtx: RiskContext,
    private riskConfig: RiskConfig,
    private sizingConfig: SizingConfig,
    private execConfig: ExecutionConfig,
    private getBalance: () => Promise<number>
  ) {}

  /**
   * Main entry point: process a normalized target trade event
   * through the full pipeline (dedupe → size → price → risk → execute).
   */
  async processEvent(event: NormalizedTradeEvent): Promise<void> {
    // 1. DEDUPE
    if (this.dedupe.isDuplicate(event)) {
      log.debug("Duplicate event skipped", { fingerprint: event.fingerprint.slice(0, 12) });
      return;
    }

    // 2. SIZE
    const balance = await this.getBalance();
    const sizing = computeSize(event, this.sizingConfig, balance);

    if (sizing.tokenQty <= 0) {
      this.dedupe.markProcessed(event, null, "INSUFFICIENT_SIZE");
      log.warn("Sizing returned zero", { balance, event: event.fingerprint.slice(0, 12) });
      return;
    }

    // 3. PRICE CHECK
    let book;
    try {
      book = await this.marketData.getBook(event.asset);
    } catch {
      this.dedupe.markProcessed(event, null, "BOOK_FETCH_FAILED");
      log.error("Failed to fetch book for price check", { asset: event.asset });
      return;
    }

    const priceCheck = analyzePriceImpact(event.side, event.price, sizing.tokenQty, book);

    // Compute limit price
    const limitPrice = roundToTick(
      computeLimitPrice(event.side, event.price, this.riskConfig.maxSlippageBps),
      event.tickSize
    );

    // Determine order type
    const now = Math.floor(Date.now() / 1000);
    const staleness = now - event.timestamp;
    let orderType = this.execConfig.defaultOrderType;
    if (staleness > STALE_TRADE_THRESHOLD_SEC) {
      orderType = "GTC"; // stale trade → rest on book
      log.info("Stale trade detected, using GTC", { staleness });
    }

    // 4. BUILD INTENT
    const intent: ExecutionIntent = {
      event,
      conditionId: event.conditionId,
      asset: event.asset,
      side: event.side,
      tokenQty: sizing.tokenQty,
      usdcAmount: sizing.usdcBudget,
      limitPrice,
      orderType: orderType as ExecutionIntent["orderType"],
      tickSize: event.tickSize,
      negRisk: event.negRisk,
      slippageBps: priceCheck.slippageBps,
      fillableDepthUsdc: priceCheck.fillableDepthUsdc,
    };

    // 5. RISK CHECK
    updateTradesPerMinute(this.riskCtx);
    const riskResult = evaluateRisk(this.riskCtx, this.riskConfig, intent);

    if (!riskResult.allow) {
      const reason = riskResult.reasons.join("; ");
      this.dedupe.markProcessed(event, null, reason);
      log.warn("Risk check blocked trade", {
        reasons: riskResult.reasons,
        escalation: riskResult.escalation,
      });
      return;
    }

    // 6. EXECUTE
    if (this.execConfig.dryRun) {
      log.info("DRY RUN — would submit order", {
        side: intent.side,
        asset: intent.asset.slice(0, 12) + "...",
        qty: intent.tokenQty,
        price: intent.limitPrice,
        type: intent.orderType,
        targetTitle: event.title,
      });
      this.dedupe.markProcessed(event, "DRY_RUN", null);
      return;
    }

    try {
      const orderResult = await this.clob.submitOrder({
        tokenId: intent.asset,
        price: intent.limitPrice,
        size: intent.tokenQty,
        side: intent.side,
        orderType: intent.orderType,
        tickSize: intent.tickSize,
        negRisk: intent.negRisk,
      });

      // Persist order
      const orderId = orderResult.orderID;
      this.orderRepo.insert({
        order_id: orderId,
        target_fingerprint: event.fingerprint,
        condition_id: intent.conditionId,
        asset: intent.asset,
        side: intent.side,
        requested_size: intent.tokenQty,
        requested_price: intent.limitPrice,
        order_type: intent.orderType,
        status: orderResult.success ? "SUBMITTED" : "FAILED",
        filled_size: 0,
        avg_fill_price: null,
        submitted_at: now,
        last_updated_at: now,
        error_message: orderResult.success ? null : orderResult.errorMsg,
      });

      this.dedupe.markProcessed(event, orderId, orderResult.success ? null : orderResult.errorMsg);

      if (orderResult.success) {
        // Update risk context
        this.riskCtx.lastTradeTimestamp = now;
        this.riskCtx.tradesInLastMinute++;
        this.riskCtx.dailyTradeCount++;
        this.riskCtx.dailyVolumeUsdc += intent.usdcAmount;

        log.info("Order submitted successfully", {
          orderId,
          side: intent.side,
          title: event.title,
          qty: intent.tokenQty,
          price: intent.limitPrice,
        });
      } else {
        log.error("Order submission failed", {
          error: orderResult.errorMsg,
          orderId,
        });

        // Handle specific errors
        if (orderResult.errorMsg?.includes("TICK_SIZE")) {
          log.warn("Tick size mismatch — refresh market metadata");
        }
      }
    } catch (err) {
      this.dedupe.markProcessed(event, null, `EXECUTION_ERROR: ${String(err)}`);
      log.error("Order submission threw", { error: String(err) });
    }
  }

  /**
   * Handle fill notifications from the User WebSocket.
   */
  handleFillUpdate(
    orderId: string,
    filledSize: number,
    avgPrice: number,
    status: CopierOrderStatus
  ): void {
    const order = this.orderRepo.getById(orderId);
    if (!order) {
      log.warn("Fill update for unknown order", { orderId });
      return;
    }

    this.orderRepo.updateFill(orderId, filledSize, avgPrice, status);

    if (filledSize > 0) {
      const side = order.side as "BUY" | "SELL";
      if (side === "BUY") {
        this.positionRepo.applyBuyFill(
          order.condition_id,
          0, // TODO: resolve outcomeIndex from order context
          order.asset,
          filledSize,
          avgPrice
        );
        this.statsRepo.recordTrade(0, filledSize * avgPrice);
      } else {
        this.positionRepo.applySellFill(order.condition_id, 0, filledSize);
        // Realized PnL: proceeds - cost basis proportional to fill
        const pos = this.positionRepo.get(order.condition_id, 0);
        if (pos) {
          const costOfSold = filledSize * pos.avg_entry_price;
          const proceeds = filledSize * avgPrice;
          const pnl = proceeds - costOfSold;
          this.riskCtx.dailyRealizedPnl += pnl;
          this.statsRepo.recordTrade(pnl, filledSize * avgPrice);
        }
      }
    }

    log.info("Fill update processed", {
      orderId,
      status,
      filledSize,
      avgPrice,
    });
  }
}
