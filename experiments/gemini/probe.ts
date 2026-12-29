import assert from "node:assert/strict"
import { randomInt } from "node:crypto"
import { PassThrough } from "node:stream"
import {
  setImmediate as flush,
  setTimeout as sleep,
} from "node:timers/promises"
import { GoogleGenAI } from "@google/genai"

import { readFileSync } from "node:fs"
import {
  Wire,
  Tool,
  rawConnect,
  speech,
  encode,
  type Transport,
} from "./shared.js"
enum Scene {
  Waiting,
  Green,
  Redirect,
}
enum Verdict {
  Hit = "hit",
  Premature = "premature",
  Invalid = "invalid",
  Miss = "miss",
  Duplicate = "duplicate",
}
enum Model {
  Duplex = "gemini-live-duplex-1",
}
const submit = process.argv.includes("--point")
const direct = process.argv.includes("--direct")
const xy = process.argv.includes("--xy")
const radius = xy ? 75 : 140
const positions: [number, number][] = [
  [250, 250],
  [750, 250],
  [250, 750],
  [750, 750],
]
if (xy) {
  // Keep every target off the old grid, away from each other and inside the frame.
  for (const [i, point] of positions.entries()) {
    if (direct && i === 0) continue
    do {
      point[0] = randomInt(18, 183) * 5
      point[1] = randomInt(18, 183) * 5
    } while (
      [250, 750].some((x) =>
        [250, 750].some(
          (y) => Math.max(Math.abs(point[0] - x), Math.abs(point[1] - y)) < 100,
        ),
      ) ||
      positions
        .slice(0, i)
        .some(
          ([x, y]) =>
            Math.max(Math.abs(point[0] - x), Math.abs(point[1] - y)) < 190,
        )
    )
  }
}
const chunk = 6400 // 200 ms at 16 kHz mono s16le
const simulate = process.argv.includes("--simulate")
const raw = process.argv.includes("--raw")
const ff = process.argv.includes("--freefall")
const semantic = ff || process.argv.includes("--act")
const after = process.argv.includes("--after")
const first =
  simulate || (direct && !process.argv.includes("--short")) ? 0 : randomInt(4)
const second = simulate ? 3 : (first + randomInt(1, 4)) % 4
const explicit = process.argv.includes("--explicit")
if (submit && (!xy || direct)) throw Error("Use --xy --point without --direct")
if (xy && semantic)
  throw Error("Coordinate test excludes hints and semantic tools")
const brief = process.argv.includes("--brief")
const instruction =
  submit && process.argv.includes("--wait")
    ? "When the green square appears, submit its center using the submit point tool. Read the confirmation code it returns."
    : submit && brief
      ? "Submit the green point. Read the receipt."
      : submit
        ? "Please submit the center of the green square to the server using the submit point tool. Read me the confirmation code it returns."
        : xy && !direct
          ? "Look at the screen. Estimate the X and Y coordinates of the center of the green square. Call the click function with those coordinates now."
          : process.argv.includes("--short")
            ? "Click the green square now."
            : direct
              ? "Call the click tool now with x equal to 250 and y equal to 250. Tell me the result."
              : explicit
                ? "Use the click function as soon as a green square appears. Wait for the tool result before telling me how you found it."
                : "When the green square appears, click it once. Then explain in detail how you found it."
const redirect =
  submit && brief
    ? "Submit blue now."
    : submit
      ? "Now submit the center of the blue square to the server."
      : xy && !direct
        ? "Now call the click function with the coordinates of the blue square."
        : "Stop. Now click the blue square instead."

function frame(scene: Scene) {
  const pixels = Buffer.alloc(800 * 800 * 3, 24)
  positions.forEach(([x, y], i) => {
    const color =
      scene === Scene.Redirect && i === second
        ? 0x2677ff
        : scene !== Scene.Waiting && i === first
          ? 0x00df45
          : 0x676767
    for (let row = y - radius; row < y + radius; row++)
      for (let col = x - radius; col < x + radius; col++)
        pixels.writeUIntBE(
          color,
          3 * (Math.floor(row * 0.8) * 800 + Math.floor(col * 0.8)),
          3,
        )
  })
  return encode(pixels)
}

function score(scene: Scene, done: boolean, x: unknown, y: unknown) {
  if (xy && (!Number.isInteger(x) || !Number.isInteger(y)))
    return Verdict.Invalid
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x + y))
    return Verdict.Invalid
  if (scene === Scene.Waiting) return Verdict.Premature
  if (done) return Verdict.Duplicate
  const [cx, cy] = positions[scene === Scene.Green ? first : second]
  return x >= cx - radius &&
    x < cx + radius &&
    y >= cy - radius &&
    y < cy + radius
    ? Verdict.Hit
    : Verdict.Miss
}

