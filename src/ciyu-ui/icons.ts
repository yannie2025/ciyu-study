/**
 * 本地内联 Lucide 线性图标集（ISC License — https://lucide.dev/license）
 * 零外部 CDN，直接打包进 Obsidian 插件，离线可用。
 */

export type IconName =
  | 'search'
  | 'x'
  | 'corner-down-left'
  | 'volume-2'
  | 'pencil'
  | 'chevron-down'
  | 'file-text'
  | 'file-plus'
  | 'bookmark'
  | 'bookmark-check'
  | 'calendar-plus'
  | 'calendar-check'
  | 'calendar-days'
  | 'book-open'
  | 'layers'
  | 'sliders'
  | 'plus'
  | 'trash-2'
  | 'download'
  | 'upload'
  | 'refresh-cw'
  | 'check'
  | 'copy'
  | 'alert-circle'
  | 'sparkles'
  | 'external-link'
  | 'eye'
  | 'pin'
  | 'cpu'
  | 'wifi'
  | 'wifi-off'
  | 'folder'
  | 'headphones'
  | 'play'
  | 'pause'
  | 'play-solid'
  | 'pause-solid'
  | 'rewind-solid'
  | 'fast-forward-solid'
  | 'rotate-ccw'
  | 'repeat'
  | 'link'
  | 'list'
  | 'arrow-left'
  | 'arrow-right'
  | 'shield-alert'
  | 'skip-back'
  | 'skip-forward'
  | 'flag'
  | 'arrow-up-right'
  | 'languages'
  | 'undo-2'
  | 'check-circle-2'
  | 'database'
  | 'scan-text'
  | 'more-horizontal'
  | 'panel-right-close'
  | 'network'
  | 'maximize-2'
  | 'activity-rings'
  | 'keyboard';

const ICON_PATHS: Record<IconName, string> = {
  search:
    '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  x:
    '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  'corner-down-left':
    '<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
  'volume-2':
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  pencil:
    '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  'chevron-down':
    '<path d="m6 9 6 6 6-6"/>',
  'file-text':
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  'file-plus':
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 18v-6"/>',
  bookmark:
    '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  'bookmark-check':
    '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z"/><path d="m9 10 2 2 4-4"/>',
  'calendar-plus':
    '<path d="M8 2v4"/><path d="M16 2v4"/><path d="M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8"/><path d="M3 10h18"/><path d="M16 19h6"/><path d="M19 16v6"/>',
  'calendar-check':
    '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  'calendar-days':
    '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>',
  'book-open':
    '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  layers:
    '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  sliders:
    '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  plus:
    '<path d="M5 12h14"/><path d="M12 5v14"/>',
  'trash-2':
    '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  upload:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  'refresh-cw':
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  check:
    '<path d="M20 6 9 17l-5-5"/>',
  copy:
    '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  'alert-circle':
    '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  sparkles:
    '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  'external-link':
    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  eye:
    '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  pin:
    '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  cpu:
    '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/>',
  wifi:
    '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
  'wifi-off':
    '<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>',
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  headphones:
    '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
  play:
    '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause:
    '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
  'play-solid':
    '<path d="M7.5 5.72c0-1.22 1.32-1.98 2.37-1.37l9.9 6.28c1.05.61 1.05 2.13 0 2.74l-9.9 6.28c-1.05.61-2.37-.15-2.37-1.37V5.72Z" fill="currentColor" stroke="none"/>',
  'pause-solid':
    '<rect x="6" y="4.5" width="4.4" height="15" rx="1.6" fill="currentColor" stroke="none"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="1.6" fill="currentColor" stroke="none"/>',
  'rewind-solid':
    '<path d="M11.6 7.05c0-.95-1.06-1.52-1.86-1.01l-6.6 4.95c-.62.46-.62 1.56 0 2.02l6.6 4.95c.8.51 1.86-.06 1.86-1.01V7.05Z" fill="currentColor" stroke="none"/><path d="M20.4 7.05c0-.95-1.06-1.52-1.86-1.01l-6.6 4.95c-.62.46-.62 1.56 0 2.02l6.6 4.95c.8.51 1.86-.06 1.86-1.01V7.05Z" fill="currentColor" stroke="none"/>',
  'fast-forward-solid':
    '<path d="M3.6 7.05c0-.95 1.06-1.52 1.86-1.01l6.6 4.95c.62.46.62 1.56 0 2.02l-6.6 4.95c-.8.51-1.86-.06-1.86-1.01V7.05Z" fill="currentColor" stroke="none"/><path d="M12.4 7.05c0-.95 1.06-1.52 1.86-1.01l6.6 4.95c.62.46.62 1.56 0 2.02l-6.6 4.95c-.8.51-1.86-.06-1.86-1.01V7.05Z" fill="currentColor" stroke="none"/>',
  'rotate-ccw':
    '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  repeat:
    '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  link:
    '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  list:
    '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
  'arrow-left':
    '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'arrow-right':
    '<path d="m12 5 7 7-7 7"/><path d="M5 12h14"/>',
  'shield-alert':
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  'skip-back':
    '<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" x2="5" y1="19" y2="5"/>',
  'skip-forward':
    '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" x2="19" y1="5" y2="19"/>',
  flag:
    '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  'arrow-up-right':
    '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  languages:
    '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  'undo-2':
    '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  'check-circle-2':
    '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  database:
    '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
  'scan-text':
    '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 8h8"/><path d="M7 12h10"/><path d="M7 16h6"/>',
  'more-horizontal':
    '<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  'panel-right-close':
    '<rect width="18" height="18" x="3" y="3" rx="3"/><path d="M15 3v18"/><path d="m8 9 3 3-3 3"/>',
  network:
    '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
  'maximize-2':
    '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
  'activity-rings':
    '<path d="M12 2.5a9.5 9.5 0 1 1-6.7 2.8"/><path d="M12 6a6 6 0 1 1-4.8 2.4"/><path d="M12 9.5a2.5 2.5 0 1 1-2.2 1.3"/>',
  keyboard:
    '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M7 16h10"/>',
};

