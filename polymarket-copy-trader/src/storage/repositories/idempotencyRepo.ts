import type Database from "better-sqlite3";

export interface IdempotencyRow {
  fingerprint: string;
  target_timestamp: number;
  target_side: string;
  target_condition_id: string;
  target_usdc_value: number;
  processed_at: number;
  copier_order_id: string | null;
  skip_reason: string | null;
}

export class IdempotencyRepo {
  private stmtExists: ReturnType<Database.Database["prepare"]>;
  private stmtInsert: ReturnType<Database.Database["prepare"]>;
  private stmtUpdateOrderId: ReturnType<Database.Database["prepare"]>;
  private stmtPrune: ReturnType<Database.Database["prepare"]>;

  constructor(private db: Database.Database) {
    this.stmtExists = db.prepare(
      "SELECT 1 FROM idempotency_keys WHERE fingerprint = ?"
    );
    this.stmtInsert = db.prepare(
      `INSERT OR IGNORE INTO idempotency_keys
       (fingerprint, target_timestamp, target_side, target_condition_id, target_usdc_value, processed_at, copier_order_id, skip_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.stmtUpdateOrderId = db.prepare(
      "UPDATE idempotency_keys SET copier_order_id = ? WHERE fingerprint = ?"
    );
    this.stmtPrune = db.prepare(
      "DELETE FROM idempotency_keys WHERE target_timestamp < ?"
    );
  }

  exists(fingerprint: string): boolean {
    return !!this.stmtExists.get(fingerprint);
  }

  insert(
    fingerprint: string,
    timestamp: number,
    side: string,
    conditionId: string,
    usdcValue: number,
    orderId: string | null,
    skipReason: string | null
  ): void {
    this.stmtInsert.run(
      fingerprint,
      timestamp,
      side,
      conditionId,
      usdcValue,
      Math.floor(Date.now() / 1000),
      orderId,
      skipReason
    );
  }

  setOrderId(fingerprint: string, orderId: string): void {
    this.stmtUpdateOrderId.run(orderId, fingerprint);
  }

  /** Remove entries older than `beforeTimestamp` (Unix seconds) */
  prune(beforeTimestamp: number): number {
    return this.stmtPrune.run(beforeTimestamp).changes;
  }
}
