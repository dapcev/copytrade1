import type Database from "better-sqlite3";

export interface StatsRow {
  date: string;
  realized_pnl: number;
  trade_count: number;
  volume_usdc: number;
}

export class StatsRepo {
  private stmtGet: ReturnType<Database.Database["prepare"]>;
  private stmtUpsert: ReturnType<Database.Database["prepare"]>;
  private stmtAddTrade: ReturnType<Database.Database["prepare"]>;

  constructor(private db: Database.Database) {
    this.stmtGet = db.prepare("SELECT * FROM daily_stats WHERE date = ?");
    this.stmtUpsert = db.prepare(
      `INSERT INTO daily_stats (date, realized_pnl, trade_count, volume_usdc)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET
         realized_pnl = excluded.realized_pnl,
         trade_count = excluded.trade_count,
         volume_usdc = excluded.volume_usdc`
    );
    this.stmtAddTrade = db.prepare(
      `INSERT INTO daily_stats (date, realized_pnl, trade_count, volume_usdc)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(date) DO UPDATE SET
         realized_pnl = daily_stats.realized_pnl + excluded.realized_pnl,
         trade_count = daily_stats.trade_count + 1,
         volume_usdc = daily_stats.volume_usdc + excluded.volume_usdc`
    );
  }

  getToday(): StatsRow {
    const today = new Date().toISOString().split("T")[0]!;
    const row = this.stmtGet.get(today) as StatsRow | undefined;
    return row ?? { date: today, realized_pnl: 0, trade_count: 0, volume_usdc: 0 };
  }

  get(date: string): StatsRow | null {
    return (this.stmtGet.get(date) as StatsRow) ?? null;
  }

  recordTrade(pnlDelta: number, volumeUsdc: number): void {
    const today = new Date().toISOString().split("T")[0]!;
    this.stmtAddTrade.run(today, pnlDelta, volumeUsdc);
  }

  save(stats: StatsRow): void {
    this.stmtUpsert.run(stats.date, stats.realized_pnl, stats.trade_count, stats.volume_usdc);
  }
}
