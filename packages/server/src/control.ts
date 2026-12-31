import { validateExecution, type ExecutionOptions } from "./execution.js";
import { commandLog } from "./logging.js";
import { plan } from "./plan.js";
import {
  type DesktopModel,
  type DesktopTurn,
  InputKind,
  type Screen,
} from "remote-cua";

import { ActionKind, type Action } from "./actions.js";
/** Supply a capture function returning JPEG bytes. Concurrent reads share a capture. A fresh read waits for any pending capture before starting another. Byte-identical JPEGs keep the same revision. Exclude timestamps and cursor overlays from captures. */
export class FrameSource {
  #latest?: Screen;
  #pending: Promise<Screen> | undefined;
  constructor(private capture: () => Promise<Uint8Array>) {}
  get revision() {
    return this.#latest?.frameId;
  }
  read(): Promise<Screen> {
    return (this.#pending ??= this.capture()
      .then((jpeg) => {
        const old = this.#latest;
        if (!jpeg.length) throw new Error("Empty capture");
        const same =
          old &&
          old.jpeg.length === jpeg.length &&
          jpeg.every((v, i) => old.jpeg[i] === v);
        return (this.#latest = {
          kind: InputKind.Screen,
          at: performance.now(),
          jpeg,
          frameId: same ? old.frameId : (old?.frameId ?? 0) + 1,
        } as Screen);
      })
      .finally(() => {
        this.#pending = undefined;
      }));
  }
  async fresh() {
    if (this.#pending) await this.#pending;
    return this.read();
  }
}
/** Check the result of `manual()` or `command()`. Applied confirms gesture delivery. Completed means the model reported success without independent verification. NoTarget means the model abstained. Rejected indicates invalid input and Denied indicates a host policy decision. */
export enum Delivery {
  Applied,
  Rejected = 2,
  Stopped,
  Busy,
  NoVision,
  NoTarget,
  StepLimit = 8,
  Denied = 10,
  Completed,
}
/** Provide the model function that proposes the next desktop action from the goal, current screen and conversation. */
export interface DesktopPlanner {
  propose: DesktopModel;
}
/** Send a validated gesture to the desktop. Respect cancellation and release held buttons or keys on interruption. */
export type Dispatch = (action: Action, signal: AbortSignal) => Promise<void>;
export type { ExecutionOptions, ApplicationPolicy } from "./execution.js";
/** Run one desktop command at a time. Concurrent calls return Delivery.Busy. Use `openDesktopSession` for queuing, microphone input and manual takeover. */
export function controller(
  frames: FrameSource,
  dispatch: Dispatch,
  backend?: DesktopPlanner,
  execution: ExecutionOptions = {},
) {
  const conversation: DesktopTurn[] = [];
  let commandId = 0;
  const { maxSteps, policy } = validateExecution(execution);
  const model = backend?.propose;
  let active: AbortController | undefined;
  let initialRevision: number | undefined;
  return {
    get initialRevision() {
      return initialRevision;
    },
    stop() {
      const job = active;
      active = undefined;
      job?.abort();
    },
    clearHistory() {
      if (active) throw Error("Interrupt the command before clearing history");
      conversation.length = 0;
    },
    async run(command: string) {
      if (active) return Delivery.Busy;
      if (!model) return Delivery.NoVision;
      const job = (active = new AbortController());
      const log = commandLog(execution, ++commandId);
      log("command", {}, { command });
      try {
        let screen = await frames.read();
        initialRevision = screen.frameId;
        for (let step = 1; ; step++) {
          job.signal.throwIfAborted();
          const proposal = await plan(
            model,
            command,
            screen,
            job.signal,
            conversation,
            step === 1,
            policy?.instructions,
            step,
            log,
          );
          if (!proposal) return Delivery.Rejected;
          const record = (result: string, terminal = false) => {
            log("result", { step, terminal }, { result });
            conversation.push({
              ...(step === 1 ? { command } : {}),
              screen,
              assistant: proposal.assistant,
              result,
              terminal,
            });
            // Keep the event log. Release old JPEG buffers independently of text.
            const index = conversation.length - 11;
            const old = conversation[index];
            if (old)
              conversation[index] = {
                ...old,
                screen: { ...old.screen, jpeg: new Uint8Array() },
              };
          };
          job.signal.throwIfAborted();
          if (!proposal.actions) {
            record("No input sent. Invalid act arguments. " + proposal.error);
          } else if (!proposal.actions.length) {
            record(
              proposal.done ? "Completed." : "Paused for user input.",
              true,
            );
            if (proposal.question) execution.onQuestion?.(proposal.question);
            return proposal.done ? Delivery.Completed : Delivery.NoTarget;
          } else {
            if (policy?.allow && policy.allow(proposal.actions) !== true) {
              record("Denied by the application.", true);
              return Delivery.Denied;
            }
            for (const action of proposal.actions) {
              job.signal.throwIfAborted();
              log("dispatch", {
                step,
                kind: ActionKind[action.kind],
                ...("at" in action ? { at: action.at } : {}),
                ...("to" in action ? { to: action.to } : {}),
              });
              await dispatch(action, job.signal);
              job.signal.throwIfAborted();
            }
            record("Input sent.");
          }
          if (step === maxSteps) return Delivery.StepLimit;
          await new Promise((resolve) => setTimeout(resolve, 150));
          job.signal.throwIfAborted();
          screen = await frames.fresh();
        }
      } catch (e) {
        if (job.signal.aborted) {
          log("interrupted");
          return Delivery.Stopped;
        }
        log("failed", { error: e instanceof Error ? e.name : undefined });
        throw e;
      } finally {
        if (active === job) active = undefined;
      }
    },
  };
}
