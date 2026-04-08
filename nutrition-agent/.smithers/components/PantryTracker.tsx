/** @jsxImportSource smithers-orchestrator */
import { Task, type AgentLike } from "smithers-orchestrator";
import { z } from "zod";
import RefreshPantryPrompt from "~/prompts/refresh-pantry.mdx";

const pantryItemSchema = z.object({
  name: z.string(),
  quantity: z.string(),
  unit: z.string(),
  category: z.string(),
  expiry_date: z.string().optional(),
  days_until_expiry: z.number().optional(),
});

export const pantryStateSchema = z.object({
  items: z.array(pantryItemSchema),
  expired_items: z.array(
    pantryItemSchema.extend({
      expired_since: z.string(),
    })
  ),
  low_stock_items: z.array(
    pantryItemSchema.extend({
      restock_suggested: z.boolean(),
    })
  ),
  leftover_status: z.object({
    has_leftovers: z.boolean(),
    leftover_items: z.array(
      z.object({
        name: z.string(),
        quantity: z.string(),
        prepared_date: z.string().optional(),
        use_by: z.string().optional(),
      })
    ),
  }),
});

/** Re-export with the name workflows expect */
export { pantryStateSchema as pantryTrackerOutputSchema };

type Props = {
  idPrefix: string;
  agents: AgentLike[];
  photo_deductions: unknown;
};

export function PantryTracker({
  idPrefix,
  agents,
  photo_deductions,
}: Props) {
  return (
    <Task
      id={`${idPrefix}:refresh-pantry`}
      output={pantryStateSchema}
      agent={agents}
    >
      <RefreshPantryPrompt photo_deductions={photo_deductions} />
    </Task>
  );
}
