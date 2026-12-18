import {
  DEFAULT_THEME_CONFIG,
  getAssetUrl,
  getSetting,
  saveImageAsset,
  setSetting
} from '../db.js';
import { applyThemeConfig, escapeHtml, icon, navigate } from '../app.js';
import { confirmDialog, showToast } from '../components/toast.js';
import { DESKTOP_APPS } from './home.js';

const BUILTIN_THEMES = [
  {
    id: 'minimal-light',
    name: '极简白灰',
    desc: '纯白浅灰分层 · 日间默认',
    bg: '#f4f4f6',
    bubbleA: '#ffffff',
    bubbleB: '#18181b'
  },
  {
    id: 'native-ios',
    name: '拟真原生',
    desc: '磨砂质感 · 经典气泡配色',
    bg: '#ededed',
    bubbleA: '#ffffff',
    bubbleB: '#95ec69'
  },
  {
    id: 'midnight-dark',
    name: '午夜护眼',
    desc: '深炭灰底色 · 柔和低饱和',
    bg: '#101216',
    bubbleA: '#1b1f27',
    bubbleB: '#7f9cf5'
  },
  {
    id: 'warm-journal',
    name: '暖调手账',
    desc: '奶油纸感 · 鼠尾草绿大圆角',
    bg: '#f5efe4',
    bubbleA: '#fffdf8',
    bubbleB: '#688472'
  },
  {
    id: 'cool-glass',
    name: '冷调玻璃',
    desc: '灰蓝雾面 · 杂志细体质感',
    bg: '#e5edf5',
    bubbleA: '#ffffff',
    bubbleB: '#36648b'
  }
];

