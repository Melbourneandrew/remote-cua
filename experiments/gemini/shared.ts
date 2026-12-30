import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import { GoogleGenAI } from "@google/genai"
import WebSocket from "ws"
export enum Wire {
  Step = "step.start",
  Create = "interaction.create",
  Ready = "interaction.created",
  Connected = "interaction.connected",
  Audio = "input.audio.append",
  Video = "input.video.append",
  Output = "output.audio.append",
  Call = "function_call",
  Transcript = "output.transcript.delta",
  Result = "function_result",
  Error = "error",
}
export enum Tool {
  Click = "click",
  Submit = "submit_point",
  Act = "act",
}
type Session = Awaited<ReturnType<GoogleGenAI["interactions"]["connect"]>>
export async function rawConnect(
  key: string,
  config: {
    api_version: string
    generation_config: object
    tools?: unknown
    system_instruction?: unknown
  },
): Promise<Transport> {
  const { api_version, ...rest } = config
  const socket = new WebSocket(
    "wss://generativelanguage.googleapis.com/v1beta/interactions/live",
    { headers: { "x-goog-api-key": key } },
  )
  const queue = new PassThrough({ objectMode: true })
  const ready = Promise.withResolvers<void>()
  socket.on("error", () => {
    ready.reject(Error("socket"))
    queue.end()
  })
  socket.on("close", () => {
    ready.reject(Error("closed"))
    queue.end()
  })
  socket.on("message", (buf) => {
    if (!Buffer.isBuffer(buf)) return
    const body = JSON.parse(buf.toString())
    for (const e of body.events ?? [body]) {
      if (e.event_type === Wire.Ready || e.event_type === Wire.Connected)
        ready.resolve()
      else if (e.event_type === Wire.Error) {
        console.log("wire error", e.error?.code)
        ready.reject(Error("setup"))
        queue.write(e)
      } else queue.write(e)
    }
  })
  socket.on("open", () =>
    socket.send(
      JSON.stringify({
        ...rest,
        event_type: Wire.Create,
        generation_config: {
          ...rest.generation_config,
          audio_config: { input_stream: "audio/pcm;rate=16000" },
        },
      }),
    ),
  )
  await ready.promise
  return {
    receive() {
      return queue[Symbol.asyncIterator]() as ReturnType<Session["receive"]>
    },
    async send(event) {
      socket.send(
        JSON.stringify({
          ...(event as object),
          ...((event as { event_type?: string }).event_type === Wire.Video
            ? { stream_id: "screen" }
            : {}),
        }),
      )
    },
    async cancel() {
      socket.close()
    },
  }
}
export type Transport = Pick<Session, "receive" | "send" | "cancel">

export function speech(text: string) {
  const dir = mkdtempSync(join(tmpdir(), "duplex-"))
  try {
    const file = join(dir, "prompt.aiff")
    execFileSync("say", ["-v", "Samantha", "-o", file, text])
    const pcm = execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-i",
      file,
      "-ar",
      "16000",
      "-ac",
      "1",
      "-f",
      "s16le",
      "-",
    ])
    assert(pcm.length > 6400 && pcm.some((b) => b !== 0))
    return pcm
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function encode(pixels: Buffer) {
  const jpeg = execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-s",
      "800x800",
      "-i",
      "-",
      "-frames:v",
      "1",
      "-c:v",
      "mjpeg",
      "-q:v",
      "3",
      "-f",
      "image2pipe",
      "-",
    ],
    { input: pixels },
  )
  assert.equal(jpeg.readUInt16BE(), 0xffd8)
  return jpeg.toString("base64")
}
