import type { Sandbox } from "./index.js";

export interface ComputeProvider<T> {
  create(signal: AbortSignal): Promise<T>;
  destroy(resource: T): Promise<void>;
  accepts(value: unknown): value is T;
}
export type Cleanup = () => Promise<void>;
export type Setup<T, U> = (
  resource: T,
  signal: AbortSignal,
  defer: (cleanup: Cleanup) => void,
) => Promise<U>;

// Register disposal as each step succeeds, including partial startup. Cleanup
// is LIFO so a running process can be stopped before disposing the machine.
export function withSetup<T, U>(
  base: Sandbox<T>,
  setup: Setup<T, U>,
): Sandbox<U> {
  return {
    async acquire(signal) {
      signal.throwIfAborted();
      const lease = await base.acquire(signal);
      const cleanups: Cleanup[] = [() => lease.release()];
      let pending: Promise<void> | undefined;
      const release = () =>
        (pending ??= Promise.resolve().then(async () => {
          const errors: unknown[] = [];
          for (const fn of cleanups.reverse())
            try {
              await fn();
            } catch (error) {
              errors.push(error);
            }
          if (errors.length)
            throw new AggregateError(
              errors,
              "Failed to release sandbox resources",
            );
        }));
      try {
        signal.throwIfAborted();
        const desktop = await setup(lease.desktop, signal, (fn) =>
          cleanups.push(fn),
        );
        signal.throwIfAborted();
        return { desktop, release };
      } catch (error) {
        try {
          await release();
        } catch (cleanup) {
          throw new AggregateError(
            [error, cleanup],
            "Sandbox setup and cleanup failed",
          );
        }
        throw error;
      }
    },
  };
}

export function defineSandbox<T>(provider: ComputeProvider<T>) {
  return (...args: [] | [T]): Sandbox<T> => {
    const borrowed = args.length === 1;
    if (borrowed && !provider.accepts(args[0]))
      throw new TypeError("Expected an existing sandbox handle");
    return {
      async acquire(signal) {
        signal.throwIfAborted();
        const desktop = args.length ? args[0] : await provider.create(signal);
        let pending: Promise<void> | undefined;
        return {
          desktop,
          release: () =>
            (pending ??= Promise.resolve().then(() =>
              borrowed ? undefined : provider.destroy(desktop),
            )),
        };
      },
    };
  };
}
