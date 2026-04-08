import { setTimeout as delay } from "node:timers/promises";

export interface SearchProductsParams {
  query: string;
  storeName?: string;
  location?: string;
}

export interface SearchProduct {
  instacart_product_id: string | null;
  name: string;
  brand: string | null;
  price: unknown;
  size: string | null;
  image_url: string | null;
  retailer_id: string | null;
  retailer_name: string | null;
  in_stock: boolean | null;
  matched_confidence: number | null;
}

export interface SearchProductsResult {
  query: string;
  store_name: string | null;
  location: string | null;
  result_count: number;
  products: SearchProduct[];
}

export interface RecipeItemInput {
  name: string;
  quantity?: string;
  notes?: string;
  instacart_product_id?: string;
}

export interface CreateRecipePageParams {
  title: string;
  items: RecipeItemInput[];
  instructions?: string;
}

export interface CreateRecipePageResult {
  title: string;
  recipe_url: string;
  item_count: number;
}

export interface CartItemInput {
  product_name: string;
  quantity: number;
  instacart_product_id?: string;
  notes?: string;
}

export interface BuildCartLinkParams {
  items: CartItemInput[];
  zipCode: string;
}

export interface BuildCartLinkResult {
  instacart_link: string;
  items_count: number;
}

export interface NearbyRetailer {
  retailer_id: string | null;
  retailer_key: string | null;
  retailer_name: string;
  logo_url: string | null;
  delivery_available: boolean | null;
  pickup_available: boolean | null;
  distance_miles: number | null;
}

export interface NearbyRetailersResult {
  zip_code: string;
  country_code: string;
  retailer_count: number;
  retailers: NearbyRetailer[];
}

export interface InstacartApiClientOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  countryCode?: string;
}

interface RequestJsonOptions {
  retryOn?: number[];
}

export class InstacartApiError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  readonly body: unknown;
  readonly transient: boolean;

  constructor(message: string, options: {
    status?: number | null;
    code?: string | null;
    body?: unknown;
    transient?: boolean;
  } = {}) {
    super(message);
    this.name = "InstacartApiError";
    this.status = options.status ?? null;
    this.code = options.code ?? null;
    this.body = options.body;
    this.transient = options.transient ?? false;
  }
}

const DEFAULT_BASE_URL = "https://connect.instacart.com/idp/v1/";
const DEFAULT_RETRYABLE_STATUS_CODES = [408, 425, 429, 500, 502, 503, 504];

export class InstacartApiClient {
  readonly apiKey?: string;
  readonly baseUrl: string;
  readonly countryCode: string;

  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;

