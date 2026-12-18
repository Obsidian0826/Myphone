import {
  DEFAULT_API_PROFILES,
  DEFAULT_CHAT_OPTIONS,
  STORES,
  exportBackup,
  getAssetUrl,
  getAssetsByType,
  getSetting,
  importBackup,
  remove,
  saveImageAsset,
  setSetting,
  uid
} from '../db.js';
import { fetchModelList } from '../api.js';
import { applyThemeConfig, escapeHtml, icon, navigate } from '../app.js';
import { openSheet } from '../components/modal.js';
import { confirmDialog, showToast } from '../components/toast.js';

export async function render(container) {
  let activeTab = 'api';

  async function draw() {
    const [rawApi, chatOptions, regexRules, stickers] = await Promise.all([
      getSetting('api_profiles', DEFAULT_API_PROFILES),
      getSetting('chat_options', DEFAULT_CHAT_OPTIONS),
      getSetting('regex_rules', []),
      getAssetsByType('sticker')
    ]);

    const apiCfg = {
      ...DEFAULT_API_PROFILES,
      ...(rawApi || {}),
      profiles: Array.isArray(rawApi?.profiles) && rawApi.profiles.length
        ? rawApi.profiles
        : DEFAULT_API_PROFILES.profiles,
      imageApi: { ...DEFAULT_API_PROFILES.imageApi, ...(rawApi?.imageApi || {}) },
      ttsApi: { ...DEFAULT_API_PROFILES.ttsApi, ...(rawApi?.ttsApi || {}) }
    };

    const opts = { ...DEFAULT_CHAT_OPTIONS, ...(chatOptions || {}) };
    const rules = Array.isArray(regexRules) ? regexRules : [];

    const stickerUrls = new Map();
    if (activeTab === 'stickers') {
      for (const s of stickers) {
        stickerUrls.set(s.id, await getAssetUrl(s.id));
      }
    }

    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button type="button" class="btn-icon" id="set-home-btn" title="返回桌面">${icon('back', 20)}</button>
          </div>
          <div class="page-header-title">系统设置</div>
          <div class="page-header-actions"></div>
        </div>

        <div class="chat-list-toolbar">
          <div class="tab-bar">
            <button type="button" class="tab-btn${activeTab === 'api' ? ' active' : ''}" data-tab="api">API</button>
            <button type="button" class="tab-btn${activeTab === 'regex' ? ' active' : ''}" data-tab="regex">正则</button>
            <button type="button" class="tab-btn${activeTab === 'stickers' ? ' active' : ''}" data-tab="stickers">表情包</button>
            <button type="button" class="tab-btn${activeTab === 'backup' ? ' active' : ''}" data-tab="backup">备份</button>
          </div>
        </div>

        <div class="page-body">
          ${activeTab === 'api' ? renderApiTab(apiCfg, opts) : ''}
          ${activeTab === 'regex' ? renderRegexTab(rules) : ''}
          ${activeTab === 'stickers' ? renderStickersTab(stickers, stickerUrls) : ''}
          ${activeTab === 'backup' ? renderBackupTab() : ''}
        </div>
      </div>
    `;

    container.querySelector('#set-home-btn')?.addEventListener('click', () => navigate('#home'));

    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-tab') || 'api';
        draw();
      });
    });

    if (activeTab === 'api') bindApiTab(container, apiCfg, opts, draw);
    if (activeTab === 'regex') bindRegexTab(container, rules, draw);
    if (activeTab === 'stickers') bindStickersTab(container, draw);
    if (activeTab === 'backup') bindBackupTab(container, draw);
  }

  await draw();
}

/* ================= 1. API 与聊天偏好 ================= */
function renderApiTab(apiCfg, opts) {
  const activeProfile =
    apiCfg.profiles.find((p) => p.id === apiCfg.activeId) || apiCfg.profiles[0];

  return `
    <div class="section-title">
      <span>LLM 接口配置（OpenAI 兼容）</span>
      <button type="button" class="btn btn-secondary btn-xs" id="api-add-profile">${icon('plus', 12)} 新增方案</button>
    </div>

    <div class="card">
      <div class="form-group">
        <div class="form-label">
          <span>配置方案</span>
          ${
            apiCfg.profiles.length > 1
              ? '<button type="button" class="btn btn-danger btn-xs" id="api-del-profile">删除当前</button>'
              : ''
          }
        </div>
        <select id="api-profile-select" class="select">
          ${apiCfg.profiles
            .map(
              (p) =>
                `<option value="${p.id}" ${p.id === activeProfile.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" for="api-name">方案名称</label>
        <input id="api-name" class="input" type="text" value="${escapeHtml(activeProfile.name || '')}" />
      </div>

      <div class="form-group">
        <label class="form-label" for="api-base">Base URL（自动补全 /chat/completions）</label>
        <input id="api-base" class="input" type="url" placeholder="https://api.openai.com/v1" value="${escapeHtml(activeProfile.baseUrl || '')}" />
      </div>

      <div class="form-group">
        <label class="form-label" for="api-key">API Key</label>
        <input id="api-key" class="input" type="password" placeholder="sk-..." value="${escapeHtml(activeProfile.apiKey || '')}" />
      </div>

      <div class="form-group">
        <div class="form-label">
          <label for="api-model">模型名称</label>
          <button type="button" class="btn btn-secondary btn-xs" id="api-fetch-models">拉取模型列表</button>
        </div>
        <input id="api-model" class="input" type="text" placeholder="如：gemini-2.5-pro / gpt-4o" value="${escapeHtml(activeProfile.model || '')}" />
      </div>

      <div class="form-group flex-between">
        <span class="text-sm">启用流式输出（SSE Stream）</span>
        <label class="switch">
          <input type="checkbox" id="api-stream" ${activeProfile.stream !== false ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>

      <div class="form-group flex-between">
        <div>
          <div class="text-sm">启用反代转发（CORS Proxy）</div>
          <div class="text-xs text-muted">解决纯前端直连跨域受限问题</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="api-use-proxy" ${activeProfile.useProxy ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>

      <div class="form-group" id="api-proxy-box" style="${activeProfile.useProxy ? '' : 'display:none;'}">
        <label class="form-label" for="api-proxy-url">反代前缀或模板 URL</label>
        <input id="api-proxy-url" class="input" type="url" placeholder="https://your-proxy.workers.dev/?url={url}" value="${escapeHtml(activeProfile.proxyUrl || '')}" />
        <div class="form-hint">支持 {url} 占位符，或直接填写前缀地址（自动拼接目标地址）</div>
      </div>

      <button type="button" class="btn btn-primary btn-block mt-sm" id="api-save-btn">保存 API 配置</button>
    </div>

    <details class="collapse-box mt-md">
      <summary>生图 & 语音 API 预留槽位（V2 扩展）</summary>
      <div class="collapse-content" style="white-space:normal;">
        <div class="form-group flex-between">
          <span class="text-sm" style="font-weight:600;">启用生图 API（imageApi）</span>
          <label class="switch">
            <input type="checkbox" id="img-api-en" ${apiCfg.imageApi.enabled ? 'checked' : ''} />
            <span class="switch-track"></span>
          </label>
        </div>
        <div class="form-group">
          <input id="img-api-base" class="input" type="url" placeholder="Image Base URL" value="${escapeHtml(apiCfg.imageApi.baseUrl || '')}" />
        </div>
        <div class="form-row-2 form-group">
          <input id="img-api-key" class="input" type="password" placeholder="API Key" value="${escapeHtml(apiCfg.imageApi.apiKey || '')}" />
          <input id="img-api-model" class="input" type="text" placeholder="模型名" value="${escapeHtml(apiCfg.imageApi.model || 'dall-e-3')}" />
        </div>

        <div class="divider"></div>

        <div class="form-group flex-between">
          <span class="text-sm" style="font-weight:600;">启用语音 TTS API（ttsApi）</span>
          <label class="switch">
            <input type="checkbox" id="tts-api-en" ${apiCfg.ttsApi.enabled ? 'checked' : ''} />
            <span class="switch-track"></span>
          </label>
        </div>
        <div class="form-group">
          <input id="tts-api-base" class="input" type="url" placeholder="TTS Base URL" value="${escapeHtml(apiCfg.ttsApi.baseUrl || '')}" />
        </div>
        <div class="form-row-2 form-group">
          <input id="tts-api-key" class="input" type="password" placeholder="API Key" value="${escapeHtml(apiCfg.ttsApi.apiKey || '')}" />
          <input id="tts-api-voice" class="input" type="text" placeholder="音色 voice" value="${escapeHtml(apiCfg.ttsApi.voice || 'alloy')}" />
        </div>
        <button type="button" class="btn btn-secondary btn-sm btn-block" id="api-save-extra">保存预留接口配置</button>
      </div>
    </details>

    <div class="section-title">对话与上下文偏好</div>
    <div class="card">
      <div class="form-group flex-between">
        <div>
          <div class="text-sm" style="font-weight:600;">合并连续同角色 User 消息</div>
          <div class="text-xs text-muted">连发多条气泡时，请求 API 时合并为一条 user 消息（兼容严格交替协议）</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="opt-merge-user" ${opts.mergeConsecutiveUser !== false ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>

      <div class="form-row-2 form-group">
        <div>
          <label class="form-label" for="opt-history-limit">历史滑动窗口（条）</label>
          <input id="opt-history-limit" class="input" type="number" min="4" max="200" value="${opts.historyLimit || 32}" />
        </div>
        <div>
          <label class="form-label" for="opt-sync-count">双端同步条数</label>
          <input id="opt-sync-count" class="input" type="number" min="2" max="30" value="${opts.syncSummaryCount || 8}" />
        </div>
      </div>

      <div class="form-row-2 form-group">
        <div>
          <label class="form-label" for="opt-delay-min">气泡最小间隔(ms)</label>
          <input id="opt-delay-min" class="input" type="number" min="0" max="2000" step="50" value="${opts.bubbleDelayMin ?? 400}" />
        </div>
        <div>
          <label class="form-label" for="opt-delay-max">气泡最大间隔(ms)</label>
          <input id="opt-delay-max" class="input" type="number" min="0" max="3000" step="50" value="${opts.bubbleDelayMax ?? 780}" />
        </div>
      </div>

      <button type="button" class="btn btn-secondary btn-sm btn-block" id="opt-save-btn">保存对话偏好</button>
    </div>
  `;
}

function bindApiTab(container, apiCfg, opts, draw) {
  const activeProfile =
    apiCfg.profiles.find((p) => p.id === apiCfg.activeId) || apiCfg.profiles[0];

  const readCurrentFormIntoProfile = () => {
    activeProfile.name = container.querySelector('#api-name').value.trim() || '未命名方案';
    activeProfile.baseUrl = container.querySelector('#api-base').value.trim();
    activeProfile.apiKey = container.querySelector('#api-key').value.trim();
    activeProfile.model = container.querySelector('#api-model').value.trim();
    activeProfile.stream = container.querySelector('#api-stream').checked;
    activeProfile.useProxy = container.querySelector('#api-use-proxy').checked;
    activeProfile.proxyUrl = container.querySelector('#api-proxy-url').value.trim();
  };

  container.querySelector('#api-profile-select')?.addEventListener('change', async (e) => {
    apiCfg.activeId = e.target.value;
    await setSetting('api_profiles', apiCfg);
    draw();
  });

  container.querySelector('#api-add-profile')?.addEventListener('click', async () => {
    const created = {
      id: uid('apip'),
      name: `新接口方案 ${apiCfg.profiles.length + 1}`,
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: '',
      stream: true,
      useProxy: false,
      proxyUrl: ''
    };
    apiCfg.profiles.push(created);
    apiCfg.activeId = created.id;
    await setSetting('api_profiles', apiCfg);
    showToast('已新增接口方案');
    draw();
  });

  container.querySelector('#api-del-profile')?.addEventListener('click', async () => {
    if (apiCfg.profiles.length <= 1) return;
    const ok = await confirmDialog({
      title: '删除接口方案',
      message: `确定删除「${activeProfile.name}」吗？`,
      confirmText: '删除',
      danger: true
    });
    if (!ok) return;
    apiCfg.profiles = apiCfg.profiles.filter((p) => p.id !== activeProfile.id);
    apiCfg.activeId = apiCfg.profiles[0].id;
    await setSetting('api_profiles', apiCfg);
    showToast('已删除方案');
    draw();
  });

  container.querySelector('#api-use-proxy')?.addEventListener('change', (e) => {
    const box = container.querySelector('#api-proxy-box');
    if (box) box.style.display = e.target.checked ? '' : 'none';
  });

  container.querySelector('#api-save-btn')?.addEventListener('click', async () => {
    readCurrentFormIntoProfile();
    await setSetting('api_profiles', apiCfg);
    showToast('API 配置已保存', 'success');
    draw();
  });

  container.querySelector('#api-fetch-models')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    readCurrentFormIntoProfile();
    btn.disabled = true;
    btn.textContent = '拉取中...';
    try {
      const models = await fetchModelList(activeProfile);
      if (!models.length) {
        showToast('接口返回了空的模型列表', 'error');
        return;
      }
      const listEl = document.createElement('div');
      listEl.className = 'list-group';
      listEl.innerHTML = models
        .map(
          (m) => `
        <button type="button" class="list-row clickable" data-model="${escapeHtml(m)}" style="width:100%;text-align:left;">
          <span class="flex-1 text-sm truncate">${escapeHtml(m)}</span>
          ${icon('chevronRight', 14)}
        </button>`
        )
        .join('');
      const sheet = openSheet({ title: `选择模型 (${models.length})`, content: listEl });
      listEl.querySelectorAll('[data-model]').forEach((item) => {
        item.addEventListener('click', () => {
          const model = item.getAttribute('data-model');
          container.querySelector('#api-model').value = model;
          activeProfile.model = model;
          sheet.close();
          showToast(`已选择 ${model}`);
        });
      });
    } catch (err) {
      showToast(err.message || '拉取模型失败', 'error', 3200);
    } finally {
      btn.disabled = false;
      btn.textContent = '拉取模型列表';
    }
  });

  container.querySelector('#api-save-extra')?.addEventListener('click', async () => {
    apiCfg.imageApi = {
      enabled: container.querySelector('#img-api-en').checked,
      baseUrl: container.querySelector('#img-api-base').value.trim(),
      apiKey: container.querySelector('#img-api-key').value.trim(),
      model: container.querySelector('#img-api-model').value.trim() || 'dall-e-3'
    };
    apiCfg.ttsApi = {
      enabled: container.querySelector('#tts-api-en').checked,
      baseUrl: container.querySelector('#tts-api-base').value.trim(),
      apiKey: container.querySelector('#tts-api-key').value.trim(),
      model: apiCfg.ttsApi.model || 'tts-1',
      voice: container.querySelector('#tts-api-voice').value.trim() || 'alloy'
    };
    await setSetting('api_profiles', apiCfg);
    showToast('预留接口配置已保存', 'success');
  });

  container.querySelector('#opt-save-btn')?.addEventListener('click', async () => {
    const minD = Math.max(0, parseInt(container.querySelector('#opt-delay-min').value, 10) || 0);
    const maxD = Math.max(minD, parseInt(container.querySelector('#opt-delay-max').value, 10) || minD);
    const nextOpts = {
      mergeConsecutiveUser: container.querySelector('#opt-merge-user').checked,
      historyLimit: Math.max(4, parseInt(container.querySelector('#opt-history-limit').value, 10) || 32),
      syncSummaryCount: Math.max(2, parseInt(container.querySelector('#opt-sync-count').value, 10) || 8),
      bubbleDelayMin: minD,
      bubbleDelayMax: maxD
    };
    await setSetting('chat_options', nextOpts);
    showToast('对话偏好已保存', 'success');
  });
}

/* ================= 2. 正则替换规则 ================= */
function renderRegexTab(rules) {
  const scopeLabel = { all: '全局', online: '仅线上', offline: '仅线下' };
  const targetLabel = { display: '仅显示', both: '显示+同步历史' };

  return `
    <div class="section-title">
      <span>正则替换管线 (${rules.length})</span>
      <button type="button" class="btn btn-primary btn-xs" id="rx-add-btn">${icon('plus', 12)} 新增规则</button>
    </div>

    ${
      rules.length
        ? rules
            .map(
              (r) => `
          <div class="entry-card${r.enabled === false ? ' is-disabled' : ''}">
            <div class="entry-card-top">
              <div class="flex-1" style="min-width:0;">
                <strong class="truncate" style="display:block;font-size:13.5px;">${escapeHtml(r.name || '未命名规则')}</strong>
                <div class="flex gap-xs mt-xs">
                  <span class="badge badge-accent">${scopeLabel[r.scope] || '全局'}</span>
                  <span class="badge">${targetLabel[r.target] || '仅显示'}</span>
                </div>
              </div>
              <label class="switch">
                <input type="checkbox" data-action="toggle-rx" data-id="${r.id}" ${r.enabled !== false ? 'checked' : ''} />
                <span class="switch-track"></span>
              </label>
            </div>
            <div class="text-xs text-muted mt-sm" style="font-family:var(--font-mono);word-break:break-all;">
              /${escapeHtml(r.pattern)}/${escapeHtml(r.flags || 'g')}  →  ${escapeHtml(r.replacement || '(空)')}
            </div>
            <div class="flex gap-xs mt-sm" style="justify-content:flex-end;">
              <button type="button" class="btn btn-ghost btn-xs" data-action="edit-rx" data-id="${r.id}">编辑</button>
              <button type="button" class="btn btn-danger btn-xs" data-action="del-rx" data-id="${r.id}">删除</button>
            </div>
          </div>
        `
            )
            .join('')
        : '<div class="empty-state">暂无正则规则，可用于清理模型多余标签、替换符号或定制输出格式</div>'
    }
  `;
}

function bindRegexTab(container, rules, draw) {
  container.querySelector('#rx-add-btn')?.addEventListener('click', () => {
    openRegexEditor(null, rules, draw);
  });

  container.querySelectorAll('[data-action="toggle-rx"]').forEach((chk) => {
    chk.addEventListener('change', async () => {
      const rule = rules.find((r) => r.id === chk.getAttribute('data-id'));
      if (!rule) return;
      rule.enabled = chk.checked;
      await setSetting('regex_rules', rules);
      draw();
    });
  });

  container.querySelectorAll('[data-action="edit-rx"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rule = rules.find((r) => r.id === btn.getAttribute('data-id'));
      if (rule) openRegexEditor(rule, rules, draw);
    });
  });

  container.querySelectorAll('[data-action="del-rx"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-id');
      const next = rules.filter((r) => r.id !== id);
      await setSetting('regex_rules', next);
      showToast('已删除正则规则');
      draw();
    });
  });
}

