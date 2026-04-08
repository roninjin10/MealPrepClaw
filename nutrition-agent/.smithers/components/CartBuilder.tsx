/** @jsxImportSource smithers-orchestrator */
import { Sequence, Task, type AgentLike } from "smithers-orchestrator";
import { z } from "zod";
import BuildCartPrompt from "~/prompts/build-cart.mdx";
import ReserveWindowPrompt from "~/prompts/reserve-window.mdx";

export const cartSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      category: z.string(),
      estimated_price: z.number().optional(),
      instacart_product_id: z.string().optional(),
      matched_confidence: z.number().optional(),
      substitutes: z.array(z.string()).optional(),
      notes: z.string().optional(),
    })
  ),
  estimated_total: z.number(),
  store_preference: z.string().optional(),
});

export const windowReservationSchema = z.object({
  retailer_name: z.string(),
  retailer_id: z.string().optional(),
  instacart_link: z.string().optional(),
  confirmed: z.boolean(),
  status: z.enum(["draft", "link_generated", "user_checkout_started", "placed", "delivered"]).optional(),
});

/** Combined output schema matching what workflows import */
export const cartBuilderOutputSchema = z.object({
  cart: cartSchema,
  window: windowReservationSchema,
});

type Props = {
  idPrefix: string;
  agents: AgentLike[];
  selected_plan: unknown;
  pantry: unknown;
  preferences: unknown;
};

export function CartBuilder({
  idPrefix,
  agents,
  selected_plan,
  pantry,
  preferences,
}: Props) {
  return (
    <Sequence>
      <Task
        id={`${idPrefix}:build-cart`}
        output={cartSchema}
        agent={agents}
      >
        <BuildCartPrompt
          selected_plan={selected_plan}
          pantry={pantry}
          preferences={preferences}
        />
      </Task>

      <Task
        id={`${idPrefix}:generate-link`}
        output={windowReservationSchema}
        agent={agents}
        depends={[`${idPrefix}:build-cart`]}
      >
        <ReserveWindowPrompt
          cart={`$ref:${idPrefix}:build-cart`}
          preferences={preferences}
        />
      </Task>
    </Sequence>
  );
}
