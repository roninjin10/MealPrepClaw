/**
 * Mock implementations of instacart.* MCP tools.
 * Returns realistic but deterministic product search results, cart links, and retailer data.
 */

export interface ProductResult {
  product_id: string;
  name: string;
  brand: string;
  price: number;
  unit: string;
  category: string;
  image_url: string;
  in_stock: boolean;
}

export interface CartLink {
  url: string;
  retailer_id: string;
  retailer_name: string;
  item_count: number;
  estimated_total: number;
  expires_at: string;
}

export interface Retailer {
  retailer_id: string;
  name: string;
  distance_miles: number;
  delivery_available: boolean;
  next_delivery_window: string;
}

const productDatabase: Record<string, ProductResult[]> = {
  "chicken breast": [
    { product_id: "inst-001", name: "Organic Chicken Breast", brand: "365 Whole Foods", price: 8.99, unit: "lb", category: "meat", image_url: "https://mock.instacart.com/img/001.jpg", in_stock: true },
    { product_id: "inst-002", name: "Boneless Skinless Chicken Breast", brand: "Perdue", price: 6.49, unit: "lb", category: "meat", image_url: "https://mock.instacart.com/img/002.jpg", in_stock: true },
    { product_id: "inst-003", name: "Free Range Chicken Breast", brand: "Bell & Evans", price: 10.99, unit: "lb", category: "meat", image_url: "https://mock.instacart.com/img/003.jpg", in_stock: false },
  ],
  "brown rice": [
    { product_id: "inst-010", name: "Organic Brown Rice", brand: "Lundberg", price: 4.29, unit: "32oz", category: "grains", image_url: "https://mock.instacart.com/img/010.jpg", in_stock: true },
    { product_id: "inst-011", name: "Long Grain Brown Rice", brand: "Uncle Ben's", price: 3.49, unit: "32oz", category: "grains", image_url: "https://mock.instacart.com/img/011.jpg", in_stock: true },
  ],
  "broccoli": [
    { product_id: "inst-020", name: "Fresh Broccoli Crowns", brand: "Organic", price: 2.99, unit: "bunch", category: "vegetables", image_url: "https://mock.instacart.com/img/020.jpg", in_stock: true },
    { product_id: "inst-021", name: "Broccoli Florets", brand: "Green Giant", price: 3.49, unit: "12oz", category: "vegetables", image_url: "https://mock.instacart.com/img/021.jpg", in_stock: true },
  ],
  "salmon": [
    { product_id: "inst-030", name: "Atlantic Salmon Fillet", brand: "Fresh Catch", price: 12.99, unit: "lb", category: "seafood", image_url: "https://mock.instacart.com/img/030.jpg", in_stock: true },
    { product_id: "inst-031", name: "Wild Sockeye Salmon", brand: "Trident", price: 14.99, unit: "lb", category: "seafood", image_url: "https://mock.instacart.com/img/031.jpg", in_stock: true },
  ],
  "sweet potato": [
    { product_id: "inst-040", name: "Organic Sweet Potatoes", brand: "Local Farm", price: 1.99, unit: "lb", category: "vegetables", image_url: "https://mock.instacart.com/img/040.jpg", in_stock: true },
  ],
  "greek yogurt": [
    { product_id: "inst-050", name: "Plain Greek Yogurt", brand: "Fage", price: 5.99, unit: "32oz", category: "dairy", image_url: "https://mock.instacart.com/img/050.jpg", in_stock: true },
    { product_id: "inst-051", name: "Nonfat Greek Yogurt", brand: "Chobani", price: 5.49, unit: "32oz", category: "dairy", image_url: "https://mock.instacart.com/img/051.jpg", in_stock: true },
  ],
  "spinach": [
    { product_id: "inst-060", name: "Baby Spinach", brand: "Organic Girl", price: 4.49, unit: "5oz", category: "vegetables", image_url: "https://mock.instacart.com/img/060.jpg", in_stock: true },
  ],
  "eggs": [
    { product_id: "inst-070", name: "Large Eggs", brand: "Vital Farms", price: 6.99, unit: "dozen", category: "dairy", image_url: "https://mock.instacart.com/img/070.jpg", in_stock: true },
  ],
};

const mockRetailers: Retailer[] = [
  { retailer_id: "ret-001", name: "Whole Foods Market", distance_miles: 1.2, delivery_available: true, next_delivery_window: "2026-04-08T10:00:00-07:00" },
  { retailer_id: "ret-002", name: "Safeway", distance_miles: 0.8, delivery_available: true, next_delivery_window: "2026-04-08T09:00:00-07:00" },
  { retailer_id: "ret-003", name: "Costco", distance_miles: 3.5, delivery_available: true, next_delivery_window: "2026-04-08T14:00:00-07:00" },
];

export interface InstacartToolRegistry {
  "instacart.search_products": (params: { query: string; limit?: number }) => ProductResult[];
  "instacart.build_cart_link": (params: { items: Array<{ product_id: string; quantity: number }>; retailer_id: string }) => CartLink;
  "instacart.get_nearby_retailers": (params: { zip_code?: string }) => Retailer[];
}

export const mockInstacartTools: InstacartToolRegistry = {
  "instacart.search_products": ({ query, limit = 5 }: { query: string; limit?: number }): ProductResult[] => {
    const normalizedQuery = query.toLowerCase().trim();

    // Try exact match first, then partial match
    let results = productDatabase[normalizedQuery];
    if (!results) {
      const partialKey = Object.keys(productDatabase).find((key) =>
        normalizedQuery.includes(key) || key.includes(normalizedQuery),
      );
      results = partialKey ? productDatabase[partialKey] : [];
    }

    // If still no results, return a generic fallback
    if (results.length === 0) {
      results = [
        {
          product_id: `inst-gen-${normalizedQuery.replace(/\s+/g, "-")}`,
          name: `Generic ${query}`,
          brand: "Store Brand",
          price: 3.99,
          unit: "each",
          category: "grocery",
          image_url: `https://mock.instacart.com/img/generic.jpg`,
          in_stock: true,
        },
      ];
    }

    return results.slice(0, limit);
  },

  "instacart.build_cart_link": ({
    items,
    retailer_id,
  }: {
    items: Array<{ product_id: string; quantity: number }>;
    retailer_id: string;
  }): CartLink => {
    const retailer = mockRetailers.find((r) => r.retailer_id === retailer_id) ?? mockRetailers[0];
    const estimatedTotal = items.length * 5.99; // Simplified pricing
    return {
      url: `https://mock.instacart.com/store/${retailer.retailer_id}/cart?ref=smithers-${Date.now()}`,
      retailer_id: retailer.retailer_id,
      retailer_name: retailer.name,
      item_count: items.reduce((sum, i) => sum + i.quantity, 0),
      estimated_total: Math.round(estimatedTotal * 100) / 100,
      expires_at: "2026-04-08T23:59:59Z",
    };
  },

  "instacart.get_nearby_retailers": (_params: { zip_code?: string }): Retailer[] => {
    return [...mockRetailers];
  },
};
