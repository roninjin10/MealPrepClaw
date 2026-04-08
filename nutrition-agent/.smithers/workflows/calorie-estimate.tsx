/** @jsxImportSource smithers-orchestrator */
import { createSmithers, Sequence } from "smithers-orchestrator";
import { z } from "zod";
import { agents } from "~/agents";
import {
  CalorieEstimator,
  calorieEstimatorOutputSchema,
} from "~/components/CalorieEstimator";

const inputSchema = z.object({
  image_ref: z.string(),
  person_id: z.string(),
  context: z.string().optional(),
});

const { Workflow, Task, smithers } = createSmithers({
  input: inputSchema,
  estimate: calorieEstimatorOutputSchema,
});

export default smithers((ctx) => (
  <Workflow name="calorie-estimate">
    <Sequence>
      <Task id="estimate" output={calorieEstimatorOutputSchema} agent={agents.vision}>
        <CalorieEstimator
          idPrefix="estimate"
          visionAgents={agents.vision}
          dialogAgents={agents.dialog}
          image_ref={ctx.input.image_ref}
          person_id={ctx.input.person_id}
          context={ctx.input.context}
        />
      </Task>
    </Sequence>
  </Workflow>
));
