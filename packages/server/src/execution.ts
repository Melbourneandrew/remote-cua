import type { LoggingOptions } from "./logging.js";
import type { Action } from "./actions.js";

/** Add host instructions or authorize a proposed group of gestures before dispatch. Rejecting a group prevents all its gestures from executing. */
export interface ApplicationPolicy {
  /** Trusted server instructions for the planner. */
  instructions?: string;
  /** Approve the complete sequence before the first input. */
  allow?: (actions: readonly Action[]) => boolean;
}

/** Configure host policy, logging and an optional per-command planning limit. Omit `maxSteps` for unlimited steps. */
export interface ExecutionOptions extends LoggingOptions {
  /** Display the model's clarification question while awaiting the next command. */
  onQuestion?(question: string): void;
  policy?: ApplicationPolicy;
  /** Planning attempts per command. Omit for unlimited. */
  maxSteps?: number;
}
export function validateExecution({
  maxSteps,
  policy,
}: ExecutionOptions): ExecutionOptions {
  const options: ExecutionOptions = policy ? { policy } : {};
  if (maxSteps === undefined) return options;
  if (!Number.isSafeInteger(maxSteps) || maxSteps < 1)
    throw new RangeError("maxSteps must be a positive safe integer");
  return { ...options, maxSteps };
}
