import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  InstacartApiClient,
  InstacartApiError,
  type NearbyRetailer,
} from "./api-client.ts";
import {
  InstacartCache,
  buildCartRequestHash,
  buildRetailerCacheKey,
  buildSearchCacheKey,
} from "./cache.ts";

export interface CreateInstacartMcpServerOptions {
  client: InstacartApiClient;
  cache: InstacartCache;
  version?: string;
}

const recipeItemSchema = z.object({
  name: z.string().min(1).describe("Ingredient name"),
  quantity: z.string().optional().describe("Amount, e.g. '2 lb'"),
  notes: z.string().optional().describe("Preference notes, e.g. 'organic'"),
  instacart_product_id: z
    .string()
    .optional()
    .describe("Optional Instacart product ID to improve matching"),
});

const cartItemSchema = z.object({
  product_name: z.string().min(1).describe("Product to add to the cart"),
  quantity: z.number().int().min(1).describe("How many to add"),
  instacart_product_id: z
    .string()
    .optional()
    .describe("Optional product ID from instacart.search_products"),
  notes: z.string().optional().describe("Preference notes, e.g. 'organic'"),
});

export function createInstacartMcpServer(
  options: CreateInstacartMcpServerOptions,
): McpServer {
  const server = new McpServer({
    name: "instacart-bridge",
    version: options.version ?? "0.4.0",
  });

  server.registerTool("instacart.search_products", {
    description:
      "Search for grocery products across Instacart partner retailers and return normalized product details.",
    inputSchema: {
      query: z
        .string()
        .min(1)
        .describe("Product search query, e.g. 'organic chicken breast'"),
      store_name: z
        .string()
        .optional()
        .describe("Optional store to search within, e.g. 'Whole Foods Market'"),
      location: z
        .string()
        .optional()
        .describe("ZIP code or other location hint used for local availability"),
    },
  }, async ({ query, store_name, location }) => {
    try {
      const cacheKey = buildSearchCacheKey(query, store_name, location);
      const cached = options.cache.getSearchResults(cacheKey);
      if (cached) {
        return jsonResult({
          ...cached,
          cached: true,
        });
      }

      const result = await options.client.searchProducts({
        query,
        storeName: store_name,
        location,
      });
      options.cache.setSearchResults(cacheKey, {
        query,
        storeName: store_name,
        location,
      }, result);

      return jsonResult(result);
    } catch (error) {
      return jsonError("instacart.search_products", error, {
        query,
        store_name: store_name ?? null,
        location: location ?? null,
        products: [],
      });
    }
  });

  server.registerTool("instacart.create_recipe_page", {
    description:
      "Create a shoppable Instacart recipe page that groups ingredients into a single shareable link.",
    inputSchema: {
      title: z.string().min(1).describe("Recipe title"),
      items: z.array(recipeItemSchema).min(1).describe("Recipe ingredients"),
      instructions: z
        .string()
        .optional()
        .describe("Optional newline-delimited recipe instructions"),
    },
  }, async ({ title, items, instructions }) => {
    try {
      const result = await options.client.createRecipePage({
        title,
        items,
        instructions,
      });

      return jsonResult(result);
    } catch (error) {
      return jsonError("instacart.create_recipe_page", error, {
        title,
        item_count: items.length,
      });
    }
  });

  server.registerTool("instacart.build_cart_link", {
    description:
      "Create a shoppable Instacart cart link. Users finish store selection, scheduling, and payment in the Instacart app.",
    inputSchema: {
      items: z.array(cartItemSchema).min(1).describe("Line items to add to the cart"),
      store_preference: z
        .string()
        .optional()
        .describe("Preferred retailer name or retailer key, if known"),
      zip_code: z.string().min(3).describe("ZIP or postal code used for retailer lookup"),
    },
  }, async ({ items, store_preference, zip_code }) => {
    try {
      const requestHash = buildCartRequestHash({
        items,
        storePreference: store_preference,
        zipCode: zip_code,
      });
      const existing = options.cache.getCartLinkByRequestHash(requestHash);
      if (existing) {
        return jsonResult({
          ...JSON.parse(existing.response_json),
          cached: true,
        });
      }

      const link = await options.client.buildCartLink({
        items,
        zipCode: zip_code,
      });

      const preferredRetailer = store_preference
        ? await resolvePreferredRetailer({
          client: options.client,
          cache: options.cache,
          zipCode: zip_code,
          storePreference: store_preference,
        })
        : null;

      const instacartLink = preferredRetailer?.retailer_key
        ? appendRetailerKey(link.instacart_link, preferredRetailer.retailer_key)
        : link.instacart_link;

      const response = {
        link_id: `cart_${randomUUID()}`,
        instacart_link: instacartLink,
        items_count: link.items_count,
        store_preference: store_preference ?? null,
        zip_code,
        retailer_id:
          preferredRetailer?.retailer_id ??
          preferredRetailer?.retailer_key ??
          null,
        retailer_name: preferredRetailer?.retailer_name ?? null,
        status: "link_generated",
        note:
          "Share this link with the user. They complete store selection, delivery window, and payment inside Instacart.",
        ...(store_preference && !preferredRetailer
          ? {
            warning:
              `Preferred retailer "${store_preference}" was not found near ${zip_code}.`,
          }
          : {}),
      };

      options.cache.storeCartLink({
        linkId: response.link_id,
        requestHash,
        items,
        storePreference: store_preference,
        zipCode: zip_code,
        instacartUrl: instacartLink,
        response,
      });

      return jsonResult(response);
    } catch (error) {
      return jsonError("instacart.build_cart_link", error, {
        items_count: items.length,
        store_preference: store_preference ?? null,
        zip_code,
      });
    }
  });

  server.registerTool("instacart.get_nearby_retailers", {
    description:
      "Return nearby Instacart retailers for a ZIP or postal code, with delivery and pickup metadata when available.",
    inputSchema: {
      zip_code: z.string().min(3).describe("ZIP or postal code"),
    },
  }, async ({ zip_code }) => {
    try {
      const cacheKey = buildRetailerCacheKey(zip_code, options.client.countryCode);
      const cached = options.cache.getRetailers(cacheKey);
      if (cached) {
        return jsonResult({
          ...cached,
          cached: true,
        });
      }

      const result = await options.client.getNearbyRetailers(zip_code);
      options.cache.setRetailers(cacheKey, {
        zipCode: zip_code,
        countryCode: options.client.countryCode,
      }, result);

      return jsonResult(result);
    } catch (error) {
      return jsonError("instacart.get_nearby_retailers", error, {
        zip_code,
        retailers: [],
      });
    }
  });

  return server;
}

