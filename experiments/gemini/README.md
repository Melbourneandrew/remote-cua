# Can Duplex react to a screen change without another prompt?

This isolated probe uses [Gemini Live Duplex 1](https://ai.google.dev/gemini-api/docs/live-api/duplex) with the [Live Interactions API](https://ai.google.dev/gemini-api/docs/live-api/live-interactions). It sends only locally synthesized speech and synthetic JPEGs. It never captures a real screen or microphone, and the click tool only checks coordinates in memory.

On macOS with Node 26, ffmpeg and the Samantha system voice, from this directory run

```sh
npm ci --ignore-scripts
npm test
npm run simulate
# With GEMINI_API_KEY or GOOGLE_API_KEY already set in this process
npm run live
# Alternatively, after building, load the ignored root file locally
node --env-file=../../.env.duplex.local dist/probe.js --live
```

The npm lockfile keeps the experimental SDK outside the product workspace. Each live invocation requests one session with storage disabled, up to 26 seconds of media and a 40 second process watchdog. Provider usage can incur charges. The command exits 2 without a key.

## What this measures

1. Send 200 ms packets of 16 kHz mono PCM, including silence, and JPEG frames no faster than once per second. Four gray squares are visible. The synthetic user asks for one click when a green square appears and an explanation afterward.
2. After the voice clip finishes, one random square turns green. The clock starts when that changed frame is submitted. The probe returns the outcome of each tool request while audio continues.
3. After the first hit, try to speak over the explanation, waiting up to three seconds for audible model output. Ask for blue and introduce a blue square in a different random location while the green one stays visible. The previous coordinate is now wrong. This is a test of spoken redirection. It cannot prove that pending actions are cancelled. The recentOutputSpeech field estimates overlap from packet amplitude and receipt time.
4. A clean pass requires both hits with zero early, invalid, duplicate or wrong calls. The afterRevealMs field measures submission to tool request, including network and inference. It excludes display sampling delay, real input injection, rendering, and confirmation. Blue timing also includes part of the spoken correction. A pass alone says nothing about speed.

For a follow-up run, predeclare a target such as 18 out of 20 clean sessions and a first-hit p95 under 1500 ms after frame submission. Include misses as timeouts. Report actual scene-change-to-click latency separately with randomized sampling phase, then repeat with small buttons in a real desktop stream before choosing the provider. A single run is a feasibility check only.

## Verification here

Type checking and offline assertions passed for JPEG generation, PCM chunk reconstruction and silence, correct hits, stale coordinates, duplicate, invalid and premature calls. The local clips lasted 5238 and 2696 ms, with the first reveal scheduled at 7000 ms. These are input fixture durations. The initial command exited 2 without a key. With a dedicated key, Google returned HTTP 402 for depleted prepaid credits before streaming began. See the subsequent live runs below.

## Simulated transport

`npm run simulate` drives the same asynchronous send and receive functions as live mode with a virtual clock. It replaces the remote service with scripted replies keyed to the submitted JPEG fixtures, including a synthetic output audio packet to exercise the overlap branch. No model, credentials or network are used by the simulation. The 400 ms and 2400 ms delays are scripted inputs and have no predictive value for Gemini latency. The local run passed with 59 input audio packets, 12 frames, both complete speech clips, and two matched tool replies with zero invalid calls.

## Live runs with a funded project

Each run lasted about 26 seconds. No real desktop or user media was involved. A hit means the probe received and scored a real function call against the synthetic target. The transcript combines input and output. Spoken claims count for zero hits. Connect times include creating the interaction.

| Run | Setup | Connect ms | Observed |
|---|---|---:|---|
| 1 | Delayed green, low | 685 | No calls |
| 2 | Same, transcripts logged | 856 | Correctly identified top right, no calls |
| 3 | Explicit tool request, delayed green, low | 857 | Correctly identified top left, no calls |
| 4 | Explicit, green visible from start, low | 641 | Said it was still waiting, no calls |
| 5 | Early coordinate control, low | 682 | No calls. Discard as a control because the requested point and random target differed and the visual prerequisite remained |
| 6 | Corrected direct coordinates, medium | 747 | Correct (250,250) at 9.484 s from stream start. Redirect at 11 s during recent output speech. No blue call before timeout |
| 7 | Explicit, delayed green, medium | 629 | Described a point inside the correct top-right target, no calls |

For runs 3, 4, 6 and 7 respectively append `--explicit`, `--explicit --visible`, `--direct` or `--explicit --medium` to the live command. Run 5 was superseded. Only the direct test reached spoken redirection. Its timestamp includes the spoken instruction. The fixture returns a hit receipt without changing the green square. For the next control, compare a visual target with a direct spoken command after reveal against a silent reveal, holding thinking level and system instructions fixed. Update the image on receipt. This small exploratory sample cannot estimate the model's general reliability.

## Freefall comparison

Compared [Freefall's adapter](https://github.com/walidboulanouar/freefall/blob/e2644207c196d70f737a4a4260e30a34baefe470/src/freefall/live/interactions.py#L339-L370) and [agent](https://github.com/walidboulanouar/freefall/blob/e2644207c196d70f737a4a4260e30a34baefe470/src/freefall/live/agent.py#L45-L71). The previous probe only recognized top-level calls. The revised decoder accepts nested step starts and string arguments, counts envelopes, and deduplicates IDs. The simulation injects a nested call followed by its replay. Three envelopes must produce exactly two receipts.

Each row uses independent synthetic sessions. Times are relative to stream start unless specified. Raw uses direct WebSocket creation with explicit 16 kHz input and a named screen stream. The SDK uses REST creation followed by connect. Audio packet timing and the synthetic desktop are ours throughout. Semantic commands are scored against the target description. No Freefall desktop, planner or grounding subsystem runs. We count any tool invocation even if scoring rejects it.

| Arguments after --live | Observation |
|---|---|
| --medium, with and without --raw and --act in all four combinations | 0/4 calls on delayed reveal. A repeat of --raw --act also had no calls. Its inspected step starts were empty and corresponding deltas carried JPEG images. |
| --medium --raw --act --after | 0 calls with speech starting 2 s after the green frame |
| --freefall alone, with --after, and with --after --short | 0/3 calls using the pinned prompt and six schemas. One delayed and two already visible. |
| --raw --direct | Called (250,250) at 11.010 s from explicit coordinates. After a spoken change to blue without coordinates, correctly called (250,750) 6.485 s after the blue frame. Both top-level calls. |

To reconstruct the Freefall declaration fixture, use a trusted checkout at e2644207c196d70f737a4a4260e30a34baefe470. Run the export without credentials in the experiment directory after building.

```sh
PYTHONPATH="$FREEFALL/src" uv run --no-project --python 3.12 --with pytest,pillow,websockets,httpx,mcp python freefall_config.py > dist/ff.json
```

One additional control used --raw --direct --short --after. The same direct system instruction and a spoken color request without coordinates yielded no call. Across these 11 sessions only the coordinate-first run produced calls. A successful second call suggests testing whether a prior successful action changes later invocation rates. It does not establish causality. Neither the earlier seven sessions nor these reruns measured a real OS click.

## Randomized coordinate tests

The model sees 800 × 800 JPEGs of four 120 × 120 squares. Off-grid centers are randomized independently of the spoken color request. Scores check integer coordinates inside the target with no snapping, DOM, OCR, separate model or spoken-text parser. The model supplies [y,x] on a 0–1000 scale to submit_point. The harness swaps axes for logging and checks coordinates in memory. Only after receiving a call does it generate a random four-digit receipt. Blue is requested only after a green hit. It appears while green remains visible.

From this directory after npm run build, the best observed configuration was

```sh
node --env-file=../../.env.duplex.local dist/probe.js --live --raw --medium --xy --point --after
```

Returned coordinates below use x,y. Times are seconds from the start of each spoken request to the function call, including the speech itself. The generated voice clips lasted 6.81 s and 2.83 s. A missed call is a timeout at session end.

| Run | Green center → returned | Time | Blue center → returned | Time |
|---|---|---:|---|---:|
| 1 | 565,820 → 565,815 | 11.250 | 495,175 → 495,175 | 9.129 |
| 2 | 340,140 → 340,140 | 10.519 | 100,225 → 100,225 | 6.295 |
| 3 | 865,875 → 865,875 | 11.737 | 705,385 → 705,385 | 8.563 |
| 4 | 705,405 → 705,405 | 11.305 | 160,120 → no call | — |

The first two plain click(x,y) trials produced no calls in 26 seconds. In two 34-second coordinate-first controls one repeated the supplied point, neither hit a randomized blue target. The first version of that control replaced the green center after layout generation, so distractor overlap was possible. It now reserves that position before placing distractors. The point variant changed the task framing, prompt, tool name, schema and receipt together. No single change can be credited yet.

Adding --brief produced two hits at medium (10.177 s and 10.350 s from request onset, 0 and 4 image pixels off center). Omitting --medium for one brief run produced no call. Replacing --after with --wait revealed green at least eight seconds into the stream after the request ended. Neither of two runs produced a call. Across the five medium sessions with targets already visible, 9 of 10 requests produced calls, all within four image pixels of center. Those five sessions combine two prompts. This is a small exploratory sample. No real desktop actions were dispatched.

Offline validation after building uses node dist/probe.js --xy --point --simulate without any credentials.

[Silent control latency study](LATENCY.md) compares speech, tool calls, and Flash-Lite across 77 command windows.