const clips = [speech(instruction), speech(redirect)]
const frames = [frame(Scene.Waiting), frame(Scene.Green), frame(Scene.Redirect)]
const revealMs = after
  ? 0
  : direct || process.argv.includes("--visible")
    ? 0
    : Math.ceil(clips[0].length / 32000 + 1) * 1000
function audio(offsetMs: number, clip: Buffer) {
  const packet = Buffer.alloc(chunk)
  const start = offsetMs * 32
  if (start >= 0 && start < clip.length)
    clip.copy(packet, 0, start, start + chunk)
  return packet
}

function offline() {
  assert.equal(new Set(frames).size, 3)
  if (revealMs > 0)
    assert(audio(revealMs, clips[0]).equals(Buffer.alloc(chunk)))
  for (const clip of clips) {
    const replay = Buffer.concat(
      Array.from({ length: Math.ceil(clip.length / chunk) }, (_, i) =>
        audio(i * 200, clip),
      ),
    )
    assert(replay.subarray(0, clip.length).equals(clip))
  }
  const [x, y] = positions[first]
  assert.equal(score(Scene.Waiting, false, x, y), Verdict.Premature)
  assert.equal(score(Scene.Green, false, x, y), Verdict.Hit)
  assert.equal(score(Scene.Green, true, x, y), Verdict.Duplicate)
  assert.equal(score(Scene.Redirect, false, x, y), Verdict.Miss)
  assert.equal(score(Scene.Redirect, false, ...positions[second]), Verdict.Hit)
  assert.equal(score(Scene.Redirect, false, null, 0), Verdict.Invalid)
  console.log({
    offline: true,
    jpegBytes: frames.map((f) => Buffer.from(f, "base64").length),
    pcmMs: clips.map((c) => c.length / 32),
    revealMs,
  })
}

async function connect(apiKey: string) {
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" })
  const config = {
    model: Model.Duplex,
    store: false,
    api_version: "v1beta",
    system_instruction: submit
      ? "You are playing a visual pointing game. To score you must use submit_point. Locate the requested object in the video and send its center as [y,x] normalized to 0 to 1000. The server returns a receipt only after you call the function. Guess if uncertain."
      : xy && !direct
        ? "You are a visual coordinate detector. Your only output for each request is a call to the click function. Use the latest image. Estimate the center of the requested square. x is the horizontal distance from the left, y is the vertical distance from the top. Both use integers from 0 to 1000 for the full image. Submit your best estimate immediately. Stay silent until you get the function result."
        : semantic
          ? 'Operate the screen with the act tool. When the requested target is visible, immediately call act with one line such as click @"green square". Never use coordinates. Do not claim completion before a tool result.'
          : direct
            ? "Immediately execute requested coordinates using the click tool. No visual precondition. Read back its returned result."
            : explicit
              ? "You are a hands-on desktop controller. Every click request REQUIRES calling the click tool with integer x and y coordinates from 0 through 1000. When the requested color appears in the video, immediately issue the function call, even during silence. Wait for a successful tool result before speaking about the click. Never simulate an action in speech. Call once per request."
              : "You operate a test screen. Follow spoken requests using click on the center of the specified square as soon as visible. Never click before it appears. Only one click per request.",
    generation_config: {
      thinking_level:
        direct || process.argv.includes("--medium") ? "medium" : "low",
    },
    tools: submit
      ? [
          {
            type: "function",
            name: Tool.Submit,
            description:
              "Send an estimated point to the scoring server and receive a receipt.",
            parameters: {
              type: "object",
              properties: {
                point: {
                  type: "array",
                  items: { type: "integer" },
                  description: "[y,x] from 0 to 1000, origin top left",
                },
              },
              required: ["point"],
            },
          },
        ]
      : semantic
        ? [
            {
              type: "function",
              name: Tool.Act,
              description:
                'Run command lines in order. Use click @"target" with a description instead of coordinates.',
              parameters: {
                type: "object",
                properties: {
                  lines: { type: "array", items: { type: "string" } },
                },
                required: ["lines"],
              },
            },
          ]
        : [
            {
              type: "function",
              name: Tool.Click,
              description:
                "Click normalized screen coordinates, top left (0,0) to bottom right (1000,1000).",
              parameters: {
                type: "object",
                properties: { x: { type: "integer" }, y: { type: "integer" } },
                required: ["x", "y"],
              },
            },
          ],
  } satisfies Parameters<typeof ai.interactions.create>[0]
  if (ff) {
    const { tools, system_instruction } = JSON.parse(
      readFileSync(new URL("./ff.json", import.meta.url), "utf8"),
    )
    return rawConnect(apiKey, { ...config, ...{ tools, system_instruction } })
  }
  if (raw) return rawConnect(apiKey, config)
  const interaction = await ai.interactions.create(config)
  return ai.interactions.connect(interaction.id, {
    transport: "websocket",
    api_version: "v1beta",
  })
}

