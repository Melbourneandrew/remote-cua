import type { Action } from "./actions.js";

export interface ApplicationPolicy {
  /** Trusted server instructions for the planner. */
  instructions?: string;
  /** Approve the complete sequence before the first input. */
  allow?: (actions: readonly Action[]) => boolean;
}

export interface ExecutionOptions {
  policy?: ApplicationPolicy;
  /** Planning attempts per command, including stale-screen retries. Omit for unlimited. */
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
