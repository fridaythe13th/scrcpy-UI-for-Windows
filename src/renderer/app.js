// This build, unlike the package's main entry, also injects the dockview stylesheet.
import { createDockview, themeDark } from 'dockview-core/dist/dockview-core.js';
import { el, icon, iconButton } from './icons.js';
import { MirrorView } from './view.js';

const $ = (sel) => document.querySelector(sel);
for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon);

/* ---------- preferences ---------- */

const DEFAULTS = { mode: 'tab', maxSize: '1600', bitRate: '8', maxFps: '60', stayAwake: false };
const prefs = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('prefs') ?? '{}') };
const savePrefs = () => localStorage.setItem('prefs', JSON.stringify(prefs));
const getOptions = () => ({
  maxSize: Number(prefs.maxSize),
  bitRate: Number(prefs.bitRate),
  maxFps: Number(prefs.maxFps),
  stayAwake: prefs.stayAwake,
});

let toastTimer;
function toast(text, { error = false, sticky = false, action, onaction } = {}) {
  const box = $('#toast');
  box.replaceChildren(el('span', { textContent: text }));
  if (action) box.append(el('button', { type: 'button', textContent: action, onclick: onaction }));
  box.className = `show${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => (box.className = ''), error ? 8000 : 4000);
}

/* ---------- dock: one panel per device ---------- */

const views = new Map(); // serial -> MirrorView

const dock = createDockview($('#dock'), {
  theme: themeDark,
  popoutUrl: '/popout.html',
  dropSizing: 'distribute', // equal sizes when splitting, like VS Code
  disableFloatingGroups: true,
  // 'auto' picks pointer events on PCs with a touch screen, and those cannot leave the window.
  dndStrategy: 'html5',
  createComponent: ({ id }) => {
    const view = new MirrorView(id, { getOptions, toast, onPopout: () => popout(id), onDock: () => dockBack(dock.getPanel(id)) });
    views.set(id, view);
    view.onStatus = renderDevices;
    return {
      element: view.element,
      init: ({ api }) => {
        api.onDidVisibilityChange((e) => view.setVisible(e.isVisible));
        api.onDidLocationChange((e) => view.setPoppedOut(e.location.type === 'popout'));
        api.onDidActiveChange((e) => e.isActive && view.keyboard.focus({ preventScroll: true }));
      },
      dispose: () => {
        view.dispose();
        views.delete(id);
        renderDevices();
      },
    };
  },
  createWatermarkComponent: () => ({
    element: el('div', { className: 'watermark' },
      el('div', { html: icon('phone') }),
      el('p', { textContent: 'Bấm vào một thiết bị để xem màn hình' }),
      el('small', { textContent: 'Kéo tab ra cạnh để chia ô, hoặc bấm Xếp lưới để xem tất cả cùng lúc' })),
    init() {},
  }),
});

const inGrid = (panel) => panel.api.location.type === 'grid';

function open(serial, mode = prefs.mode) {
  const existing = dock.getPanel(serial);
  if (existing) {
    existing.api.setActive();
    const w = existing.api.getWindow();
    if (w !== window) w.focus();
    else if (mode === 'window') popout(serial);
    return;
  }
  const device = devices.find((d) => d.serial === serial);
  const active = dock.activePanel;
  const neighbour = active && inGrid(active) ? active : dock.panels.findLast(inGrid);
  dock.addPanel({
    id: serial,
    title: device?.model ?? serial,
    component: 'mirror',
    ...(neighbour && { position: { referencePanel: neighbour, direction: mode === 'split' ? 'right' : 'within' } }),
  });
  views.get(serial).start();
  if (mode === 'window') popout(serial);
  renderDevices();
}

/** `at`: screen point the tab was dropped on; the new tab strip opens under it. */
async function popout(serial, at) {
  const panel = dock.getPanel(serial);
  const { size } = views.get(serial);
  const ratio = size ? size.width / size.height : 9 / 18;
  const height = Math.min(820, screen.availHeight - 80);
  const width = Math.round(Math.min((height - 36) * ratio + 40, screen.availWidth * 0.8));
  const n = dock.getPopouts().length;
  const opened = await dock.addPopoutGroup(panel, {
    position: at
      ? { left: at.x - 60, top: Math.max(0, at.y - 48), width, height }
      : { left: window.screenX + 80 + n * 40, top: Math.max(20, window.screenY + 20 + n * 30), width, height },
    // This load listener comes before dockview's, so ours is also first on beforeunload:
    // dockview then moves whatever is still inside back to the main window.
    onDidOpen: ({ window: w }) => w.addEventListener('load', () => {
      w.addEventListener('beforeunload', () => endMirrorsOf(w));
    }),
  });
  if (opened) panel.api.getWindow().document.title = panel.title;
  else toast('Không mở được cửa sổ', { error: true });
}

/** Closing a window ends the mirrors in it; panels docked back have already left it. */
function endMirrorsOf(w) {
  const inside = dock.panels.filter((p) => {
    const { location } = p.group.api;
    return location.type === 'popout' && location.getWindow() === w;
  });
  setTimeout(() => inside.forEach((p) => dock.getPanel(p.id) === p && p.api.close()));
}

/** From its own window back to the main one, next to the other tabs. */
function dockBack(panel) {
  const group = dock.panels.find(inGrid)?.group ?? dock.addGroup({ direction: 'right' });
  panel.api.moveTo({ group, position: 'center' });
}

/* Dragging tabs between windows. dockview handles drops on its own tab strips and
   panes, in every window; what is missing is a drop outside all windows, and a drop
   on the main window when it has no tab left. */

let dragged = []; // panels being dragged

function startDrag(panels, event) {
  dragged = panels;
  // The tab leaves its document when it is dropped elsewhere, and then gets no dragend.
  event.target?.addEventListener('dragend', () => dropOutside(panels), { once: true });
}
dock.onWillDragPanel((e) => startDrag([e.panel], e.nativeEvent));
dock.onWillDragGroup((e) => startDrag([...e.group.panels], e.nativeEvent));

async function dropOutside(panels) {
  dragged = [];
  const at = await window.mirror.dropPoint();
  const [first, ...rest] = panels.filter((p) => dock.getPanel(p.id) === p);
  if (at.inside || !first) return;
  const { location } = first.api;
  const mates = location.type === 'popout'
    && dock.panels.filter((p) => p.api.location.type === 'popout' && p.api.getWindow() === first.api.getWindow());
  if (mates && mates.length === rest.length + 1) {
    first.api.getWindow().moveTo(at.x - 60, Math.max(0, at.y - 48)); // it already has the window to itself
    return;
  }
  await popout(first.id, at);
  for (const p of rest) p.api.moveTo({ group: first.group, position: 'center' });
}

const dockBox = $('#dock');
const acceptsAll = () => dragged.length > 0 && !dock.panels.some(inGrid);
dockBox.addEventListener('dragover', (e) => {
  if (!acceptsAll()) return;
  e.preventDefault();
  e.stopPropagation();
  e.dataTransfer.dropEffect = 'move';
  dockBox.classList.add('drop');
}, { capture: true });
dockBox.addEventListener('dragleave', (e) => {
  if (!dockBox.contains(e.relatedTarget)) dockBox.classList.remove('drop');
});
dockBox.addEventListener('drop', (e) => {
  dockBox.classList.remove('drop');
  if (!acceptsAll()) return;
  e.preventDefault();
  e.stopPropagation();
  const panels = dragged;
  dragged = [];
  panels.forEach(dockBack);
  panels[0].api.setActive();
}, { capture: true });

/** Everything back into one group of tabs in the main window. */
function merge() {
  const [first, ...rest] = [...dock.panels.filter(inGrid), ...dock.panels.filter((p) => !inGrid(p))];
  if (!first) return null;
  if (!inGrid(first)) dockBack(first);
  for (const p of rest) {
    if (p.group !== first.group) p.api.moveTo({ group: first.group, position: 'center' });
  }
  first.api.setActive();
  return [first, ...rest];
}

/** One cell per device, with the number of columns that shows them largest. */
function tile() {
  const panels = merge();
  if (!panels || panels.length < 2) return;
  const { width, height } = $('#dock').getBoundingClientRect();
  const n = panels.length;
  const ratios = panels.map((p) => {
    const s = views.get(p.id).size;
    return s ? s.width / s.height : 0.5;
  });
  const area = (cols) => {
    const w = width / cols - 40;
    const h = height / Math.ceil(n / cols) - 36;
    return ratios.reduce((sum, r) => sum + Math.min(w, h * r) ** 2 / r, 0);
  };
  let cols = 1;
  for (let c = 2; c <= n; c++) if (area(c) > area(cols)) cols = c;
  for (let i = 1; i < cols; i++) panels[i].api.moveTo({ group: panels[i - 1].group, position: 'right' });
  for (let i = cols; i < n; i++) panels[i].api.moveTo({ group: panels[i - cols].group, position: 'bottom' });
}

$('#tile').onclick = tile;
$('#merge').onclick = merge;

/* ---------- sidebar ---------- */

let devices = [];
const STATES = {
  unauthorized: 'Mở khóa máy và bấm “Cho phép gỡ lỗi USB”',
  authorizing: 'Đang xác thực…',
  connecting: 'Đang kết nối…',
  offline: 'Ngoại tuyến, thử rút cáp cắm lại',
};
const KINDS = { usb: 'USB', wifi: 'Wi-Fi', emulator: 'Máy ảo' };
let adbState = {};

function card(d) {
  const ready = d.state === 'device';
  const view = views.get(d.serial);
  const info = [d.brand, d.android && `Android ${d.android}`, KINDS[d.kind], d.battery != null && `${d.battery}%`];
  const main = el('button', {
    type: 'button',
    className: 'open',
    disabled: !ready,
    title: ready ? 'Mở màn hình' : '',
    onclick: () => open(d.serial),
  },
  el('span', { className: 'dot' }),
  el('span', { className: 'text' },
    el('b', { textContent: d.model }),
    el('small', { textContent: d.serial }),
    el('small', { textContent: ready ? info.filter(Boolean).join(' · ') : STATES[d.state] ?? d.state })));
  const actions = el('div', { className: 'actions' });
  if (view) actions.append(iconButton('close', 'Ngừng mirror', () => dock.getPanel(d.serial)?.api.close()));
  else if (ready) {
    actions.append(
      iconButton('tab', 'Mở trong tab', () => open(d.serial, 'tab')),
      iconButton('split', 'Mở ô bên cạnh', () => open(d.serial, 'split')),
      iconButton('window', 'Mở cửa sổ riêng', () => open(d.serial, 'window')),
    );
  }
  if (d.kind === 'wifi' && !view) {
    actions.append(iconButton('close', 'Ngắt Wi-Fi', () => window.mirror.disconnectWifi(d.serial)));
  }
  const node = el('div', { className: `device ${ready ? 'ready' : 'blocked'} ${view?.status ?? ''}` }, main, actions);
  node.setAttribute('role', 'listitem');
  return node;
}

function renderDevices() {
  $('#count').textContent = devices.length || '';
  const list = $('#devices');
  if (!devices.length) {
    list.replaceChildren(el('div', { className: 'hint' }, el('p', {
      textContent: adbState.error ?? 'Chưa có thiết bị. Bật “Gỡ lỗi USB” trong Tùy chọn nhà phát triển rồi cắm cáp.',
    })));
  } else {
    list.replaceChildren(...devices.map(card));
  }
}

function updateDevices(next) {
  const wasReady = new Set(devices.filter((d) => d.state === 'device').map((d) => d.serial));
  adbState = next;
  devices = next.devices;
  for (const d of devices) {
    // A device that comes back resumes by itself.
    if (d.state === 'device' && !wasReady.has(d.serial) && views.get(d.serial)?.status === 'ended') views.get(d.serial).start();
  }
  renderDevices();
}
window.mirror.onDevices(updateDevices);
window.mirror.getState().then(updateDevices);
$('#refresh').onclick = () => window.mirror.refresh();

$('#wifi').onsubmit = async (e) => {
  e.preventDefault();
  const address = $('#address').value.trim();
  if (!address) return;
  toast(`Đang kết nối ${address}…`, { sticky: true });
  const r = await window.mirror.connectWifi(address);
  toast(r.ok ? `Đã kết nối ${r.value}` : r.error, { error: !r.ok });
};

const modes = [...document.querySelectorAll('#mode button')];
const showMode = () => modes.forEach((b) => b.setAttribute('aria-checked', b.dataset.mode === prefs.mode));
for (const b of modes) {
  b.onclick = () => {
    prefs.mode = b.dataset.mode;
    savePrefs();
    showMode();
  };
}
showMode();

for (const input of document.querySelectorAll('#quality [name]')) {
  const prop = input.type === 'checkbox' ? 'checked' : 'value';
  input[prop] = prefs[input.name];
  input.onchange = () => {
    prefs[input.name] = input[prop];
    savePrefs();
  };
}
$('#apply').onclick = () => views.forEach((v) => v.start());
