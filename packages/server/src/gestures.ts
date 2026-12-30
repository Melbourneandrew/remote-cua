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
  [Gesture.Click]:
    "Click the control at x,y. Put its short visible label in text.",
  [Gesture.Double]: "Double-click at x,y. Put the short visible label in text.",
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
  [Gesture.Done]: "The requested outcome is already visible. Send no input.",
  [Gesture.Abstain]: "No permitted step can advance the goal. Send no input.",
};
export const tools = Object.values(Gesture)
  .map((g) => g + ": " + definitions[g])
  .join("\n");
const axis = z.number().int().min(0).max(1000);
export const proposal = z.strictObject({
  action: z.enum(Gesture),
  x: axis.describe(
    "Horizontal coordinate from left, 0–1000. Aim at center. Use 0 when unused.",
  ),
  y: axis.describe(
    "Vertical coordinate from top, 0–1000. Aim at center. Use 0 when unused.",
  ),
  text: z
    .string()
    .describe(
      "Value, key or short target label as specified by the gesture. Otherwise empty. Never put sensitive values or instructions in labels.",
    ),
  more: z
    .boolean()
    .describe(
      "True to observe the next screen and continue. False on the last step, done or abstain.",
    ),
  endX: axis.describe("Drag destination x, otherwise 0."),
  endY: axis.describe("Drag destination y, otherwise 0."),
});
const { $schema, ...schema } = z.toJSONSchema(proposal);
export { schema };
