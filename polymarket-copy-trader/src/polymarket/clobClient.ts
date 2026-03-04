import { Wallet } from "@ethersproject/wallet";
import {
  ClobClient as PolyClobClient,
  OrderType,
  Side,
} from "@polymarket/clob-client";
import type { ApiKeyCreds } from "@polymarket/clob-client";
import { log } from "../config/logger.js";

const HOST = "https://clob.polymarket.com";
const CHAIN_ID = 137;

type OrderTypeKey = "GTC" | "GTD" | "FOK" | "FAK";

interface ClobCredentials {
  privateKey: string;
  funderAddress: string; // Polymarket proxy wallet address
  signatureType: 0 | 1;  // 0 = browser/MetaMask, 1 = Magic/email login
}

interface OrderParams {
  tokenId: string;
  price: number;
  size: number;
  side: "BUY" | "SELL";
  orderType: OrderTypeKey;
  tickSize: string;
  negRisk: boolean;
  expirationSec?: number;
}

interface OrderResponse {
  success: boolean;
  errorMsg: string;
  orderID: string;
  transactionsHashes: string[];
  status: string;
  takingAmount: string;
  makingAmount: string;
}

/**
 * Wraps the official @polymarket/clob-client SDK.
 *
 * Handles:
 * - API key derivation (createOrDeriveApiKey)
 * - EIP-712 order signing (handled by the SDK internally)
 * - Order submission, cancellation, status queries
 */
export class ClobClient {
  private client!: PolyClobClient;
  private signer: Wallet;
  private funderAddress: string;
  private signatureType: 0 | 1;
  private initialized = false;

  constructor(creds: ClobCredentials) {
    this.signer = new Wallet(creds.privateKey);
    this.funderAddress = creds.funderAddress;
    this.signatureType = creds.signatureType;
    log.info("CLOB client created", { signer: this.signer.address });
  }

  /**
   * Must be called before any trading operations.
   * Derives API credentials from the signer's private key.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    log.info("Deriving CLOB API credentials...");

    // Step 1: Create a temporary client to derive API keys
    const tempClient = new PolyClobClient(
      HOST,
      CHAIN_ID,
      this.signer
    );
    const apiCreds: ApiKeyCreds = await tempClient.createOrDeriveApiKey();

    log.info("API credentials derived", { apiKey: apiCreds.key.slice(0, 8) + "..." });

    // Step 2: Create the fully authenticated client
    this.client = new PolyClobClient(
      HOST,
      CHAIN_ID,
      this.signer,
      apiCreds,
      this.signatureType,
      this.funderAddress
    );

    this.initialized = true;
    log.info("CLOB client initialized");
  }

  get address(): string {
    return this.funderAddress || this.signer.address;
  }

  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error("ClobClient not initialized. Call initialize() first.");
    }
  }

  // ── Order Submission ──

  async submitOrder(params: OrderParams): Promise<OrderResponse> {
    this.ensureInitialized();

    const { tokenId, price, size, side, orderType, tickSize, negRisk } = params;

    const sdkSide = side === "BUY" ? Side.BUY : Side.SELL;
    const sdkOrderType = this.mapOrderType(orderType);

    log.debug("Submitting order via SDK", {
      side,
      tokenId: tokenId.slice(0, 16) + "...",
      price,
      size,
      orderType,
      tickSize,
      negRisk,
    });

    try {
      const resp = await this.client.createAndPostOrder(
        {
          tokenID: tokenId,
          price,
          side: sdkSide,
          size,
        },
        { tickSize, negRisk },
        sdkOrderType
      );

      // The SDK returns varying shapes; normalize to our interface
      const result: OrderResponse = {
        success: !!resp && !resp.error,
        errorMsg: resp?.error || resp?.errorMsg || "",
        orderID: resp?.orderID || resp?.id || "",
        transactionsHashes: resp?.transactionsHashes || resp?.transactionHashes || [],
        status: resp?.status || "",
        takingAmount: resp?.takingAmount || "0",
        makingAmount: resp?.makingAmount || "0",
      };

      if (result.success) {
        log.info("Order submitted", { orderId: result.orderID, status: result.status });
      } else {
        log.error("Order rejected", { error: result.errorMsg });
      }

      return result;
    } catch (err) {
      const msg = (err as Error).message || String(err);
      log.error("Order submission threw", { error: msg });
      return {
        success: false,
        errorMsg: msg,
        orderID: "",
        transactionsHashes: [],
        status: "ERROR",
        takingAmount: "0",
        makingAmount: "0",
      };
    }
  }

  // ── Cancel All ──

  async cancelAll(): Promise<void> {
    this.ensureInitialized();
    try {
      await this.client.cancelAll();
      log.info("All orders cancelled");
    } catch (err) {
      log.error("Cancel-all failed", { error: String(err) });
      throw err;
    }
  }

  // ── Cancel Single Order ──

  async cancelOrder(orderId: string): Promise<void> {
    this.ensureInitialized();
    try {
      await this.client.cancelOrder({ orderID: orderId });
      log.info("Order cancelled", { orderId });
    } catch (err) {
      log.error("Cancel order failed", { orderId, error: String(err) });
      throw err;
    }
  }

  // ── Get Order Status ──

  async getOrder(orderId: string): Promise<{ status: string; size_matched: string } | null> {
    this.ensureInitialized();
    try {
      const order = await this.client.getOrder(orderId);
      if (!order) return null;
      return {
        status: order.status || "UNKNOWN",
        size_matched: order.size_matched || "0",
      };
    } catch {
      return null;
    }
  }

  // ── Get Orderbook ──

  async getOrderBook(tokenId: string) {
    this.ensureInitialized();
    return this.client.getOrderBook(tokenId);
  }

  // ── Helpers ──

  private mapOrderType(type: OrderTypeKey): OrderType {
    switch (type) {
      case "GTC": return OrderType.GTC;
      case "GTD": return OrderType.GTD;
      case "FOK": return OrderType.FOK;
      case "FAK": return OrderType.FAK;
      default: return OrderType.GTC;
    }
  }
}
