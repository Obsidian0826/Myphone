import { STORES, getAll, put, remove, uid } from '../db.js';
import { escapeHtml, icon, navigate } from '../app.js';
import { openModal, openSheet } from '../components/modal.js';
import { confirmDialog, showToast } from '../components/toast.js';

function mapSillyTavernPosition(rawPos) {
  if (rawPos === 'after_char' || rawPos === 1 || rawPos === '1' || rawPos === 3 || rawPos === 4) {
    return 'after_char';
  }
  return 'before_char';
}

function parseImportedWorldbook(json, fallbackName = '导入的世界书') {
  let rawEntries = [];
  let wbName = json?.name || fallbackName;

  if (Array.isArray(json?.entries)) {
    rawEntries = json.entries;
  } else if (json?.entries && typeof json.entries === 'object') {
    rawEntries = Object.values(json.entries);
  } else if (Array.isArray(json)) {
    rawEntries = json;
  } else {
    throw new Error('未识别到有效的世界书 entries 字段');
  }

  const normalizedEntries = rawEntries
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => {
      const keysSource = item.keys ?? item.key ?? [];
      const keys = Array.isArray(keysSource)
        ? keysSource.map((k) => String(k || '').trim()).filter(Boolean)
        : String(keysSource || '')
            .split(/[,，\n]/)
            .map((k) => k.trim())
            .filter(Boolean);

      const enabled =
        typeof item.enabled === 'boolean'
          ? item.enabled
          : typeof item.disable === 'boolean'
            ? !item.disable
            : true;

      return {
        id: uid('wbe'),
        name: String(item.name || item.comment || keys[0] || `条目 ${idx + 1}`).trim(),
        keys,
        content: String(item.content || '').trim(),
        constant: Boolean(item.constant),
        position: mapSillyTavernPosition(item.position),
        order: Number.isFinite(Number(item.order)) ? Number(item.order) : (idx + 1) * 10,
        enabled
      };
    })
    .filter((e) => e.content || e.keys.length);

  return {
    id: uid('wb'),
    name: String(wbName).trim() || fallbackName,
    enabled: json?.enabled !== false,
    entries: normalizedEntries
  };
}

