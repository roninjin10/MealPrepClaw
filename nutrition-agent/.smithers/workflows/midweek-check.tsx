/** @jsxImportSource smithers-orchestrator */
import { createSmithers, Sequence, Branch } from "smithers-orchestrator";
import { z } from "zod";
import { agents } from "~/agents";
import AssessPrompt from "~/prompts/assess-shortage.mdx";
import {
  CartBuilder,
  cartBuilderOutputSchema,
} from "~/components/CartBuilder";
import { householdPreferencesSchema } from "~/schemas/preferences";

const assessmentSchema = z.object({
  status: z.enum(["on_track", "warning", "critical"]),
  pantry_gaps: z.array(
    z.object({
      item: z.string(),
      planned_need: z.number(),
      remaining: z.number(),
      unit: z.string(),
    })
  ),
  spoilage_risks: z.array(
    z.object({
      item: z.string(),
      expires_by: z.string(),
      action: z.string(),
    })
  ),
  calorie_projection: z.object({
    target_remaining: z.number(),
    estimated_remaining: z.number(),
    deficit: z.number(),
  }),
  summary: z.string(),
});

const onTrackSchema = z.object({
  logged: z.boolean(),
  message: z.string(),
});

const preferencesSchema = householdPreferencesSchema;

const inputSchema = z.object({});

const { Workflow, Task, smithers } = createSmithers({
  input: inputSchema,
  loadPreferences: preferencesSchema,
  assess: assessmentSchema,
  reorder: cartBuilderOutputSchema,
  logOnTrack: onTrackSchema,
});

export default smithers((ctx) => (
  <Workflow name="midweek-check">
    <Sequence>
      {/* LOAD PREFERENCES — Load household preferences from memory */}
      <Task id="load-preferences" output={preferencesSchema} agent={agents.planner}>
        Load household preferences from memory. Include hard constraints (allergies, forbidden foods, budget),
        soft preferences (cuisines, proteins, spice tolerance), convenience mix, and learned patterns.
      </Task>

      {/* ASSESS — Check pantry vs remaining planned meals */}
      <Task id="assess" output={assessmentSchema} agent={agents.planner}>
        <AssessPrompt />
      </Task>

      {/* BRANCH — Reorder if critical, otherwise log on-track */}
      <Branch
        condition={() => {
          const assessment = ctx.latest(assessmentSchema, "assess");
          return assessment.status === "critical";
        }}
        onTrue={
          <Task id="reorder" output={cartBuilderOutputSchema} agent={agents.shopper}>
            <CartBuilder
              idPrefix="reorder"
              agents={agents.shopper}
              selected_plan={null}
              pantry={ctx.latest(assessmentSchema, "assess").pantry_gaps}
              preferences={ctx.latest(preferencesSchema, "load-preferences")}
            />
          </Task>
        }
        onFalse={
          <Task id="log-on-track" output={onTrackSchema} agent={agents.fast}>
            {`The midweek assessment is complete. Status: ${
              ctx.latest(assessmentSchema, "assess").status
            }. Summary: ${
              ctx.latest(assessmentSchema, "assess").summary
            }. Log this result and return.`}
          </Task>
        }
      />
    </Sequence>
  </Workflow>
));
