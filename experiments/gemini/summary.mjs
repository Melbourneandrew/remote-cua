import { readFileSync } from "node:fs"
const entries = readFileSync(
  new URL("./timings.jsonl", import.meta.url),
  "utf8",
)
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
const median = (values) => {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b)
  return v.length
    ? Math.round(
        (v[Math.floor(v.length / 2)] + v[Math.ceil(v.length / 2) - 1]) / 2,
      )
    : null
}
// The original blank-control logger scored geometric overlap. Here success requires abstention.
for (const r of entries)
  if (r.arm === "blank") r.hit = r.reply === null && !r.extras
const summary = []
for (const [arm, rows] of Object.entries(
  Object.groupBy(entries, (r) => r.arm),
)) {
  const hits = rows.filter((r) => r.hit)
  summary.push({
    arm,
    count: rows.length,
    hits: hits.length,
    errors: rows.filter((r) => r.error).length,
    hitMs: median(hits.map((r) => r.post)),
    allResponseMs: arm === "chain" ? null : median(rows.map((r) => r.post)),
    connectMs: median(rows.map((r) => r.connect)),
    voiceMs:
      arm === "chain"
        ? null
        : median(rows.map((r) => (r.voice === null ? null : r.voice - r.clip))),
  })
}
console.table(summary)
