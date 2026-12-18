import {
  ensureSeedData,
  getAssetUrl,
  getSetting,
  DEFAULT_THEME_CONFIG
} from './db.js';
import { closeAllModals } from './components/modal.js';
import { showToast } from './components/toast.js';

/* ================= 内联 SVG 图标集（零外部 CDN） ================= */
const SVG_PATHS = {
  back: '<path d="M15 18l-6-6 6-6"/>',
  chevronRight: '<path d="M9 18l6-6-6-6"/>',
  chevronLeft: '<path d="M15 18l-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M18 6L6 18M6 6l12 12"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  bookOpen: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.9-4.5-8.6-10-8.6z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 3l.8 2.2L22 6l-2.2.8L19 9l-.8-2.2L16 6l2.2-.8L19 3z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>',
  wallet: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M16 12h4"/><circle cx="16" cy="12" r="1"/>',
  mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a1 1 0 0 0 0-2H8a1 1 0 0 0 0 2h1z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  brain: '<path d="M9.5 2a3.5 3.5 0 0 0-3.2 4.9A3.5 3.5 0 0 0 4 10.2a3.5 3.5 0 0 0 1.4 6.7A3.5 3.5 0 0 0 9.5 22H11V2z"/><path d="M14.5 2a3.5 3.5 0 0 1 3.2 4.9A3.5 3.5 0 0 1 20 10.2a3.5 3.5 0 0 1-1.4 6.7A3.5 3.5 0 0 1 14.5 22H13V2z"/>',
  arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  arrowDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  more: '<circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/><circle cx="5" cy="12" r="1.5" fill="currentColor"/>',
  swap: '<path d="M16 3l4 4-4 4"/><path d="M20 7H4"/><path d="M8 21l-4-4 4-4"/><path d="M4 17h16"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>'
};

export function icon(name, size = 20, className = '') {
  const path = SVG_PATHS[name] || SVG_PATHS.sparkles;
  const cls = className ? ` class="${className}"` : '';
  return `<svg${cls} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  ) {
    return `${hh}:${mm}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function renderAvatarHtml(name = '?', url = '', sizeClass = 'avatar-md') {
  const initial = escapeHtml((String(name || '?').trim() || '?').slice(0, 1).toUpperCase());
  if (url) {
    return `<div class="avatar ${sizeClass}"><img src="${url}" alt="${escapeHtml(name)}" /></div>`;
  }
  return `<div class="avatar ${sizeClass}">${initial}</div>`;
}

/* ================= 主题与自定义 CSS 应用 ================= */
const THEME_META_COLORS = {
  'minimal-light': '#f6f6f7',
  'native-ios': '#f2f2f7',
  'midnight-dark': '#101216',
  'warm-journal': '#f8f4ec',
  'cool-glass': '#eaf0f6'
};

let currentWallpaperUrl = '';

export async function applyThemeConfig(config = null) {
  const cfg = {
    ...DEFAULT_THEME_CONFIG,
    ...(config || (await getSetting('theme_config', DEFAULT_THEME_CONFIG)))
  };

  const root = document.documentElement;
  root.setAttribute('data-theme', cfg.theme || 'minimal-light');

  const setOrClear = (prop, val) => {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      root.style.setProperty(prop, String(val));
    } else {
      root.style.removeProperty(prop);
    }
  };

  setOrClear('--accent', cfg.accent);
  setOrClear('--bubble-user-bg', cfg.bubbleUserBg);
  setOrClear('--bubble-ai-bg', cfg.bubbleAiBg);
  setOrClear('--radius-base', cfg.radiusBase ? `${cfg.radiusBase}px` : '');
  setOrClear('--online-font-size', cfg.onlineFontSize ? `${cfg.onlineFontSize}px` : '');
  setOrClear('--online-line-height', cfg.onlineLineHeight || '');
  setOrClear('--offline-font-size', cfg.offlineFontSize ? `${cfg.offlineFontSize}px` : '');
  setOrClear('--offline-line-height', cfg.offlineLineHeight || '');

  if (cfg.offlineFontFamily === 'serif') {
    root.style.setProperty('--offline-font-family', 'var(--font-serif)');
  } else if (cfg.offlineFontFamily === 'sans') {
    root.style.setProperty('--offline-font-family', 'var(--font-sans)');
  } else {
    root.style.removeProperty('--offline-font-family');
  }

  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', THEME_META_COLORS[cfg.theme] || '#f6f6f7');
  }

  const styleTag = document.getElementById('user-custom-css');
  if (styleTag) {
    styleTag.textContent = cfg.customCss || '';
  }

  currentWallpaperUrl = cfg.wallpaperAssetId ? await getAssetUrl(cfg.wallpaperAssetId) : '';
  syncHomeWallpaper();
}

