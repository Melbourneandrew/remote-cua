import type { Point } from "../index.js";
/** Identifies the physical gesture to deliver to the desktop. */
export enum ActionKind {
  Click,
  DoubleClick,
  Move,
  Scroll,
  Drag,
  Type,
  Key,
}
/** Keyboard shortcuts and individual keys supported by the input dispatcher. Use a text action for ordinary typing. */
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
/** One gesture ready for dispatch. Positions are normalized to the desktop. A drag includes both endpoints. */
export type Action =
  | {
      kind: ActionKind.Click | ActionKind.DoubleClick | ActionKind.Move;
      at: Point;
    }
  | { kind: ActionKind.Scroll; at: Point; steps: number }
  | { kind: ActionKind.Drag; at: Point; to: Point }
  | { kind: ActionKind.Type; text: string }
  | { kind: ActionKind.Key; key: Key };

/** Detect ASCII control characters, including tabs, newlines and DEL, before sending text as literal input. */
export function hasControlCharacters(text: string): boolean {
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}
