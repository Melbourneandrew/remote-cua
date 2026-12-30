import { meter } from "./meter.js";
import { bindCursor, InterruptCause } from "@remote-cua/browser";
import { Message } from "./shared.js";
const surface = document.querySelector("main")!,
  img = document.querySelector("img")!,
  video = document.querySelector("video")!,
  button = document.querySelector("button")!,
  input = document.querySelector("input")!,
  output = document.querySelector("output")!;
const heard = document.getElementById("heard")!,
  form = document.querySelector("form")!;
const waveform = meter(document.getElementById("bars")!);
const socket = new WebSocket("ws://" + location.host + "/session");
let cursor: ReturnType<typeof bindCursor> | undefined,
  peer: RTCPeerConnection | undefined,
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
function fallback() {
  const old = peer;
  peer = undefined;
  old?.close();
  video.hidden = true;
  img.hidden = false;
  send(Message.Fallback);
}
async function negotiate() {
  const rtc = (peer = new RTCPeerConnection());
  rtc.addTransceiver("video", { direction: "recvonly" });
  rtc.createDataChannel("input");
  rtc.createDataChannel("events");
  rtc.onconnectionstatechange = () => {
    if (
      peer === rtc &&
      ["disconnected", "failed"].includes(rtc.connectionState)
    )
      fallback();
  };
  rtc.ontrack = (e) => {
    video.srcObject = new MediaStream([e.track]);
  };
  video.onplaying = () => {
    if (peer === rtc) {
      video.hidden = false;
      img.hidden = true;
      send(Message.Playing);
    }
  };
  await rtc.setLocalDescription(await rtc.createOffer());
  await new Promise<void>((resolve) => {
    if (rtc.iceGatheringState === "complete") resolve();
    rtc.onicegatheringstatechange = () => {
      if (rtc.iceGatheringState === "complete") resolve();
    };
    setTimeout(resolve, 2000);
  });
  if (peer === rtc) send(Message.Offer, rtc.localDescription?.sdp);
}
socket.onmessage = ({ data: raw }) => {
  if (raw instanceof Blob) {
    const next = URL.createObjectURL(new Blob([raw], { type: "image/jpeg" }));
    img.src = next;
    img.hidden = !video.hidden;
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
        ? "Enter a command · Esc to stop"
        : "Manual mode · Set a model key for visual commands";
      if (data.rtc) void negotiate().catch(fallback);
      break;
    case Message.Answer:
      void peer
        ?.setRemoteDescription({ type: "answer", sdp: data })
        .catch(fallback);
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
    case Message.Status:
      output.value =
        data === "Listening" ? "Speak a command · Esc to stop" : data;
      break;
  }
};
socket.onclose = () => {
  mute();
  peer?.close();
  cursor?.dispose();
  URL.revokeObjectURL(url);
  input.disabled = button.disabled = true;
  output.value = "Disconnected · Reload to reconnect";
};
document.querySelector("form")!.onsubmit = (e) => {
  e.preventDefault();
  const text = input.value.trim();
  input.value = "";
  if (!text) return;
  cursor?.resume(epoch);
  if (/^stop$/i.test(text)) {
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
    source.getAudioTracks()[0].onended = () => {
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
  down = point(e);
  surface.setPointerCapture(e.pointerId);
};
surface.onpointerup = (e) => {
  const p = point(e);
  if (down && p)
    send(Message.Manual, {
      ...down,
      to: Math.hypot(p.x - down.x, p.y - down.y) > 0.01 ? p : undefined,
    });
  down = undefined;
};
surface.onwheel = (e) => {
  const p = point(e);
  if (p) {
    cursor?.resume(epoch);
    cursor?.stop(InterruptCause.Manual);
    send(Message.Manual, { ...p, steps: e.deltaY });
  }
};
window.addEventListener("pagehide", () => {
  mute();
  socket.close();
});
