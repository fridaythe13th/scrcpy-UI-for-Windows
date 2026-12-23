import { randomInt } from 'node:crypto';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import { DeviceMessageParser, SERVER_VERSION, VideoStreamParser, serializeControl } from './protocol.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One mirrored device. Emits: 'size' {width,height}, 'packet', 'clipboard' text,
 * and exactly one 'end' (reason, or null when stopped on purpose).
 */
export class MirrorSession extends EventEmitter {
  constructor(adb, serverJar, serial, options = {}) {
    super();
    Object.assign(this, { adb, serverJar, serial, options });
    this.scid = randomInt(1, 0x7fffffff).toString(16).padStart(8, '0');
    this.log = [];
    this.ended = false;
  }

  async start() {
    try {
      await this.#start();
    } catch (err) {
      this.#end(this.#serverError() ?? err.message);
    }
  }

  async #start() {
    const remote = `/data/local/tmp/android-mirror-${this.scid}.jar`;
    this.remote = remote;
    await this.adb.device(this.serial, ['push', this.serverJar, remote], { timeout: 30000 });
    if (this.ended) return this.#removeRemote();
    const port = (await this.adb.device(this.serial, ['forward', 'tcp:0', `localabstract:scrcpy_${this.scid}`])).trim();
    this.port = port;
    if (this.ended) return this.#removeForward();

    const { maxSize = 0, bitRate = 8, maxFps = 60, stayAwake = false } = this.options;
    const args = [
      `scid=${this.scid}`, 'log_level=info', 'tunnel_forward=true', 'audio=false',
      'video_codec=h264', `video_bit_rate=${Number(bitRate) * 1_000_000}`,
      `max_size=${Number(maxSize)}`, `max_fps=${Number(maxFps)}`, `stay_awake=${!!stayAwake}`,
    ];
    this.server = this.adb.spawn([
      '-s', this.serial, 'shell', `CLASSPATH=${remote}`,
      'app_process', '/', 'com.genymobile.scrcpy.Server', SERVER_VERSION, ...args,
    ]);
    const collect = (d) => {
      this.log.push(...d.toString().split(/\r?\n/).filter(Boolean));
      this.log.splice(0, this.log.length - 30);
    };
    this.server.stdout.on('data', collect);
    this.server.stderr.on('data', collect);
    this.server.on('error', (e) => this.#end(e.message));
    this.server.on('close', () => this.#end(this.#serverError() ?? 'Mất kết nối với thiết bị'));

    const parser = new VideoStreamParser({
      onDisabled: () => this.#end(this.#serverError() ?? 'Thiết bị không quay được màn hình'),
      onSize: (width, height) => this.emit('size', { width, height }),
      onPacket: (p) => this.emit('packet', p),
    });
    const { socket, first } = await this.#connectVideo(port);
    if (this.ended) return socket.destroy();
    this.video = socket;
    this.control = net.connect({ host: '127.0.0.1', port: Number(port), noDelay: true });
    const lost = () => this.#end(this.#serverError() ?? 'Mất kết nối với thiết bị');
    for (const s of [this.video, this.control]) {
      s.on('error', () => {});
      s.on('close', lost);
    }
    const messages = new DeviceMessageParser((text) => this.emit('clipboard', text));
    this.control.on('data', (d) => {
      try {
        messages.push(d);
      } catch (e) {
        this.#end(e.message);
      }
    });
    parser.push(first);
    this.video.on('data', (d) => parser.push(d));
    this.video.resume();
  }

  /**
   * adb accepts the TCP connection even before the server listens, then drops it.
   * The dummy byte sent by the server is the proof that we are really connected.
   */
  async #connectVideo(port) {
    for (let i = 0; i < 100 && !this.ended; i++) {
      const result = await new Promise((resolve) => {
        const socket = net.connect({ host: '127.0.0.1', port: Number(port) });
        const fail = () => {
          socket.destroy();
          resolve(null);
        };
        socket.once('error', fail);
        socket.once('close', fail);
        socket.once('data', (first) => {
          socket.pause();
          socket.off('error', fail);
          socket.off('close', fail);
          resolve({ socket, first });
        });
      });
      if (result) return result;
      await sleep(100);
    }
    throw new Error('Không kết nối được tới scrcpy-server trên thiết bị');
  }

  #serverError() {
    const line = this.log.findLast((l) => /ERROR|Exception/.test(l));
    return line ? line.replace(/^\[server\]\s*/, '') : null;
  }

  send(message) {
    if (this.control && !this.control.destroyed) this.control.write(serializeControl(message));
  }

  #removeForward() {
    if (!this.port) return;
    this.adb.device(this.serial, ['forward', '--remove', `tcp:${this.port}`]).catch(() => {});
    this.port = null;
    this.#removeRemote();
  }

  #removeRemote() {
    this.adb.device(this.serial, ['shell', 'rm', '-f', this.remote]).catch(() => {});
  }

  #end(reason) {
    if (this.ended) return;
    this.ended = true;
    this.video?.destroy();
    this.control?.destroy();
    this.#removeForward();
    // Closing the sockets makes the server exit by itself; kill adb only if it lingers.
    const server = this.server;
    if (server && server.exitCode === null) {
      const timer = setTimeout(() => server.kill(), 2000);
      server.once('close', () => clearTimeout(timer));
    }
    this.emit('end', reason);
  }

  stop() {
    this.#end(null);
  }
}
