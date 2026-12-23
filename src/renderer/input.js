const DOWN = 0;
const UP = 1;
const MOVE = 2;
const FINGER = -2;
const SECOND_FINGER = -3;

const KEYCODES = {
  Enter: 66, NumpadEnter: 66, Backspace: 67, Tab: 61, Escape: 111, Delete: 112,
  ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22,
  Home: 122, End: 123, PageUp: 92, PageDown: 93,
};
export const KEY = { home: 3, back: 4, volumeUp: 24, volumeDown: 25, power: 26, recents: 187 };

const metaState = (e) => (e.shiftKey ? 0x41 : 0) | (e.altKey ? 0x12 : 0) | (e.ctrlKey ? 0x3000 : 0);

/** Android key code for a key that is not plain text, or null. */
export function keycodeOf(e) {
  if (Object.hasOwn(KEYCODES, e.code)) return KEYCODES[e.code];
  if (e.ctrlKey && !e.altKey) {
    if (/^Key[A-Z]$/.test(e.code)) return 29 + e.code.charCodeAt(3) - 65;
    if (/^Digit\d$/.test(e.code)) return 7 + Number(e.code[5]);
  }
  return null;
}

/** Where a client point falls in the video drawn with object-fit: contain. */
export function toVideo(rect, video, clientX, clientY) {
  const scale = Math.min(rect.width / video.width, rect.height / video.height);
  const x = (clientX - rect.left - (rect.width - video.width * scale) / 2) / scale;
  const y = (clientY - rect.top - (rect.height - video.height * scale) / 2) / scale;
  const inside = x >= 0 && y >= 0 && x < video.width && y < video.height;
  const clamp = (v, max) => Math.min(max - 1, Math.max(0, v));
  return { x: clamp(x, video.width), y: clamp(y, video.height), inside };
}

/**
 * Mouse and keyboard of one mirrored screen.
 * `keyboard` is an invisible textarea, so that Windows input methods work.
 */
export function attachInput({ canvas, keyboard, getSize, send, paste }) {
  const point = (e) => {
    const size = getSize();
    return size && { ...toVideo(canvas.getBoundingClientRect(), size, e.clientX, e.clientY), ...size };
  };

  let drag = null; // { pinch } while the left button is down
  const touch = (action, p) => {
    const base = { type: 'touch', action, width: p.width, height: p.height };
    send({ ...base, pointerId: FINGER, x: p.x, y: p.y });
    if (drag.pinch) send({ ...base, pointerId: SECOND_FINGER, x: p.width - 1 - p.x, y: p.height - 1 - p.y });
  };
  const release = () => {
    if (!drag) return;
    touch(UP, drag.last);
    drag = null;
  };

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    keyboard.focus({ preventScroll: true });
    const p = point(e);
    if (!p?.inside) return;
    if (e.button === 0) {
      release();
      canvas.setPointerCapture(e.pointerId);
      drag = { pinch: e.ctrlKey, last: p };
      touch(DOWN, p);
    } else if (e.button === 1) {
      press(KEY.home);
    } else if (e.button === 2) {
      send({ type: 'backOrScreenOn', action: DOWN });
      send({ type: 'backOrScreenOn', action: UP });
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = drag && point(e);
    if (!p) return;
    drag.last = p;
    touch(MOVE, p);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (e.button === 0) release();
  });
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = point(e);
    if (!p?.inside) return;
    const notch = (d) => -d / (e.deltaMode === 0 ? 100 : 3);
    send({ type: 'scroll', x: p.x, y: p.y, width: p.width, height: p.height, h: notch(e.deltaX), v: notch(e.deltaY) });
  }, { passive: false });

  const held = new Map(); // e.code -> { keycode, repeat }
  const press = (keycode) => {
    send({ type: 'key', action: DOWN, keycode });
    send({ type: 'key', action: UP, keycode });
  };
  const releaseKeys = () => {
    for (const { keycode } of held.values()) send({ type: 'key', action: UP, keycode });
    held.clear();
  };

  keyboard.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.ctrlKey && !e.altKey && e.code === 'KeyV') {
      e.preventDefault();
      if (!e.repeat) paste();
      return;
    }
    const keycode = keycodeOf(e);
    if (keycode === null) return; // text arrives through the input event
    e.preventDefault();
    e.stopPropagation();
    const repeat = held.has(e.code) ? held.get(e.code).repeat + 1 : 0;
    held.set(e.code, { keycode, repeat });
    send({ type: 'key', action: DOWN, keycode, repeat, meta: metaState(e) });
  });
  keyboard.addEventListener('keyup', (e) => {
    const key = held.get(e.code);
    if (!key) return;
    held.delete(e.code);
    send({ type: 'key', action: UP, keycode: key.keycode, meta: metaState(e) });
  });
  const flush = () => {
    const text = keyboard.value;
    keyboard.value = '';
    if (!text) return;
    // Android can only inject keys that exist on its keyboard; the rest is pasted.
    if (/^[\x20-\x7e]+$/.test(text)) send({ type: 'text', text });
    else send({ type: 'setClipboard', text, paste: true });
  };
  keyboard.addEventListener('input', (e) => {
    if (!e.isComposing) flush();
  });
  keyboard.addEventListener('compositionend', flush);
  keyboard.addEventListener('blur', () => {
    releaseKeys();
    release();
  });

  return { press };
}
