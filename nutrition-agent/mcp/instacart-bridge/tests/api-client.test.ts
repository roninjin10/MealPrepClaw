import { describe, expect, test } from "bun:test";
import { InstacartApiClient, InstacartApiError } from "../src/api-client.ts";

describe("InstacartApiClient", () => {
  test("searchProducts sends bearer auth and normalizes product results", async () => {
    let receivedAuthHeader: string | null = null;
    let receivedBody: Record<string, unknown> | null = null;

    const client = new InstacartApiClient({
      apiKey: "test-key",
      baseUrl: "https://example.test/idp/v1/",
      fetchImpl: async (input, init) => {
        receivedAuthHeader = new Headers(init?.headers).get("authorization");
        receivedBody = JSON.parse(String(init?.body));

        expect(String(input)).toBe("https://example.test/idp/v1/products/search");

        return new Response(JSON.stringify({
          products: [{
            id: 321,
            name: "Organic Chicken Breast",
            brand: "365",
            price: { amount: 8.99, currency_code: "USD" },
            size: "1 lb",
            image_url: "https://img.example.test/chicken.jpg",
            retailer_key: "whole-foods-market",
            store_name: "Whole Foods Market",
            in_stock: true,
            matched_confidence: 0.97,
          }],
        }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const result = await client.searchProducts({
      query: "chicken breast",
      storeName: "Whole Foods Market",
      location: "94107",
    });

    expect(receivedAuthHeader).toBe("Bearer test-key");
    expect(receivedBody).toEqual({
      query: "chicken breast",
      store_name: "Whole Foods Market",
      location: "94107",
    });
    expect(result).toEqual({
      query: "chicken breast",
      store_name: "Whole Foods Market",
      location: "94107",
      result_count: 1,
      products: [{
        instacart_product_id: "321",
        name: "Organic Chicken Breast",
        brand: "365",
        price: { amount: 8.99, currency_code: "USD" },
        size: "1 lb",
        image_url: "https://img.example.test/chicken.jpg",
        retailer_id: "whole-foods-market",
        retailer_name: "Whole Foods Market",
        in_stock: true,
        matched_confidence: 0.97,
      }],
    });
  });

  test("retries transient failures with exponential backoff", async () => {
    let callCount = 0;
    const delays: number[] = [];

    const client = new InstacartApiClient({
      apiKey: "test-key",
      baseUrl: "https://example.test/idp/v1/",
      maxRetries: 2,
      retryBaseDelayMs: 10,
      sleepImpl: async (ms) => {
        delays.push(ms);
      },
      fetchImpl: async () => {
        callCount += 1;

        if (callCount < 3) {
          return new Response(JSON.stringify({ message: "temporary outage" }), {
            status: 503,
            headers: { "content-type": "application/json" },
          });
        }

        return new Response(JSON.stringify({
          retailers: [{ retailer_key: "whole-foods-market", name: "Whole Foods Market" }],
        }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const result = await client.getNearbyRetailers("94107");

    expect(callCount).toBe(3);
    expect(delays).toEqual([10, 20]);
    expect(result.retailer_count).toBe(1);
    expect(result.retailers[0]).toMatchObject({
      retailer_key: "whole-foods-market",
      retailer_name: "Whole Foods Market",
    });
  });

  test("throws a typed error for non-retryable API failures", async () => {
    const client = new InstacartApiClient({
      apiKey: "test-key",
      baseUrl: "https://example.test/idp/v1/",
      fetchImpl: async () => {
        return new Response(JSON.stringify({
          message: "bad request",
          code: "INVALID_PAYLOAD",
        }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      },
    });

    await expect(client.createRecipePage({
      title: "Test Recipe",
      items: [{ name: "salt" }],
    })).rejects.toMatchObject({
      name: "InstacartApiError",
      message: "bad request",
      status: 400,
      code: "INVALID_PAYLOAD",
    } satisfies Partial<InstacartApiError>);
  });
});
