import {
  STORES,
  getAll,
  getSetting,
  put,
  remove,
  setSetting,
  uid
} from '../db.js';
import { escapeHtml, icon, navigate } from '../app.js';
import { openModal, openSheet } from '../components/modal.js';
import { confirmDialog, showToast } from '../components/toast.js';

export async function render(container) {
  let posFilter = 'all';

  async function draw() {
    const [presets, activePresetId] = await Promise.all([
      getAll(STORES.PRESETS),
      getSetting('active_preset_id', 'preset_default')
    ]);

    let current = presets.find((p) => p.id === activePresetId) || presets[0] || null;
    if (current && current.id !== activePresetId) {
      await setSetting('active_preset_id', current.id);
    }

    const entries = Array.isArray(current?.entries) ? [...current.entries] : [];
    entries.sort((a, b) => {
      const pa = a.position === 'bottom' ? 1 : 0;
      const pb = b.position === 'bottom' ? 1 : 0;
      if (pa !== pb) return pa - pb;
      return (a.order ?? 0) - (b.order ?? 0);
    });

    const filteredEntries =
      posFilter === 'all' ? entries : entries.filter((e) => (e.position || 'top') === posFilter);

    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button type="button" class="btn-icon" id="pr-home-btn" title="返回桌面">${icon('back', 20)}</button>
          </div>
          <div class="page-header-title">模块化预设</div>
          <div class="page-header-actions">
            <button type="button" class="btn-icon" id="pr-new-preset-btn" title="新建预设">${icon('plus', 20)}</button>
          </div>
        </div>

        <div class="page-body">
          ${
            current
              ? `
            <div class="card">
              <div class="form-group">
                <div class="form-label">
                  <span>当前启用预设</span>
                  <span class="text-xs text-muted">${entries.filter((e) => e.enabled !== false).length}/${entries.length} 条生效</span>
                </div>
                <select id="pr-select" class="select">
                  ${presets
                    .map(
                      (p) =>
                        `<option value="${p.id}" ${p.id === current.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="flex gap-sm">
                <button type="button" class="btn btn-secondary btn-xs flex-1" id="pr-rename-btn">重命名</button>
                <button type="button" class="btn btn-secondary btn-xs flex-1" id="pr-dup-btn">复制一份</button>
                <button type="button" class="btn btn-danger btn-xs" id="pr-del-preset-btn">${icon('trash', 13)}</button>
              </div>
            </div>

            <details class="collapse-box mt-md">
              <summary>采样参数（Temp ${current.params?.temperature ?? 0.85} · TopP ${current.params?.topP ?? 0.95} · Max ${current.params?.maxTokens ?? 2048}）</summary>
              <div class="collapse-content" style="white-space:normal;">
                <div class="form-group">
                  <div class="form-label"><span>Temperature（随机性）</span><span id="pr-temp-val">${current.params?.temperature ?? 0.85}</span></div>
                  <input type="range" id="pr-temp" min="0" max="2" step="0.05" value="${current.params?.temperature ?? 0.85}" style="width:100%;accent-color:var(--accent);" />
                </div>
                <div class="form-group">
                  <div class="form-label"><span>Top P（核采样）</span><span id="pr-topp-val">${current.params?.topP ?? 0.95}</span></div>
                  <input type="range" id="pr-topp" min="0.05" max="1" step="0.05" value="${current.params?.topP ?? 0.95}" style="width:100%;accent-color:var(--accent);" />
                </div>
                <div class="form-group">
                  <label class="form-label" for="pr-maxtokens">Max Tokens（最大生成长度）</label>
                  <input type="number" id="pr-maxtokens" class="input" min="128" max="32768" step="64" value="${current.params?.maxTokens ?? 2048}" />
                </div>
                <button type="button" class="btn btn-primary btn-sm btn-block" id="pr-save-params">保存参数</button>
              </div>
            </details>

            <div class="section-title">
              <span>提示词条目</span>
              <button type="button" class="btn btn-primary btn-xs" id="pr-add-entry-btn">${icon('plus', 13)} 新增条目</button>
            </div>

            <div class="tab-bar mb-md">
              <button type="button" class="tab-btn${posFilter === 'all' ? ' active' : ''}" data-pos="all">全部 (${entries.length})</button>
              <button type="button" class="tab-btn${posFilter === 'top' ? ' active' : ''}" data-pos="top">顶部 Top</button>
              <button type="button" class="tab-btn${posFilter === 'bottom' ? ' active' : ''}" data-pos="bottom">底部 Bottom</button>
            </div>

            ${
              filteredEntries.length
                ? filteredEntries
                    .map((entry) => {
                      const pos = entry.position === 'bottom' ? 'bottom' : 'top';
                      return `
                        <div class="entry-card${entry.enabled === false ? ' is-disabled' : ''}">
                          <div class="entry-card-top">
                            <div class="flex-1" style="min-width:0;">
                              <div class="flex items-center gap-xs">
                                <strong class="truncate" style="font-size:13.5px;">${escapeHtml(entry.name || '未命名条目')}</strong>
                              </div>
                              <div class="flex gap-xs mt-xs">
                                <span class="badge badge-accent">${pos === 'top' ? '顶部 Top' : '底部 Bottom'}</span>
                                <span class="badge">${escapeHtml(entry.role || 'system')}</span>
                                <span class="badge">#${entry.order ?? 0}</span>
                              </div>
                            </div>
                            <label class="switch" title="启用/禁用">
                              <input type="checkbox" data-action="toggle-entry" data-id="${entry.id}" ${entry.enabled !== false ? 'checked' : ''} />
                              <span class="switch-track"></span>
                            </label>
                          </div>
                          <div class="entry-card-content">${escapeHtml(entry.content || '')}</div>
                          <div class="flex-between mt-sm">
                            <div class="order-btns">
                              <button type="button" class="btn btn-secondary btn-xs" data-action="move-up" data-id="${entry.id}" title="上移">${icon('arrowUp', 12)}</button>
                              <button type="button" class="btn btn-secondary btn-xs" data-action="move-down" data-id="${entry.id}" title="下移">${icon('arrowDown', 12)}</button>
                            </div>
                            <div class="flex gap-xs">
                              <button type="button" class="btn btn-ghost btn-xs" data-action="edit-entry" data-id="${entry.id}">编辑</button>
                              <button type="button" class="btn btn-danger btn-xs" data-action="del-entry" data-id="${entry.id}">删除</button>
                            </div>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
                : '<div class="empty-state">该区域暂无预设条目</div>'
            }
          `
              : '<div class="empty-state">暂无预设，请点击右上角新建</div>'
          }
        </div>
      </div>
    `;

    container.querySelector('#pr-home-btn')?.addEventListener('click', () => navigate('#home'));

    container.querySelector('#pr-new-preset-btn')?.addEventListener('click', () => {
      openPresetNameModal('新建预设', '', async (name) => {
        const created = {
          id: uid('preset'),
          name,
          params: { temperature: 0.85, topP: 0.95, maxTokens: 2048 },
          entries: []
        };
        await put(STORES.PRESETS, created);
        await setSetting('active_preset_id', created.id);
        showToast('已新建并启用预设', 'success');
        draw();
      });
    });

    if (!current) return;

    container.querySelector('#pr-select')?.addEventListener('change', async (e) => {
      await setSetting('active_preset_id', e.target.value);
      showToast('已切换预设');
      draw();
    });

    container.querySelector('#pr-rename-btn')?.addEventListener('click', () => {
      openPresetNameModal('重命名预设', current.name, async (name) => {
        current.name = name;
        await put(STORES.PRESETS, current);
        showToast('已更新预设名称', 'success');
        draw();
      });
    });

    container.querySelector('#pr-dup-btn')?.addEventListener('click', async () => {
      const cloned = {
        ...JSON.parse(JSON.stringify(current)),
        id: uid('preset'),
        name: `${current.name} (副本)`
      };
      await put(STORES.PRESETS, cloned);
      await setSetting('active_preset_id', cloned.id);
      showToast('已复制并切换到新副本', 'success');
      draw();
    });

    container.querySelector('#pr-del-preset-btn')?.addEventListener('click', async () => {
      if (presets.length <= 1) {
        showToast('至少需要保留一套预设', 'error');
        return;
      }
      const ok = await confirmDialog({
        title: '删除预设',
        message: `确定删除预设「${current.name}」吗？`,
        confirmText: '删除',
        danger: true
      });
      if (!ok) return;
      await remove(STORES.PRESETS, current.id);
      const next = presets.find((p) => p.id !== current.id);
      if (next) await setSetting('active_preset_id', next.id);
      showToast('已删除预设');
      draw();
    });

    // 采样参数交互
    const tempInput = container.querySelector('#pr-temp');
    const toppInput = container.querySelector('#pr-topp');
    tempInput?.addEventListener('input', () => {
      container.querySelector('#pr-temp-val').textContent = tempInput.value;
    });
    toppInput?.addEventListener('input', () => {
      container.querySelector('#pr-topp-val').textContent = toppInput.value;
    });
    container.querySelector('#pr-save-params')?.addEventListener('click', async () => {
      current.params = {
        temperature: parseFloat(tempInput.value) || 0.85,
        topP: parseFloat(toppInput.value) || 0.95,
        maxTokens: Math.max(128, parseInt(container.querySelector('#pr-maxtokens').value, 10) || 2048)
      };
      await put(STORES.PRESETS, current);
      showToast('采样参数已保存', 'success');
      draw();
    });

    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        posFilter = btn.getAttribute('data-pos') || 'all';
        draw();
      });
    });

    container.querySelector('#pr-add-entry-btn')?.addEventListener('click', () => {
      openEntryEditor(null, current, draw);
    });

    container.querySelectorAll('[data-action="toggle-entry"]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const id = chk.getAttribute('data-id');
        const target = (current.entries || []).find((e) => e.id === id);
        if (!target) return;
        target.enabled = chk.checked;
        await put(STORES.PRESETS, current);
        draw();
      });
    });

    const moveEntry = async (id, dir) => {
      const target = (current.entries || []).find((e) => e.id === id);
      if (!target) return;
      const samePos = current.entries
        .filter((e) => (e.position || 'top') === (target.position || 'top'))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const idx = samePos.findIndex((e) => e.id === id);
      const swapIdx = idx + dir;
      if (idx < 0 || swapIdx < 0 || swapIdx >= samePos.length) return;

      // 重新规范化顺序并交换
      samePos.forEach((item, i) => {
        item.order = (i + 1) * 10;
      });
      const tmp = samePos[idx].order;
      samePos[idx].order = samePos[swapIdx].order;
      samePos[swapIdx].order = tmp;

      await put(STORES.PRESETS, current);
      draw();
    };

    container.querySelectorAll('[data-action="move-up"]').forEach((btn) => {
      btn.addEventListener('click', () => moveEntry(btn.getAttribute('data-id'), -1));
    });

    container.querySelectorAll('[data-action="move-down"]').forEach((btn) => {
      btn.addEventListener('click', () => moveEntry(btn.getAttribute('data-id'), 1));
    });

    container.querySelectorAll('[data-action="edit-entry"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = (current.entries || []).find((e) => e.id === btn.getAttribute('data-id'));
        if (target) openEntryEditor(target, current, draw);
      });
    });

    container.querySelectorAll('[data-action="del-entry"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const ok = await confirmDialog({
          title: '删除条目',
          message: '确定删除该预设条目吗？',
          confirmText: '删除',
          danger: true
        });
        if (!ok) return;
        current.entries = (current.entries || []).filter((e) => e.id !== id);
        await put(STORES.PRESETS, current);
        showToast('已删除条目');
        draw();
      });
    });
  }

  await draw();
}

function openPresetNameModal(title, initialVal, onConfirm) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="form-group">
      <label class="form-label" for="pnm-input">预设名称</label>
      <input id="pnm-input" class="input" type="text" placeholder="如：文风精修预设" value="${escapeHtml(initialVal)}" />
    </div>
  `;
  const footer = document.createElement('div');
  footer.className = 'flex gap-sm';
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="pnm-cancel">取消</button>
    <button type="button" class="btn btn-primary btn-sm" id="pnm-ok">确定</button>
  `;
  const modal = openModal({ title, content: wrap, footer });

  footer.querySelector('#pnm-cancel')?.addEventListener('click', () => modal.close());
  footer.querySelector('#pnm-ok')?.addEventListener('click', async () => {
    const val = wrap.querySelector('#pnm-input').value.trim();
    if (!val) {
      showToast('请输入预设名称', 'error');
      return;
    }
    modal.close();
    await onConfirm(val);
  });
}

function openEntryEditor(existing, preset, onSaved) {
  const defaultOrder = existing
    ? existing.order ?? 10
    : ((preset.entries || []).length + 1) * 10;

  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="form-group">
      <label class="form-label" for="pe-name">条目名称 *</label>
      <input id="pe-name" class="input" type="text" placeholder="如：思维链引导 / 文风要求" value="${escapeHtml(existing?.name || '')}" />
    </div>
    <div class="form-row-2 form-group">
      <div>
        <label class="form-label" for="pe-role">消息角色</label>
        <select id="pe-role" class="select">
          <option value="system" ${(existing?.role || 'system') === 'system' ? 'selected' : ''}>system</option>
          <option value="user" ${existing?.role === 'user' ? 'selected' : ''}>user</option>
          <option value="assistant" ${existing?.role === 'assistant' ? 'selected' : ''}>assistant</option>
        </select>
      </div>
      <div>
        <label class="form-label" for="pe-pos">注入位置</label>
        <select id="pe-pos" class="select">
          <option value="top" ${(existing?.position || 'top') === 'top' ? 'selected' : ''}>顶部 (Top)</option>
          <option value="bottom" ${existing?.position === 'bottom' ? 'selected' : ''}>底部 (Bottom)</option>
        </select>
      </div>
    </div>
    <div class="form-row-2 form-group items-center">
      <div>
        <label class="form-label" for="pe-order">排序值（越小越靠前）</label>
        <input id="pe-order" class="input" type="number" value="${defaultOrder}" />
      </div>
      <div class="flex-between" style="padding-top:18px;">
        <span class="text-sm text-secondary">启用条目</span>
        <label class="switch">
          <input type="checkbox" id="pe-enabled" ${existing?.enabled !== false ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label" for="pe-content">提示词正文</label>
      <textarea id="pe-content" class="textarea" rows="6" placeholder="支持宏变量：{{char}}、{{user}}、{{time}}">${escapeHtml(existing?.content || '')}</textarea>
      <div class="form-hint">可用变量：{{char}}（角色名）、{{user}}（当前身份名）、{{time}}（当前时间）</div>
    </div>
  `;

  const footer = document.createElement('div');
  footer.className = 'flex gap-sm';
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="pe-cancel">取消</button>
    <button type="button" class="btn btn-primary btn-sm" id="pe-save">保存条目</button>
  `;

  const sheet = openSheet({
    title: existing ? '编辑预设条目' : '新增预设条目',
    content: wrap,
    footer
  });

  footer.querySelector('#pe-cancel')?.addEventListener('click', () => sheet.close());
  footer.querySelector('#pe-save')?.addEventListener('click', async () => {
    const name = wrap.querySelector('#pe-name').value.trim();
    const content = wrap.querySelector('#pe-content').value.trim();
    if (!name) {
      showToast('请填写条目名称', 'error');
      return;
    }

    const item = {
      id: existing?.id || uid('pe'),
      name,
      role: wrap.querySelector('#pe-role').value,
      position: wrap.querySelector('#pe-pos').value,
      order: parseInt(wrap.querySelector('#pe-order').value, 10) || 0,
      enabled: wrap.querySelector('#pe-enabled').checked,
      content
    };

    if (!Array.isArray(preset.entries)) preset.entries = [];
    if (existing) {
      const idx = preset.entries.findIndex((e) => e.id === existing.id);
      if (idx !== -1) preset.entries[idx] = item;
    } else {
      preset.entries.push(item);
    }

    await put(STORES.PRESETS, preset);
    showToast('条目已保存', 'success');
    sheet.close();
    if (onSaved) onSaved();
  });
}
