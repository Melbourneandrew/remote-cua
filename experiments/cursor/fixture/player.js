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

// packages/browser/src/index.ts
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
  function paint() {
    if (!latest || !surface.clientWidth || !surface.clientHeight) return;
    const { left, top } = project(
      latest.x,
      latest.y,
      width,
      height,
      surface.clientWidth,
      surface.clientHeight
    );
    pointer2.style.transform = `translate(${left}px,${top}px)`;
    pointer2.hidden = false;
  }
  const observer = new ResizeObserver(paint);
  observer.observe(surface);
  function stop() {
    if (!active) return;
    clear();
    interrupt();
  }
  function escape(e) {
    if (e.key === "Escape" /* Escape */) stop();
  }
  surface.addEventListener("pointerdown", stop);
  window.addEventListener("keydown", escape);
  return {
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
      latest = { ...sample };
      paint();
    },
    dispose() {
      clear();
      observer.disconnect();
      surface.removeEventListener("pointerdown", stop);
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