function openRegexEditor(existing, rules, onSaved) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="form-group">
      <label class="form-label" for="rxe-name">规则名称 *</label>
      <input id="rxe-name" class="input" type="text" placeholder="如：移除星号动作括号" value="${escapeHtml(existing?.name || '')}" />
    </div>
    <div class="form-row-2 form-group">
      <div>
        <label class="form-label" for="rxe-scope">生效范围</label>
        <select id="rxe-scope" class="select">
          <option value="all" ${(existing?.scope || 'all') === 'all' ? 'selected' : ''}>全局（线上+线下）</option>
          <option value="online" ${existing?.scope === 'online' ? 'selected' : ''}>仅线上模式</option>
          <option value="offline" ${existing?.scope === 'offline' ? 'selected' : ''}>仅线下模式</option>
        </select>
      </div>
      <div>
        <label class="form-label" for="rxe-target">作用阶段</label>
        <select id="rxe-target" class="select">
          <option value="display" ${(existing?.target || 'display') === 'display' ? 'selected' : ''}>仅显示渲染</option>
          <option value="both" ${existing?.target === 'both' ? 'selected' : ''}>显示 + 同步历史</option>
        </select>
      </div>
    </div>
    <div class="form-row-2 form-group">
      <div>
        <label class="form-label" for="rxe-pattern">匹配正则 *</label>
        <input id="rxe-pattern" class="input" type="text" placeholder="例如：\\*[^*]+\\*" value="${escapeHtml(existing?.pattern || '')}" />
      </div>
      <div>
        <label class="form-label" for="rxe-flags">标志 Flags</label>
        <input id="rxe-flags" class="input" type="text" value="${escapeHtml(existing?.flags || 'g')}" />
      </div>
    </div>
    <div class="form-group">
      <label class="form-label" for="rxe-replace">替换为（留空表示删除）</label>
      <input id="rxe-replace" class="input" type="text" value="${escapeHtml(existing?.replacement || '')}" />
    </div>
    <div class="form-group">
      <label class="form-label" for="rxe-test-in">实时测试文本</label>
      <input id="rxe-test-in" class="input" type="text" placeholder="输入样例文本测试替换效果..." />
      <div id="rxe-test-out" class="form-hint" style="font-family:var(--font-mono);"></div>
    </div>
  `;

  const footer = document.createElement('div');
  footer.className = 'flex gap-sm';
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="rxe-cancel">取消</button>
    <button type="button" class="btn btn-primary btn-sm" id="rxe-save">保存规则</button>
  `;

  const sheet = openSheet({
    title: existing ? '编辑正则规则' : '新增正则规则',
    content: wrap,
    footer
  });

  const runPreview = () => {
    const sample = wrap.querySelector('#rxe-test-in').value;
    const outEl = wrap.querySelector('#rxe-test-out');
    if (!sample) {
      outEl.textContent = '';
      return;
    }
    try {
      const re = new RegExp(
        wrap.querySelector('#rxe-pattern').value,
        wrap.querySelector('#rxe-flags').value || 'g'
      );
      outEl.textContent = `输出：${sample.replace(re, wrap.querySelector('#rxe-replace').value)}`;
    } catch (err) {
      outEl.textContent = `正则语法有误：${err.message}`;
    }
  };

  ['#rxe-pattern', '#rxe-flags', '#rxe-replace', '#rxe-test-in'].forEach((sel) => {
    wrap.querySelector(sel)?.addEventListener('input', runPreview);
  });

  footer.querySelector('#rxe-cancel')?.addEventListener('click', () => sheet.close());
  footer.querySelector('#rxe-save')?.addEventListener('click', async () => {
    const name = wrap.querySelector('#rxe-name').value.trim();
    const pattern = wrap.querySelector('#rxe-pattern').value;
    const flags = wrap.querySelector('#rxe-flags').value.trim() || 'g';
    if (!name || !pattern) {
      showToast('请填写规则名称与正则表达式', 'error');
      return;
    }
    try {
      new RegExp(pattern, flags);
    } catch (err) {
      showToast(`正则语法错误：${err.message}`, 'error');
      return;
    }

    const item = {
      id: existing?.id || uid('rx'),
      name,
      pattern,
      flags,
      replacement: wrap.querySelector('#rxe-replace').value,
      scope: wrap.querySelector('#rxe-scope').value,
      target: wrap.querySelector('#rxe-target').value,
      enabled: existing ? existing.enabled !== false : true
    };

    const next = [...rules];
    if (existing) {
      const idx = next.findIndex((r) => r.id === existing.id);
      if (idx !== -1) next[idx] = item;
    } else {
      next.push(item);
    }

    await setSetting('regex_rules', next);
    showToast('正则规则已保存', 'success');
    sheet.close();
    if (onSaved) onSaved();
  });
}

