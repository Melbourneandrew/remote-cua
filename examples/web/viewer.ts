import { sidebar } from "./sidebar.js";
import { playback } from "./playback.js";
import { meter } from "./meter.js";
import { bindCursor, InterruptCause } from "@remote-cua/browser";
import { Message } from "./shared.js";
const surface = document.querySelector("main")!,
  img = document.querySelector("img")!,
  canvas = document.querySelector("canvas")!,
  button = document.querySelector<HTMLButtonElement>("form button")!,
  input = document.querySelector("input")!,
  output = document.querySelector("output")!;
const heard = document.getElementById("heard")!,
  form = document.querySelector("form")!;
const waveform = meter(document.getElementById("bars")!);
const desktopId = await sidebar().catch(() => {
  output.value = "No desktop host connected. Run pnpm dev locally.";
  return undefined;
});
if (!desktopId) throw Error("Desktop host unavailable");
const socket = new WebSocket(
  (location.protocol === "https:" ? "wss://" : "ws://") +
    location.host +
    "/session/" +
    desktopId,
);
let cursor: ReturnType<typeof bindCursor> | undefined,
  decoder: ReturnType<typeof playback>,
  epoch = 0;
let audio: AudioContext | undefined,
  stream: MediaStream | undefined,
  generation = 0;
let width = 1,
  height = 1,
  url = "";
