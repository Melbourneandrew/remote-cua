# Two cursors

Run python3 -m http.server 8745 --directory experiments/cursor/fixture --bind 127.0.0.1 from the root. The browser keeps its normal pointer. The second pointer projects the recorded model coordinates onto a centered, contained capture. Press Escape or click to interrupt. Replay starts a new control epoch. Timing is illustrative. This tests overlay geometry and cancellation separately from a live WebRTC stream.

Rebuild from the repository root with `pnpm dlx esbuild@0.28.2 experiments/cursor/replay.js --bundle --format=esm --outfile=experiments/cursor/fixture/player.js`.
