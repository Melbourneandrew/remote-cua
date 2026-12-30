import { parseMessage, h264Codec } from "screen-relay/protocol";

export function playback(
  canvas: HTMLCanvasElement,
  draw: (sequence: number) => void,
  fail: () => void,
) {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context || typeof VideoDecoder === "undefined") return;
  let previous = 0;
  const decoder = new VideoDecoder({
    error: fail,
    output(frame) {
      try {
        context.drawImage(frame, 0, 0);
        draw(frame.timestamp);
      } catch {
        fail();
      } finally {
        frame.close();
      }
    },
  });
  return {
    close() {
      if (decoder.state !== "closed") decoder.close();
    },
    push(raw: ArrayBuffer) {
      try {
        const f = parseMessage(raw);
        if (f.type !== "frame" || f.sequence !== ++previous) return fail();
        if (decoder.state === "unconfigured") {
          if (!f.keyframe) return fail();
          canvas.width = f.width;
          canvas.height = f.height;
          decoder.configure({
            codec: h264Codec(f.data),
            optimizeForLatency: true,
          });
        }
        // Echo each sequence through WebCodecs without comparing guest and client clocks.
        decoder.decode(
          new EncodedVideoChunk({
            type: f.keyframe ? "key" : "delta",
            timestamp: f.sequence,
            data: f.data as Uint8Array<ArrayBuffer>,
          }),
        );
      } catch {
        fail();
      }
    },
  };
}
