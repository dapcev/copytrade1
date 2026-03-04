import type Database from "better-sqlite3";

export interface PositionRow {
  condition_id: string;
  outcome_index: number;
  asset: string;
  total_tokens: number;
  avg_entry_price: number;
  cost_basis: number;
  last_updated_at: number;
}

export class PositionRepo {
  private stmtGet: ReturnType<Database.Database["prepare"]>;
  private stmtGetAll: ReturnType<Database.Database["prepare"]>;
  private stmtUpsert: ReturnType<Database.Database["prepare"]>;
  private stmtDelete: ReturnType<Database.Database["prepare"]>;

  constructor(private db: Database.Database) {
    this.stmtGet = db.prepare(
      "SELECT * FROM copier_positions WHERE condition_id = ? AND outcome_index = ?"
    );
    this.stmtGetAll = db.prepare(
      "SELECT * FROM copier_positions WHERE total_tokens > 0"
    );
    this.stmtUpsert = db.prepare(
      `INSERT INTO copier_positions
       (condition_id, outcome_index, asset, total_tokens, avg_entry_price, cost_basis, last_updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(condition_id, outcome_index) DO UPDATE SET
         total_tokens = excluded.total_tokens,
         avg_entry_price = excluded.avg_entry_price,
         cost_basis = excluded.cost_basis,
         last_updated_at = excluded.last_updated_at`
    );
    this.stmtDelete = db.prepare(
      "DELETE FROM copier_positions WHERE condition_id = ? AND outcome_index = ?"
    );
  }

  get(conditionId: string, outcomeIndex: number): PositionRow | null {
    return (this.stmtGet.get(conditionId, outcomeIndex) as PositionRow) ?? null;
  }

  getAll(): PositionRow[] {
    return this.stmtGetAll.all() as PositionRow[];
  }

  upsert(pos: PositionRow): void {
    this.stmtUpsert.run(
      pos.condition_id,
      pos.outcome_index,
      pos.asset,
      pos.total_tokens,
      pos.avg_entry_price,
      pos.cost_basis,
      pos.last_updated_at
    );
  }

  /** Update position after a BUY fill */
  applyBuyFill(conditionId: string, outcomeIndex: number, asset: string, fillQty: number, fillPrice: number): void {
    const existing = this.get(conditionId, outcomeIndex);
    const now = Math.floor(Date.now() / 1000);

    if (!existing || existing.total_tokens === 0) {
      this.upsert({
        condition_id: conditionId,
        outcome_index: outcomeIndex,
        asset,
        total_tokens: fillQty,
        avg_entry_price: fillPrice,
        cost_basis: fillQty * fillPrice,
        last_updated_at: now,
      });
    } else {
      const newTotal = existing.total_tokens + fillQty;
      const newCost = existing.cost_basis + fillQty * fillPrice;
      this.upsert({
        condition_id: conditionId,
        outcome_index: outcomeIndex,
        asset,
        total_tokens: newTotal,
        avg_entry_price: newCost / newTotal,
        cost_basis: newCost,
        last_updated_at: now,
      });
    }
  }

  /** Update position after a SELL fill */
  applySellFill(conditionId: string, outcomeIndex: number, fillQty: number): void {
    const existing = this.get(conditionId, outcomeIndex);
    if (!existing) return;

    const now = Math.floor(Date.now() / 1000);
    const newTotal = Math.max(0, existing.total_tokens - fillQty);

    if (newTotal <= 0.001) {
      this.stmtDelete.run(conditionId, outcomeIndex);
    } else {
      const costReduction = fillQty * existing.avg_entry_price;
      this.upsert({
        ...existing,
        total_tokens: newTotal,
        cost_basis: Math.max(0, existing.cost_basis - costReduction),
        last_updated_at: now,
      });
    }
  }

  delete(conditionId: string, outcomeIndex: number): void {
    this.stmtDelete.run(conditionId, outcomeIndex);
  }
}