export async function render(container) {
  let selectedWbId = null;

  async function draw() {
    const worldbooks = await getAll(STORES.WORLDBOOKS);
    const selected = selectedWbId ? worldbooks.find((w) => w.id === selectedWbId) : null;
    if (selectedWbId && !selected) selectedWbId = null;

    if (!selected) {
      renderListView(worldbooks);
    } else {
      renderDetailView(selected);
    }
  }

  function renderListView(worldbooks) {
    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button type="button" class="btn-icon" id="wb-home-btn" title="返回桌面">${icon('back', 20)}</button>
          </div>
          <div class="page-header-title">世界书</div>
          <div class="page-header-actions">
            <label class="btn-icon" title="导入酒馆 JSON 世界书" style="cursor:pointer;">
              ${icon('upload', 19)}
              <input type="file" accept=".json,application/json" id="wb-import-file" class="hidden" />
            </label>
            <button type="button" class="btn-icon" id="wb-new-btn" title="新建世界书">${icon('plus', 20)}</button>
          </div>
        </div>

        <div class="page-body">
          <div class="card mb-md" style="background:var(--bg-surface-2);">
            <div class="text-sm text-secondary">
              全局开关开启的世界书会对所有角色生效；也可以在「通讯录 → 编辑角色」中为单个角色绑定专属世界书。支持直接导入 SillyTavern JSON 世界书。
            </div>
          </div>

          ${
            worldbooks.length
              ? worldbooks
                  .map((wb) => {
                    const total = (wb.entries || []).length;
                    const constCount = (wb.entries || []).filter((e) => e.constant && e.enabled !== false).length;
                    return `
                      <div class="card">
                        <div class="flex-between gap-sm">
                          <div class="flex-1 clickable" data-action="open-wb" data-id="${wb.id}" style="cursor:pointer;min-width:0;">
                            <div class="list-row-title truncate">${escapeHtml(wb.name)}</div>
                            <div class="list-row-sub">共 ${total} 条（常驻 ${constCount} 条）</div>
                          </div>
                          <label class="switch" title="全局启用">
                            <input type="checkbox" data-action="toggle-wb" data-id="${wb.id}" ${wb.enabled ? 'checked' : ''} />
                            <span class="switch-track"></span>
                          </label>
                        </div>
                        <div class="flex gap-xs mt-sm">
                          <button type="button" class="btn btn-primary btn-xs" data-action="open-wb" data-id="${wb.id}">管理条目</button>
                          <button type="button" class="btn btn-secondary btn-xs" data-action="rename-wb" data-id="${wb.id}">重命名</button>
                          <button type="button" class="btn btn-secondary btn-xs" data-action="export-wb" data-id="${wb.id}">导出 JSON</button>
                          <button type="button" class="btn btn-danger btn-xs" data-action="del-wb" data-id="${wb.id}">${icon('trash', 12)}</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : `
                <div class="empty-state">
                  <div class="empty-state-icon">${icon('globe', 22)}</div>
                  <div>还没有世界书</div>
                  <div class="text-xs">可点右上角「+」新建，或点「↑」导入酒馆 JSON</div>
                </div>
              `
          }
        </div>
      </div>
    `;

    container.querySelector('#wb-home-btn')?.addEventListener('click', () => navigate('#home'));

    container.querySelector('#wb-new-btn')?.addEventListener('click', () => {
      openWbNameModal('新建世界书', '', async (name) => {
        const wb = { id: uid('wb'), name, enabled: true, entries: [] };
        await put(STORES.WORLDBOOKS, wb);
        selectedWbId = wb.id;
        showToast('已创建世界书', 'success');
        draw();
      });
    });

    const importInput = container.querySelector('#wb-import-file');
    importInput?.addEventListener('change', async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const fallbackName = file.name.replace(/\.json$/i, '');
        const wb = parseImportedWorldbook(json, fallbackName);
        await put(STORES.WORLDBOOKS, wb);
        showToast(`已导入「${wb.name}」（${wb.entries.length} 条）`, 'success');
        draw();
      } catch (err) {
        showToast(err.message || 'JSON 解析失败', 'error');
      } finally {
        importInput.value = '';
      }
    });

    container.querySelectorAll('[data-action="open-wb"]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedWbId = el.getAttribute('data-id');
        draw();
      });
    });

    container.querySelectorAll('[data-action="toggle-wb"]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const wb = worldbooks.find((w) => w.id === chk.getAttribute('data-id'));
        if (!wb) return;
        wb.enabled = chk.checked;
        await put(STORES.WORLDBOOKS, wb);
        showToast(wb.enabled ? '已全局启用该世界书' : '已关闭全局启用（角色绑定仍有效）');
      });
    });

    container.querySelectorAll('[data-action="rename-wb"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wb = worldbooks.find((w) => w.id === btn.getAttribute('data-id'));
        if (!wb) return;
        openWbNameModal('重命名世界书', wb.name, async (name) => {
          wb.name = name;
          await put(STORES.WORLDBOOKS, wb);
          showToast('已重命名', 'success');
          draw();
        });
      });
    });

    container.querySelectorAll('[data-action="export-wb"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wb = worldbooks.find((w) => w.id === btn.getAttribute('data-id'));
        if (!wb) return;
        // 按兼容酒馆格式导出
        const stEntries = {};
        (wb.entries || []).forEach((e, i) => {
          stEntries[String(i)] = {
            uid: i,
            key: e.keys || [],
            comment: e.name || '',
            content: e.content || '',
            constant: Boolean(e.constant),
            disable: e.enabled === false,
            position: e.position === 'after_char' ? 1 : 0,
            order: e.order ?? (i + 1) * 10
          };
        });
        const blob = new Blob([JSON.stringify({ name: wb.name, entries: stEntries }, null, 2)], {
          type: 'application/json'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${wb.name}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('已导出世界书 JSON', 'success');
      });
    });

    container.querySelectorAll('[data-action="del-wb"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const wb = worldbooks.find((w) => w.id === btn.getAttribute('data-id'));
        if (!wb) return;
        const ok = await confirmDialog({
          title: '删除世界书',
          message: `确定删除世界书「${wb.name}」及其全部 ${(wb.entries || []).length} 条设定吗？`,
          confirmText: '删除',
          danger: true
        });
        if (!ok) return;
        await remove(STORES.WORLDBOOKS, wb.id);
        showToast('已删除世界书');
        draw();
      });
    });
  }

  function renderDetailView(wb) {
    const entries = [...(wb.entries || [])].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button type="button" class="btn-icon" id="wbd-back-btn" title="返回世界书列表">${icon('back', 20)}</button>
          </div>
          <div class="page-header-title">
            ${escapeHtml(wb.name)}
            <span class="page-header-subtitle">${entries.length} 条设定</span>
          </div>
          <div class="page-header-actions">
            <button type="button" class="btn-icon" id="wbd-add-entry-btn" title="新增条目">${icon('plus', 20)}</button>
          </div>
        </div>

        <div class="page-body">
          ${
            entries.length
              ? entries
                  .map((e) => {
                    const keys = Array.isArray(e.keys) ? e.keys : [];
                    return `
                      <div class="entry-card${e.enabled === false ? ' is-disabled' : ''}">
                        <div class="entry-card-top">
                          <div class="flex-1" style="min-width:0;">
                            <strong class="truncate" style="display:block;font-size:13.5px;">${escapeHtml(e.name || '未命名条目')}</strong>
                            <div class="flex gap-xs mt-xs">
                              <span class="badge ${e.constant ? 'badge-success' : 'badge-accent'}">${e.constant ? '常驻触发' : '关键词触发'}</span>
                              <span class="badge">${e.position === 'after_char' ? '角色后' : '角色前'}</span>
                              <span class="badge">#${e.order ?? 100}</span>
                            </div>
                          </div>
                          <label class="switch">
                            <input type="checkbox" data-action="toggle-wbe" data-id="${e.id}" ${e.enabled !== false ? 'checked' : ''} />
                            <span class="switch-track"></span>
                          </label>
                        </div>

                        ${
                          !e.constant && keys.length
                            ? `<div class="key-chips">${keys.map((k) => `<span class="badge">${escapeHtml(k)}</span>`).join('')}</div>`
                            : ''
                        }

                        <div class="entry-card-content">${escapeHtml(e.content || '')}</div>

                        <div class="flex gap-xs mt-sm" style="justify-content:flex-end;">
                          <button type="button" class="btn btn-ghost btn-xs" data-action="edit-wbe" data-id="${e.id}">编辑</button>
                          <button type="button" class="btn btn-danger btn-xs" data-action="del-wbe" data-id="${e.id}">删除</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : '<div class="empty-state">这本书还是空的，点击右上角 + 添加一条设定吧</div>'
          }
        </div>
      </div>
    `;

    container.querySelector('#wbd-back-btn')?.addEventListener('click', () => {
      selectedWbId = null;
      draw();
    });

    container.querySelector('#wbd-add-entry-btn')?.addEventListener('click', () => {
      openWbEntryEditor(null, wb, draw);
    });

    container.querySelectorAll('[data-action="toggle-wbe"]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        const entry = (wb.entries || []).find((e) => e.id === chk.getAttribute('data-id'));
        if (!entry) return;
        entry.enabled = chk.checked;
        await put(STORES.WORLDBOOKS, wb);
        draw();
      });
    });

    container.querySelectorAll('[data-action="edit-wbe"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = (wb.entries || []).find((e) => e.id === btn.getAttribute('data-id'));
        if (entry) openWbEntryEditor(entry, wb, draw);
      });
    });

    container.querySelectorAll('[data-action="del-wbe"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const ok = await confirmDialog({
          title: '删除条目',
          message: '确定删除这条世界书设定吗？',
          confirmText: '删除',
          danger: true
        });
        if (!ok) return;
        wb.entries = (wb.entries || []).filter((e) => e.id !== id);
        await put(STORES.WORLDBOOKS, wb);
        showToast('已删除条目');
        draw();
      });
    });
  }

  await draw();
}

