import { Decoder } from './decoder.js';
import { el, iconButton } from './icons.js';
import { KEY, attachInput } from './input.js';

let nextId = 1;
const byId = new Map();

window.mirror.onSession((id, event, data) => byId.get(id)?.handle(event, data));

/** The content of one tab: a device screen, its buttons and its connection. */
export class MirrorView {
  constructor(serial, { getOptions, toast, onPopout, onDock }) {
    this.serial = serial;
    this.getOptions = getOptions;
    this.toast = toast;
    this.visible = true;
    this.status = 'idle'; // idle | connecting | live | ended

    this.canvas = el('canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.keyboard = el('textarea', { className: 'keyboard', spellcheck: false, autocomplete: 'off' });
    this.keyboard.setAttribute('aria-label', 'Bàn phím gửi tới thiết bị');
    this.overlay = el('div', { className: 'overlay' });
    this.stage = el('div', { className: 'stage' }, this.canvas, this.keyboard, this.overlay);

    const send = (m) => this.send(m);
    const input = attachInput({
      canvas: this.canvas,
      keyboard: this.keyboard,
      getSize: () => (this.status === 'live' ? this.size : null),
      send,
      paste: () => window.mirror.paste(this.id),
    });
    const key = (name, title, code) => iconButton(name, title, () => input.press(code));
    this.screenOff = iconButton('screenOff', 'Tắt màn hình máy, vẫn mirror', () => {
      const off = this.screenOff.classList.toggle('on');
      send({ type: 'displayPower', on: !off });
    });
    this.popout = iconButton('window', 'Tách ra cửa sổ riêng', onPopout);
    this.dock = iconButton('dock', 'Đưa về cửa sổ chính', onDock);
    this.dock.hidden = true;
    const tools = el('div', { className: 'tools' },
      this.popout,
      this.dock,
      el('hr'),
      key('back', 'Quay lại (chuột phải)', KEY.back),
      key('home', 'Màn hình chính (chuột giữa)', KEY.home),
      key('recents', 'Ứng dụng gần đây', KEY.recents),
      el('hr'),
      key('volumeUp', 'Tăng âm lượng', KEY.volumeUp),
      key('volumeDown', 'Giảm âm lượng', KEY.volumeDown),
      key('power', 'Nút nguồn', KEY.power),
      el('hr'),
      iconButton('rotate', 'Xoay màn hình', () => send({ type: 'rotate' })),
      iconButton('bell', 'Mở bảng thông báo', () => send({ type: 'notifications' })),
      this.screenOff,
      iconButton('camera', 'Chụp màn hình', () => this.screenshot()),
    );
    // Buttons must not take the keyboard away from the device.
    tools.addEventListener('pointerdown', (e) => e.preventDefault());
    this.element = el('div', { className: 'view' }, this.stage, tools);
    this.#acceptFiles();
  }

  #acceptFiles() {
    const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
    this.stage.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      this.stage.classList.add('drop');
    });
    this.stage.addEventListener('dragleave', () => this.stage.classList.remove('drop'));
    this.stage.addEventListener('drop', async (e) => {
      this.stage.classList.remove('drop');
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (this.status !== 'live') return;
      this.toast('Đang gửi file…', { sticky: true });
      const r = await window.mirror.sendFiles(this.id, [...e.dataTransfer.files]);
      this.toast(r.ok ? r.value : `Lỗi gửi file: ${r.error}`, { error: !r.ok });
    });
  }

  send(message) {
    if (this.status === 'live') window.mirror.send(this.id, message);
  }

  start() {
    this.stop();
    this.id = `s${nextId++}`;
    byId.set(this.id, this);
    this.decoder = new Decoder((f) => this.#frame(f), () => this.send({ type: 'resetVideo' }));
    this.screenOff.classList.remove('on');
    this.#setStatus('connecting');
    window.mirror.start(this.id, this.serial, this.getOptions());
  }

  handle(event, data) {
    if (event === 'packet') this.decoder.push(data);
    else if (event === 'size') this.size = data;
    else if (event === 'end') {
      this.#forget();
      this.#setStatus('ended', data);
    }
  }

  #frame(frame) {
    this.lastFrame?.close();
    this.lastFrame = frame;
    this.draw();
    if (this.status === 'connecting') this.#setStatus('live');
  }

  /** Repaint: a still screen sends no new frame after a tab switch or a move. */
  draw() {
    const { lastFrame: f, canvas } = this;
    if (!f || !this.visible) return;
    if (canvas.width !== f.displayWidth || canvas.height !== f.displayHeight) {
      canvas.width = f.displayWidth;
      canvas.height = f.displayHeight;
    }
    this.ctx.drawImage(f, 0, 0);
  }

  setVisible(visible) {
    this.visible = visible;
    this.draw();
  }

  setPoppedOut(out) {
    this.popout.hidden = out;
    this.dock.hidden = !out;
    this.draw();
  }

  #setStatus(status, reason) {
    this.status = status;
    this.overlay.hidden = status === 'live';
    if (status === 'connecting') {
      this.overlay.replaceChildren(el('div', { className: 'spinner' }), el('p', { textContent: 'Đang kết nối…' }));
    } else if (status === 'ended') {
      this.overlay.replaceChildren(
        el('p', { textContent: reason ?? 'Đã ngắt kết nối' }),
        el('button', { type: 'button', className: 'primary', textContent: 'Kết nối lại', onclick: () => this.start() }),
      );
    }
    this.onStatus?.(status);
  }

  async screenshot() {
    if (this.status !== 'live') return;
    const r = await window.mirror.screenshot(this.id);
    if (r.ok) this.toast('Đã lưu ảnh chụp', { action: 'Mở thư mục', onaction: () => window.mirror.showFile(r.value) });
    else this.toast(`Không chụp được: ${r.error}`, { error: true });
  }

  #forget() {
    byId.delete(this.id);
    this.decoder?.close();
    this.decoder = null;
  }

  stop() {
    if (!byId.has(this.id)) return;
    this.#forget();
    window.mirror.stop(this.id);
  }

  dispose() {
    this.stop();
    this.lastFrame?.close();
    this.lastFrame = null;
  }
}