  constructor(options: InstacartApiClientOptions = {}) {
    this.apiKey = options.apiKey;
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL);
    this.countryCode = options.countryCode ?? "US";
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleepImpl = options.sleepImpl ?? delay;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 250;
  }

  async searchProducts(params: SearchProductsParams): Promise<SearchProductsResult> {
    const data = await this.requestJson("/products/search", {
      method: "POST",
      body: JSON.stringify({
        query: params.query,
        ...(params.storeName ? { store_name: params.storeName } : {}),
        ...(params.location ? { location: params.location } : {}),
      }),
    });

    const rawProducts = extractArray(data, ["products", "items", "results", "data"]);
    const products = rawProducts.map(normalizeProduct);

    return {
      query: params.query,
      store_name: params.storeName ?? null,
      location: params.location ?? null,
      result_count: products.length,
      products,
    };
  }

  async createRecipePage(params: CreateRecipePageParams): Promise<CreateRecipePageResult> {
    const instructions = splitInstructions(params.instructions);
    const data = await this.requestJson("/products/recipe", {
      method: "POST",
      body: JSON.stringify({
        title: params.title,
        ingredients: params.items.map(recipeItemToPayload),
        ...(instructions.length > 0 ? { instructions } : {}),
      }),
    });

    const recipeUrl = getRequiredUrl(data, ["products_link_url", "url", "recipe_url"]);

    return {
      title: params.title,
      recipe_url: recipeUrl,
      item_count: params.items.length,
    };
  }

  async buildCartLink(params: BuildCartLinkParams): Promise<BuildCartLinkResult> {
    const data = await this.requestJson("/products/products_link", {
      method: "POST",
      body: JSON.stringify({
        title: "Nutrition Agent Grocery Cart",
        line_items: params.items.map(cartItemToPayload),
      }),
    });

    return {
      instacart_link: getRequiredUrl(data, ["products_link_url", "url", "cart_url", "checkout_url"]),
      items_count: params.items.length,
    };
  }

  async getNearbyRetailers(zipCode: string): Promise<NearbyRetailersResult> {
    const searchParams = new URLSearchParams({
      postal_code: zipCode,
      country_code: this.countryCode,
    });

    const data = await this.requestJson(`/retailers?${searchParams.toString()}`, {
      method: "GET",
    });

    const rawRetailers = extractArray(data, ["retailers", "stores", "data"]);
    const retailers = rawRetailers.map(normalizeRetailer);

    return {
      zip_code: zipCode,
      country_code: this.countryCode,
      retailer_count: retailers.length,
      retailers,
    };
  }

  private async requestJson(
    path: string,
    init: RequestInit,
    options: RequestJsonOptions = {},
  ): Promise<unknown> {
    this.assertConfigured();

    const retryOn = options.retryOn ?? DEFAULT_RETRYABLE_STATUS_CODES;
    const url = new URL(path.replace(/^\//, ""), this.baseUrl);

    let attempt = 0;
    let lastError: unknown = null;

    while (attempt <= this.maxRetries) {
      try {
        const response = await this.fetchImpl(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            Accept: "application/json",
            "Content-Type": "application/json",
            ...init.headers,
          },
        });

        if (!response.ok) {
          const error = await createApiError(response, retryOn.includes(response.status));
          if (error.transient && attempt < this.maxRetries) {
            await this.sleepImpl(exponentialBackoff(attempt, this.retryBaseDelayMs));
            attempt += 1;
            lastError = error;
            continue;
          }
          throw error;
        }

        return await parseResponseJson(response);
      } catch (error) {
        const normalizedError = normalizeRequestError(error);
        if (normalizedError.transient && attempt < this.maxRetries) {
          await this.sleepImpl(exponentialBackoff(attempt, this.retryBaseDelayMs));
          attempt += 1;
          lastError = normalizedError;
          continue;
        }
        throw normalizedError;
      }
    }

    throw normalizeRequestError(lastError);
  }

  private assertConfigured(): void {
    if (!this.apiKey) {
      throw new InstacartApiError("INSTACART_API_KEY not configured. Set it in environment.");
    }
  }
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

function exponentialBackoff(attempt: number, baseDelayMs: number): number {
  return baseDelayMs * Math.pow(2, attempt);
}

function maybeString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  return null;
}

function maybeNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function maybeBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    if (value.toLowerCase() === "true") {
      return true;
    }
    if (value.toLowerCase() === "false") {
      return false;
    }
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function extractArray(payload: unknown, keys: string[]): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is Record<string, unknown> => asRecord(item) !== null);
  }

  const record = asRecord(payload);
  if (!record) {
    return [];
  }

  for (const key of keys) {
    if (Array.isArray(record[key])) {
      return (record[key] as unknown[])
        .filter((item): item is Record<string, unknown> => asRecord(item) !== null);
    }
  }

  for (const key of keys) {
    const nested = asRecord(record[key]);
    if (nested) {
      const nestedArray = extractArray(nested, keys);
      if (nestedArray.length > 0) {
        return nestedArray;
      }
    }
  }

  return [];
}

function normalizeProduct(product: Record<string, unknown>): SearchProduct {
  const retailer = asRecord(product.retailer);

  return {
    instacart_product_id: maybeString(
      product.id ?? product.product_id ?? product.instacart_product_id,
    ),
    name: maybeString(product.name ?? product.product_name ?? product.title) ?? "Unknown product",
    brand: maybeString(product.brand ?? product.brand_name),
    price: product.price ?? product.unit_price ?? product.pricing ?? null,
    size: maybeString(product.size ?? product.package_size ?? product.unit),
    image_url: maybeString(
      product.image_url ?? product.image ?? product.thumbnail_url ?? product.imageUri,
    ),
    retailer_id: maybeString(
      product.retailer_id ?? product.retailer_key ?? retailer?.id ?? retailer?.key,
    ),
    retailer_name: maybeString(
      product.store_name ?? product.retailer_name ?? retailer?.name,
    ),
    in_stock: maybeBoolean(product.in_stock ?? product.available),
    matched_confidence: maybeNumber(
      product.matched_confidence ?? product.match_score ?? product.score,
    ),
  };
}