function openWbNameModal(title, initialVal, onConfirm) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="form-group">
      <label class="form-label" for="wbn-input">世界书名称</label>
      <input id="wbn-input" class="input" type="text" placeholder="如：现代都市物价与设定" value="${escapeHtml(initialVal)}" />
    </div>
  `;
  const footer = document.createElement('div');
  footer.className = 'flex gap-sm';
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="wbn-cancel">取消</button>
    <button type="button" class="btn btn-primary btn-sm" id="wbn-ok">确定</button>
  `;
  const modal = openModal({ title, content: wrap, footer });

  footer.querySelector('#wbn-cancel')?.addEventListener('click', () => modal.close());
  footer.querySelector('#wbn-ok')?.addEventListener('click', async () => {
    const val = wrap.querySelector('#wbn-input').value.trim();
    if (!val) {
      showToast('请输入世界书名称', 'error');
      return;
    }
    modal.close();
    await onConfirm(val);
  });
}

function openWbEntryEditor(existing, wb, onSaved) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="form-group">
      <label class="form-label" for="wbe-name">条目标题 / 备注 *</label>
      <input id="wbe-name" class="input" type="text" placeholder="如：海港旧街区" value="${escapeHtml(existing?.name || '')}" />
    </div>

    <div class="form-group flex-between">
      <div>
        <div class="form-label" style="margin-bottom:0;">常驻触发（Constant）</div>
        <div class="form-hint" style="margin-top:2px;">关闭后仅在近 6 条对话命中关键词时注入</div>
      </div>
      <label class="switch">
        <input type="checkbox" id="wbe-const" ${existing?.constant ? 'checked' : ''} />
        <span class="switch-track"></span>
      </label>
    </div>

    <div class="form-group" id="wbe-keys-group">
      <label class="form-label" for="wbe-keys">触发关键词（用逗号分隔）</label>
      <input id="wbe-keys" class="input" type="text" placeholder="如：老街, 海边, 咖啡馆" value="${escapeHtml(Array.isArray(existing?.keys) ? existing.keys.join(', ') : '')}" />
    </div>

    <div class="form-row-2 form-group">
      <div>
        <label class="form-label" for="wbe-pos">注入位置</label>
        <select id="wbe-pos" class="select">
          <option value="before_char" ${(existing?.position || 'before_char') === 'before_char' ? 'selected' : ''}>角色设定之前 (before_char)</option>
          <option value="after_char" ${existing?.position === 'after_char' ? 'selected' : ''}>角色设定之后 (after_char)</option>
        </select>
      </div>
      <div>
        <label class="form-label" for="wbe-order">排序值</label>
        <input id="wbe-order" class="input" type="number" value="${existing?.order ?? ((wb.entries || []).length + 1) * 10}" />
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="wbe-content">设定正文 *</label>
      <textarea id="wbe-content" class="textarea" rows="6" placeholder="描述地点、规则、背景人物或补充信息...">${escapeHtml(existing?.content || '')}</textarea>
    </div>
  `;

  const footer = document.createElement('div');
  footer.className = 'flex gap-sm';
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="wbe-cancel">取消</button>
    <button type="button" class="btn btn-primary btn-sm" id="wbe-save">保存设定</button>
  `;

  const sheet = openSheet({
    title: existing ? '编辑世界书条目' : '新增世界书条目',
    content: wrap,
    footer
  });

  const constChk = wrap.querySelector('#wbe-const');
  const keysGroup = wrap.querySelector('#wbe-keys-group');
  const syncKeysVis = () => {
    keysGroup.style.opacity = constChk.checked ? '0.45' : '1';
  };
  syncKeysVis();
  constChk.addEventListener('change', syncKeysVis);

  footer.querySelector('#wbe-cancel')?.addEventListener('click', () => sheet.close());
  footer.querySelector('#wbe-save')?.addEventListener('click', async () => {
    const name = wrap.querySelector('#wbe-name').value.trim();
    const content = wrap.querySelector('#wbe-content').value.trim();
    if (!name || !content) {
      showToast('请填写标题和设定正文', 'error');
      return;
    }

    const keys = wrap
      .querySelector('#wbe-keys')
      .value.split(/[,，\n]/)
      .map((k) => k.trim())
      .filter(Boolean);

    const entry = {
      id: existing?.id || uid('wbe'),
      name,
      constant: constChk.checked,
      keys,
      position: wrap.querySelector('#wbe-pos').value,
      order: parseInt(wrap.querySelector('#wbe-order').value, 10) || 100,
      enabled: existing ? existing.enabled !== false : true,
      content
    };

    if (!Array.isArray(wb.entries)) wb.entries = [];
    if (existing) {
      const idx = wb.entries.findIndex((e) => e.id === existing.id);
      if (idx !== -1) wb.entries[idx] = entry;
    } else {
      wb.entries.push(entry);
    }

    await put(STORES.WORLDBOOKS, wb);
    showToast('世界书条目已保存', 'success');
    sheet.close();
    if (onSaved) onSaved();
  });
}