function send(type: Message, data?: unknown) {
  if (socket.readyState === WebSocket.OPEN)
    socket.send(JSON.stringify({ type, data }));
}
const progress = document.getElementById("progress")!;
let countdown: ReturnType<typeof setInterval> | undefined;
function showRetry(seconds: number) {
  clearInterval(countdown);
  const until = Date.now() + seconds * 1000;
  function tick() {
    const left = Math.ceil((until - Date.now()) / 1000);
    progress.textContent = left > 0 ? "Retrying in " + left + "s" : "";
    if (left <= 0) clearInterval(countdown);
  }
  countdown = setInterval(tick, 1000);
  tick();
}
let running = false;
function setRunning(value: boolean) {
  running = value;
  form.setAttribute("aria-busy", String(value));
  clearInterval(countdown);
  progress.textContent = "";
  progress.hidden = !value;
  output.hidden = value;
}
function mute() {
  generation++;
  form.classList.remove("active");
  waveform.stop();
  button.setAttribute("aria-label", "Voice commands");
  stream?.getTracks().forEach((t) => t.stop());
  stream = undefined;
  void audio?.close();
  audio = undefined;
  button.setAttribute("aria-pressed", "false");
}
function interrupt(cause: InterruptCause) {
  epoch++;
  if (cause === InterruptCause.Manual) {
    send(Message.Interrupt);
    cursor?.resume(epoch);
    return;
  }
  mute();
  send(Message.Stop);
}
socket.binaryType = "arraybuffer";
let pending: number | undefined;
function drawn() {
  if (pending !== undefined) {
    send(Message.Latency, Math.round(performance.now() - pending));
    pending = undefined;
  }
}
function fallback() {
  decoder?.close();
  decoder = undefined;
  send(Message.Fallback);
}
socket.onmessage = ({ data: raw }) => {
  if (raw instanceof ArrayBuffer) {
    if (new Uint8Array(raw)[0] === 0x4e) {
      decoder?.push(raw);
      return;
    }
    const next = URL.createObjectURL(new Blob([raw], { type: "image/jpeg" }));
    img.onload = () => {
      if (decoder) return;
      img.hidden = false;
      canvas.hidden = true;
      drawn();
    };
    img.src = next;
    URL.revokeObjectURL(url);
    url = next;
    return;
  }
  const { type, data } = JSON.parse(raw);
  switch (type) {
    case Message.Ready:
      width = data.width;
      height = data.height;
      cursor = bindCursor(
        surface,
        document.getElementById("pointer")!,
        width,
        height,
        interrupt,
      );
      cursor.resume(epoch);
      button.disabled = !data.voice;
      input.disabled = false;
      output.value = data.vision
        ? ""
        : "Manual mode · Set a model key for visual commands";
      if (data.native) {
        decoder = playback(
          canvas,
          (sequence) => {
            canvas.hidden = false;
            img.hidden = true;
            send(Message.Drawn, sequence);
            drawn();
          },
          fallback,
        );
        if (decoder) send(Message.Native);
      }
      break;
    case Message.Fallback:
      decoder?.close();
      decoder = undefined;
      break;
    case Message.Point:
      if (data.epoch === epoch) cursor?.update(data);
      break;
    case Message.Reset:
      epoch = data;
      cursor?.dispose();
      cursor = bindCursor(
        surface,
        document.getElementById("pointer")!,
        width,
        height,
        interrupt,
      );
      cursor.resume(epoch);
      break;
    case Message.MicOff:
      mute();
      break;
    case Message.Heard:
      heard.textContent = data ? "“" + data + "”" : "";
      break;
    case Message.Retry:
      if (running) showRetry(data);
      break;
    case Message.Running:
      setRunning(data === true);
      break;
    case Message.Status:
      output.value = data === "Listening" ? "" : data;
      break;
  }
};
socket.onclose = () => {
  setRunning(false);
  mute();
  decoder?.close();
  cursor?.dispose();
  URL.revokeObjectURL(url);
  input.disabled = button.disabled = true;
  output.value = "Disconnected · Reload to reconnect";
};
document.querySelector("form")!.onsubmit = (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || (running && !/^stop[.!]?$/i.test(text))) return;
  input.value = "";
  cursor?.resume(epoch);
  if (/^stop[.!]?$/i.test(text)) {
    cursor?.stop();
    return;
  }
  send(Message.Command, text);
};
button.onclick = async () => {
  cursor?.resume(epoch);
  if (stream) {
    cursor?.stop();
    return;
  }
  const id = ++generation;
  heard.textContent = "";
  output.value = "Starting microphone…";
  try {
    const source = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (id !== generation) {
      source.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = source;
    audio = new AudioContext({ sampleRate: 16000 });
    await audio.resume();
    await audio.audioWorklet.addModule("/pcm.js");
    if (generation !== id) return;
    const node = new AudioWorkletNode(audio, "capture");
    node.port.onmessage = (e) => {
      if (id !== generation) return;
      waveform.update(e.data);
      if (
        id === generation &&
        socket.readyState === 1 &&
        socket.bufferedAmount < 32000
      )
        socket.send(e.data);
    };
    send(Message.Listen);
    audio.createMediaStreamSource(source).connect(node);
    node.connect(audio.destination);
    const [track] = source.getAudioTracks();
    if (!track) throw Error("Missing microphone track");
    track.onended = () => {
      if (id === generation) cursor?.stop();
    };
    button.setAttribute("aria-pressed", "true");
    button.setAttribute("aria-label", "Stop listening");
    form.classList.add("active");
    waveform.start();
  } catch {
    if (id !== generation) return;
    mute();
    output.value = "Microphone unavailable";
  }
};
function point(e: MouseEvent) {
  const r = surface.getBoundingClientRect(),
    s = Math.min(r.width / width, r.height / height);
  const x = 0.5 + (e.clientX - r.left - r.width / 2) / (width * s),
    y = 0.5 + (e.clientY - r.top - r.height / 2) / (height * s);
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : undefined;
}
let down: ReturnType<typeof point>;
surface.onpointerdown = (e) => {
  surface.focus();
  down = point(e);
  surface.setPointerCapture(e.pointerId);
};
surface.onpointerup = (e) => {
  const p = point(e);
  if (down && p) pending = performance.now();
  if (down && p)
    send(Message.Manual, {
      ...down,
      to: Math.hypot(p.x - down.x, p.y - down.y) > 0.01 ? p : undefined,
    });
  down = undefined;
};
surface.onwheel = (e) => {
  const p = point(e);
  if (p && e.deltaY) {
    cursor?.resume(epoch);
    cursor?.stop(InterruptCause.Manual);
    send(Message.Manual, { ...p, steps: e.deltaY });
  }
};
window.addEventListener("pagehide", () => {
  mute();
  socket.close();
});

// Only the focused desktop receives direct keyboard input. The composer stays local.
surface.addEventListener("keydown", (event) => {
  if (event.isComposing || event.altKey || event.key === "Escape") return;
  const modified = event.ctrlKey || event.metaKey;
  const key = modified
    ? event.key.toLowerCase() === "a"
      ? "ctrl+a"
      : undefined
    : event.key.length === 1
      ? undefined
      : event.key.toLowerCase().replace(/^arrow/, "");
  if (modified && !key) return;
  if (
    key &&
    ![
      "ctrl+a",
      "enter",
      "tab",
      "backspace",
      "left",
      "right",
      "up",
      "down",
    ].includes(key)
  )
    return;
  event.preventDefault();
  send(Message.Keyboard, key ? { key } : { text: event.key });
});
surface.addEventListener("paste", (event) => {
  const text = event.clipboardData?.getData("text/plain");
  if (!text || /[\r\n]/.test(text)) return;
  event.preventDefault();
  send(Message.Keyboard, { text });
});