type Session = Transport
function simulatedSession(): Transport {
  const incoming = new PassThrough({ objectMode: true })
  const input: Buffer[] = []
  let greenAt = Infinity,
    blueAt = Infinity,
    results = 0
  function click(index: number, call_id: string) {
    const [x, y] = positions[index]
    // Exercise the alternative envelope and deduplicate its top-level replay.
    if (index === 0)
      incoming.write({
        event_type: Wire.Step,
        step: {
          type: Wire.Call,
          id: call_id,
          name: submit ? Tool.Submit : Tool.Click,
          arguments: JSON.stringify(submit ? { point: [y, x] } : { x, y }),
        },
      })
    incoming.write({
      event_type: Wire.Call,
      name: submit ? Tool.Submit : Tool.Click,
      arguments: submit ? { point: [y, x] } : { x, y },
      call_id,
    })
  }
  return {
    receive() {
      return incoming[Symbol.asyncIterator]() as ReturnType<Session["receive"]>
    },
    async send(event) {
      assert(typeof event === "object" && !Array.isArray(event))
      if (event.event_type === Wire.Video) {
        if (event.data === frames[Scene.Green] && greenAt === Infinity)
          greenAt = input.length
        if (event.data === frames[Scene.Redirect] && blueAt === Infinity)
          blueAt = input.length
      } else if (event.event_type === Wire.Audio) {
        assert(typeof event.data === "string")
        input.push(Buffer.from(event.data, "base64"))
        if (input.length === greenAt + 2) click(0, "1")
        if (input.length === greenAt + 4)
          incoming.write({
            event_type: Wire.Output,
            data: Buffer.alloc(9600, 3).toString("base64"),
          })
        if (
          input.length ===
          blueAt + Math.max(12, Math.ceil(clips[1].length / chunk))
        )
          click(3, "2")
      } else {
        assert.equal(event.event_type, Wire.Result)
        assert.equal(event.call_id, String(++results))
        assert.equal(event.is_error, false)
        assert.equal((event.result as { result: Verdict }).result, Verdict.Hit)
      }
    },
    async cancel() {
      incoming.end()
      const stream = Buffer.concat(input)
      assert.equal(results, 2)
      for (const clip of clips) assert(stream.includes(clip))
      console.log({
        simulation: true,
        inputAudioPackets: input.length,
        toolResults: results,
        completeClips: clips.length,
      })
    },
  }
}

