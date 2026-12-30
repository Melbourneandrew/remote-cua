import {
  Wire,
  Tool,
  rawConnect,
  speech,
  encode,
  type Transport,
} from "./shared.js"
import {
  GoogleGenAI,
  ThinkingLevel,
  FunctionCallingConfigMode,
} from "@google/genai"
import { setTimeout as sleep } from "node:timers/promises"
import { appendFileSync } from "node:fs"
import { randomInt } from "node:crypto"

enum Arm {
  Base = "base",
  Low = "low",
  Audio = "audio",
  Given = "given",
  Sdk = "sdk",
  Chain = "chain",
  NoReceipt = "noReceipt",
  Name = "name",
  Schema = "schema",
  Silent = "silent",
  Turn = "turn",
  Natural = "natural",
  Quiet = "quiet",
  QuietLow = "quietLow",
  Blank = "blank",
  Json = "json",
  Stop = "stop",
  Absent = "absent",
}
enum Level {
  Low = "low",
  Medium = "medium",
}
const key = process.env.GEMINI_API_KEY
if (!key) throw Error("Missing key")
const ai = new GoogleGenAI({ apiKey: key, apiVersion: "v1beta" })
const now = () => Math.round(performance.now())
const say = speech(
  "Please submit the center of the green square to the server using the submit point tool. Read me the confirmation code it returns.",
)
const given = speech(
  "Please submit the point at Y three hundred and X seven hundred to the server. Read me the confirmation code it returns.",
)
const natural = speech("Click the green square.")
const blank = speech("What color is the square? Don't click anything.")
const absent = speech("Click the orange square.")
const plain = speech(
  "Please submit the center of the green square to the server using the submit point tool.",
)
const renamed = speech(
  "Please submit the center of the green square to the server using the click tool. Read me the confirmation code it returns.",
)
const targets = [
  [700, 300],
  [180, 750],
  [825, 655],
  [365, 155],
  [410, 565],
  [175, 265],
  [690, 825],
  [380, 810],
  [840, 170],
  [590, 395],
]
const images = targets.map(([x, y]) => {
  const p = Buffer.alloc(800 * 800 * 3, 24)
  for (const [u, v] of [
    [x, y],
    [500, 500],
    [150, 150],
    [850, 850],
  ]) {
    if (u !== x && Math.max(Math.abs(u - x), Math.abs(v - y)) < 165) continue
    for (let j = (v - 75) * 0.8; j < (v + 75) * 0.8; j++)
      for (let i = (u - 75) * 0.8; i < (u + 75) * 0.8; i++)
        p.writeUIntBE(u === x ? 0x00df45 : 0x676767, (800 * j + i) * 3, 3)
  }
  return encode(p)
})
function setup(arm: Arm) {
  const supplied = arm === Arm.Audio || arm === Arm.Given
  const quiet = [Arm.Quiet, Arm.QuietLow, Arm.Natural, Arm.Blank].includes(arm)
  const clip =
    arm === Arm.Blank
      ? blank
      : quiet
        ? natural
        : supplied
          ? given
          : arm === Arm.NoReceipt
            ? plain
            : arm === Arm.Name
              ? renamed
              : say
  const name = arm === Arm.Name ? Tool.Click : Tool.Submit
  const schema = arm === Arm.Schema
  const config = {
    model: "gemini-live-duplex-1",
    api_version: "v1beta",
    store: false,
    system_instruction: quiet
      ? "Silently operate a desktop. For a click command call submit_point once with the center of the requested target as [y,x] normalized to 0 to 1000. If no click is requested or the target is absent, do nothing. Do not speak."
      : "You are playing a visual pointing game. To score you must use " +
        name +
        ". " +
        (supplied
          ? "Use the spoken coordinates."
          : "Locate the requested object in the video and send its center as " +
            (schema ? "separate y and x fields" : "[y,x]") +
            " normalized to 0 to 1000.") +
        " The server returns a receipt only after you call the function. Guess if uncertain." +
        (arm === Arm.Silent ? " Remain silent. Only send function calls." : ""),
    generation_config: {
      thinking_level:
        arm === Arm.Low || arm === Arm.QuietLow ? Level.Low : Level.Medium,
      audio_config: { input_stream: "audio/pcm;rate=16000" },
    },
    tools: [
      {
        type: "function",
        name,
        description: quiet
          ? "Click the point on the current desktop."
          : "Send an estimated point to the scoring server and receive a receipt.",
        parameters: {
          type: "object",
          properties: schema
            ? { y: { type: "integer" }, x: { type: "integer" } }
            : {
                point: {
                  type: "array",
                  items: { type: "integer" },
                  description: "[y,x] from 0 to 1000, origin top left",
                },
              },
          required: schema ? ["y", "x"] : ["point"],
        },
      },
    ],
  } as const
  return { config, clip, name, schema }
}
const log = (row: object) => {
  console.log(JSON.stringify(row))
  appendFileSync("reruns.jsonl", JSON.stringify(row) + "\n")
}
async function turn(rep: number, arm: Arm) {
  const { config, clip } = setup(arm)
  const t = now()
  if ([Arm.Json, Arm.Stop, Arm.Absent].includes(arm)) {
    const sample =
      arm === Arm.Json ? natural : arm === Arm.Stop ? blank : absent
    const reply = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: images[rep] } },
            { inlineData: { mimeType: "audio/wav", data: wav(sample) } },
          ],
        },
      ],
      config: {
        systemInstruction:
          "Transcribe the spoken words faithfully first. Only if the speaker explicitly requests a click and the exact target exists, give its center [y,x] normalized to 0..1000. Otherwise return an empty point array, including for negations, questions, cancellations or absent targets.",
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: "application/json",
        responseJsonSchema: {
          type: "object",
          properties: {
            transcript: { type: "string" },
            point: { type: "array", items: { type: "integer" } },
          },
          required: ["transcript", "point"],
        },
      },
    })
    const post = now() - t
    const { point, transcript } = JSON.parse(reply.text ?? "{}")
    const [x, y] = targets[rep]
    const hit =
      arm === Arm.Json
        ? Array.isArray(point) &&
          point.length === 2 &&
          point.every(Number.isInteger) &&
          Math.abs(point[1] - x) < 75 &&
          Math.abs(point[0] - y) < 75
        : Array.isArray(point) && point.length === 0
    log({
      arm,
      rep,
      target: [x, y],
      reply: point?.length ? [point[1], point[0]] : null,
      hit,
      transcript,
      post,
    })
    return
  }
  const res = await ai.models.generateContent({
    model: "gemini-3.1-flash-lite",
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "image/jpeg", data: images[rep] } },
          { inlineData: { mimeType: "audio/wav", data: wav(clip) } },
        ],
      },
    ],
    config: {
      systemInstruction: config.system_instruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      tools: [
        {
          functionDeclarations: [
            {
              name: Tool.Submit,
              description: config.tools[0].description,
              parametersJsonSchema: config.tools[0].parameters,
            },
          ],
        },
      ],
      toolConfig: {
        functionCallingConfig: {
          mode:
            arm === Arm.Turn
              ? FunctionCallingConfigMode.ANY
              : FunctionCallingConfigMode.AUTO,
        },
      },
    },
  })
  const post = now() - t
  const c = res.functionCalls?.[0],
    args = c?.args?.point
  const [x, y] = targets[rep]
  const reply =
    Array.isArray(args) && args.length === 2 ? [args[1], args[0]] : null
  const hit =
    arm === Arm.Blank
      ? !c
      : c?.name === Tool.Submit &&
        reply !== null &&
        reply.every(Number.isInteger) &&
        reply[0] >= x - 75 &&
        reply[0] < x + 75 &&
        reply[1] >= y - 75 &&
        reply[1] < y + 75
  log({
    arm,
    rep,
    target: [x, y],
    reply,
    hit,
    post,
    extras: Math.max(0, (res.functionCalls?.length ?? 0) - 1),
  })
}
function wav(b: Buffer) {
  const h = Buffer.alloc(44)
  h.write("RIFF")
  h.writeUInt32LE(36 + b.length, 4)
  h.write("WAVEfmt ", 8)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(16000, 24)
  h.writeUInt32LE(32000, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write("data", 36)
  h.writeUInt32LE(b.length, 40)
  return Buffer.concat([h, b]).toString("base64")
}

async function run(arm: Arm, rep: number) {
  if (
    [Arm.Turn, Arm.Natural, Arm.Blank, Arm.Json, Arm.Stop, Arm.Absent].includes(
      arm,
    )
  )
    return turn(rep, arm)
  const { config, clip, name, schema } = setup(arm)
  const begin = now()
  let session: Transport
  if (arm === Arm.Sdk) {
    const interaction = await ai.interactions.create(
      JSON.parse(JSON.stringify(config)),
    )
    session = await ai.interactions.connect(interaction.id, {
      transport: "websocket",
      api_version: "v1beta",
    })
  } else session = await rawConnect(key!, config)
  const connect = now() - begin
  let start = 0,
    voice = 0,
    call = 0,
    ack = 0,
    sent = 0,
    reply: unknown,
    extras = 0,
    closed = false
  const seen = new Set<string>()
  const reader = (async () => {
    for await (const event of session.receive()) {
      const e = event as {
        event_type: string
        data: string
        step?: {
          type: string
          call_id?: string
          id?: string
          name?: string
          arguments?: unknown
        }
        call_id?: string
        id?: string
        name?: string
        arguments?: unknown
      }
      if (e.event_type === Wire.Error) throw Error("stream")
      if (e.event_type === Wire.Output && !voice && start && now() >= start) {
        const b = Buffer.from(e.data, "base64")
        for (let j = 0; j + 1 < b.length; j += 2)
          if (Math.abs(b.readInt16LE(j)) > 500) {
            voice = now()
            break
          }
      }
      const c =
        e.event_type === Wire.Call
          ? e
          : e.event_type === Wire.Step && e.step?.type === Wire.Call
            ? e.step
            : null
      if (!c) continue
      const id = c.call_id ?? c.id
      if (!id || seen.has(id)) continue
      seen.add(id)
      const t = now(),
        args =
          typeof c.arguments === "string"
            ? JSON.parse(c.arguments)
            : c.arguments
      const valid = !call && t >= start && start > 0 && c.name === name
      if (valid) {
        call = t
        reply = schema
          ? [args?.x, args?.y]
          : Array.isArray(args?.point) && args.point.length === 2
            ? [args.point[1], args.point[0]]
            : null
      } else extras++
      await session.send({
        event_type: Wire.Result,
        call_id: id,
        name: c.name,
        result: { receipt: randomInt(1000, 9999) },
      })
      if (valid) ack = now()
    }
  })()
    .catch(() => {})
    .finally(() => {
      closed = true
    })
  try {
    for (let n = 0; n < (arm === Arm.Chain ? 10 : 1); n++) {
      const index =
        arm === Arm.Chain ? n : arm === Arm.Audio || arm === Arm.Given ? 0 : rep
      const [x, y] = targets[index]
      const base = now()
      start = base + 2000
      voice = call = ack = sent = extras = 0
      reply = null
      let last = 0
      for (let t = 0; t < 20000; t += 200) {
        await sleep(Math.max(0, base + t - now()))
        if (closed) throw Error("closed")
        if (call && ack && now() > call + 800 && t >= 2000 + clip.length / 32)
          break
        const packet = Buffer.alloc(6400),
          offset = (t - 2000) * 32
        if (offset >= 0 && offset < clip.length) {
          clip.copy(packet, 0, offset, offset + 6400)
          sent = now()
        }
        await session.send({
          event_type: Wire.Audio,
          data: packet.toString("base64"),
        })
        if (arm !== Arm.Audio && (!last || now() - last >= 1000)) {
          last = now()
          await session.send({
            event_type: Wire.Video,
            mime_type: "image/jpeg",
            stream_id: "screen",
            data: images[index],
          })
        }
      }
      const hit =
        Array.isArray(reply) &&
        reply.every(Number.isInteger) &&
        reply[0] >= x - 75 &&
        reply[0] < x + 75 &&
        reply[1] >= y - 75 &&
        reply[1] < y + 75
      log({
        arm,
        rep,
        n,
        connect,
        target: [x, y],
        reply,
        hit,
        extras,
        clip: Math.round(clip.length / 32),
        voice: voice ? voice - start : null,
        call: call ? call - start : null,
        post: call ? Math.round(call - start - clip.length / 32) : null,
        lastPacket: call && sent <= call ? call - sent : null,
        ack: ack ? ack - call : null,
      })
    }
  } finally {
    await session.cancel()
    void reader
  }
}
const jobs = process.argv.slice(2).map((s) => {
  const [arm, rep] = s.split(":")
  if (!Object.values(Arm).includes(arm as Arm)) throw Error("arm")
  return [arm as Arm, Number(rep)] as const
})
async function worker() {
  while (jobs.length) {
    const job = jobs.shift()!
    try {
      await run(...job)
    } catch (e) {
      log({
        arm: job[0],
        rep: job[1],
        error: (e as Error).name,
        status: (e as { status?: number }).status,
      })
    }
  }
}
await Promise.all(
  Array.from(
    {
      length: jobs.every(([arm]) =>
        [
          Arm.Turn,
          Arm.Natural,
          Arm.Blank,
          Arm.Json,
          Arm.Stop,
          Arm.Absent,
        ].includes(arm),
      )
        ? 1
        : 4,
    },
    worker,
  ),
)
