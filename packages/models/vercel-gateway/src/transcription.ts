import type { TranscriptionStreamPart } from "ai";
enum Wire {
  Partial = "transcript-partial",
  Final = "transcript-final",
  Error = "error",
}
// Drain independently of inference so a final never gets stamped with a later frame.
/** Read Gateway transcription events and emit nonempty final transcripts with the current frame revision. Partial text goes only to the caption callback. */
export function commandsFrom(
  parts: AsyncIterable<TranscriptionStreamPart>,
  frame: () => number | undefined,
  onPartial?: (text: string) => void,
) {
  return new ReadableStream<{ text: string; frameId: number }>({
    async start(out) {
      for await (const part of parts) {
        if (part.type === Wire.Error) throw part.error;
        if (part.type === Wire.Partial && part.text.trim())
          onPartial?.(part.text);
        if (part.type !== Wire.Final || !part.text.trim()) continue;
        const frameId = frame();
        if (frameId === undefined) continue;
        out.enqueue({ text: part.text, frameId });
      }
      out.close();
    },
  });
}