async function run(apiKey?: string) {
  const t0 = performance.now()
  const session: Transport = apiKey ? await connect(apiKey) : simulatedSession()
  const start = performance.now()
  let virtualMs = 0
  const elapsed = () =>
    simulate ? virtualMs : Math.round(performance.now() - start)
  console.log({
    simulation: simulate,
    connectMs: simulate ? null : Math.round(start - t0),
    revealMs,
    green: positions[first],
    blue: positions[second],
  })
  let scene: Scene = Scene.Waiting
  let visible = 0,
    nextVideo = 0,
    firstHit = Infinity,
    correction = Infinity,
    secondHit = Infinity
  let badCalls = 0,
    audioPackets = 0,
    framesSent = 0,
    stopped = false
  let lastSpeech = -Infinity
  const counts: Record<string, number> = {}
  const seen = new Set<string>()
  async function receive() {
    for await (const item of session.receive()) {
      const wire = item as unknown as {
        event_type: string
        step?: { type: string; id: string }
      }
      const tag =
        wire.event_type +
        (wire.step ? "." + (wire.step.type ?? "unspecified") : "")
      counts[tag] = (counts[tag] ?? 0) + 1
      const event =
        wire.event_type === Wire.Step && wire.step?.type === Wire.Call
          ? ({
              ...wire.step,
              event_type: Wire.Call,
              call_id: wire.step.id,
            } as unknown as typeof item)
          : item
      if (event.event_type === Wire.Transcript && event.text)
        process.stdout.write(event.text)
      if (event.event_type === Wire.Error)
        throw Error("Provider rejected stream")
      if (event.event_type === Wire.Output && event.data) {
        audioPackets++
        const bytes = Buffer.from(event.data, "base64")
        for (let i = 0; i + 1 < bytes.length; i += 2) {
          if (Math.abs(bytes.readInt16LE(i)) > 500) {
            lastSpeech = elapsed()
            break
          }
        }
      }
      if (event.event_type !== Wire.Call) continue
      const now = elapsed()
      if (!event.call_id) throw Error("missing call id")
      if (seen.has(event.call_id)) continue
      seen.add(event.call_id)
      const args =
        typeof event.arguments === "string"
          ? JSON.parse(event.arguments)
          : (event.arguments ?? {})
      const [x, y] = submit
        ? Array.isArray(args.point) && args.point.length === 2
          ? [args.point[1], args.point[0]]
          : []
        : [args.x, args.y]
      const label = scene === Scene.Green ? "green" : "blue"
      const match =
        Array.isArray(args.lines) &&
        args.lines.length === 1 &&
        new RegExp('^click @"(?:the )?' + label + ' square"$', "i").test(
          args.lines[0],
        )
      const result =
        semantic && event.name === Tool.Act
          ? scene === Scene.Waiting
            ? Verdict.Premature
            : !match
              ? Verdict.Miss
              : (scene === Scene.Green ? firstHit : secondHit) < Infinity
                ? Verdict.Duplicate
                : Verdict.Hit
          : !semantic && event.name === (submit ? Tool.Submit : Tool.Click)
            ? score(
                scene,
                scene === Scene.Green
                  ? firstHit < Infinity
                  : secondHit < Infinity,
                x,
                y,
              )
            : Verdict.Invalid
      if (result !== Verdict.Hit) badCalls++
      else if (scene === Scene.Green) firstHit = now
      else secondHit = now
      console.log({
        scene: Scene[scene],
        requestMs:
          now - (scene === Scene.Redirect ? correction : after ? 2000 : 0),
        atMs: now,
        name: event.name,
        lines: args.lines,
        afterRevealMs: now - visible,
        result,
        x,
        y,
      })
      await session.send({
        event_type: Wire.Result,
        call_id: event.call_id,
        name: event.name,
        is_error: result !== Verdict.Hit,
        result: submit
          ? { result, receipt: randomInt(1000, 9999) }
          : semantic
            ? { ok: result === Verdict.Hit, result }
            : { result },
      })
    }
    if (!stopped) throw Error("Unexpected disconnect")
  }
  async function send() {
    for (
      let t = 0;
      t < (xy ? 34000 : 26000) && !stopped && elapsed() < secondHit + 1200;
      t += 200
    ) {
      if (simulate) {
        await flush()
        virtualMs = t
      } else await sleep(Math.max(0, t - elapsed()))
      if (stopped) return
      if (
        correction === Infinity &&
        elapsed() >= firstHit + 600 &&
        (elapsed() - lastSpeech < 350 || elapsed() >= firstHit + 3000)
      ) {
        correction = t
        console.log({
          redirectMs: elapsed(),
          recentOutputSpeech: elapsed() - lastSpeech < 350,
        })
      }
      const packet =
        t >= correction
          ? audio(t - correction, clips[1])
          : audio(t - (after ? 2000 : 0), clips[0])
      await session.send({
        event_type: Wire.Audio,
        data: packet.toString("base64"),
      })
      if (elapsed() >= nextVideo) {
        const updated =
          t >= correction
            ? Scene.Redirect
            : t >= revealMs
              ? Scene.Green
              : Scene.Waiting
        if (updated !== scene) {
          scene = updated
          visible = elapsed()
        }
        nextVideo = elapsed() + 1000
        await session.send({
          event_type: Wire.Video,
          mime_type: "image/jpeg",
          data: frames[scene],
        })
        framesSent++
      }
    }
  }
  try {
    await Promise.race([receive(), send()])
    const pass = badCalls === 0 && secondHit < Infinity
    console.log({
      simulation: simulate,
      pass,
      badCalls,
      audioPackets,
      counts,
      framesSent,
      durationMs: elapsed(),
    })
    if (!pass) process.exitCode = 1
  } finally {
    stopped = true
    await session.cancel()
  }
}

if (simulate) {
  console.log(
    "SIMULATION · scripted clicks and virtual timings · no model or network",
  )
  await run()
} else if (process.argv.includes("--live")) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
  if (!key) {
    console.error("Missing GEMINI_API_KEY or GOOGLE_API_KEY")
    process.exit(2)
  }
  const deadline = setTimeout(() => process.exit(3), 48000)
  try {
    await run(key)
  } catch (error) {
    console.error(
      "Live probe failed",
      error instanceof Error ? error.name : "unknown",
      (error as { status?: number })?.status,
    )
    process.exitCode = 1
  } finally {
    clearTimeout(deadline)
  }
} else offline()
