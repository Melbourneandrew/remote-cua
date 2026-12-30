import WebSocket from "ws";
import { encodeAck, parseMessage, socketTarget } from "screen-relay/protocol";
import type { Endpoint } from "./provider.js";

// The browser never receives the relay credential or arbitrary relay messages.
export function watchDesktop(
  endpoint: Endpoint,
  viewer: WebSocket,
  width: number,
  height: number,
  changed: () => void,
  fallback: () => void,
) {
  const target = socketTarget(
    new URL(endpoint.url),
    "/stream?view=1",
    endpoint.token,
  );
  const socket = new WebSocket(target.url, target.protocols, {
    perMessageDeflate: false,
    handshakeTimeout: 4000,
    maxPayload: 8 << 20,
  });
  let stopped = false,
    generation = 0,
    lastSent = 0,
    lastDrawn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function close() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    socket.terminate();
  }
  function fail() {
    if (stopped) return;
    close();
    fallback();
  }
  timer = setTimeout(fail, 4000);
  socket.on("error", fail);
  socket.on("close", fail);
  socket.on("message", (data, binary) => {
    if (stopped) return;
    try {
      if (!binary || !Buffer.isBuffer(data)) return fail();
      const f = parseMessage(data);
      if (f.type !== "frame") return;
      if (f.width !== width || f.height !== height) return viewer.close(1011);
      if (
        (generation && f.generation !== generation) ||
        f.sequence !== lastSent + 1 ||
        viewer.bufferedAmount > 2 << 20 ||
        viewer.readyState !== WebSocket.OPEN
      )
        return fail();
      generation = f.generation;
      if (lastSent === lastDrawn) {
        clearTimeout(timer);
        timer = setTimeout(fail, 4000);
      }
      lastSent = f.sequence;
      viewer.send(data);
      changed();
    } catch {
      fail();
    }
  });
  return {
    close,
    get caughtUp() {
      return lastDrawn > 0 && lastDrawn === lastSent;
    },
    acknowledge(sequence: number) {
      if (stopped || sequence !== lastDrawn + 1 || sequence > lastSent) return;
      lastDrawn = sequence;
      clearTimeout(timer);
      if (lastDrawn < lastSent) timer = setTimeout(fail, 4000);
      socket.send(encodeAck(generation, sequence));
    },
  };
}
