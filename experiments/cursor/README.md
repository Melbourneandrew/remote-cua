# Two cursors

Open /replay/ under pnpm dev. The browser keeps its normal pointer. The second pointer projects the recorded model coordinates onto a centered, contained capture. Press Escape or click to interrupt. Replay starts a new control epoch. Timing is illustrative. This tests overlay geometry and cancellation separately from a live WebRTC stream.

Rebuild from the repository root with `pnpm dlx esbuild@0.28.2 experiments/cursor/replay.js --bundle --format=esm --outfile=examples/web/public/replay/player.js`.
