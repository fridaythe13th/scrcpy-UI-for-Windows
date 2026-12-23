// Wire format of scrcpy-server v5.2 (video stream in, control messages out).

export const SERVER_VERSION = '5.2';

const FLAG_SESSION = 0x80; // bits of the first header byte
const FLAG_CONFIG = 0x40;
const FLAG_KEY = 0x20;

/**
 * Incremental parser for the video socket:
 *   dummy byte (1) | device name (64) | codec id (4) | packets...
 * Every packet has a 12-byte header; session packets carry only the new size.
 */
export class VideoStreamParser {
  constructor(handlers) {
    this.handlers = handlers;
    this.buf = Buffer.alloc(0);
    this.phase = 'dummy';
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.#step());
  }

  #take(n) {
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(n);
    return out;
  }

  #step() {
    const { buf, handlers } = this;
    switch (this.phase) {
      case 'dummy':
        if (buf.length < 1) return false;
        this.#take(1);
        this.phase = 'name';
        return true;
      case 'name': {
        if (buf.length < 64) return false;
        const raw = this.#take(64);
        const end = raw.indexOf(0);
        handlers.onName?.(raw.toString('utf8', 0, end < 0 ? 64 : end));
        this.phase = 'codec';
        return true;
      }
      case 'codec': {
        if (buf.length < 4) return false;
        const id = this.#take(4).readUInt32BE(0);
        if (id === 0 || id === 1) {
          handlers.onDisabled?.();
          this.phase = 'dead';
          return false;
        }
        this.phase = 'packet';
        return true;
      }
      case 'packet': {
        if (buf.length < 12) return false;
        const flags = buf[0];
        if (flags & FLAG_SESSION) {
          const h = this.#take(12);
          handlers.onSize?.(h.readUInt32BE(4), h.readUInt32BE(8));
          return true;
        }
        const size = buf.readUInt32BE(8);
        if (buf.length < 12 + size) return false;
        const h = this.#take(12);
        const pts = (h.readUInt32BE(0) & 0x1fffffff) * 2 ** 32 + h.readUInt32BE(4);
        handlers.onPacket?.({
          config: !!(flags & FLAG_CONFIG),
          key: !!(flags & FLAG_KEY),
          pts,
          data: Buffer.from(this.#take(size)),
        });
        return true;
      }
      default:
        return false;
    }
  }
}

/** Incremental parser for messages coming back on the control socket. */
export class DeviceMessageParser {
  constructor(onClipboard) {
    this.onClipboard = onClipboard;
    this.buf = Buffer.alloc(0);
  }

  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const b = this.buf;
      if (b.length < 1) return;
      let size;
      if (b[0] === 0) {
        if (b.length < 5) return;
        size = 5 + b.readUInt32BE(1);
        if (b.length < size) return;
        this.onClipboard(b.toString('utf8', 5, size));
      } else if (b[0] === 1) {
        size = 9;
      } else if (b[0] === 2) {
        if (b.length < 5) return;
        size = 5 + b.readUInt16BE(3);
      } else {
        throw new Error(`Unknown device message ${b[0]}`);
      }
      if (b.length < size) return;
      this.buf = b.subarray(size);
    }
  }
}

const MAX_TEXT = 300;
const MAX_CLIPBOARD = (1 << 18) - 14;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Cut a UTF-8 string to at most `max` bytes without splitting a character. */
function utf8(text, max) {
  const raw = Buffer.from(String(text), 'utf8');
  if (raw.length <= max) return raw;
  let end = max;
  while (end > 0 && (raw[end] & 0xc0) === 0x80) end--;
  return raw.subarray(0, end);
}

function withPosition(buf, offset, m) {
  buf.writeInt32BE(Math.round(m.x), offset);
  buf.writeInt32BE(Math.round(m.y), offset + 4);
  buf.writeUInt16BE(m.width, offset + 8);
  buf.writeUInt16BE(m.height, offset + 10);
}

const SIMPLE = {
  notifications: 5,
  quickSettings: 6,
  collapsePanels: 7,
  rotate: 11,
  resetVideo: 17,
};

export function serializeControl(m) {
  switch (m.type) {
    case 'key': {
      const b = Buffer.alloc(14);
      b[0] = 0;
      b[1] = m.action;
      b.writeInt32BE(m.keycode, 2);
      b.writeInt32BE(m.repeat ?? 0, 6);
      b.writeInt32BE(m.meta ?? 0, 10);
      return b;
    }
    case 'text': {
      const raw = utf8(m.text, MAX_TEXT);
      const b = Buffer.alloc(5 + raw.length);
      b[0] = 1;
      b.writeUInt32BE(raw.length, 1);
      raw.copy(b, 5);
      return b;
    }
    case 'touch': {
      const b = Buffer.alloc(32);
      b[0] = 2;
      b[1] = m.action;
      b.writeBigInt64BE(BigInt(m.pointerId), 2);
      withPosition(b, 10, m);
      b.writeUInt16BE(m.action === 1 ? 0 : 0xffff, 22);
      return b; // action button and buttons stay 0: this is a finger, not a mouse
    }
    case 'scroll': {
      const b = Buffer.alloc(21);
      b[0] = 3;
      withPosition(b, 1, m);
      const fixed = (v) => clamp(Math.round((v / 16) * 0x8000), -0x8000, 0x7fff);
      b.writeInt16BE(fixed(m.h), 13);
      b.writeInt16BE(fixed(m.v), 15);
      return b;
    }
    case 'backOrScreenOn':
      return Buffer.from([4, m.action]);
    case 'getClipboard':
      return Buffer.from([8, m.copyKey]);
    case 'setClipboard': {
      const raw = utf8(m.text, MAX_CLIPBOARD);
      const b = Buffer.alloc(14 + raw.length);
      b[0] = 9; // sequence stays 0: no acknowledgement wanted
      b[9] = m.paste ? 1 : 0;
      b.writeUInt32BE(raw.length, 10);
      raw.copy(b, 14);
      return b;
    }
    case 'displayPower':
      return Buffer.from([10, m.on ? 1 : 0]);
    case 'scanFile': {
      const raw = Buffer.from(m.path, 'utf8');
      const b = Buffer.alloc(5 + raw.length);
      b[0] = 22;
      b.writeUInt32BE(raw.length, 1);
      raw.copy(b, 5);
      return b;
    }
    default:
      if (Object.hasOwn(SIMPLE, m.type)) return Buffer.from([SIMPLE[m.type]]);
      throw new Error(`Unknown control message ${m.type}`);
  }
}
