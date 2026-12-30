export interface ExecutionOptions {
  /** Planning attempts per command, including stale-screen retries. Omit for unlimited. */
  maxSteps?: number;
}
export function validateExecution({
  maxSteps,
}: ExecutionOptions): ExecutionOptions {
  if (maxSteps === undefined) return {};
  if (!Number.isSafeInteger(maxSteps) || maxSteps < 1)
    throw new RangeError("maxSteps must be a positive safe integer");
  return { maxSteps };
}