/**
 * 「词屿 · Word Island」专属几何矢量图标（书卷岛屿 + 海浪 + 星芒）
 * viewBox="0 0 24 24"，在 16px Ribbon 栏与 40px 品牌大图标下均保持锐利清晰。
 */
export const CIYU_BRAND_ICON_INNER =
  '<path d="M4 15.5c2.4-1.2 4.8-1.2 8 0 3.2-1.2 5.6-1.2 8 0"/><path d="M5.5 14.5V9.2c0-.9.7-1.6 1.6-1.7 1.7-.2 3.3.3 4.9 1.3 1.6-1 3.2-1.5 4.9-1.3.9.1 1.6.8 1.6 1.7v5.3"/><path d="M12 8.8v6.5"/><path d="M3.5 18.8c2.2 1.1 4.4 1.1 6.6 0 1.2-.6 2.6-.6 3.8 0 2.2 1.1 4.4 1.1 6.6 0"/><path d="M12 2.6l.65 1.55 1.55.65-1.55.65L12 7l-.65-1.55L9.8 4.8l1.55-.65Z" fill="currentColor" stroke="none"/>';

import { el } from './dom';

function appendSvgMarkup(target: HTMLElement, svgMarkup: string): void {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg && svg.nodeName.toLowerCase() === 'svg') {
      target.appendChild(document.importNode(svg, true));
    }
  }
}

export function createBrandLogo(): HTMLSpanElement {
  const wrapper = el('span', 'ciyu-brand-svg');
  wrapper.setAttribute('aria-hidden', 'true');
  appendSvgMarkup(
    wrapper,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" focusable="false">${CIYU_BRAND_ICON_INNER}</svg>`
  );
  return wrapper;
}

export function createIcon(name: IconName, size: 'sm' | 'md' | 'lg' = 'md'): HTMLSpanElement {
  const wrapper = el('span', size === 'md' ? 'ciyu-icon' : `ciyu-icon ciyu-icon--${size}`);
  wrapper.setAttribute('aria-hidden', 'true');
  appendSvgMarkup(
    wrapper,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16">${ICON_PATHS[name]}</svg>`
  );
  return wrapper;
}
