// records channel 0 of its input with the context frame of each 128-sample block
class Rec extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.frames = []; this.port.onmessage = () => { this.port.postMessage({ frames: this.frames, data: this.buf }); this.buf = []; this.frames = []; }; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) { this.frames.push(currentFrame); this.buf.push(Array.from(ch)); }
    return true;
  }
}
registerProcessor('rec', Rec);
