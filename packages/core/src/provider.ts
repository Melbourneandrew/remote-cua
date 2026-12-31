import type { Sandbox } from "./index.js";

/** Define how to recognize, provision and destroy a compute resource. Only resources created by the adapter are destroyed automatically. */
export interface ComputeProvider<T> {
  create(signal: AbortSignal): Promise<T>;
  destroy(resource: T): Promise<void>;
  accepts(value: unknown): value is T;
}
/** An asynchronous release operation registered during desktop setup. */
export type Cleanup = () => Promise<void>;
/** Prepare a desktop on acquired compute. Register cleanup with `defer` as each step succeeds so partial startup can unwind. */
export type Setup<T, U> = (
  resource: T,
  signal: AbortSignal,
  defer: (cleanup: Cleanup) => void,
) => Promise<U>;

// Register disposal as each step succeeds, including partial startup. Cleanup
// is LIFO so a running process can be stopped before disposing the machine.
/** Wrap a sandbox with desktop setup. Cleanup runs in reverse order on failure, cancellation during setup or release. The underlying compute lease is released last. */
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

/** Create an adapter factory. Call the factory without arguments to provision compute, or pass a valid existing handle to borrow it without taking ownership. */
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
