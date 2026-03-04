import type Database from "better-sqlite3";

export interface CursorRow {
  last_seen_timestamp: number;
  last_offset: number;
  sequence_number: number;
}

export class CursorRepo {
  private stmtGet: ReturnType<Database.Database["prepare"]>;
  private stmtUpsert: ReturnType<Database.Database["prepare"]>;

  constructor(private db: Database.Database) {
    this.stmtGet = db.prepare("SELECT * FROM cursor WHERE id = 1");
    this.stmtUpsert = db.prepare(
      `INSERT INTO cursor (id, last_seen_timestamp, last_offset, sequence_number, updated_at)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         last_seen_timestamp = excluded.last_seen_timestamp,
         last_offset = excluded.last_offset,
         sequence_number = excluded.sequence_number,
         updated_at = excluded.updated_at`
    );
  }

  get(): CursorRow | null {
    return (this.stmtGet.get() as CursorRow) ?? null;
  }

  save(ts: number, offset: number, seq: number): void {
    this.stmtUpsert.run(ts, offset, seq, Math.floor(Date.now() / 1000));
  }
}