export async function render(container) {
  let cfg = {
    ...DEFAULT_THEME_CONFIG,
    ...((await getSetting('theme_config', DEFAULT_THEME_CONFIG)) || {})
  };
  cfg.appIcons = { ...(cfg.appIcons || {}) };

  async function saveAndApply(toastMsg = '') {
    await setSetting('theme_config', cfg);
    await applyThemeConfig(cfg);
    if (toastMsg) showToast(toastMsg, 'success');
  }

  async function draw() {
    const wallpaperUrl = cfg.wallpaperAssetId ? await getAssetUrl(cfg.wallpaperAssetId) : '';
    const chatBgUrl = cfg.chatBgAssetId ? await getAssetUrl(cfg.chatBgAssetId) : '';
    const editableApps = DESKTOP_APPS.filter((a) => !a.v2);
    const iconPreviewUrls = {};
    for (const app of editableApps) {
      if (cfg.appIcons[app.id]) {
        iconPreviewUrls[app.id] = await getAssetUrl(cfg.appIcons[app.id]);
      }
    }

    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button type="button" class="btn-icon" id="th-home-btn" title="返回桌面">${icon('back', 20)}</button>
          </div>
          <div class="page-header-title">美化与主题</div>
          <div class="page-header-actions">
            <button type="button" class="btn btn-ghost btn-xs" id="th-reset-all">重置</button>
          </div>
        </div>

        <div class="page-body">
          <div class="section-title">内置主题（5 套）</div>
          <div class="theme-grid">
            ${BUILTIN_THEMES.map(
              (t) => `
              <button type="button" class="theme-swatch-card${cfg.theme === t.id ? ' active' : ''}" data-theme-id="${t.id}">
                <div class="swatch-preview" style="background:${t.bg};">
                  <div class="swatch-bubble-row">
                    <span class="swatch-dot" style="background:${t.bubbleA};"></span>
                    <span class="swatch-pill" style="background:${t.bubbleA};"></span>
                  </div>
                  <div class="swatch-bubble-row">
                    <span class="swatch-pill" style="background:${t.bubbleB};"></span>
                    <span class="swatch-dot" style="background:${t.bubbleB};"></span>
                  </div>
                </div>
                <div class="swatch-name">${t.name}</div>
                <div class="swatch-desc">${t.desc}</div>
              </button>
            `
            ).join('')}
          </div>

          <div class="section-title">色彩与圆角微调</div>
          <div class="card">
            <div class="form-group flex-between">
              <span class="text-sm">主强调色（Accent）</span>
              <div class="color-input-wrap">
                <input type="color" id="th-accent" value="${cfg.accent || '#18181b'}" />
                <button type="button" class="btn btn-ghost btn-xs" data-clear-color="accent">默认</button>
              </div>
            </div>
            <div class="form-group flex-between">
              <span class="text-sm">我的气泡背景色</span>
              <div class="color-input-wrap">
                <input type="color" id="th-user-bubble" value="${cfg.bubbleUserBg || '#18181b'}" />
                <button type="button" class="btn btn-ghost btn-xs" data-clear-color="bubbleUserBg">默认</button>
              </div>
            </div>
            <div class="form-group flex-between">
              <span class="text-sm">角色气泡背景色</span>
              <div class="color-input-wrap">
                <input type="color" id="th-ai-bubble" value="${cfg.bubbleAiBg || '#ffffff'}" />
                <button type="button" class="btn btn-ghost btn-xs" data-clear-color="bubbleAiBg">默认</button>
              </div>
            </div>
            <div class="form-group">
              <div class="form-label"><span>基础圆角</span><span id="th-radius-val">${cfg.radiusBase}px</span></div>
              <div class="range-row">
                <input type="range" id="th-radius" min="6" max="24" step="1" value="${cfg.radiusBase}" />
              </div>
            </div>
          </div>

          <div class="section-title">线上 / 线下独立排版</div>
          <div class="card">
            <div class="form-group">
              <div class="form-label"><span>线上气泡字号</span><span id="th-on-size-val">${cfg.onlineFontSize}px</span></div>
              <div class="range-row">
                <input type="range" id="th-on-size" min="12" max="20" step="0.5" value="${cfg.onlineFontSize}" />
              </div>
            </div>
            <div class="form-group">
              <div class="form-label"><span>线上气泡行距</span><span id="th-on-lh-val">${cfg.onlineLineHeight}</span></div>
              <div class="range-row">
                <input type="range" id="th-on-lh" min="1.2" max="2.0" step="0.05" value="${cfg.onlineLineHeight}" />
              </div>
            </div>

            <div class="divider"></div>

            <div class="form-group">
              <div class="form-label"><span>线下长文字号</span><span id="th-off-size-val">${cfg.offlineFontSize}px</span></div>
              <div class="range-row">
                <input type="range" id="th-off-size" min="13" max="22" step="0.5" value="${cfg.offlineFontSize}" />
              </div>
            </div>
            <div class="form-group">
              <div class="form-label"><span>线下长文行距</span><span id="th-off-lh-val">${cfg.offlineLineHeight}</span></div>
              <div class="range-row">
                <input type="range" id="th-off-lh" min="1.4" max="2.4" step="0.05" value="${cfg.offlineLineHeight}" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label" for="th-off-font">线下长文字体风格</label>
              <select id="th-off-font" class="select">
                <option value="sans" ${cfg.offlineFontFamily === 'sans' ? 'selected' : ''}>现代无衬线（Sans）</option>
                <option value="serif" ${cfg.offlineFontFamily === 'serif' ? 'selected' : ''}>书卷衬线体（Serif / 宋体）</option>
              </select>
            </div>
          </div>

          <div class="section-title">壁纸与聊天背景</div>
          <div class="card">
            <div class="form-group flex-between">
              <div class="flex items-center gap-sm">
                ${
                  wallpaperUrl
                    ? `<img src="${wallpaperUrl}" alt="壁纸" style="width:36px;height:48px;object-fit:cover;border-radius:8px;border:1px solid var(--border-color);" />`
                    : `<div class="empty-state-icon" style="width:36px;height:48px;border-radius:8px;">${icon('image', 16)}</div>`
                }
                <div>
                  <div class="text-sm" style="font-weight:600;">桌面壁纸</div>
                  <div class="text-xs text-muted">${wallpaperUrl ? '已设置自定义图片' : '使用主题默认渐变'}</div>
                </div>
              </div>
              <div class="flex gap-xs">
                <label class="btn btn-secondary btn-xs" style="cursor:pointer;">
                  上传
                  <input type="file" accept="image/*" id="th-wall-file" class="hidden" />
                </label>
                ${wallpaperUrl ? '<button type="button" class="btn btn-ghost btn-xs" id="th-wall-clear">清除</button>' : ''}
              </div>
            </div>

            <div class="divider"></div>

            <div class="form-group flex-between">
              <div class="flex items-center gap-sm">
                ${
                  chatBgUrl
                    ? `<img src="${chatBgUrl}" alt="聊天背景" style="width:36px;height:48px;object-fit:cover;border-radius:8px;border:1px solid var(--border-color);" />`
                    : `<div class="empty-state-icon" style="width:36px;height:48px;border-radius:8px;">${icon('chat', 16)}</div>`
                }
                <div>
                  <div class="text-sm" style="font-weight:600;">线上聊天背景</div>
                  <div class="text-xs text-muted">${chatBgUrl ? '已设置聊天背景图' : '使用主题默认底色'}</div>
                </div>
              </div>
              <div class="flex gap-xs">
                <label class="btn btn-secondary btn-xs" style="cursor:pointer;">
                  上传
                  <input type="file" accept="image/*" id="th-chatbg-file" class="hidden" />
                </label>
                ${chatBgUrl ? '<button type="button" class="btn btn-ghost btn-xs" id="th-chatbg-clear">清除</button>' : ''}
              </div>
            </div>
          </div>

          <div class="section-title">自定义桌面 App 图标</div>
          <div class="card">
            <div class="icon-custom-grid">
              ${editableApps
                .map((app) => {
                  const url = iconPreviewUrls[app.id];
                  return `
                    <div class="icon-custom-item">
                      <div class="app-icon-box" style="width:44px;height:44px;border-radius:12px;${url ? '' : `background:${app.gradient};`}">
                        ${url ? `<img src="${url}" alt="${escapeHtml(app.label)}" />` : icon(app.icon, 20)}
                      </div>
                      <span class="text-xs">${escapeHtml(app.label)}</span>
                      <div class="flex gap-xs">
                        <label class="btn btn-secondary btn-xs" style="cursor:pointer;height:22px;padding:0 6px;font-size:10.5px;">
                          换图
                          <input type="file" accept="image/*" class="hidden th-icon-file" data-app-id="${app.id}" />
                        </label>
                        ${
                          url
                            ? `<button type="button" class="btn btn-ghost btn-xs th-icon-clear" data-app-id="${app.id}" style="height:22px;padding:0 5px;font-size:10.5px;">还原</button>`
                            : ''
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>

          <div class="section-title">自定义 CSS 注入（实时生效）</div>
          <div class="card">
            <div class="form-group">
              <textarea id="th-custom-css" class="textarea code-area" placeholder="/* 例：自定义聊天气泡阴影或边框 */\n.msg-bubble { letter-spacing: 0.02em; }">${escapeHtml(cfg.customCss || '')}</textarea>
            </div>
            <div class="flex gap-sm">
              <button type="button" class="btn btn-primary btn-sm flex-1" id="th-apply-css">应用并保存 CSS</button>
              <button type="button" class="btn btn-secondary btn-sm" id="th-clear-css">清空</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#th-home-btn')?.addEventListener('click', () => navigate('#home'));

    container.querySelector('#th-reset-all')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '重置美化设置',
        message: '确定恢复默认极简白灰主题并清空自定义配色、字体、壁纸与 CSS 吗？',
        confirmText: '恢复默认',
        danger: true
      });
      if (!ok) return;
      cfg = { ...DEFAULT_THEME_CONFIG, appIcons: {} };
      await saveAndApply('已恢复默认主题');
      draw();
    });

    // 主题卡片点击切换
    container.querySelectorAll('.theme-swatch-card').forEach((card) => {
      card.addEventListener('click', async () => {
        cfg.theme = card.getAttribute('data-theme-id');
        // 切换主题时自动清掉手动颜色覆写，确保新主题配色完整呈现
        cfg.accent = '';
        cfg.bubbleUserBg = '';
        cfg.bubbleAiBg = '';
        await saveAndApply('已切换主题');
        draw();
      });
    });

    // 颜色微调
    const bindColor = (selector, key) => {
      container.querySelector(selector)?.addEventListener('change', async (e) => {
        cfg[key] = e.target.value;
        await saveAndApply();
      });
    };
    bindColor('#th-accent', 'accent');
    bindColor('#th-user-bubble', 'bubbleUserBg');
    bindColor('#th-ai-bubble', 'bubbleAiBg');

    container.querySelectorAll('[data-clear-color]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.getAttribute('data-clear-color');
        cfg[key] = '';
        await saveAndApply('已恢复该项主题默认色');
        draw();
      });
    });

    // 滑块微调
    const bindRange = (inputSel, valSel, key, suffix = '', isFloat = false) => {
      const input = container.querySelector(inputSel);
      const valEl = container.querySelector(valSel);
      if (!input) return;
      input.addEventListener('input', () => {
        const val = isFloat ? parseFloat(input.value) : parseInt(input.value, 10);
        cfg[key] = val;
        if (valEl) valEl.textContent = `${val}${suffix}`;
        applyThemeConfig(cfg);
      });
      input.addEventListener('change', () => saveAndApply());
    };

    bindRange('#th-radius', '#th-radius-val', 'radiusBase', 'px', false);
    bindRange('#th-on-size', '#th-on-size-val', 'onlineFontSize', 'px', true);
    bindRange('#th-on-lh', '#th-on-lh-val', 'onlineLineHeight', '', true);
    bindRange('#th-off-size', '#th-off-size-val', 'offlineFontSize', 'px', true);
    bindRange('#th-off-lh', '#th-off-lh-val', 'offlineLineHeight', '', true);

    container.querySelector('#th-off-font')?.addEventListener('change', async (e) => {
      cfg.offlineFontFamily = e.target.value;
      await saveAndApply('已更新线下字体');
    });

    // 壁纸 & 聊天背景上传
    const bindWallpaperUpload = (fileSel, clearSel, key, label) => {
      const fileInput = container.querySelector(fileSel);
      fileInput?.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          const asset = await saveImageAsset(file, 'wallpaper', label);
          cfg[key] = asset.id;
          await saveAndApply(`${label}已更新`);
          draw();
        } catch (err) {
          showToast(err.message || '图片处理失败', 'error');
        } finally {
          fileInput.value = '';
        }
      });

      container.querySelector(clearSel)?.addEventListener('click', async () => {
        cfg[key] = '';
        await saveAndApply(`已清除${label}`);
        draw();
      });
    };

    bindWallpaperUpload('#th-wall-file', '#th-wall-clear', 'wallpaperAssetId', '桌面壁纸');
    bindWallpaperUpload('#th-chatbg-file', '#th-chatbg-clear', 'chatBgAssetId', '聊天背景');

    // 自定义 App 图标
    container.querySelectorAll('.th-icon-file').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        const appId = input.getAttribute('data-app-id');
        if (!file || !appId) return;
        try {
          const asset = await saveImageAsset(file, 'icon', `icon_${appId}`);
          cfg.appIcons[appId] = asset.id;
          await saveAndApply('App 图标已更新');
          draw();
        } catch (err) {
          showToast(err.message || '图标上传失败', 'error');
        } finally {
          input.value = '';
        }
      });
    });

    container.querySelectorAll('.th-icon-clear').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const appId = btn.getAttribute('data-app-id');
        delete cfg.appIcons[appId];
        await saveAndApply('已还原默认图标');
        draw();
      });
    });

    // 自定义 CSS 实时注入
    const cssArea = container.querySelector('#th-custom-css');
    cssArea?.addEventListener('input', () => {
      const styleTag = document.getElementById('user-custom-css');
      if (styleTag) styleTag.textContent = cssArea.value;
    });

    container.querySelector('#th-apply-css')?.addEventListener('click', async () => {
      cfg.customCss = cssArea.value;
      await saveAndApply('自定义 CSS 已生效并保存');
    });

    container.querySelector('#th-clear-css')?.addEventListener('click', async () => {
      cfg.customCss = '';
      cssArea.value = '';
      await saveAndApply('已清空自定义 CSS');
    });
  }

  await draw();
}
