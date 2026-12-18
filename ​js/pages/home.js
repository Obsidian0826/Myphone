import {
  STORES,
  getAssetUrl,
  getById,
  getSetting,
  DEFAULT_THEME_CONFIG
} from '../db.js';
import { escapeHtml, icon, navigate } from '../app.js';
import { showToast } from '../components/toast.js';

export const DESKTOP_APPS = [
  {
    id: 'chats',
    label: '消息',
    icon: 'chat',
    route: '#chats',
    gradient: 'linear-gradient(145deg, #22c55e, #16a34a)'
  },
  {
    id: 'characters',
    label: '通讯录',
    icon: 'users',
    route: '#characters',
    gradient: 'linear-gradient(145deg, #3b82f6, #2563eb)'
  },
  {
    id: 'presets',
    label: '预设',
    icon: 'sliders',
    route: '#presets',
    gradient: 'linear-gradient(145deg, #8b5cf6, #6d28d9)'
  },
  {
    id: 'worldbooks',
    label: '世界书',
    icon: 'globe',
    route: '#worldbooks',
    gradient: 'linear-gradient(145deg, #0ea5e9, #0284c7)'
  },
  {
    id: 'theme',
    label: '美化',
    icon: 'palette',
    route: '#theme',
    gradient: 'linear-gradient(145deg, #f59e0b, #d97706)'
  },
  {
    id: 'settings',
    label: '设置',
    icon: 'settings',
    route: '#settings',
    gradient: 'linear-gradient(145deg, #52525b, #27272a)'
  },
  {
    id: 'v2_ledger',
    label: '记账本',
    icon: 'wallet',
    route: '',
    v2: true,
    gradient: 'linear-gradient(145deg, #f97316, #ea580c)'
  },
  {
    id: 'v2_parallel',
    label: '平行世界',
    icon: 'layers',
    route: '',
    v2: true,
    gradient: 'linear-gradient(145deg, #ec4899, #be185d)'
  }
];

const DOCK_APP_IDS = ['chats', 'characters', 'theme', 'settings'];

function formatClockParts() {
  const now = new Date();
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const month = now.getMonth() + 1;
  const day = now.getDate();
  return {
    time: `${hh}:${mm}`,
    date: `${month}月${day}日 ${weekdays[now.getDay()]}`
  };
}

export async function render(container) {
  const [themeConfig, activeUserId] = await Promise.all([
    getSetting('theme_config', DEFAULT_THEME_CONFIG),
    getSetting('active_user_id', 'user_default')
  ]);
  const activeUser = await getById(STORES.USERS, activeUserId);
  const cfg = { ...DEFAULT_THEME_CONFIG, ...(themeConfig || {}) };
  const appIcons = cfg.appIcons || {};

  // 预加载自定义 App 图标 URL
  const iconUrls = {};
  for (const app of DESKTOP_APPS) {
    if (appIcons[app.id]) {
      iconUrls[app.id] = await getAssetUrl(appIcons[app.id]);
    }
  }

  const clock = formatClockParts();
  const hasWallpaper = Boolean(cfg.wallpaperAssetId);

  const renderTile = (app, showLabel = true) => {
    const customUrl = iconUrls[app.id];
    const iconInner = customUrl
      ? `<img src="${customUrl}" alt="${escapeHtml(app.label)}" />`
      : icon(app.icon, showLabel ? 26 : 24);
    const bgStyle = customUrl ? '' : `style="background:${app.gradient};"`;
    return `
      <button
        type="button"
        class="app-tile"
        data-app-id="${app.id}"
        data-route="${app.route}"
        data-v2="${app.v2 ? '1' : '0'}"
        title="${escapeHtml(app.label)}"
      >
        <div class="app-icon-box${app.v2 ? ' is-v2' : ''}" ${bgStyle}>
          ${iconInner}
        </div>
        ${showLabel ? `<span class="app-icon-label">${escapeHtml(app.label)}</span>` : ''}
      </button>
    `;
  };

  const dockApps = DOCK_APP_IDS.map((id) => DESKTOP_APPS.find((a) => a.id === id)).filter(Boolean);

  container.innerHTML = `
    <div class="home-screen${hasWallpaper ? ' has-wallpaper' : ''}">
      <div>
        <div class="home-clock-widget">
          <div class="clock-time" id="home-clock-time">${clock.time}</div>
          <div class="clock-date-row">
            <span id="home-clock-date">${clock.date}</span>
            <button type="button" class="clock-persona-pill" id="home-user-pill" title="切换当前 User 身份">
              ${icon('user', 12)}
              <span>${escapeHtml(activeUser?.name || '旅人')}</span>
            </button>
          </div>
        </div>

        <div class="app-grid">
          ${DESKTOP_APPS.map((app) => renderTile(app, true)).join('')}
        </div>
      </div>

      <div class="home-dock">
        ${dockApps.map((app) => renderTile(app, false)).join('')}
      </div>
    </div>
  `;

  container.querySelector('#home-user-pill')?.addEventListener('click', () => {
    navigate('#characters');
  });

  container.querySelectorAll('.app-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      const route = tile.getAttribute('data-route');
      const isV2 = tile.getAttribute('data-v2') === '1';
      if (isV2 || !route) {
        showToast('该模块为 V2 规划功能，数据表字段已提前预留');
        return;
      }
      navigate(route);
    });
  });

  const timer = window.setInterval(() => {
    const next = formatClockParts();
    const tEl = container.querySelector('#home-clock-time');
    const dEl = container.querySelector('#home-clock-date');
    if (tEl) tEl.textContent = next.time;
    if (dEl) dEl.textContent = next.date;
  }, 15000);

  return () => {
    window.clearInterval(timer);
  };
}
