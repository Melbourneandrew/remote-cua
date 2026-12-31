import { Key } from "./actions.js";
import { z } from "zod";
export enum Gesture {
  Click = "click",
  Double = "double_click",
  Move = "move",
  Drag = "drag",
  Up = "scroll_up",
  Down = "scroll_down",
  Type = "type",
  Press = "press",
  Fill = "fill",
  Clear = "clear",
  Submit = "fill_and_enter",
  Done = "done",
  Abstain = "abstain",
}
const definitions: Record<Gesture, string> = {
  [Gesture.Click]: "Click at x,y.",
  [Gesture.Double]: "Double-click at x,y.",
  [Gesture.Move]: "Hover at x,y.",
  [Gesture.Drag]: "Drag from x,y to endX,endY.",
  [Gesture.Up]: "Scroll up over x,y.",
  [Gesture.Down]: "Scroll down over x,y.",
  [Gesture.Type]:
    "Insert text at current focus without clicking or submitting.",
  [Gesture.Press]: "Send one key in text: " + Object.values(Key).join(", "),
  [Gesture.Fill]: "Replace the editable field at x,y with nonempty text.",
  [Gesture.Clear]:
    "Empty the editable field at x,y without submitting. Leave text empty.",
  [Gesture.Submit]:
    "Replace the field at x,y with text and press Enter. For searches supply only the query.",
  [Gesture.Done]:
    "Use only when the latest screenshot confirms the full goal. Finding a link or reaching an intermediate page is insufficient.",
  [Gesture.Abstain]:
    "When you need a choice, permission or missing information, pause and put one specific question for the user in text. Include helpful visible options. The user can answer in the next command.",
};
export const tools =
  "Perform one gesture. Each executed gesture returns a fresh screenshot automatically. Use only the arguments needed. For pointer actions supply x,y at the center of the visible target. Coordinates run from 0 to 1000 on each axis, top left to bottom right.\n" +
  Object.values(Gesture)
    .map((g) => g + ": " + definitions[g])
    .join("\n");
const axis = z.number().int().min(0).max(1000);
export const proposal = z.strictObject({
  action: z.enum(Gesture),
  x: axis.describe("Horizontal position from left.").optional(),
  y: axis.describe("Vertical position from top.").optional(),
  text: z
    .string()
    .describe(
      "Question for abstain, text to enter or key to press. For clicks, optional context to retain across screens, never typed.",
    )
    .optional(),
  endX: axis.describe("Drag destination x.").optional(),
  endY: axis.describe("Drag destination y.").optional(),
});
const { $schema, ...schema } = z.toJSONSchema(proposal);
export { schema };
