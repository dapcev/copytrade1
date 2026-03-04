# Polymarket Copy-Trader

Automated copy-trading bot for Polymarket. Monitors a target trader's activity and mirrors their positions with configurable sizing, slippage protection, and comprehensive risk controls.

## Architecture

```
Target Trader Activity
  │
  ├─ RTDS WebSocket (real-time, <500ms latency)
  └─ REST Polling (reconciliation, fallback)
       │
       ▼
  Normalize → Dedupe → Size → Price Check → Risk Check → Execute
       │                                                     │
       │                                            ┌────────┴────────┐
       │                                            │  CLOB API       │
       │                                            │  FAK/FOK/GTC    │
       │                                            └────────┬────────┘
       │                                                     │
       ▼                                                     ▼
  SQLite Persistence ◄──── Fill Tracking (User WS) ──── Position Updates
```

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy and configure environment
cp .env.example .env
# Edit .env with your API keys and target wallet

# 3. Create encrypted keystore
npm run cli -- auth create

# 4. Test in dry-run mode
npm run cli -- dryrun

# 5. Start live trading
npm run cli -- start
```

## CLI Commands

| Command | Description |
|---------|-------------|
| `auth create` | Create encrypted API keystore |
| `auth verify` | Verify keystore decryption |
| `target info <wallet>` | Show target's positions & trades |
| `target set <wallet>` | Set target wallet address |
| `sizing show` | Show sizing configuration |
| `sizing set <mode>` | Set sizing mode (fixed/percent/mirror) |
| `risk show` | Show risk parameters |
| `risk set` | Update risk parameters |
| `start` | Start the copy-trading bot |
| `dryrun` | Start in simulation mode |
| `status` | Show positions, PnL, risk state |
| `stop` | Signal bot to stop |
| `kill [reason]` | Emergency stop — block all trades |

## Telegram Bot

Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env` to enable:

- `/status` — Current status & risk state
- `/positions` — Open positions
- `/stats` — Daily statistics
- `/kill [reason]` — Activate kill switch

## Risk Controls

- **Daily loss limit** — Auto-kills when combined realized + unrealized PnL breaches threshold
- **Per-trade cap** — Maximum notional per single order
- **Per-market exposure** — Maximum exposure to any single market
- **Slippage guard** — Skips trades when book slippage exceeds tolerance
- **Liquidity check** — Requires minimum book depth before executing
- **Rate limiter** — Caps trades per minute
- **Kill switch** — Immediate halt with order cancellation and settlement tracking
- **Deny/allow lists** — Filter specific markets

## Sizing Modes

- **Fixed** — Trade a fixed USDC amount per copy (`$10` default)
- **Percent** — Trade a percentage of available balance (`5%` default)
- **Mirror** — Proportionally mirror target's trade size relative to their portfolio

## Key Design Decisions

- **Hybrid listener**: RTDS WebSocket for sub-500ms latency, REST polling for reconciliation
- **FAK orders**: Fill-And-Kill by default — partial fills are acceptable, no resting orders
- **Exit mirroring**: Automatically exits positions proportionally when target sells
- **SQLite persistence**: Full crash recovery with in-flight order reconciliation
- **AES-256-GCM keystore**: API credentials encrypted at rest with scrypt KDF

## Project Structure

```
src/
  index.ts                    # Entry point
  config/                     # Environment, logging, constants
  types/                      # Domain types + API response schemas
  security/                   # Encrypted keystore, log redaction
  storage/                    # SQLite init + repository layer
  polymarket/                 # API clients (CLOB, Data, WS)
  core/                       # Business logic (execution, risk, sizing)
  listener/                   # Target monitoring + reconciliation
  bot/                        # Telegram bot
  cli/                        # Commander.js CLI
```

## License

MIT
