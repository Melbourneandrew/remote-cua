# Silent computer use · latency experiment

**Decision.** Keep microphone input and a visible cursor. Discard generated audio at the service. Benchmark a single Flash-Lite request at the end of a spoken command for the demo. Keep its output as a proposed point on a synthetic surface. A separate stop path, current screen validation and an independent check of user intent are necessary before sending real clicks. Duplex remains the candidate for continuous observation. This test gives no evidence of reliable self-initiated multi-step action.

## Measurements

[Raw records](timings.jsonl) include 77 request windows, including ten in one persistent session. All tests used locally synthesized English, a synthetic JPEG when applicable, and an in-memory scorer. No live VM, real desktop, microphone capture, speech playback or external input delivery. A successful point lands inside a 120 × 120 px square on an 800 × 800 image. The broker receives normalized coordinates on a 0–1000 scale. The reference point sequence is fixed across conditions.

For Duplex, post-speech delay runs from the scheduled end of the audio file to the first unique matching function call. Input was paced in 200 ms chunks. This includes any trailing silence in the file. For Flash-Lite, time runs from sending a complete WAV and JPEG to receipt of the response. A real client must add end-of-speech detection, capture and input delivery. Median times below are for successful trials only. Failure rates matter more than small timing differences. Shared network load, concurrent Duplex sessions, prompt length and small samples limit comparisons.

| Duplex condition | Hits | Median seconds |
| --- | ---: | ---: |
| Audio only, user supplies y=300 and x=700 | 2/2 | 3.27 |
| Same spoken numbers with video | 2/2 | 4.04 |
| Infer target visually, raw WebSocket, medium | 3/3 | 4.06 |
| Same, low | 3/3 | 3.21 |
| Same as medium, SDK | 2/3 | 3.81 |
| Rename submit_point to click in tool and request | 2/2 | 3.54 |
| Separate x and y arguments | 2/2 | 4.06 |
| Add a silence instruction while still asking for a receipt | 2/2 | 4.15 |
| Omit spoken request to read the receipt | 0/3 | — |
| Plain click command, silent instruction, low and medium | 0/6 | — |

The receipt **request** was the strongest signal. Both arms declared a tool that returns a receipt. Only the audio changed, from 6.81 s to 4.29 s when the final sentence was dropped. Neither the name nor argument layout appears essential. This does not isolate duration from wording. A receipt generated after an action cannot cause the first invocation.

In the medium baseline, first nonquiet output audio arrived a median 913 ms after the clip. The tool arrived at 4,060 ms. Audio amplitude is a proxy for speech, and can include previous output in a persistent session. No API signal exposed the exact time of recognition or the reasoning model's internal start time. Acknowledgement time measures local send completion only. Connection setup (667 ms raw, 798 ms SDK median) occurred before the timed command. The [Duplex guide](https://ai.google.dev/gemini-api/docs/live-api/duplex#async-tools) describes asynchronous tool use by a bundled reasoning model. The public setting controls reasoning depth. It does not expose a second model ID. [LiveKit](https://docs.livekit.io/agents/models/realtime/) can orchestrate alternate models and media transport.

## Continuous session

The same spoken request was repeated over ten successive targets, with a 20 s window including 2 s of lead-in. The first hit. The second timed out. The next eight returned the **previous** target. We advanced on timeout and scored by arrival window, so this cannot distinguish delayed earlier requests from stale perception. Negative post times are invalid for latency inference. A timeout must invalidate the producer before continuing. Never replay these proposals.

## Turn-based control

[Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite) with minimal thinking. Each request is independent.

| Output | Clicks correct | Successful median | Control behavior |
| --- | ---: | ---: | --- |
| Required function with full receipt prompt | 10/10 | 1.82 s | Requires a call, unsuitable for general listening |
| Automatic function with plain command | 8/10 | 1.31 s | Returned two points for three explicit no-click requests |
| Structured transcript and optional point | 10/10 | 1.35 s | Abstained on 3/3 no-click requests, proposed green on 3/3 absent orange targets |

On the missing-target trials the returned transcript itself said green. Do not use that same response to independently confirm what the user said. Control scoring in summary.mjs treats no point as success for blank trials. The initial blank logger's hit field records geometric overlap. The updated logger scores abstention.

## Reproduce

Run from experiments/gemini on macOS with Node 26, ffmpeg and the Samantha voice. Read existing results with `node summary.mjs`. The following commands generate new billable samples. Reruns append to reruns.jsonl and leave the original log intact.

```sh
npm ci --ignore-scripts
npm run build
node --env-file=../../.env.duplex.local dist/bench.js chain:0 base:1 low:1 sdk:1 audio:1 given:1 noReceipt:1 schema:1 name:1 silent:1 sdk:2 base:2 low:2 given:2 audio:2 silent:2 name:2 schema:2 noReceipt:2
node --env-file=../../.env.duplex.local dist/bench.js quiet:1 quietLow:1 base:3 noReceipt:3 quietLow:2 quiet:2 low:3 sdk:3 quiet:3 quietLow:3
node --env-file=../../.env.duplex.local dist/bench.js turn:{1..9} turn:0
node --env-file=../../.env.duplex.local dist/bench.js natural:{1..9} natural:0 blank:{1..3}
node --env-file=../../.env.duplex.local dist/bench.js json:0 json:1 stop:1 absent:1 json:2 json:3 stop:2 absent:2 json:4 json:5 json:6 stop:3 absent:3 json:7 json:8 json:9
```
