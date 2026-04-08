/** @jsxImportSource smithers-orchestrator */
import { createSmithers, Sequence, Approval } from "smithers-orchestrator";
import { z } from "zod";
import { agents } from "~/agents";
import ComputeTargetsPrompt from "~/prompts/compute-targets.mdx";
import UpdateMemoryPrompt from "~/prompts/update-memory.mdx";
import {
  HealthCollection,
  healthCollectionOutputSchema,
} from "~/components/HealthCollection";
import {
  PantryTracker,
  pantryTrackerOutputSchema,
} from "~/components/PantryTracker";
import {
  calorieEstimatorOutputSchema,
} from "~/components/CalorieEstimator";
import {
  PlanGenerator,
  planGeneratorOutputSchema,
} from "~/components/PlanGenerator";
import {
  CartBuilder,
  cartBuilderOutputSchema,
} from "~/components/CartBuilder";
import { householdPreferencesSchema } from "~/schemas/preferences";
import { recipeGraphSchema } from "~/schemas/recipe-graph";
import seedGraph from "~/data/recipe-templates/seed-graph.json";

const computeTargetsSchema = z.object({
  persons: z.array(
    z.object({
      person_id: z.string(),
      daily_calories: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
      fiber_g: z.number(),
      notes: z.string().optional(),
    })
  ),
  week_summary: z.string(),
});

const narrowingSchema = z.object({
  selected_plan_index: z.number(),
  modifications: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

const checkoutSchema = z.object({
  confirmed: z.boolean(),
  delivery_window: z.string().optional(),
  substitution_preference: z
    .enum(["allow", "deny", "ask"])
    .optional()
    .default("ask"),
});

const rememberSchema = z.object({
  memories_updated: z.array(z.string()),
  feedback_incorporated: z.boolean(),
});

const inputSchema = z.object({
  week_start: z.string().optional(),
});

const preferencesSchema = householdPreferencesSchema;

const { Workflow, Task, smithers } = createSmithers({
  input: inputSchema,
  collect: healthCollectionOutputSchema,
  refreshPantry: pantryTrackerOutputSchema,
  loadPreferences: preferencesSchema,
  loadRecipeGraph: recipeGraphSchema,
  ingestPhotos: calorieEstimatorOutputSchema,
  computeTargets: computeTargetsSchema,
  generatePlans: planGeneratorOutputSchema,
  narrow: narrowingSchema,
  buildCart: cartBuilderOutputSchema,
  checkout: checkoutSchema,
  remember: rememberSchema,
});

export default smithers((ctx) => {
  const prefs = ctx.outputs.loadPreferences;
  const autonomyMode = prefs?.autonomy_mode ?? "approve_checkout";

  return (
    <Workflow name="weekly-cycle">
      <Sequence>
        {/* COLLECT — Gather health data for both people */}
        <Task id="collect" output={healthCollectionOutputSchema} agent={agents.planner}>
          <HealthCollection
            idPrefix="collect"
            agents={agents.planner}
            person_ids={["person-1", "person-2"]}
          />
        </Task>

        {/* REFRESH PANTRY — Scan and update current pantry state */}
        <Task id="refresh-pantry" output={pantryTrackerOutputSchema} agent={agents.planner}>
          <PantryTracker
            idPrefix="refresh-pantry"
            agents={agents.planner}
            photo_deductions={ctx.outputs.ingestPhotos}
          />
        </Task>

        {/* LOAD PREFERENCES — Load household preferences from memory */}
        <Task id="load-preferences" output={preferencesSchema} agent={agents.planner}>
          Load household preferences from memory. Include hard constraints (allergies, forbidden foods, budget),
          soft preferences (cuisines, proteins, spice tolerance), convenience mix, and learned patterns.
        </Task>

        {/* LOAD RECIPE GRAPH — Load the seed recipe graph */}
        <Task id="load-recipe-graph" output={recipeGraphSchema} agent={agents.fast}>
          {`Load the recipe graph from the seed data. Include all batch meals, reuse meals, and no-prep buffer items. Here is the seed graph:\n${JSON.stringify(seedGraph)}`}
        </Task>

        {/* INGEST PHOTOS — Process the week's food photos for calorie data */}
        <Task id="ingest-photos" output={calorieEstimatorOutputSchema} agent={agents.vision}>
          {`Retrieve all food photos for the week starting ${ctx.input.week_start ?? "this week"} and estimate total calorie intake across all meals. Use the vision.estimate_meal tool for each photo. Query recent photo logs from the meal_logs table to find all photos submitted this week, then aggregate calorie data. For each photo, identify the food items, estimate portions, and compute per-item and total macros. Aggregate results into a combined calorie estimate for the week.`}
        </Task>

        {/* COMPUTE TARGETS — Derive macro targets from health data + photo history */}
        <Task id="compute-targets" output={computeTargetsSchema} agent={agents.planner}>
          <ComputeTargetsPrompt
            health={ctx.outputs.collect}
            photos={ctx.outputs.ingestPhotos}
            pantry={ctx.outputs.refreshPantry}
          />
        </Task>

        {/* GENERATE PLANS — Produce candidate meal plans for the week */}
        <Task id="generate-plans" output={planGeneratorOutputSchema} agent={agents.planner}>
          <PlanGenerator
            idPrefix="generate-plans"
            agents={agents.planner}
            targets={ctx.latest(computeTargetsSchema, "compute-targets")}
            pantry={ctx.latest(pantryTrackerOutputSchema, "refresh-pantry")}
            preferences={ctx.latest(preferencesSchema, "load-preferences")}
            recipe_graph={ctx.latest(recipeGraphSchema, "load-recipe-graph")}
          />
        </Task>

        {/* NARROW — User picks a plan from the generated options */}
        <Approval
          id="plan-selection"
          output={narrowingSchema}
          request={{
            title: "Weekly Meal Plan Selection",
            summary: "Review 3 meal plan options and pick one",
          }}
          onDeny="continue"
          skipIf={() => autonomyMode === "autopilot" || autonomyMode === "approve_checkout"}
        />

        {/* BUILD CART — Assemble grocery cart and reserve delivery window */}
        <Task id="build-cart" output={cartBuilderOutputSchema} agent={agents.shopper}>
          <CartBuilder
            idPrefix="build-cart"
            agents={agents.shopper}
            selected_plan={ctx.latest(narrowingSchema, "plan-selection")}
            pantry={ctx.latest(pantryTrackerOutputSchema, "refresh-pantry")}
            preferences={ctx.latest(preferencesSchema, "load-preferences")}
          />
        </Task>

        {/* CHECKOUT — User confirms the grocery order */}
        <Approval
          id="checkout"
          output={checkoutSchema}
          request={{
            title: "Confirm Grocery Order",
            summary: "Review the cart and confirm checkout with delivery window",
          }}
          onDeny="continue"
          skipIf={() => autonomyMode === "autopilot"}
        />

        {/* REMEMBER — Persist learnings and feedback into memory */}
        <Task id="remember" output={rememberSchema} agent={agents.planner}>
          <UpdateMemoryPrompt
            plans={ctx.outputs.generatePlans}
            selection={ctx.latest(narrowingSchema, "plan-selection")}
            checkout={ctx.latest(checkoutSchema, "checkout")}
          />
        </Task>
      </Sequence>
    </Workflow>
  );
});
