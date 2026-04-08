/** @jsxImportSource smithers-orchestrator */
import { Sequence, Parallel, Task, type AgentLike } from "smithers-orchestrator";
import { z } from "zod";
import EstimateCaloriesPrompt from "~/prompts/estimate-calories.mdx";
import NutritionLookupPrompt from "~/prompts/nutrition-lookup.mdx";

const sourceEnum = z.enum(["home_inventory", "restaurant", "event", "takeout"]);

export const visionAnalysisSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      estimated_quantity: z.string(),
      confidence: z.number(),
    })
  ),
  source: sourceEnum,
  overall_confidence: z.number(),
  clarifying_question: z.string().optional(),
});

export const nutritionLookupSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      calories: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    })
  ),
  total_calories: z.number(),
  total_protein_g: z.number(),
  total_carbs_g: z.number(),
  total_fat_g: z.number(),
});

export const clarificationSchema = z.object({
  question: z.string(),
  answer: z.string(),
  revised_items: z.array(
    z.object({
      name: z.string(),
      estimated_quantity: z.string(),
      confidence: z.number(),
    })
  ),
});

export const calorieEstimateSchema = z.object({
  person_id: z.string(),
  image_ref: z.string(),
  source: sourceEnum,
  deduct_from_pantry: z.boolean(),
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      calories: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    })
  ),
  total_calories: z.number(),
  total_protein_g: z.number(),
  total_carbs_g: z.number(),
  total_fat_g: z.number(),
  confidence: z.number(),
});

type Props = {
  idPrefix: string;
  visionAgents: AgentLike[];
  dialogAgents: AgentLike[];
  image_ref: string;
  person_id: string;
  context?: string;
};

export function CalorieEstimator({
  idPrefix,
  visionAgents,
  dialogAgents,
  image_ref,
  person_id,
  context,
}: Props) {
  return (
    <Sequence>
      <Task
        id={`${idPrefix}:vision-analyze`}
        output={visionAnalysisSchema}
        agent={visionAgents}
      >
        <EstimateCaloriesPrompt
          image_ref={image_ref}
          person_id={person_id}
          context={context}
          step="vision"
        />
      </Task>

      <Task
        id={`${idPrefix}:nutrition-lookup`}
        output={nutritionLookupSchema}
        agent={dialogAgents}
        depends={[`${idPrefix}:vision-analyze`]}
      >
        <NutritionLookupPrompt
          vision_result={`$ref:${idPrefix}:vision-analyze`}
        />
      </Task>

      <Task
        id={`${idPrefix}:clarification`}
        output={clarificationSchema}
        agent={dialogAgents}
        depends={[`${idPrefix}:vision-analyze`]}
      >
        <EstimateCaloriesPrompt
          image_ref={image_ref}
          person_id={person_id}
          vision_result={`$ref:${idPrefix}:vision-analyze`}
          step="clarify"
          instruction="Check the overall_confidence from the vision analysis. If confidence >= 0.7, return the existing items unchanged with an empty clarifying question. If confidence < 0.7, ask a clarifying question and revise the item estimates accordingly."
        />
      </Task>

      <Task
        id={`${idPrefix}:final-estimate`}
        output={calorieEstimateSchema}
        agent={dialogAgents}
        depends={[`${idPrefix}:nutrition-lookup`, `${idPrefix}:clarification`]}
      >
        <EstimateCaloriesPrompt
          image_ref={image_ref}
          person_id={person_id}
          nutrition_result={`$ref:${idPrefix}:nutrition-lookup`}
          clarification_result={`$ref:${idPrefix}:clarification`}
          vision_result={`$ref:${idPrefix}:vision-analyze`}
          step="final"
        />
        {/* Deduct from pantry only when source is home_inventory */}
      </Task>
    </Sequence>
  );
}

/** Re-export with the name workflows expect */
export { calorieEstimateSchema as calorieEstimatorOutputSchema };