async function resolvePreferredRetailer(input: {
  client: InstacartApiClient;
  cache: InstacartCache;
  zipCode: string;
  storePreference: string;
}): Promise<NearbyRetailer | null> {
  const cacheKey = buildRetailerCacheKey(input.zipCode, input.client.countryCode);
  const cached = input.cache.getRetailers(cacheKey);
  const retailers = cached ?? await input.client.getNearbyRetailers(input.zipCode);

  if (!cached) {
    input.cache.setRetailers(cacheKey, {
      zipCode: input.zipCode,
      countryCode: input.client.countryCode,
    }, retailers);
  }

  const preferred = normalizeComparable(input.storePreference);

  return retailers.retailers.find((retailer) => {
    const retailerName = normalizeComparable(retailer.retailer_name);
    const retailerKey = normalizeComparable(retailer.retailer_key);
    const retailerId = normalizeComparable(retailer.retailer_id);

    return retailerName === preferred ||
      retailerKey === preferred ||
      retailerId === preferred ||
      retailerName.includes(preferred) ||
      preferred.includes(retailerName);
  }) ?? null;
}

function appendRetailerKey(url: string, retailerKey: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("retailer_key", retailerKey);
    return parsed.toString();
  } catch {
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}retailer_key=${encodeURIComponent(retailerKey)}`;
  }
}

function normalizeComparable(value: string | null): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function jsonResult(payload: unknown): {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
}

function jsonError(
  operation: string,
  error: unknown,
  context: Record<string, unknown>,
): {
  content: Array<{ type: "text"; text: string }>;
  isError: true;
} {
  const normalized = normalizeToolError(error);

  return {
    content: [{
      type: "text",
      text: JSON.stringify({
        operation,
        error: normalized.message,
        status_code: normalized.status,
        error_code: normalized.code,
        ...context,
      }),
    }],
    isError: true,
  };
}

function normalizeToolError(error: unknown): InstacartApiError {
  if (error instanceof InstacartApiError) {
    return error;
  }

  if (error instanceof Error) {
    return new InstacartApiError(error.message);
  }

  return new InstacartApiError(String(error));
}
