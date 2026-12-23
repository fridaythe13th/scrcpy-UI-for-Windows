const PATHS = {
  refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.5M13 2v3h-3"/>',
  tab: '<path d="M2 13V3h5l1 2h6v8z"/>',
  split: '<rect x="2" y="3" width="12" height="10" rx="1"/><path d="M8 3v10"/>',
  window: '<path d="M6 3H3v10h10v-3M9 2h5v5M14 2 8 8"/>',
  grid: '<rect x="2" y="2" width="5" height="5"/><rect x="9" y="2" width="5" height="5"/><rect x="2" y="9" width="5" height="5"/><rect x="9" y="9" width="5" height="5"/>',
  dock: '<path d="M10 3h3v10H3v-3M8 3H3v5M3 3l6 6"/>',
  back: '<path d="M11 3 5 8l6 5z"/>',
  home: '<circle cx="8" cy="8" r="5"/>',
  recents: '<rect x="3.5" y="3.5" width="9" height="9" rx="1"/>',
  volumeUp: '<path d="M2 6h2l3-3v10L4 10H2zM12 6v4M10 8h4"/>',
  volumeDown: '<path d="M2 6h2l3-3v10L4 10H2zM10 8h4"/>',
  power: '<path d="M8 2v6M4.5 4.5a5 5 0 1 0 7 0"/>',
  rotate: '<rect x="5.5" y="4" width="5" height="8" rx="1"/><path d="M2 9a6 6 0 0 0 4 5M14 7a6 6 0 0 0-4-5"/>',
  screenOff: '<rect x="4" y="2" width="8" height="12" rx="1"/><path d="m2 14 12-12"/>',
  camera: '<path d="M2 5h3l1-2h4l1 2h3v8H2z"/><circle cx="8" cy="9" r="2.2"/>',
  bell: '<path d="M4 11V7a4 4 0 0 1 8 0v4l1 1H3zM7 14h2"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  phone: '<rect x="4.5" y="1.5" width="7" height="13" rx="1.5"/><path d="M7 12.5h2"/>',
};

export const icon = (name) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${PATHS[name]}</svg>`;

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { html, ...rest } = props;
  Object.assign(node, rest);
  if (html) node.innerHTML = html; // icons only, never device-provided text
  node.append(...children);
  return node;
}

export const iconButton = (name, title, onclick) => {
  const b = el('button', { type: 'button', className: 'icon', title, html: icon(name), onclick });
  b.setAttribute('aria-label', title);
  return b;
};
