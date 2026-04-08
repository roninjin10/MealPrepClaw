import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type {
  BuildCartLinkParams,
  NearbyRetailersResult,
  SearchProductsResult,
} from "./api-client.ts";

export interface InstacartCacheOptions {
  dbPath: string;
  defaultTtlHours?: number;
}

export interface StoredCartLink {
  link_id: string;
  request_hash: string;
  items_json: string;
  store_pref: string | null;
  zip_code: string;
  instacart_url: string;
  response_json: string;
  created_at: string;
}

export class InstacartCache {
  readonly dbPath: string;
  readonly defaultTtlHours: number;

  private readonly db: Database;
  private readonly getSearchCacheStmt;
  private readonly setSearchCacheStmt;
  private readonly getRetailerCacheStmt;
  private readonly setRetailerCacheStmt;
  private readonly getCartLinkStmt;
  private readonly setCartLinkStmt;

  constructor(options: InstacartCacheOptions) {
    this.dbPath = options.dbPath;
    this.defaultTtlHours = options.defaultTtlHours ?? 24;

    ensureDbDirectory(this.dbPath);

    this.db = new Database(this.dbPath, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS product_search_cache (
        cache_key     TEXT PRIMARY KEY,
        query         TEXT NOT NULL,
        store_name    TEXT,
        location      TEXT,
        response_json TEXT NOT NULL,
        fetched_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS retailer_cache (
        cache_key     TEXT PRIMARY KEY,
        zip_code      TEXT NOT NULL,
        country_code  TEXT NOT NULL,
        response_json TEXT NOT NULL,
        fetched_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cart_links (
        link_id       TEXT PRIMARY KEY,
        request_hash  TEXT NOT NULL UNIQUE,
        items_json    TEXT NOT NULL,
        store_pref    TEXT,
        zip_code      TEXT NOT NULL,
        instacart_url TEXT NOT NULL,
        response_json TEXT NOT NULL,
        created_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    this.getSearchCacheStmt = this.db.prepare(`
      SELECT response_json FROM product_search_cache
      WHERE cache_key = ?1
        AND datetime(fetched_at, '+' || ?2 || ' hours') > datetime('now')
    `);

    this.setSearchCacheStmt = this.db.prepare(`
      INSERT OR REPLACE INTO product_search_cache (cache_key, query, store_name, location, response_json, fetched_at)
      VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'))
    `);

    this.getRetailerCacheStmt = this.db.prepare(`
      SELECT response_json FROM retailer_cache
      WHERE cache_key = ?1
        AND datetime(fetched_at, '+' || ?2 || ' hours') > datetime('now')
    `);

    this.setRetailerCacheStmt = this.db.prepare(`
      INSERT OR REPLACE INTO retailer_cache (cache_key, zip_code, country_code, response_json, fetched_at)
      VALUES (?1, ?2, ?3, ?4, datetime('now'))
    `);

    this.getCartLinkStmt = this.db.prepare(`
      SELECT link_id, request_hash, items_json, store_pref, zip_code, instacart_url, response_json, created_at
      FROM cart_links
      WHERE request_hash = ?1
    `);

    this.setCartLinkStmt = this.db.prepare(`
      INSERT OR REPLACE INTO cart_links (
        link_id,
        request_hash,
        items_json,
        store_pref,
        zip_code,
        instacart_url,
        response_json,
        created_at
      )
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, datetime('now'))
    `);
  }

  getSearchResults(
    cacheKey: string,
    ttlHours = this.defaultTtlHours,
  ): SearchProductsResult | null {
    const row = this.getSearchCacheStmt.get(cacheKey, ttlHours) as
      | { response_json: string }
      | null;

    return row ? JSON.parse(row.response_json) as SearchProductsResult : null;
  }

  setSearchResults(
    cacheKey: string,
    params: { query: string; storeName?: string; location?: string },
    result: SearchProductsResult,
  ): void {
    this.setSearchCacheStmt.run(
      cacheKey,
      params.query,
      params.storeName ?? null,
      params.location ?? null,
      JSON.stringify(result),
    );
  }

  getRetailers(
    cacheKey: string,
    ttlHours = this.defaultTtlHours,
  ): NearbyRetailersResult | null {
    const row = this.getRetailerCacheStmt.get(cacheKey, ttlHours) as
      | { response_json: string }
      | null;

    return row ? JSON.parse(row.response_json) as NearbyRetailersResult : null;
  }

  setRetailers(
    cacheKey: string,
    params: { zipCode: string; countryCode: string },
    result: NearbyRetailersResult,
  ): void {
    this.setRetailerCacheStmt.run(
      cacheKey,
      params.zipCode,
      params.countryCode,
      JSON.stringify(result),
    );
  }

  getCartLinkByRequestHash(requestHash: string): StoredCartLink | null {
    return this.getCartLinkStmt.get(requestHash) as StoredCartLink | null;
  }

  storeCartLink(input: {
    linkId: string;
    requestHash: string;
    items: BuildCartLinkParams["items"];
    storePreference?: string;
    zipCode: string;
    instacartUrl: string;
    response: unknown;
  }): void {
    this.setCartLinkStmt.run(
      input.linkId,
      input.requestHash,
      JSON.stringify(input.items),
      input.storePreference ?? null,
      input.zipCode,
      input.instacartUrl,
      JSON.stringify(input.response),
    );
  }

  close(): void {
    this.db.close();
  }
}

export function buildSearchCacheKey(
  query: string,
  storeName?: string,
  location?: string,
): string {
  return [
    "search",
    normalizeCacheSegment(query),
    normalizeCacheSegment(storeName),
    normalizeCacheSegment(location),
  ].join(":");
}

export function buildRetailerCacheKey(
  zipCode: string,
  countryCode = "US",
): string {
  return [
    "retailers",
    normalizeCacheSegment(countryCode),
    normalizeCacheSegment(zipCode),
  ].join(":");
}

export function buildCartRequestHash(input: {
  items: BuildCartLinkParams["items"];
  storePreference?: string;
  zipCode: string;
}): string {
  const normalized = {
    zip_code: input.zipCode.trim(),
    store_preference: input.storePreference?.trim().toLowerCase() ?? null,
    items: input.items
      .map((item) => ({
        product_name: item.product_name.trim().toLowerCase(),
        quantity: item.quantity,
        instacart_product_id: item.instacart_product_id ?? null,
        notes: item.notes?.trim().toLowerCase() ?? null,
      }))
      .sort((left, right) => {
        const leftKey = JSON.stringify(left);
        const rightKey = JSON.stringify(right);
        return leftKey.localeCompare(rightKey);
      }),
  };

  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function normalizeCacheSegment(value: string | undefined): string {
  if (!value) {
    return "any";
  }

  return value.trim().toLowerCase();
}

function ensureDbDirectory(dbPath: string): void {
  if (dbPath === ":memory:" || dbPath.startsWith("file:")) {
    return;
  }

  mkdirSync(dirname(resolve(dbPath)), { recursive: true });
}
