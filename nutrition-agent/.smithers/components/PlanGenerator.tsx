/** @jsxImportSource smithers-orchestrator */
import { Task, type AgentLike } from "smithers-orchestrator";
import { z } from "zod";
import GeneratePlansPrompt from "~/prompts/generate-plans.mdx";

const mealSchema = z.object({
  meal_type: z.enum(["breakfast", "lunch", "dinner", "snack"]),
  name: z.string(),
  ingredients: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      from_pantry: z.boolean(),
    })
  ),
  estimated_calories: z.number(),
  estimated_protein_g: z.number(),
  estimated_carbs_g: z.number(),
  estimated_fat_g: z.number(),
  prep_time_minutes: z.number(),
  recipe_id: z.string().optional(),
});

const planSchema = z.object({
  plan_type: z.enum(["low_effort", "balanced", "healthiest"]),
  label: z.string(),
  meals: z.array(mealSchema),
  total_calories: z.number(),
  total_protein_g: z.number(),
  total_carbs_g: z.number(),
  total_fat_g: z.number(),
  grocery_items_needed: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      estimated_cost: z.number().optional(),
    })
  ),
  estimated_total_cost: z.number().optional(),
  effort_score: z.number(),
});

export const planGeneratorSchema = z.object({
  plans: z.array(planSchema).length(3),
  recommendation: z.string(),
  narrowing_questions: z.array(z.string()).max(3),
});

type Props = {
  idPrefix: string;
  agents: AgentLike[];
  targets: {
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  };
  pantry: unknown;
  preferences: unknown;
  recipe_graph: unknown;
};

export function PlanGenerator({
  idPrefix,
  agents,
  targets,
  pantry,
  preferences,
  recipe_graph,
}: Props) {
  return (
    <Task
      id={`${idPrefix}:generate-plans`}
      output={planGeneratorSchema}
      agent={agents}
    >
      <GeneratePlansPrompt
        targets={targets}
        pantry={pantry}
        preferences={preferences}
        recipe_graph={recipe_graph}
      />
    </Task>
  );
}

/** Re-export with the name workflows expect */
export { planGeneratorSchema as planGeneratorOutputSchema };