export function syncHomeWallpaper() {
  const screen = document.getElementById('phone-screen');
  if (!screen) return;
  if (screen.classList.contains('is-home') && currentWallpaperUrl) {
    screen.style.backgroundImage = `url("${currentWallpaperUrl}")`;
  } else {
    screen.style.backgroundImage = '';
  }
}

/* ================= Hash 路由 ================= */
const ROUTES = [
  { key: 'home', match: /^#?\/?(?:home)?$/, loader: () => import('./pages/home.js') },
  { key: 'chats', match: /^#\/?chats$/, loader: () => import('./pages/chat-list.js') },
  { key: 'chat-online', match: /^#\/?chat-online\/([^/]+)$/, loader: () => import('./pages/chat-online.js') },
  { key: 'chat-offline', match: /^#\/?chat-offline\/([^/]+)$/, loader: () => import('./pages/chat-offline.js') },
  { key: 'characters', match: /^#\/?characters$/, loader: () => import('./pages/characters.js') },
  { key: 'presets', match: /^#\/?presets$/, loader: () => import('./pages/presets.js') },
  { key: 'worldbooks', match: /^#\/?worldbooks$/, loader: () => import('./pages/worldbooks.js') },
  { key: 'theme', match: /^#\/?theme$/, loader: () => import('./pages/theme-editor.js') },
  { key: 'settings', match: /^#\/?settings$/, loader: () => import('./pages/settings.js') }
];

let currentCleanup = null;
let renderTicket = 0;

export function navigate(hash) {
  const target = hash.startsWith('#') ? hash : `#${hash}`;
  if (window.location.hash === target) {
    renderRoute();
  } else {
    window.location.hash = target;
  }
}

async function renderRoute() {
  const ticket = ++renderTicket;
  closeAllModals();

  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch {
      // 忽略旧页面清理异常
    }
    currentCleanup = null;
  }

  const hash = window.location.hash || '#home';
  let matchedRoute = ROUTES[0];
  let params = [];

  for (const r of ROUTES) {
    const m = hash.match(r.match);
    if (m) {
      matchedRoute = r;
      params = m.slice(1).map((p) => decodeURIComponent(p));
      break;
    }
  }

  const screen = document.getElementById('phone-screen');
  const viewport = document.getElementById('app-viewport');
  if (!viewport) return;

  screen.classList.toggle('is-home', matchedRoute.key === 'home');
  syncHomeWallpaper();

  viewport.innerHTML = `<div class="page flex-center"><span class="spinner text-muted"></span></div>`;

  try {
    const mod = await matchedRoute.loader();
    if (ticket !== renderTicket) return;

    viewport.innerHTML = '';
    const cleanup = await mod.render(viewport, {
      params,
      route: matchedRoute.key,
      navigate
    });
    if (ticket === renderTicket && typeof cleanup === 'function') {
      currentCleanup = cleanup;
    }
  } catch (err) {
    if (ticket !== renderTicket) return;
    console.error('[MiniPhone Route Error]', err);
    viewport.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button class="btn-icon" id="err-back-btn" type="button">${icon('home', 18)}</button>
          </div>
          <div class="page-header-title">页面加载失败</div>
          <div class="page-header-actions"></div>
        </div>
        <div class="page-body">
          <div class="empty-state">
            <div class="empty-state-icon">${icon('compass', 22)}</div>
            <div class="text-secondary">无法加载页面模块（${escapeHtml(matchedRoute.key)}）</div>
            <div class="text-xs text-muted">${escapeHtml(err?.message || String(err))}</div>
            <button class="btn btn-primary btn-sm mt-sm" id="err-home-btn" type="button">返回桌面</button>
          </div>
        </div>
      </div>
    `;
    viewport.querySelector('#err-back-btn')?.addEventListener('click', () => navigate('#home'));
    viewport.querySelector('#err-home-btn')?.addEventListener('click', () => navigate('#home'));
  }
}

/* ================= 状态栏时钟与启动流程 ================= */
function updateStatusClock() {
  const el = document.getElementById('status-time');
  if (!el) return;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  el.textContent = `${hh}:${mm}`;
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // 非 HTTPS 或受限环境静默忽略
  });
}

async function bootstrap() {
  updateStatusClock();
  window.setInterval(updateStatusClock, 15000);

  document.getElementById('home-indicator-btn')?.addEventListener('click', () => {
    navigate('#home');
  });

  try {
    await ensureSeedData();
    await applyThemeConfig();
  } catch (err) {
    console.error('[MiniPhone Init Error]', err);
    showToast('本地数据库初始化异常，请检查浏览器隐私模式设置', 'error', 3600);
  }

  window.addEventListener('hashchange', renderRoute);
  if (!window.location.hash) {
    window.location.replace('#home');
  }
  await renderRoute();
  registerServiceWorker();
}

bootstrap();
