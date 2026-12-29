import { InputKind, type Screen, type Point, type Predictor } from "remote-cua";

export enum ActionKind {
  Click,
  DoubleClick,
  Move,
  Scroll,
  Drag,
  Type,
  Key,
}
export enum Key {
  Enter = "enter",
  Tab = "tab",
  Backspace = "backspace",
  Up = "up",
  Down = "down",
  Left = "left",
  Right = "right",
  SelectAll = "ctrl+a",
  Escape = "escape",
}
export type Action =
  | {
      kind: ActionKind.Click | ActionKind.DoubleClick | ActionKind.Move;
      at: Point;
    }
  | { kind: ActionKind.Scroll; at: Point; steps: number }
  | { kind: ActionKind.Drag; at: Point; to: Point }
  | { kind: ActionKind.Type; text: string }
  | { kind: ActionKind.Key; key: Key };
export function valid(p: Point) {
  return p && [p.x, p.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
}
// Normalize conversational prefixes without treating arbitrary speech as commands.
export function normalizeCommand(raw: string) {
  const phrase = raw
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(
      /^(?:(?:please|hey|okay|ok|can you|would you|could you|will you|go ahead and)[, ]+)+/i,
      "",
    );
  if (/^type /i.test(phrase)) return phrase;
  return phrase
    .replace(/,? please$/i, "")
    .replace(/^(?:open|select|choose|tap|hit|pick) (?:on )?/i, "Click ")
    .replace(/^(double[ -]click|click) (?:on )/i, "$1 ")
    .replace(/^hover (?:on |over )?/i, "Hover over ")
    .replace(
      /^move (?:the |your )?(?:mouse|pointer|cursor) (?:over |to )/i,
      "Move to ",
    )
    .replace(
      /^press (?:the )?(enter|return|tab|escape|backspace)(?: key)?$/i,
      (_, k) => "Press " + (/^return$/i.test(k) ? "Enter" : k),
    )
    .replace(
      /^scroll (?:the page )?(up|down) (?:a (?:bit|little)|please)$/i,
      "Scroll $1",
    );
}
// Closed command grammar. The model can only supply a location.
export async function resolveCommand(
  command: string,
  screen: Screen,
  signal: AbortSignal,
  predictor?: Predictor,
): Promise<Action | null> {
  const text = normalizeCommand(command);
  const type = /^type (.{1,160})$/i.exec(text);
  if (type && !/[\x00-\x1f\x7f]/.test(type[1]))
    return { kind: ActionKind.Type, text: type[1] };
  const press = /^press (.+)$/i.exec(text);
  if (press) {
    const key = Object.values(Key).find((k) => k === press[1].toLowerCase());
    return key ? { kind: ActionKind.Key, key } : null;
  }
  const scroll = /^scroll (up|down)(?: (?:on |in )?(.+))?$/i.exec(text);
  const motion = /^(click|double[ -]click|move to|hover over) (.+)$/i.exec(
    text,
  );
  const drag = /^drag (.+?) to (.+)$/i.exec(text);
  if (!scroll && !motion && !drag) return null;
  if (/\b(?:not|never|cancel|instead|don['’]t|then)\b/i.test(text)) return null;
  async function locate(target: string) {
    const point = await predictor?.predict(
      "Click " + target + ".",
      screen,
      signal,
    );
    signal.throwIfAborted();
    return point && valid(point) ? point : null;
  }
  const target = motion?.[2] ?? drag?.[1] ?? scroll?.[2];
  const at = target ? await locate(target) : { x: 0.5, y: 0.5 };
  if (!at) return null;
  if (drag) {
    const to = await locate(drag[2]);
    return to ? { kind: ActionKind.Drag, at, to } : null;
  }
  if (scroll)
    return {
      kind: ActionKind.Scroll,
      at,
      steps: /^up$/i.test(scroll[1]) ? -3 : 3,
    };
  return {
    kind: /^double/i.test(text)
      ? ActionKind.DoubleClick
      : /^click/i.test(text)
        ? ActionKind.Click
        : ActionKind.Move,
    at,
  };
}

// Coalesce concurrent readers and retain a single revision. Capture returns
// deterministic encoded pixels, without timestamps or cursor decorations.
export class FrameSource {
  #latest?: Screen;
  #pending?: Promise<Screen>;
  constructor(private capture: () => Promise<Uint8Array>) {}
  get revision() {
    return this.#latest?.frameId;
  }
  read() {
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
export enum Delivery {
  Applied,
  Changed,
  Rejected,
  Stopped,
  Busy,
  NoVision,
  NoTarget,
}
export function controller(
  frames: FrameSource,
  dispatch: (action: Action, signal: AbortSignal) => Promise<void>,
  predictor?: Predictor,
) {
  let active: AbortController | undefined;
  return {
    stop() {
      active?.abort();
    },
    async run(command: string | Action, expected?: number) {
      if (active) return Delivery.Busy;
      const job = (active = new AbortController());
      try {
        const current = await frames.read();
        if (expected !== undefined && expected !== current.frameId)
          return Delivery.Changed;
        job.signal.throwIfAborted();
        let attempted = false;
        const tracker: Predictor = {
          predict(...args) {
            attempted = true;
            return predictor
              ? predictor.predict(...args)
              : Promise.resolve(null);
          },
        };
        const action =
          typeof command === "string"
            ? await resolveCommand(command, current, job.signal, tracker)
            : command;
        if (!action && attempted)
          return predictor ? Delivery.NoTarget : Delivery.NoVision;
        if (
          !action ||
          ("at" in action && !valid(action.at)) ||
          ("to" in action && !valid(action.to))
        )
          return Delivery.Rejected;
        if ((await frames.fresh()).frameId !== current.frameId)
          return Delivery.Changed;
        job.signal.throwIfAborted();
        await dispatch(action, job.signal);
        return Delivery.Applied;
      } catch (e) {
        if (job.signal.aborted) return Delivery.Stopped;
        throw e;
      } finally {
        active = undefined;
      }
    },
  };
}
