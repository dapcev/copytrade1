import type Database from "better-sqlite3";
import type { CopierOrderStatus } from "../../types/domain.js";

export interface OrderRow {
  order_id: string;
  target_fingerprint: string;
  condition_id: string;
  asset: string;
  side: string;
  requested_size: number;
  requested_price: number;
  order_type: string;
  status: string;
  filled_size: number;
  avg_fill_price: number | null;
  submitted_at: number;
  last_updated_at: number;
  error_message: string | null;
}

export class OrderRepo {
  private stmtInsert: ReturnType<Database.Database["prepare"]>;
  private stmtUpdateStatus: ReturnType<Database.Database["prepare"]>;
  private stmtUpdateFill: ReturnType<Database.Database["prepare"]>;
  private stmtGetByStatus: ReturnType<Database.Database["prepare"]>;
  private stmtGetById: ReturnType<Database.Database["prepare"]>;

  constructor(private db: Database.Database) {
    this.stmtInsert = db.prepare(
      `INSERT INTO copier_orders
       (order_id, target_fingerprint, condition_id, asset, side,
        requested_size, requested_price, order_type, status,
        filled_size, avg_fill_price, submitted_at, last_updated_at, error_message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    this.stmtUpdateStatus = db.prepare(
      `UPDATE copier_orders SET status = ?, error_message = ?, last_updated_at = ? WHERE order_id = ?`
    );
    this.stmtUpdateFill = db.prepare(
      `UPDATE copier_orders SET filled_size = ?, avg_fill_price = ?, status = ?, last_updated_at = ? WHERE order_id = ?`
    );
    this.stmtGetByStatus = db.prepare(
      "SELECT * FROM copier_orders WHERE status IN (SELECT value FROM json_each(?))"
    );
    this.stmtGetById = db.prepare("SELECT * FROM copier_orders WHERE order_id = ?");
  }

  insert(order: OrderRow): void {
    this.stmtInsert.run(
      order.order_id,
      order.target_fingerprint,
      order.condition_id,
      order.asset,
      order.side,
      order.requested_size,
      order.requested_price,
      order.order_type,
      order.status,
      order.filled_size,
      order.avg_fill_price,
      order.submitted_at,
      order.last_updated_at,
      order.error_message
    );
  }

  updateStatus(orderId: string, status: CopierOrderStatus, error?: string): void {
    this.stmtUpdateStatus.run(
      status,
      error ?? null,
      Math.floor(Date.now() / 1000),
      orderId
    );
  }

  updateFill(orderId: string, filledSize: number, avgPrice: number, status: CopierOrderStatus): void {
    this.stmtUpdateFill.run(filledSize, avgPrice, status, Math.floor(Date.now() / 1000), orderId);
  }

  getByStatus(statuses: CopierOrderStatus[]): OrderRow[] {
    return this.stmtGetByStatus.all(JSON.stringify(statuses)) as OrderRow[];
  }

  getById(orderId: string): OrderRow | null {
    return (this.stmtGetById.get(orderId) as OrderRow) ?? null;
  }

  getInFlight(): OrderRow[] {
    return this.getByStatus(["PENDING", "SUBMITTED", "MATCHED"]);
  }
}