/* ================= 3. 表情包库 ================= */
function renderStickersTab(stickers, stickerUrls) {
  return `
    <div class="card mb-md">
      <div class="form-group">
        <label class="form-label" for="stk-label">上传新表情包（标签名将同步给 AI 使用）</label>
        <div class="flex gap-sm">
          <input id="stk-label" class="input flex-1" type="text" placeholder="如：猫猫震惊 / 贴贴" />
          <label class="btn btn-primary btn-sm" style="cursor:pointer;">
            ${icon('upload', 14)} 选图添加
            <input type="file" accept="image/*" id="stk-file" class="hidden" />
          </label>
        </div>
        <div class="form-hint">上传后自动压缩并存入本地 IndexedDB，在线上聊天中双方皆可发送。</div>
      </div>
    </div>

    <div class="section-title">本地表情包库 (${stickers.length})</div>
    ${
      stickers.length
        ? `<div class="sticker-grid">
            ${stickers
              .map(
                (s) => `
              <div class="sticker-tile">
                <button type="button" class="sticker-del-btn" data-del-stk="${s.id}" title="删除">×</button>
                <img src="${stickerUrls.get(s.id) || ''}" alt="${escapeHtml(s.label)}" />
                <span class="sticker-tile-label">${escapeHtml(s.label)}</span>
              </div>
            `
              )
              .join('')}
          </div>`
        : '<div class="empty-state">表情包库为空</div>'
    }
  `;
}

