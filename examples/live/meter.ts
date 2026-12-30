// 50 ms of 16 kHz PCM per chunk. Use the signal sent to transcription,
// keeping the bars still below the noise floor.
export function level(samples: Int16Array) {
  let power = 0;
  for (const sample of samples) power += (sample / 32768) ** 2;
  return Math.min(
    1,
    Math.sqrt(
      Math.max(0, Math.sqrt(power / Math.max(1, samples.length)) - 0.009) * 7,
    ),
  );
}
export function meter(container: HTMLElement) {
  const bars = Array.from({ length: 27 }, () =>
    container.appendChild(document.createElement("i")),
  );
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const envelope = bars.map(() => 0);
  let frame = 0,
    peak = 0,
    last = 0;
  function animate(time: number) {
    if (time - last >= 32) {
      last = time;
      for (const [i, bar] of bars.entries()) {
        const d = Math.abs(i - 13);

        const strength = Math.max(0, 1 - d / 15);
        const target =
          2.8 +
          peak *
            (0.3 + 0.7 * strength) *
            (reduced.matches ? 10 : 13 + 9 * Math.cos(time * 0.023 + i * 3.6));
        const current = envelope[i] ?? 0;
        const next =
          current + (target - current) * (target > current ? 0.7 : 0.28);
        envelope[i] = next;
        bar.style.height = Math.min(31, next) + "px";
      }
      peak *= 0.72;
    }
    frame = requestAnimationFrame(animate);
  }
  return {
    start() {
      cancelAnimationFrame(frame);
      peak = 0;
      frame = requestAnimationFrame(animate);
    },
    update(chunk: ArrayBuffer) {
      peak = Math.max(peak, level(new Int16Array(chunk)));
    },
    stop() {
      cancelAnimationFrame(frame);
      envelope.fill(0);
    },
  };
}
