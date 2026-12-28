// Model FoodData Central's two wire formats so tests exercise the real USDA client.
const chicken = { fdcId: 171534, description: "Chicken breast, cooked", macros: [165, 31, 0, 3.6] };
const banana = { fdcId: 173944, description: "Banana, raw", macros: [89, 1.1, 22.8, 0.3] };
const foods: Record<string, typeof chicken> = {
  "chicken breast": chicken,
  "chicken breast cooked": chicken,
  "egg whole cooked": { fdcId: 173424, description: "Egg, cooked", macros: [155, 12.6, 1.1, 10.6] },
  apple: { fdcId: 171688, description: "Apple", macros: [52, 0.3, 13.8, 0.2] },
  banana,
  "banana raw": banana,
};
const nutrients = [
  { number: "208", name: "Energy", unitName: "kcal" },
  { number: "203", name: "Protein", unitName: "g" },
  { number: "205", name: "Carbohydrate", unitName: "g" },
  { number: "204", name: "Total lipid (fat)", unitName: "g" },
];

async function requestFixture(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const { origin, pathname } = new URL(request.url);
  if (origin !== "https://api.nal.usda.gov") throw new Error("Unexpected external request");

  if (request.method === "POST" && pathname === "/fdc/v1/foods/search") {
    const { query } = await request.json() as { query: string };
    const food = foods[query];
    if (!food) throw new Error(`Missing USDA fixture for ${query}`);
    return Response.json({
      totalHits: 1,
      foods: [{
        fdcId: food.fdcId,
        description: food.description,
        dataType: "Foundation",
        foodNutrients: nutrients.map(({ number, name, unitName }, i) => ({
          nutrientNumber: number, nutrientName: name, unitName, value: food.macros[i],
        })),
      }],
    });
  }

  if (request.method === "GET" && pathname === `/fdc/v1/food/${banana.fdcId}`) {
    return Response.json({
      fdcId: banana.fdcId,
      description: banana.description,
      dataType: "Foundation",
      foodNutrients: nutrients.map((nutrient, i) => ({ nutrient, amount: banana.macros[i] })),
    });
  }
  throw new Error(`Unexpected USDA request: ${request.method} ${pathname}`);
}

export const usdaFetch = Object.assign(requestFixture, {
  preconnect() {
    throw new Error("Unexpected network preconnect");
  },
});