function bindStickersTab(container, draw) {
  const fileInput = container.querySelector('#stk-file');
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const labelInput = container.querySelector('#stk-label');
    const customLabel = labelInput.value.trim() || file.name.replace(/\.[^.]+$/, '');
    try {
      await saveImageAsset(file, 'sticker', customLabel);
      labelInput.value = '';
      showToast(`已添加表情包「${customLabel}」`, 'success');
      draw();
    } catch (err) {
      showToast(err.message || '表情包保存失败', 'error');
    } finally {
      fileInput.value = '';
    }
  });

  container.querySelectorAll('[data-del-stk]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-stk');
      await remove(STORES.ASSETS, id);
      showToast('已删除表情包');
      draw();
    });
  });
}

/* ================= 4. 双档备份与恢复 ================= */
function renderBackupTab() {
  return `
    <div class="section-title">导出本地数据（双档可选）</div>
    <div class="backup-grid">
      <div class="backup-box">
        <strong style="font-size:14px;">轻量备份</strong>
        <div class="text-xs text-muted flex-1">
          导出全部配置、角色、预设、世界书、聊天记录 + 头像与表情包，自动跳过高清壁纸与聊天大图。体积小、适合日常同步。
        </div>
        <button type="button" class="btn btn-primary btn-sm btn-block mt-sm" id="bk-export-light">
          ${icon('download', 14)} 导出轻量 JSON
        </button>
      </div>

      <div class="backup-box">
        <strong style="font-size:14px;">完整备份</strong>
        <div class="text-xs text-muted flex-1">
          导出全部数据表及所有图片资产（含壁纸、自定义图标与聊天图片 Base64），适合整机迁移存档。
        </div>
        <button type="button" class="btn btn-secondary btn-sm btn-block mt-sm" id="bk-export-full">
          ${icon('download', 14)} 导出完整 JSON
        </button>
      </div>
    </div>

    <div class="section-title">导入恢复备份</div>
    <div class="card">
      <div class="text-sm text-secondary mb-md">
        选择此前导出的 MiniPhone JSON 备份文件，将覆盖还原本地数据。轻量备份恢复时会自动保留当前设备已有的高清壁纸。
      </div>
      <label class="btn btn-secondary btn-block" style="cursor:pointer;">
        ${icon('upload', 15)} 选择备份 JSON 文件并恢复
        <input type="file" accept=".json,application/json" id="bk-import-file" class="hidden" />
      </label>
    </div>
  `;
}

