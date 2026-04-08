/** @jsxImportSource smithers-orchestrator */
import { Parallel, Task, type AgentLike } from "smithers-orchestrator";
import { z } from "zod";
import CollectHealthPrompt from "~/prompts/collect-health.mdx";

export const healthSummarySchema = z.object({
  person_id: z.string(),
  avg_active_kcal: z.number(),
  avg_basal_kcal: z.number(),
  avg_total_kcal: z.number(),
  avg_steps: z.number(),
  avg_exercise_minutes: z.number(),
  workout_count: z.number(),
  weight_trend_kg: z.number().optional(),
});

/** Combined output schema matching what workflows import */
export const healthCollectionOutputSchema = z.object({
  summaries: z.array(healthSummarySchema),
});

type Props = {
  idPrefix: string;
  agents: AgentLike[];
  person_ids: string[];
};

export function HealthCollection({ idPrefix, agents, person_ids }: Props) {
  return (
    <Parallel>
      {person_ids.map((personId) => (
        <Task
          id={`${idPrefix}:health:${personId}`}
          output={healthSummarySchema}
          agent={agents}
          tools={["health.get_weekly_summary"]}
        >
          <CollectHealthPrompt person_id={personId} />
        </Task>
      ))}
    </Parallel>
  );
}
