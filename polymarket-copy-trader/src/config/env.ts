import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const envSchema = z.object({
  // Polymarket Wallet
  POLY_PRIVATE_KEY: z.string().min(1),
  POLY_FUNDER_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  POLY_SIGNATURE_TYPE: z.coerce.number().refine((v) => v === 0 || v === 1).default(1),

  // Target
  TARGET_WALLET: z.string().regex(/^0x[a-fA-F0-9]{40}$/),

  // Risk
  MAX_DAILY_LOSS_USD: z.coerce.number().positive().default(100),
  MAX_NOTIONAL_PER_TRADE_USD: z.coerce.number().positive().default(25),
  MAX_PER_MARKET_EXPOSURE_USD: z.coerce.number().positive().default(50),
  MAX_SLIPPAGE_BPS: z.coerce.number().int().positive().default(200),
  MAX_TRADES_PER_MINUTE: z.coerce.number().int().positive().default(10),
  MIN_LIQUIDITY_USD: z.coerce.number().nonnegative().default(50),

  // Sizing
  SIZING_MODE: z.enum(["fixed", "percent", "mirror"]).default("fixed"),
  FIXED_SIZE_USD: z.coerce.number().positive().default(10),
  PERCENT_OF_BALANCE: z.coerce.number().min(0.001).max(1).default(0.05),

  // Listener
  LISTENER_MODE: z.enum(["hybrid", "polling"]).default("hybrid"),
  POLL_INTERVAL_ACTIVE_MS: z.coerce.number().int().positive().default(1000),
  POLL_INTERVAL_IDLE_MS: z.coerce.number().int().positive().default(3000),
  POLL_INTERVAL_DORMANT_MS: z.coerce.number().int().positive().default(10000),
  RECONCILIATION_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
  MARKET_DISCOVERY_INTERVAL_MS: z.coerce.number().int().positive().default(300000),

  // Execution
  DEFAULT_ORDER_TYPE: z.enum(["FAK", "FOK", "GTC"]).default("FAK"),
  PARTIAL_FILL_POLICY: z.enum(["ACCEPT_PARTIAL", "RETRY_REMAINDER", "CANCEL_IF_PARTIAL"]).default("ACCEPT_PARTIAL"),
  AGGRESSIVE_MODE: z.coerce.boolean().default(false),
  DRY_RUN: z.coerce.boolean().default(true),

  // Telegram
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),

  // Storage
  SQLITE_PATH: z.string().default("./data/copytrader.db"),

  // Logging
  LOG_LEVEL: z.enum(["error", "warn", "info", "debug", "silly"]).default("info"),
});

export type EnvConfig = z.infer<typeof envSchema>;

let _config: EnvConfig | null = null;

export function loadConfig(): EnvConfig {
  if (_config) return _config;
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid configuration:\n${formatted}`);
  }
  _config = result.data;
  return _config;
}

export function getRiskConfig(env: EnvConfig) {
  return {
    maxDailyLossUsd: env.MAX_DAILY_LOSS_USD,
    maxNotionalPerTradeUsd: env.MAX_NOTIONAL_PER_TRADE_USD,
    maxPerMarketExposureUsd: env.MAX_PER_MARKET_EXPOSURE_USD,
    maxSlippageBps: env.MAX_SLIPPAGE_BPS,
    maxTradesPerMinute: env.MAX_TRADES_PER_MINUTE,
    minLiquidityUsd: env.MIN_LIQUIDITY_USD,
    denyMarkets: [] as string[],
    allowMarkets: [] as string[],
    aggressiveMode: env.AGGRESSIVE_MODE,
  };
}

export function getSizingConfig(env: EnvConfig) {
  return {
    mode: env.SIZING_MODE,
    fixedSizeUsd: env.FIXED_SIZE_USD,
    percentOfBalance: env.PERCENT_OF_BALANCE,
  };
}

export function getExecutionConfig(env: EnvConfig) {
  return {
    defaultOrderType: env.DEFAULT_ORDER_TYPE,
    partialFillPolicy: env.PARTIAL_FILL_POLICY,
    aggressiveMode: env.AGGRESSIVE_MODE,
    dryRun: env.DRY_RUN,
  };
}
