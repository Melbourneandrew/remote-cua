import { bindCursor } from "../../packages/core/src/browser/index.ts";
const el = (id) => document.getElementById(id);
const frames = await (await fetch("./frames.json")).json();
let epoch = 0,
  timer;
const pointer = bindCursor(el("desktop"), el("pointer"), 1280, 720, () => {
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
