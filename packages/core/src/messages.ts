import type { DesktopModel, Screen } from "./index.js";

// Project the append-only transcript onto one provider request. A new goal
// owns its first image. Otherwise the image belongs to the last tool result.
export function desktopMessages(
  {
    command,
    conversation = [],
    screen,
    newCommand,
  }: Parameters<DesktopModel>[0],
  user: (text: string, image?: Screen) => void,
  result: (assistant: unknown, receipt: string, image?: Screen) => void,
  imageLimit: number,
) {
  const n = conversation.length;
  const image = (i: number) => {
    const frame = i === n ? screen : conversation[i]?.screen;
    return i > n - imageLimit && frame?.jpeg.length ? frame : undefined;
  };
  for (const [i, turn] of conversation.entries()) {
    if (turn.command || !i) user(turn.command ?? command, image(i));
    const nextCommand = i + 1 === n ? newCommand : conversation[i + 1]?.command;
    result(
      turn.assistant,
      turn.result,
      turn.terminal || nextCommand ? undefined : image(i + 1),
    );
  }
  if (!n || newCommand) user(command, image(n));
}
