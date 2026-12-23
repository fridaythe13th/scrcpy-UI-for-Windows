/** "avc1.PPCCLL" from the SPS of an Annex B config packet. */
export function codecString(config) {
  for (let i = 0; i + 6 < config.length; i++) {
    if (config[i] === 0 && config[i + 1] === 0 && config[i + 2] === 1 && (config[i + 3] & 0x1f) === 7) {
      return 'avc1.' + [...config.subarray(i + 4, i + 7)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  }
  return null;
}

/** H.264 packets in, VideoFrames out. The receiver owns the frames. */
export class Decoder {
  constructor(onFrame, onBroken) {
    this.onFrame = onFrame;
    this.onBroken = onBroken;
    this.config = null;
    this.waitKey = true;
  }

  push({ config, key, pts, data }) {
    if (config) {
      const codec = codecString(data);
      if (!codec) return;
      this.config = data;
      this.waitKey = true;
      this.#open(codec);
      return;
    }
    if (!this.decoder || (this.waitKey && !key)) return;
    if (this.waitKey) {
      // Annex B: the parameter sets travel in front of the first key frame.
      const joined = new Uint8Array(this.config.length + data.length);
      joined.set(this.config);
      joined.set(data, this.config.length);
      data = joined;
      this.waitKey = false;
    }
    try {
      this.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: pts, data }));
    } catch (e) {
      this.#broken(e);
    }
  }

  #open(codec) {
    if (this.decoder?.state !== 'configured') {
      const decoder = (this.decoder = new VideoDecoder({
        output: (frame) => (this.decoder === decoder ? this.onFrame(frame) : frame.close()),
        error: (e) => this.decoder === decoder && this.#broken(e),
      }));
    }
    this.decoder.configure({ codec, optimizeForLatency: true });
  }

  #broken(error) {
    console.warn('decoder', error);
    this.close();
    this.onBroken();
  }

  close() {
    const { decoder } = this;
    this.decoder = null;
    if (decoder && decoder.state !== 'closed') decoder.close();
  }
}
