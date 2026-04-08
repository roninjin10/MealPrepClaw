import { AnthropicAgent, type AgentLike } from "smithers-orchestrator";

export const providers = {
  opus: new AnthropicAgent({ model: "claude-opus-4-6", temperature: 0.3 }),
  sonnet: new AnthropicAgent({ model: "claude-sonnet-4-6", temperature: 0.3 }),
  sonnetCreative: new AnthropicAgent({ model: "claude-sonnet-4-6", temperature: 0.6 }),
  haiku: new AnthropicAgent({ model: "claude-haiku-4-5-20251001", temperature: 0.1 }),
} as const;

export const agents = {
  /** Meal planning, recipe graph optimization, calorie target computation */
  planner: [providers.opus, providers.sonnet],
  /** Photo analysis, USDA lookup, nutrition verification */
  vision: [providers.sonnet],
  /** User-facing questions, preference elicitation, plan narrowing */
  dialog: [providers.sonnetCreative],
  /** Cart building, product search, delivery window selection */
  shopper: [providers.sonnet],
  /** Fast classification, simple transformations */
  fast: [providers.haiku],
} as const satisfies Record<string, AgentLike[]>;
