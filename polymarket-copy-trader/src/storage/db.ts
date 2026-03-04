import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { log } from "../config/logger.js";

let _db: Database.Database | null = null;

export function getDb(dbPath: string): Database.Database {
  if (_db) return _db;

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  _db = new Database(dbPath);

  // Performance pragmas
  _db.pragma("journal_mode = WAL");
  _db.pragma("synchronous = NORMAL");
  _db.pragma("foreign_keys = ON");
  _db.pragma("busy_timeout = 5000");

  log.info("SQLite database opened", { path: dbPath });
  return _db;
}

export function initSchema(db: Database.Database): void {
  const schemaPath = path.join(
    path.dirname(new URL(import.meta.url).pathname),
    "schema.sql"
  );
  const schema = fs.readFileSync(schemaPath, "utf8");
  db.exec(schema);
  log.info("Database schema initialized");
}

export function closeDb(): void {
  if (_db) {
    _db.close();
    _db = null;
    log.info("Database closed");
  }
}

/**
 * Run a function inside a transaction. Returns the function's result.
 */
export function withTransaction<T>(db: Database.Database, fn: () => T): T {
  const txn = db.transaction(fn);
  return txn();
}
