import type Database from "better-sqlite3";

export class ConfigRepo {
  private stmtGet: ReturnType<Database.Database["prepare"]>;
  private stmtSet: ReturnType<Database.Database["prepare"]>;

  constructor(private db: Database.Database) {
    this.stmtGet = db.prepare("SELECT value FROM config WHERE key = ?");
    this.stmtSet = db.prepare(
      `INSERT INTO config (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );
  }

  get(key: string): string | null {
    const row = this.stmtGet.get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  set(key: string, value: string): void {
    this.stmtSet.run(key, value, Math.floor(Date.now() / 1000));
  }

  getJson<T>(key: string): T | null {
    const raw = this.get(key);
    return raw ? JSON.parse(raw) : null;
  }

  setJson<T>(key: string, value: T): void {
    this.set(key, JSON.stringify(value));
  }
}
