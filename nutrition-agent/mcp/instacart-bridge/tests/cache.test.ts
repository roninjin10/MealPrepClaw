import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InstacartCache, buildCartRequestHash, buildRetailerCacheKey, buildSearchCacheKey } from "../src/cache.ts";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("InstacartCache", () => {
  test("returns cached product search results within TTL", () => {
    const cache = createCache();
    const cacheKey = buildSearchCacheKey("chicken breast", "Whole Foods Market", "94107");

    const result = {
      query: "chicken breast",
      store_name: "Whole Foods Market",
      location: "94107",
      result_count: 1,
      products: [{
        instacart_product_id: "123",
        name: "Organic Chicken Breast",
        brand: "365",
        price: 8.99,
        size: "1 lb",
        image_url: null,
        retailer_id: "whole-foods-market",
        retailer_name: "Whole Foods Market",
        in_stock: true,
        matched_confidence: 0.95,
      }],
    };

    cache.setSearchResults(cacheKey, {
      query: "chicken breast",
      storeName: "Whole Foods Market",
      location: "94107",
    }, result);

    expect(cache.getSearchResults(cacheKey)).toEqual(result);
    cache.close();
  });

  test("expires cached search results after TTL", () => {
    const { cache, dbPath } = createCacheWithPath();
    const cacheKey = buildSearchCacheKey("broccoli", undefined, "94107");

    cache.setSearchResults(cacheKey, {
      query: "broccoli",
      location: "94107",
    }, {
      query: "broccoli",
      store_name: null,
      location: "94107",
      result_count: 0,
      products: [],
    });

    const db = new Database(dbPath);
    db.run(
      "UPDATE product_search_cache SET fetched_at = datetime('now', '-48 hours') WHERE cache_key = ?",
      [cacheKey],
    );
    db.close();

    expect(cache.getSearchResults(cacheKey, 24)).toBeNull();
    cache.close();
  });

  test("caches nearby retailers separately from search results", () => {
    const cache = createCache();
    const cacheKey = buildRetailerCacheKey("94107", "US");

    const result = {
      zip_code: "94107",
      country_code: "US",
      retailer_count: 1,
      retailers: [{
        retailer_id: "whole-foods-market",
        retailer_key: "whole-foods-market",
        retailer_name: "Whole Foods Market",
        logo_url: null,
        delivery_available: true,
        pickup_available: true,
        distance_miles: 1.2,
      }],
    };

    cache.setRetailers(cacheKey, {
      zipCode: "94107",
      countryCode: "US",
    }, result);

    expect(cache.getRetailers(cacheKey)).toEqual(result);
    cache.close();
  });

  test("persists cart links across cache instances", () => {
    const { cache, dbPath } = createCacheWithPath();
    const requestHash = buildCartRequestHash({
      zipCode: "94107",
      storePreference: "Whole Foods Market",
      items: [{
        product_name: "Greek Yogurt",
        quantity: 2,
        instacart_product_id: "501",
      }],
    });

    cache.storeCartLink({
      linkId: "cart_test",
      requestHash,
      items: [{
        product_name: "Greek Yogurt",
        quantity: 2,
        instacart_product_id: "501",
      }],
      storePreference: "Whole Foods Market",
      zipCode: "94107",
      instacartUrl: "https://www.instacart.com/store/recipes/list",
      response: {
        link_id: "cart_test",
        instacart_link: "https://www.instacart.com/store/recipes/list",
        status: "link_generated",
      },
    });
    cache.close();

    const reopened = new InstacartCache({
      dbPath,
      defaultTtlHours: 24,
    });

    const stored = reopened.getCartLinkByRequestHash(requestHash);
    expect(stored).not.toBeNull();
    expect(stored).toMatchObject({
      link_id: "cart_test",
      request_hash: requestHash,
      store_pref: "Whole Foods Market",
      zip_code: "94107",
      instacart_url: "https://www.instacart.com/store/recipes/list",
    });

    reopened.close();
  });
});

function createCache(): InstacartCache {
  return createCacheWithPath().cache;
}

function createCacheWithPath(): { cache: InstacartCache; dbPath: string } {
  const dir = mkdtempSync(join(tmpdir(), "instacart-bridge-cache-"));
  tempDirs.push(dir);

  const dbPath = join(dir, "cache.sqlite");
  return {
    cache: new InstacartCache({
      dbPath,
      defaultTtlHours: 24,
    }),
    dbPath,
  };
}
