// packages/core/src/index.ts
function project(x, y, w, h, boxW, boxH) {
  if (![w, h, boxW, boxH].every((v) => Number.isFinite(v) && v > 0) || ![x, y].every((v) => v >= 0 && v <= 1))
    throw new RangeError();
  const s = Math.min(boxW / w, boxH / h);
  return {
    left: (boxW - w * s) / 2 + x * w * s,
    top: (boxH - h * s) / 2 + y * h * s
  };
}

// packages/core/src/browser/index.ts
function bindCursor(surface, pointer2, width, height, interrupt) {
  let epoch2 = -1;
  let latest;
  let active = false;
  pointer2.style.pointerEvents = "none";
  function clear() {
    pointer2.hidden = true;
    active = false;
    latest = void 0;
  }
  clear();
  function paint(previous) {
    if (!latest || !surface.clientWidth || !surface.clientHeight) return;
    const { left, top } = project(
      latest.x,
      latest.y,
      width,
      height,
      surface.clientWidth,
      surface.clientHeight
    );
    const dx = latest.x - (previous?.x ?? 0.5);
    const dy = latest.y - (previous?.y ?? 0.5);
    const scale = Math.min(
      surface.clientWidth / width,
      surface.clientHeight / height
    );
    const distance = Math.hypot(dx * width, dy * height) * scale;
    const duration = Math.min(260, Math.round(10 * Math.sqrt(distance)));
    pointer2.style.setProperty("--cursor-duration", duration + "ms");
    pointer2.style.transform = `translate(${left}px,${top}px)`;
    pointer2.hidden = false;
  }
  const observer = new ResizeObserver(() => paint(latest));
  observer.observe(surface);
  function stop(cause = 1 /* Stop */) {
    if (!active) return;
    clear();
    interrupt(cause);
  }
  const manual = () => stop(0 /* Manual */);
  function escape(e) {
    if (e.key === "Escape" /* Escape */) stop();
  }
  surface.addEventListener("pointerdown", manual);
  window.addEventListener("keydown", escape);
  return {
    stop,
    resume(next) {
      if (!Number.isSafeInteger(next) || next <= epoch2) return;
      clear();
      epoch2 = next;
      active = true;
    },
    update(sample) {
      if (!active || epoch2 !== sample.epoch || !Number.isSafeInteger(sample.sequence) || sample.sequence <= (latest?.sequence ?? -1))
        return;
      project(sample.x, sample.y, width, height, 1, 1);
      const previous = latest;
      latest = { ...sample };
      paint(previous);
    },
    dispose() {
      clear();
      observer.disconnect();
      surface.removeEventListener("pointerdown", manual);
      window.removeEventListener("keydown", escape);
    }
  };
}

// experiments/cursor/replay.js
var el = (id) => document.getElementById(id);
var frames = await (await fetch("./frames.json")).json();
var epoch = 0;
var timer;
var pointer = bindCursor(el("desktop"), el("pointer"), 1280, 720, () => {
  clearTimeout(timer);
  el("command").textContent = "Paused by you";
  el("play").disabled = false;
});
function play() {
  el("play").disabled = true;
  pointer.resume(++epoch);
  let index = 0;
  function step() {
    el("capture").src = index + ".png";
    if (index === frames.length) {
      el("command").textContent = "4 of 4 verified";
      el("play").disabled = false;
      return;
    }
    const frame = frames[index];
    el("command").textContent = frame.command;
    timer = setTimeout(() => {
      pointer.update({ x: frame.x, y: frame.y, epoch, sequence: index++ });
      timer = setTimeout(step, 1050);
    }, 550);
  }
  step();
}
el("play").onclick = play;
play();
