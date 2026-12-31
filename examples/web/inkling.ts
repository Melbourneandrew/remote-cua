import type { DesktopModel } from "remote-cua";
import sharp from "sharp";

// Match the act tool's 0–1000 axes. Padding or cropping would shift targets.
// Only transform the model input. The viewer shares the original FrameSource.
export function inklingDesktop(model: { propose: DesktopModel }) {
  const propose: DesktopModel = async (input) => {
    const { screen, signal } = input;
    signal.throwIfAborted();
    const jpeg = await sharp(screen.jpeg)
      .resize(1000, 1000, { fit: "fill" })
      .jpeg({ quality: 88 })
      .toBuffer();
    signal.throwIfAborted();
    return model.propose({ ...input, screen: { ...screen, jpeg } });
  };
  return { propose };
}