function bindBackupTab(container, draw) {
  const triggerExport = async (mode) => {
    try {
      showToast('正在打包备份数据...');
      const payload = await exportBackup(mode);
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `miniphone-${mode}-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`${mode === 'full' ? '完整' : '轻量'}备份已开始下载`, 'success');
    } catch (err) {
      showToast(err.message || '导出失败', 'error');
    }
  };

  container.querySelector('#bk-export-light')?.addEventListener('click', () => triggerExport('light'));
  container.querySelector('#bk-export-full')?.addEventListener('click', () => triggerExport('full'));

  const importInput = container.querySelector('#bk-import-file');
  importInput?.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      if (payload?.schema !== 'MiniPhoneBackup') {
        throw new Error('不是有效的 MiniPhone 备份文件');
      }
      const modeText = payload.mode === 'full' ? '完整备份' : '轻量备份';
      const ok = await confirmDialog({
        title: '确认覆盖恢复',
        message: `检测到${modeText}（导出时间：${(payload.exportedAt || '').slice(0, 19).replace('T', ' ')}）。\n确认导入并覆盖当前数据吗？`,
        confirmText: '确认恢复',
        danger: true
      });
      if (!ok) return;

      await importBackup(payload, { replace: true });
      await applyThemeConfig();
      showToast('备份已成功恢复', 'success');
      draw();
    } catch (err) {
      showToast(err.message || '恢复失败', 'error', 3200);
    } finally {
      importInput.value = '';
    }
  });
}