function normalizeRetailer(retailer: Record<string, unknown>): NearbyRetailer {
  return {
    retailer_id: maybeString(retailer.id ?? retailer.retailer_id ?? retailer.retailer_key),
    retailer_key: maybeString(retailer.retailer_key ?? retailer.key ?? retailer.id),
    retailer_name: maybeString(retailer.name ?? retailer.retailer_name) ?? "Unknown retailer",
    logo_url: maybeString(retailer.logo_url ?? retailer.logo),
    delivery_available: maybeBoolean(
      retailer.delivery_available ?? retailer.delivery ?? retailer.supports_delivery,
    ),
    pickup_available: maybeBoolean(
      retailer.pickup_available ?? retailer.pickup ?? retailer.supports_pickup,
    ),
    distance_miles: maybeNumber(
      retailer.distance_miles ?? retailer.distance ?? retailer.distance_in_miles,
    ),
  };
}

function cartItemToPayload(item: CartItemInput): Record<string, unknown> {
  const productId = numericProductId(item.instacart_product_id);
  const payload: Record<string, unknown> = {
    name: item.product_name,
    quantity: item.quantity,
  };

  if (productId !== null) {
    payload.product_ids = [productId];
  }

  if (item.notes) {
    payload.display_text = item.notes;
  }

  return payload;
}

function recipeItemToPayload(item: RecipeItemInput): Record<string, unknown> {
  const productId = numericProductId(item.instacart_product_id);
  const payload: Record<string, unknown> = {
    name: item.name,
  };

  if (productId !== null) {
    payload.product_ids = [productId];
  }

  const measurement = parseMeasurement(item.quantity);
  if (measurement) {
    payload.measurements = [measurement];
  }

  if (item.notes) {
    payload.display_text = item.notes;
  }

  return payload;
}

function numericProductId(value: string | undefined): number | null {
  if (!value) {
    return null;
  }

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseMeasurement(quantity: string | undefined): { quantity: number; unit: string } | null {
  if (!quantity) {
    return null;
  }

  const trimmed = quantity.trim();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*(.+)$/);
  if (!match) {
    return null;
  }

  const parsedQuantity = Number(match[1]);
  if (!Number.isFinite(parsedQuantity)) {
    return null;
  }

  return {
    quantity: parsedQuantity,
    unit: match[2].trim(),
  };
}

function splitInstructions(instructions: string | undefined): string[] {
  if (!instructions) {
    return [];
  }

  return instructions
    .split(/\r?\n+/)
    .map((step) => step.trim())
    .filter((step) => step.length > 0);
}

async function parseResponseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim().length === 0) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function createApiError(response: Response, transient: boolean): Promise<InstacartApiError> {
  const body = await parseResponseJson(response);
  const record = asRecord(body);
  const message = maybeString(
    record?.message ??
      record?.error ??
      record?.detail ??
      record?.title,
  ) ?? `Instacart API returned ${response.status}`;
  const code = maybeString(record?.code ?? record?.error_code);

  return new InstacartApiError(message, {
    status: response.status,
    code,
    body,
    transient,
  });
}

function normalizeRequestError(error: unknown): InstacartApiError {
  if (error instanceof InstacartApiError) {
    return error;
  }

  if (error instanceof Error) {
    return new InstacartApiError(error.message, {
      transient: true,
      body: { cause: error.name },
    });
  }

  return new InstacartApiError(String(error), {
    transient: false,
  });
}

function getRequiredUrl(payload: unknown, keys: string[]): string {
  const record = asRecord(payload);
  if (!record) {
    throw new InstacartApiError("Instacart API response did not contain a link.", {
      body: payload,
    });
  }

  for (const key of keys) {
    const value = maybeString(record[key]);
    if (value) {
      return value;
    }
  }

  throw new InstacartApiError("Instacart API response did not contain a link.", {
    body: payload,
  });
}
