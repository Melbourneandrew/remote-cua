> Historical notes. The [current design](architecture.md) supersedes the split voice and vision proposal below.

# Voice-guided computer use in one sandbox

**Decision for the first prototype** — Use a Vercel Sandbox desktop, screen-relay's viewer and SDK, a browser mic, and one long-lived Node session process. Give Grok Voice the conversation and a separate vision loop the desktop. Test whether this split feels fast enough before building a polished UI. No external messaging or live customer records are needed.

## What the precedents establish

| Precedent | Observed behavior or implementation | What to borrow |
| --- | --- | --- |
| [OpenAI Skydive design](https://openai.com/index/meet-skydive/) and [takeover behavior](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows) | Streams desktop video and voice into the model during execution. Can begin mid-utterance. Pointer activity can temporarily pause it. Stop ends the task. | Let the speaker redirect work while it runs. Give explicit takeover priority and keep it until release. A smooth viewer alone cannot reproduce the model's continuous perception. |
| Freefall [live agent](https://github.com/walidboulanouar/freefall/blob/9c899c04a16f013cac4e5ec325580dcf4c4253e4/src/freefall/live/agent.py#L344-L449), [planner](https://github.com/walidboulanouar/freefall/blob/9c899c04a16f013cac4e5ec325580dcf4c4253e4/src/freefall/brain/loop.py) | The live path varies frame cadence during speech, after actions and at idle. It tracks interrupted tool calls. The planner streams parsed commands into one ordered dispatcher. | Keep the latest observation, prioritize changes after input, and isolate input dispatch from conversation. Replace Mac-specific accessibility and input code with remote desktop tools. |
| Vercel [desktop image](https://vercel.com/changelog/stream-a-vercel-sandbox-desktop-to-your-browser-or-chat-client), [embedded viewer prototype](https://github.com/vercel-labs/screen-relay/tree/f2c87b96226d5393bf6a0cde3396f23679c4185c/examples/mcp-app), [Node SDK](https://github.com/vercel-labs/screen-relay/blob/f2c87b96226d5393bf6a0cde3396f23679c4185c/docs/content/docs/sdk.mdx) | A scoped viewer can watch a persistent controller. Takeover ends its connection. Screen-change notifications and screenshots work independently of control and the video viewer. | Start from the prebuilt desktop. Adapt the viewer example for overlays. Its internal embed hook is a prototype dependency, so pin the revision. MCP itself is optional. |
| Grok [web client example](https://docs.grok.com/cookbook/examples/voice-agent-web), [voice events](https://docs.grok.com/developers/rest-api-reference/inference/voice), [tools](https://docs.grok.com/developers/model-capabilities/audio/speech-to-speech), [image understanding](https://docs.grok.com/developers/model-capabilities/images/understanding) | Browser audio can travel through a Node WebSocket backend. Speech detection, cancellation and function calls are documented. I found no documented live desktop frame input on that voice socket. The separate inference API accepts images. | Use short voice calls to start, steer and inspect a task. Return accepted immediately for long work, resolve every call ID, and feed verified results back later. Test UI targeting accuracy independently. |
| [Gemini Live](https://ai.google.dev/gemini-api/docs/live-guide) | Accepts microphone audio and successive image frames in a live session. The guide describes a 1 fps video path. Interruption semantics differ by model. | A useful comparison if the Grok split struggles with pointing or lag. Keep the same screen-relay executor for a fair test. |

## Proposed data paths

- **Viewing.** Browser connects directly to the scoped relay viewer. Leave H.264 decoding there. Browser microphone audio goes to the voice session, separate from the guest microphone. Keep model keys and the relay host token server-side.
- **Seeing.** A Node 22+ process uses createClient().damageEvents() as a change signal. Coalesce notifications and fetch JPEG screenshots on demand. Keep one newest frame plus the frame referenced by the current utterance. Request a fresh frame on start, after an action settles, on a question and on resume. Set a bounded wait so a blinking caret or a static page cannot stall the loop. A changed rectangle alone does not establish success.
- **Pointing.** Track hover locally without sending guest input. Record pointer time, normalized position within the displayed desktop excluding letterboxing, surface dimensions and visible frame reference. On “this one”, preserve the viewed frame or capture it inside the instrumented viewer. A later server screenshot can show a different page. Recheck the target before clicking, particularly after scroll or resize.
- **Acting.** Give one dispatcher exclusive use of connect(). Acquire it before opening a control-capable viewer. Send one logical action at a time, check ownership immediately before dispatch and verify the resulting UI. Treat busy as a user-owned desktop. A lost acknowledgment leaves the outcome uncertain. Inspect before retrying.
- **Steering.** On speech onset, hold new actions and silence queued audio. A question may only need a grounded answer. A correction invalidates the previous plan. Esc, Stop or control_taken increments a session generation, clears queued work and aborts outstanding model calls. Reject late results from older generations. An input already delivered cannot be recalled. After human takeover, require release and explicit resume, reconnect and reobserve.
- **Privacy.** Takeover alone leaves screenshots available. Provide a private mode that suspends model observation, discards buffered frames and pauses recording during login. Keep the demo on synthetic data. Sandbox isolation protects the local desktop but any signed-in guest account still carries its normal permissions.

## First experiment

Preload a mock CRM, inbox and editable slide on one Linux desktop. Give Acme an old contract value and a revised offer in a more recent email. Use visible UI actions only so a successful run demonstrates computer use.

1. Say “Put Acme's renewal on the slide.” Keep typing into a local editor while the guest works.
2. Interrupt before the edit. Ask “Where did you get that number?” Require a visible source highlight and no continued editing while explaining.
3. Point at the email and say “Use this one instead.” Confirm the newer value lands on the slide. Change the email order on the next run to detect hard-coded targeting.
4. Take control mid-action, move the text, then release and resume. Confirm the agent preserves the user's layout. Repeat with a delayed model response and a disconnected viewer.

Log timestamps for speech start, dispatcher hold, end of utterance, first visible action, frame capture, verified result and takeover. Report median and p95 over repeated runs, wrong-target rate and any stale actions. Separate speech detection delay from dispatch delay. **Pass condition** — no new stale dispatch after a confirmed stop or transfer, correct source and value, and uninterrupted local typing. Measure cold boot separately.

This is a source review and proposed experiment. No live sandbox, model accuracy, timing or cost measurements have been made.
