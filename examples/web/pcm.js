class Capture extends AudioWorkletProcessor {
  chunk = new Int16Array(800);
  i = 0;
  process(inputs) {
    for (const value of inputs[0]?.[0] ?? []) {
      this.chunk[this.i++] = Math.max(
        -32768,
        Math.min(32767, Math.round(value * 32768)),
      );
      if (this.i === 800) {
        this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
        this.chunk = new Int16Array(800);
        this.i = 0;
      }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
