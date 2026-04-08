import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";

// ── Configuration ─────────────────────────────────────────────────────────

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// ── Cache ─────────────────────────────────────────────────────────────────

export class Cache {
  private db: Database;
  private defaultTtlMs: number;

  constructor(dbPath: string = ":memory:", ttlMs: number = DEFAULT_TTL_MS) {
    this.db = new Database(dbPath, { create: true });
    this.defaultTtlMs = ttlMs;
    this.db.exec("PRAGMA journal_mode = WAL;");

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS usda_search_cache (
        cache_key    TEXT PRIMARY KEY,
        response_json TEXT NOT NULL,
        expires_at   INTEGER NOT NULL
      );
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS usda_food_cache (
        cache_key    TEXT PRIMARY KEY,
        response_json TEXT NOT NULL,
        expires_at   INTEGER NOT NULL
      );
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_cache (
        cache_key     TEXT PRIMARY KEY,
        response_json TEXT NOT NULL,
        expires_at    INTEGER NOT NULL
      );
    `);
  }

  // ── Key helpers ───────────────────────────────────────────────────────

  static searchKey(query: string, dataType?: string, pageSize?: number): string {
    const normalized = `search:${query.toLowerCase().trim()}:${dataType ?? "all"}:${pageSize ?? 5}`;
    return normalized;
  }

  static foodKey(fdcId: string | number): string {
    return `food:${fdcId}`;
  }

  static restaurantKey(restaurant: string, menuItem: string): string {
    const hash = createHash("sha256")
      .update(`${restaurant.toLowerCase().trim()}:${menuItem.toLowerCase().trim()}`)
      .digest("hex")
      .slice(0, 16);
    return `restaurant:${hash}`;
  }

  // ── USDA Search Cache ─────────────────────────────────────────────────

  getSearch<T>(key: string): T | null {
    const row = this.db
      .query<{ response_json: string; expires_at: number }, [string]>(
        "SELECT response_json, expires_at FROM usda_search_cache WHERE cache_key = ?"
      )
      .get(key);

    if (!row) return null;
    if (Date.now() > row.expires_at) {
      this.db.run("DELETE FROM usda_search_cache WHERE cache_key = ?", [key]);
      return null;
    }
    return JSON.parse(row.response_json) as T;
  }

  setSearch<T>(key: string, value: T, ttlMs?: number): void {
    const expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs);
    this.db.run(
      "INSERT OR REPLACE INTO usda_search_cache (cache_key, response_json, expires_at) VALUES (?, ?, ?)",
      [key, JSON.stringify(value), expiresAt]
    );
  }

  // ── USDA Food Cache ───────────────────────────────────────────────────

  getFood<T>(key: string): T | null {
    const row = this.db
      .query<{ response_json: string; expires_at: number }, [string]>(
        "SELECT response_json, expires_at FROM usda_food_cache WHERE cache_key = ?"
      )
      .get(key);

    if (!row) return null;
    if (Date.now() > row.expires_at) {
      this.db.run("DELETE FROM usda_food_cache WHERE cache_key = ?", [key]);
      return null;
    }
    return JSON.parse(row.response_json) as T;
  }

  setFood<T>(key: string, value: T, ttlMs?: number): void {
    const expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs);
    this.db.run(
      "INSERT OR REPLACE INTO usda_food_cache (cache_key, response_json, expires_at) VALUES (?, ?, ?)",
      [key, JSON.stringify(value), expiresAt]
    );
  }

  // ── Restaurant Cache ──────────────────────────────────────────────────

  getRestaurant<T>(key: string): T | null {
    const row = this.db
      .query<{ response_json: string; expires_at: number }, [string]>(
        "SELECT response_json, expires_at FROM restaurant_cache WHERE cache_key = ?"
      )
      .get(key);

    if (!row) return null;
    if (Date.now() > row.expires_at) {
      this.db.run("DELETE FROM restaurant_cache WHERE cache_key = ?", [key]);
      return null;
    }
    return JSON.parse(row.response_json) as T;
  }

  setRestaurant<T>(key: string, value: T, ttlMs?: number): void {
    const expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs);
    this.db.run(
      "INSERT OR REPLACE INTO restaurant_cache (cache_key, response_json, expires_at) VALUES (?, ?, ?)",
      [key, JSON.stringify(value), expiresAt]
    );
  }

  // ── Cleanup ───────────────────────────────────────────────────────────

  /** Remove all expired entries across all tables. */
  cleanup(): void {
    const now = Date.now();
    this.db.run("DELETE FROM usda_search_cache WHERE expires_at < ?", [now]);
    this.db.run("DELETE FROM usda_food_cache WHERE expires_at < ?", [now]);
    this.db.run("DELETE FROM restaurant_cache WHERE expires_at < ?", [now]);
  }

  /** Force-expire an entry (for testing). */
  expireSearch(key: string): void {
    this.db.run("UPDATE usda_search_cache SET expires_at = 0 WHERE cache_key = ?", [key]);
  }

  expireFood(key: string): void {
    this.db.run("UPDATE usda_food_cache SET expires_at = 0 WHERE cache_key = ?", [key]);
  }

  expireRestaurant(key: string): void {
    this.db.run("UPDATE restaurant_cache SET expires_at = 0 WHERE cache_key = ?", [key]);
  }

  /** Raw row access for testing. */
  rawSearch(key: string): { response_json: string; expires_at: number } | null {
    return this.db
      .query<{ response_json: string; expires_at: number }, [string]>(
        "SELECT response_json, expires_at FROM usda_search_cache WHERE cache_key = ?"
      )
      .get(key);
  }

  rawFood(key: string): { response_json: string; expires_at: number } | null {
    return this.db
      .query<{ response_json: string; expires_at: number }, [string]>(
        "SELECT response_json, expires_at FROM usda_food_cache WHERE cache_key = ?"
      )
      .get(key);
  }

  close(): void {
    this.db.close();
  }
}
