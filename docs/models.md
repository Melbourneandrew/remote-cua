> Design notes and historical experiments. See [current architecture](architecture.md) for implementation status.

# Can a live model act again when the screen changes?

**Test Gemini Live Duplex 1 first.** Its public interface accepts continuous audio and screen frames and emits custom function calls within one interaction. The open question is whether a visual change alone reliably elicits the *next correct action*. A session that keeps talking while a planner works can look identical to the user. For this experiment the application must run no separate planner, grounding model, verifier model, scheduled response requests or synthetic user turns. Provider-internal reasoning is allowed and should be disclosed.

## Evidence as of 28 December 2026

| Precedent | What the evidence establishes | What remains open |
| --- | --- | --- |
| [OpenAI Skydive](https://openai.com/index/meet-skydive/) and [OpenAI’s demo](https://www.youtube.com/watch?v=OA4coY6IbQ4) | OpenAI describes direct voice tokens and desktop video during action execution. The demo includes gameplay, live captioning and video editing. Human pointer input takes priority. | A product reference. The launch material supplies no public contract for reproducing that control loop with an API key. |
| [GPT-Live-1.2](https://developers.openai.com/api/docs/models/gpt-live-1.2) and [delegation guide](https://developers.openai.com/api/docs/guides/live-delegation#add-images-and-visual-context) | OpenAI explicitly supports delegation triggered by a visual event while the caller is silent. This makes it a useful comparison for detecting a change. | Client delegation carries metadata without a task description or coordinates. Responses delegation can use sampled frames and call tools through another configured model. Neither backend receives the live track. A delegation event alone cannot ground an arbitrary click. |
| [Google Duplex guide](https://aistudio.google.com/docs/live-api/duplex#video-and-tools) and [official sample](https://github.com/google-gemini/gemini-live-api-examples/blob/5da38daae007198458a3185ff6194b364d2ac488/gemini-live-ephemeral-tokens-webrtc/src/liveClient.ts#L652-L751) | Google bundles a reasoning model behind the live interaction. The sample has a [one-frame-per-second sender](https://github.com/google-gemini/gemini-live-api-examples/blob/5da38daae007198458a3185ff6194b364d2ac488/gemini-live-ephemeral-tokens-webrtc/src/videoFrameSender.ts#L1-L80) and [client tools](https://github.com/google-gemini/gemini-live-api-examples/blob/5da38daae007198458a3185ff6194b364d2ac488/gemini-live-ephemeral-tokens-webrtc/src/tools.ts) including a theme change. | Google warns that calls may be skipped or delayed. A successful theme change establishes no desktop targeting accuracy. Speech interruption leaves running tools active. |
| [Inkling Interaction](https://thinkingmachines.ai/news/inkling-interaction/) | Thinking Machines shows proactive MCP robot control and, separately, a screen tutorial that detects a wrong turn. Parallel branches can call tools and merge results while the main interaction continues. | The two demonstrations do not establish a general desktop controller. At announcement the API was limited to design partners and the playground excluded MCP. |

## What the open implementations actually run

Two unrelated projects share the name Freefall.

- **[walidboulanouar/freefall](https://github.com/walidboulanouar/freefall/blob/e2644207c196d70f737a4a4260e30a34baefe470/README.md#live-mode-preview)** has the closest public adapter. Its [frame loop](https://github.com/walidboulanouar/freefall/blob/e2644207c196d70f737a4a4260e30a34baefe470/src/freefall/live/agent.py#L507-L570) coalesces changes. Its [Duplex transport](https://github.com/walidboulanouar/freefall/blob/e2644207c196d70f737a4a4260e30a34baefe470/src/freefall/live/interactions.py#L284-L371) sends JPEG frames, suppresses mid-session text on Duplex and returns tool results by call ID. Duplex is opt-in. The default is Gemini Live 1. The broader product can locate targets through accessibility or a grounding model, ask a verifier and hand work to a planner. Exclude those paths from a pixel-only test.
- **[colonelpanic8/freefall](https://github.com/colonelpanic8/freefall/blob/78d4d8f4ba85555aa2fe6c93d82a5d0c5d297171/README.md#L49-L60)** is an unofficial client for Skydive itself. Its [synthetic desktop](https://github.com/colonelpanic8/freefall/blob/78d4d8f4ba85555aa2fe6c93d82a5d0c5d297171/src/sandbox.rs#L135-L175) advances a two-button exercise after input. Borrow the fixture idea. Its undocumented service dependency precludes treating it as an independent model implementation.
- **[MiniSkydive](https://github.com/MiG-NJU/MiniSkydive/blob/6b1879aba6bfd1e5c805eb148313190ae6629417/src/skydive_agent/llm/realtime_bridge.py#L485-L518)** uses explicit response requests or completed client turns in the inspected bridge. A persistent WebSocket by itself says little about who initiates the next decision.

### Reproduced check

At the pinned Python Freefall revision above, all **21 [Duplex tests](https://github.com/walidboulanouar/freefall/blob/e2644207c196d70f737a4a4260e30a34baefe470/tests/test_live_duplex.py)** passed locally using the command below. They exercise simulated WebSocket events, silence continuity, resizing, result correlation, interruption and rejection of late calls after stop. No live model, microphone or desktop was exercised. This check provides no measured model latency or success rate.

```sh
PYTHONPATH=src uv run --no-project --python 3.12 --with pytest,pillow,websockets,httpx,mcp python -m pytest -q tests/test_live_duplex.py
```

## Proposed session contract

1. Start an explicitly enabled, visibly active session. Send the guest screen only. Use the [Google transport requirements](https://aistudio.google.com/docs/live-api/duplex#limitations) for Duplex. WebRTC handles continuous audio automatically. A direct WebSocket must maintain the audio clock with real PCM or silence every 100–500 ms during active use. Silence is billed. Stop capture and end the session on exit.
2. Give the model one short tool per primitive. Begin with a single click on a synthetic board. Use normalized coordinates relative to the transmitted image and require a short visible target label. Record a local monotonic timestamp, frame sequence, dimensions and ownership generation at send time. The latest sent frame is only an upper bound on what the model saw.
3. Only a received function call authorizes a proposed input. Validate arguments, deduplicate call IDs and dispatch at most one mutation at a time. On a resize, ownership change or stale target, decline the action. Return a receipt keyed by call ID. Distinguish delivered input from verified effect. Keep the stream moving without issuing a new prompt.
4. On stop or takeover, revoke dispatch permission synchronously, discard pending input and isolate late calls from the next session. Recheck permission immediately before delivery. If the provider cannot associate late calls with a generation, recreate the interaction on explicit resume. A local generation assigned when a call arrives cannot identify work the provider began before stop.

## Test for visual initiative

Ask once to click each newly appearing target. Give each target a fresh random label and position. After the first receipt, wait a randomized interval with the board blank before revealing the next target. Keep sending audio silence and images. The receipt must contain no future target details. Interleave blank trials and trials with a distractor. Keep the fixture oracle outside the model and dispatcher.

Report correct second and later clicks per reveal, missed reveals, blank-board calls, duplicates, and time from first transmitted frame containing the target to call arrival and input delivery. Log wrong labels and wrong positions separately. In another run, stop while a call is pending and count any later deliveries. A call generated before a reveal, an action batch, a spoken claim, or a second user prompt cannot establish visual initiative.
