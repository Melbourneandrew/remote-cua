import type { Point } from "remote-cua";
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

export function hasControlCharacters(text: string): boolean {
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}
