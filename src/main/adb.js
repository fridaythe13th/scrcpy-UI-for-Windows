import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

/** Lines of `adb devices -l` / `adb track-devices -l`. */
export function parseDevices(text) {
  const devices = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+)\s+(device|offline|unauthorized|authorizing|connecting|recovery|sideload|bootloader|no permissions)\b(.*)$/.exec(line);
    if (!m) continue;
    const model = /\bmodel:(\S+)/.exec(m[3])?.[1]?.replaceAll('_', ' ');
    const serial = m[1];
    const kind = serial.startsWith('emulator-')
      ? 'emulator'
      : /:\d+$|\._adb-tls-connect\._tcp/.test(serial) ? 'wifi' : 'usb';
    devices.push({ serial, state: m[2], model: model ?? serial, kind });
  }
  return devices;
}

export class Adb {
  constructor(file) {
    this.file = file;
  }

  run(args, { timeout = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      execFile(this.file, args, { timeout, windowsHide: true, maxBuffer: 1 << 22 }, (err, stdout, stderr) => {
        if (!err) return resolve(stdout);
        const why = err.killed ? 'adb không trả lời (quá thời gian chờ)' : (stderr || stdout || err.message).trim();
        reject(new Error(why));
      });
    });
  }

  device(serial, args, opts) {
    return this.run(['-s', serial, ...args], opts);
  }

  spawn(args) {
    return spawn(this.file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  }

  async details(serial) {
    const out = await this.device(serial, [
      'shell',
      'getprop ro.product.manufacturer; getprop ro.build.version.release; dumpsys battery | grep -m1 " level:"',
    ]);
    const [brand = '', android = '', battery = ''] = out.split(/\r?\n/).map((s) => s.trim());
    const level = /level:\s*(\d+)/.exec(battery)?.[1];
    return { brand, android, battery: level ? Number(level) : null };
  }
}

/** Output of `adb track-devices`: 4 hex digits of length, then the list, repeated. */
export class TrackParser {
  constructor(onList) {
    this.onList = onList;
    this.text = '';
  }

  /** Returns false when the output is not understood. */
  push(chunk) {
    // adb.exe writes "\r\n" but its length only counts the "\n".
    this.text += chunk.toString('latin1').replaceAll('\r', '');
    while (this.text.length >= 4) {
      if (!/^[0-9a-f]{4}/i.test(this.text)) return false;
      const end = 4 + parseInt(this.text.slice(0, 4), 16);
      if (this.text.length < end) break;
      const list = parseDevices(this.text.slice(4, end));
      this.text = this.text.slice(end);
      this.onList(list);
    }
    return true;
  }
}

/** Emits 'devices' whenever the list changes, by following `adb track-devices`. */
export class DeviceTracker extends EventEmitter {
  constructor(adb) {
    super();
    this.adb = adb;
    this.stopped = false;
  }

  start() {
    if (this.stopped) return;
    let stderr = '';
    const child = (this.child = this.adb.spawn(['track-devices', '-l']));
    const parser = new TrackParser((list) => this.emit('devices', list));
    child.stdout.on('data', (chunk) => {
      if (!parser.push(chunk)) child.kill();
    });
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-500)));
    let ended = false;
    const retry = (err) => {
      if (ended || this.stopped) return;
      ended = true;
      this.emit('lost', err?.message ?? stderr.trim());
      this.timer = setTimeout(() => this.start(), 1500);
    };
    child.on('error', retry);
    child.on('close', () => retry());
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.child?.kill();
  }
}
