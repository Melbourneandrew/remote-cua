// 50 ms of 16 kHz PCM per chunk. Use the signal sent to transcription,
// with a small animated baseline while the microphone is open.
export function level(samples: Int16Array) {
  let power = 0;
  for (const sample of samples) power += (sample / 32768) ** 2;
  return Math.min(
    1,
    Math.sqrt(
      Math.max(0, Math.sqrt(power / Math.max(1, samples.length)) - 0.003) * 12,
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
        const beat = 0.5 + 0.5 * Math.sin(time * 0.012 - d * 0.72);
        const strength = Math.max(0, 1 - d / 15);
        const target =
          2.8 +
          strength * (reduced.matches ? 0 : 2 + 6 * beat) +
          peak *
            (0.3 + 0.7 * strength) *
            (13 + 9 * Math.cos(time * 0.023 + i * 3.6));
        envelope[i] +=
          (target - envelope[i]) * (target > envelope[i] ? 0.7 : 0.28);
        bar.style.height = Math.min(31, envelope[i]) + "px";
      }
      peak *= 0.84;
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
