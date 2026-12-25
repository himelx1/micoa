/** Inline SVG icons for the toolbar and HUD (24×24, currentColor). */

const wrap = (body: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS: Record<string, string> = {
  cursor: wrap('<path d="M4 3l7 17 2.2-6.4L20 11z" fill="currentColor" stroke="none"/>'),
  road: wrap('<path d="M7 3v18M17 3v18"/><path d="M12 5v3M12 11v3M12 17v2" stroke-dasharray="2 2"/>'),
  home: wrap('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>'),
  shop: wrap('<path d="M4 9h16l-1.4-4H5.4z"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/>'),
  factory: wrap('<path d="M3 21V10l5 3V10l5 3V8l5 3v10z"/><path d="M7 21v-4h3v4"/>'),
  bolt: wrap('<path d="M13 2L4 14h6l-1 8 9-12h-6z" fill="currentColor" stroke="none"/>'),
  drop: wrap('<path d="M12 3s6 6.2 6 10a6 6 0 11-12 0c0-3.8 6-10 6-10z"/>'),
  school: wrap('<path d="M12 3L2 8l10 5 10-5z"/><path d="M6 11v6c0 1.5 3 3 6 3s6-1.5 6-3v-6"/>'),
  cross: wrap('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'),
  heart: wrap('<path d="M12 20s-7-4.3-7-9a4 4 0 017-2.6A4 4 0 0119 11c0 4.7-7 9-7 9z"/>'),
  shield: wrap('<path d="M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6z"/><path d="M9 12l2 2 4-4"/>'),
  flame: wrap('<path d="M12 3c3 5 5 6.5 5 10a5 5 0 01-10 0c0-2 1-3.5 2-5 .5 2 2 3 3 3 .5-3-.5-5 0-8z"/>'),
  tree: wrap('<path d="M12 3l5 7h-3l4 6H6l4-6H7z"/><path d="M12 16v5"/>'),
  plaza: wrap('<circle cx="12" cy="11" r="3"/><path d="M4 20h16M6 20v-4M18 20v-4"/>'),
  hammer: wrap('<path d="M4 20l6-6"/><path d="M9 9l6-6 6 6-6 6z"/><path d="M6 15l3 3"/>'),
  pause: wrap('<path d="M8 5v14M16 5v14" stroke-width="2.4"/>'),
  play: wrap('<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>'),
  money: wrap('<circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 9.5h4a1.8 1.8 0 010 3.6h-4a1.8 1.8 0 000 3.6h4"/>'),
  people: wrap('<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"/><path d="M16 6.5a3 3 0 010 5.8M18 20c0-2.4-1-4-2.5-4.8"/>'),
  mood: wrap('<circle cx="12" cy="12" r="9"/><path d="M8.5 10h.01M15.5 10h.01M8.5 15c1-1.3 2-2 3.5-2s2.5.7 3.5 2"/>'),
  calendar: wrap('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  menu: wrap('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  layers: wrap('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
  chart: wrap('<path d="M4 20V6M4 20h16"/><path d="M8 16v-4M12 16V9M16 16v-6"/>'),
  grid: wrap('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
};

export function icon(name: string, cls = ''): string {
  const svg = ICONS[name] ?? ICONS.cursor;
  return `<span class="icon ${cls}" aria-hidden="true">${svg}</span>`;
}
