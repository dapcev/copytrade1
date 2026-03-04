import { IDEMPOTENCY_WINDOW_SIZE } from "../config/constants.js";
import { log } from "../config/logger.js";
import type { IdempotencyRepo } from "../storage/repositories/idempotencyRepo.js";
import type { NormalizedTradeEvent } from "../types/domain.js";

/**
 * In-memory + SQLite deduplication.
 * Maintains a sliding window of recent fingerprints in memory for fast lookups,
 * backed by the persistent idempotency_keys table.
 */
export class DedupeEngine {
  private recentHashes: Set<string> = new Set();
  private hashQueue: string[] = []; // FIFO for eviction

  constructor(private repo: IdempotencyRepo) {}

  /**
   * Seed the in-memory cache from the DB on startup.
   */
  seedFromEvents(fingerprints: string[]): void {
    for (const fp of fingerprints) {
      this.addToWindow(fp);
    }
    log.info("Dedupe engine seeded", { count: this.recentHashes.size });
  }

  /**
   * Check if an event has already been processed.
   * Returns true if it's a duplicate.
   */
  isDuplicate(event: NormalizedTradeEvent): boolean {
    // Fast path: in-memory check
    if (this.recentHashes.has(event.fingerprint)) {
      return true;
    }

    // Slow path: DB check
    if (this.repo.exists(event.fingerprint)) {
      // Add to in-memory window so future checks are fast
      this.addToWindow(event.fingerprint);
      return true;
    }

    return false;
  }

  /**
   * Mark an event as processed. Call after successful handling.
   */
  markProcessed(
    event: NormalizedTradeEvent,
    copierOrderId: string | null,
    skipReason: string | null
  ): void {
    this.addToWindow(event.fingerprint);
    this.repo.insert(
      event.fingerprint,
      event.timestamp,
      event.side,
      event.conditionId,
      event.usdcValue,
      copierOrderId,
      skipReason
    );
  }

  private addToWindow(fingerprint: string): void {
    if (this.recentHashes.has(fingerprint)) return;

    this.recentHashes.add(fingerprint);
    this.hashQueue.push(fingerprint);

    // Evict oldest when window is full
    while (this.hashQueue.length > IDEMPOTENCY_WINDOW_SIZE) {
      const oldest = this.hashQueue.shift()!;
      this.recentHashes.delete(oldest);
    }
  }

  get windowSize(): number {
    return this.recentHashes.size;
  }
}
