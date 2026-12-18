import {
  STORES,
  findOrCreateConversation,
  getAll,
  getAssetUrl,
  getSetting,
  put,
  remove,
  saveImageAsset,
  setSetting,
  uid
} from '../db.js';
import { escapeHtml, icon, navigate, renderAvatarHtml } from '../app.js';
import { openSheet } from '../components/modal.js';
import { confirmDialog, showToast } from '../components/toast.js';

export async function render(container) {
  let activeTab = 'characters';

  async function draw() {
    const [characters, users, worldbooks, activeUserId] = await Promise.all([
      getAll(STORES.CHARACTERS),
      getAll(STORES.USERS),
      getAll(STORES.WORLDBOOKS),
      getSetting('active_user_id', 'user_default')
    ]);

    characters.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    const avatarMap = new Map();
    for (const c of characters) {
      if (c.avatarAssetId) avatarMap.set(c.avatarAssetId, await getAssetUrl(c.avatarAssetId));
    }
    for (const u of users) {
      if (u.avatarAssetId) avatarMap.set(u.avatarAssetId, await getAssetUrl(u.avatarAssetId));
    }

    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button type="button" class="btn-icon" id="char-home-btn" title="返回桌面">${icon('back', 20)}</button>
          </div>
          <div class="page-header-title">通讯录与身份</div>
          <div class="page-header-actions">
            <button type="button" class="btn-icon" id="char-add-btn" title="新建">${icon('plus', 20)}</button>
          </div>
        </div>

        <div class="chat-list-toolbar">
          <div class="tab-bar">
            <button type="button" class="tab-btn${activeTab === 'characters' ? ' active' : ''}" data-tab="characters">角色卡 (${characters.length})</button>
            <button type="button" class="tab-btn${activeTab === 'users' ? ' active' : ''}" data-tab="users">我的身份 (${users.length})</button>
          </div>
        </div>

        <div class="page-body">
          ${activeTab === 'characters' ? renderCharactersTab(characters, avatarMap) : renderUsersTab(users, activeUserId, avatarMap)}
        </div>
      </div>
    `;

    container.querySelector('#char-home-btn')?.addEventListener('click', () => navigate('#home'));
    container.querySelector('#char-add-btn')?.addEventListener('click', () => {
      if (activeTab === 'characters') {
        openCharacterEditor(null, worldbooks, draw);
      } else {
        openUserEditor(null, draw);
      }
    });

    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-tab') || 'characters';
        draw();
      });
    });

    if (activeTab === 'characters') {
      container.querySelectorAll('[data-action="open-online"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const charId = btn.getAttribute('data-id');
          const conv = await findOrCreateConversation({ characterId: charId, type: 'online' });
          navigate(`#chat-online/${conv.id}`);
        });
      });

      container.querySelectorAll('[data-action="open-offline"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const charId = btn.getAttribute('data-id');
          const conv = await findOrCreateConversation({ characterId: charId, type: 'offline' });
          navigate(`#chat-offline/${conv.id}`);
        });
      });

      container.querySelectorAll('[data-action="edit-char"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const char = characters.find((c) => c.id === btn.getAttribute('data-id'));
          if (char) openCharacterEditor(char, worldbooks, draw);
        });
      });

      container.querySelectorAll('[data-action="del-char"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const char = characters.find((c) => c.id === btn.getAttribute('data-id'));
          if (!char) return;
          const ok = await confirmDialog({
            title: '删除角色卡',
            message: `确定删除角色「${char.name}」？已存在的聊天记录不会自动清空，可在消息列表单独删除。`,
            confirmText: '删除',
            danger: true
          });
          if (!ok) return;
          await remove(STORES.CHARACTERS, char.id);
          showToast('已删除角色卡');
          draw();
        });
      });
    } else {
      container.querySelectorAll('[data-action="use-user"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-id');
          await setSetting('active_user_id', id);
          showToast('已切换当前 User 身份', 'success');
          draw();
        });
      });

      container.querySelectorAll('[data-action="edit-user"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const user = users.find((u) => u.id === btn.getAttribute('data-id'));
          if (user) openUserEditor(user, draw);
        });
      });

      container.querySelectorAll('[data-action="del-user"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (users.length <= 1) {
            showToast('至少需要保留一个 User 身份', 'error');
            return;
          }
          const user = users.find((u) => u.id === btn.getAttribute('data-id'));
          if (!user) return;
          const ok = await confirmDialog({
            title: '删除身份',
            message: `确定删除身份「${user.name}」吗？`,
            confirmText: '删除',
            danger: true
          });
          if (!ok) return;
          await remove(STORES.USERS, user.id);
          if (activeUserId === user.id) {
            const rest = users.find((u) => u.id !== user.id);
            if (rest) await setSetting('active_user_id', rest.id);
          }
          showToast('已删除身份');
          draw();
        });
      });
    }
  }

  await draw();
}

function renderCharactersTab(characters, avatarMap) {
  if (!characters.length) {
    return `
      <div class="empty-state">
        <div class="empty-state-icon">${icon('users', 22)}</div>
        <div>还没有角色卡，点击右上角 + 创建一个吧</div>
      </div>
    `;
  }

  return characters
    .map((c) => {
      const wbCount = Array.isArray(c.boundWorldbookIds) ? c.boundWorldbookIds.length : 0;
      const hasMem = Boolean(c.longTermMemory && c.longTermMemory.trim());
      return `
        <div class="card">
          <div class="char-card">
            ${renderAvatarHtml(c.name, avatarMap.get(c.avatarAssetId) || '', 'avatar-lg')}
            <div class="flex-1">
              <div class="flex-between gap-xs">
                <strong style="font-size:15.5px;">${escapeHtml(c.name)}</strong>
                <div class="flex gap-xs">
                  ${c.syncOnlineToOffline ? '<span class="badge badge-success">双端同步</span>' : ''}
                  ${wbCount ? `<span class="badge">世界书 ${wbCount}</span>` : ''}
                  ${hasMem ? '<span class="badge badge-accent">有记忆</span>' : ''}
                </div>
              </div>
              <div class="text-sm text-secondary mt-xs" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                ${escapeHtml(c.persona || '暂无设定')}
              </div>
              <div class="char-card-actions">
                <button type="button" class="btn btn-primary btn-xs" data-action="open-online" data-id="${c.id}">
                  ${icon('chat', 13)} 线上聊天
                </button>
                <button type="button" class="btn btn-secondary btn-xs" data-action="open-offline" data-id="${c.id}">
                  ${icon('bookOpen', 13)} 线下长文
                </button>
                <button type="button" class="btn btn-ghost btn-xs" data-action="edit-char" data-id="${c.id}">
                  ${icon('edit', 13)} 编辑
                </button>
                <button type="button" class="btn btn-danger btn-xs" data-action="del-char" data-id="${c.id}">
                  ${icon('trash', 13)}
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderUsersTab(users, activeUserId, avatarMap) {
  if (!users.length) {
    return `<div class="empty-state">暂无 User 身份</div>`;
  }

  return users
    .map((u) => {
      const isActive = u.id === activeUserId;
      const tags = Array.isArray(u.tags) ? u.tags : [];
      return `
        <div class="card" style="${isActive ? 'border-color:var(--accent);' : ''}">
          <div class="char-card">
            ${renderAvatarHtml(u.name, avatarMap.get(u.avatarAssetId) || '', 'avatar-md')}
            <div class="flex-1">
              <div class="flex-between gap-xs">
                <strong style="font-size:15px;">${escapeHtml(u.name)}</strong>
                ${isActive ? '<span class="badge badge-accent">当前启用</span>' : ''}
              </div>
              <div class="text-sm text-secondary mt-xs">${escapeHtml(u.bio || '暂无简介')}</div>
              ${
                tags.length
                  ? `<div class="key-chips">${tags.map((t) => `<span class="badge">${escapeHtml(t)}</span>`).join('')}</div>`
                  : ''
              }
              <div class="char-card-actions">
                ${
                  !isActive
                    ? `<button type="button" class="btn btn-primary btn-xs" data-action="use-user" data-id="${u.id}">设为当前身份</button>`
                    : ''
                }
                <button type="button" class="btn btn-secondary btn-xs" data-action="edit-user" data-id="${u.id}">编辑</button>
                <button type="button" class="btn btn-danger btn-xs" data-action="del-user" data-id="${u.id}">删除</button>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

async function openCharacterEditor(existing, worldbooks, onSaved) {
  let avatarAssetId = existing?.avatarAssetId || '';
  let avatarUrl = avatarAssetId ? await getAssetUrl(avatarAssetId) : '';
  const boundIds = new Set(Array.isArray(existing?.boundWorldbookIds) ? existing.boundWorldbookIds : []);

  const formWrap = document.createElement('div');
  formWrap.innerHTML = `
    <div class="form-group">
      <div class="form-label">角色头像</div>
      <div class="avatar-picker">
        <div id="ce-avatar-preview">${renderAvatarHtml(existing?.name || '角', avatarUrl, 'avatar-lg')}</div>
        <div class="flex gap-sm">
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            ${icon('upload', 14)} 上传头像
            <input type="file" accept="image/*" id="ce-avatar-file" class="hidden" />
          </label>
          <button type="button" class="btn btn-ghost btn-sm" id="ce-avatar-clear">清除</button>
        </div>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="ce-name">角色名称 *</label>
      <input id="ce-name" class="input" type="text" placeholder="如：林屿" value="${escapeHtml(existing?.name || '')}" />
    </div>

    <div class="form-group">
      <label class="form-label" for="ce-persona">核心人设与背景</label>
      <textarea id="ce-persona" class="textarea" rows="4" placeholder="外貌、性格、职业、与你的关系、说话习惯等">${escapeHtml(existing?.persona || '')}</textarea>
    </div>

    <div class="form-group">
      <label class="form-label" for="ce-first">开场白（新建对话时自动发送）</label>
      <textarea id="ce-first" class="textarea" rows="3" placeholder="线上开场白可用 [MSG] 分行，例如：\n[MSG] 到家了吗？">${escapeHtml(existing?.firstMessage || '')}</textarea>
    </div>

    <div class="form-group">
      <label class="form-label" for="ce-online-note">线上聊天风格补充</label>
      <textarea id="ce-online-note" class="textarea" rows="2" placeholder="如：喜欢发短句、常用语音、很少用表情包">${escapeHtml(existing?.onlineStyleNote || '')}</textarea>
    </div>

    <div class="form-group">
      <label class="form-label" for="ce-offline-note">线下长文风格补充</label>
      <textarea id="ce-offline-note" class="textarea" rows="2" placeholder="如：描写偏向电影镜头感、注重动作细节">${escapeHtml(existing?.offlineStyleNote || '')}</textarea>
    </div>

    <div class="form-group">
      <div class="flex-between">
        <div>
          <div class="form-label" style="margin-bottom:0;">线上 / 线下记忆互同步</div>
          <div class="form-hint" style="margin-top:2px;">开启后自动将另一模式近期对话摘要注入 Prompt</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="ce-sync" ${existing?.syncOnlineToOffline !== false ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>
    </div>

    <div class="form-group">
      <div class="form-label">绑定专属世界书</div>
      ${
        worldbooks.length
          ? `<div class="list-group">
              ${worldbooks
                .map(
                  (wb) => `
                <label class="list-row clickable" style="padding:9px 12px;">
                  <input type="checkbox" class="ce-wb-check" value="${wb.id}" ${boundIds.has(wb.id) ? 'checked' : ''} />
                  <span class="flex-1 text-sm">${escapeHtml(wb.name)}</span>
                  <span class="text-xs text-muted">${(wb.entries || []).length} 条</span>
                </label>`
                )
                .join('')}
            </div>`
          : '<div class="form-hint">暂无世界书，可在「世界书」App 中创建或导入</div>'
      }
    </div>

    <div class="form-group">
      <label class="form-label" for="ce-memory">长期记忆摘要（可手动编辑或由线下模式一键总结）</label>
      <textarea id="ce-memory" class="textarea" rows="4" placeholder="记录你们共同经历的关键事件与约定...">${escapeHtml(existing?.longTermMemory || '')}</textarea>
    </div>
  `;

  const footer = document.createElement('div');
  footer.className = 'flex gap-sm';
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="ce-cancel">取消</button>
    <button type="button" class="btn btn-primary btn-sm" id="ce-save">保存角色</button>
  `;

  const sheet = openSheet({
    title: existing ? '编辑角色卡' : '新建角色卡',
    content: formWrap,
    footer
  });

  const previewEl = formWrap.querySelector('#ce-avatar-preview');
  const fileInput = formWrap.querySelector('#ce-avatar-file');

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const asset = await saveImageAsset(file, 'avatar', 'char_avatar');
      avatarAssetId = asset.id;
      avatarUrl = await getAssetUrl(asset.id);
      const nameVal = formWrap.querySelector('#ce-name')?.value || '角';
      previewEl.innerHTML = renderAvatarHtml(nameVal, avatarUrl, 'avatar-lg');
      showToast('头像已压缩保存', 'success');
    } catch (err) {
      showToast(err.message || '头像上传失败', 'error');
    } finally {
      fileInput.value = '';
    }
  });

  formWrap.querySelector('#ce-avatar-clear')?.addEventListener('click', () => {
    avatarAssetId = '';
    avatarUrl = '';
    const nameVal = formWrap.querySelector('#ce-name')?.value || '角';
    previewEl.innerHTML = renderAvatarHtml(nameVal, '', 'avatar-lg');
  });

  footer.querySelector('#ce-cancel')?.addEventListener('click', () => sheet.close());
  footer.querySelector('#ce-save')?.addEventListener('click', async () => {
    const name = formWrap.querySelector('#ce-name').value.trim();
    if (!name) {
      showToast('请填写角色名称', 'error');
      return;
    }

    const selectedWbIds = Array.from(formWrap.querySelectorAll('.ce-wb-check:checked')).map(
      (el) => el.value
    );

    const record = {
      id: existing?.id || uid('char'),
      name,
      avatarAssetId,
      persona: formWrap.querySelector('#ce-persona').value.trim(),
      firstMessage: formWrap.querySelector('#ce-first').value.trim(),
      onlineStyleNote: formWrap.querySelector('#ce-online-note').value.trim(),
      offlineStyleNote: formWrap.querySelector('#ce-offline-note').value.trim(),
      boundWorldbookIds: selectedWbIds,
      syncOnlineToOffline: formWrap.querySelector('#ce-sync').checked,
      longTermMemory: formWrap.querySelector('#ce-memory').value.trim(),
      updatedAt: Date.now()
    };

    await put(STORES.CHARACTERS, record);
    showToast(existing ? '角色已更新' : '角色已创建', 'success');
    sheet.close();
    if (onSaved) onSaved();
  });
}

async function openUserEditor(existing, onSaved) {
  let avatarAssetId = existing?.avatarAssetId || '';
  let avatarUrl = avatarAssetId ? await getAssetUrl(avatarAssetId) : '';

  const formWrap = document.createElement('div');
  formWrap.innerHTML = `
    <div class="form-group">
      <div class="form-label">我的头像</div>
      <div class="avatar-picker">
        <div id="ue-avatar-preview">${renderAvatarHtml(existing?.name || '我', avatarUrl, 'avatar-lg')}</div>
        <div class="flex gap-sm">
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            ${icon('upload', 14)} 上传头像
            <input type="file" accept="image/*" id="ue-avatar-file" class="hidden" />
          </label>
          <button type="button" class="btn btn-ghost btn-sm" id="ue-avatar-clear">清除</button>
        </div>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="ue-name">身份名称 *</label>
      <input id="ue-name" class="input" type="text" placeholder="如：月湮 / 旅人" value="${escapeHtml(existing?.name || '')}" />
    </div>

    <div class="form-group">
      <label class="form-label" for="ue-bio">身份简介（会注入给角色认知）</label>
      <textarea id="ue-bio" class="textarea" rows="3" placeholder="你的身份背景、外貌特征、性格或称呼偏好">${escapeHtml(existing?.bio || '')}</textarea>
    </div>

    <div class="form-group">
      <label class="form-label" for="ue-tags">标签（用逗号分隔）</label>
      <input id="ue-tags" class="input" type="text" placeholder="如：学生, 夜猫子, 摄影爱好者" value="${escapeHtml(Array.isArray(existing?.tags) ? existing.tags.join(', ') : '')}" />
    </div>
  `;

  const footer = document.createElement('div');
  footer.className = 'flex gap-sm';
  footer.innerHTML = `
    <button type="button" class="btn btn-secondary btn-sm" id="ue-cancel">取消</button>
    <button type="button" class="btn btn-primary btn-sm" id="ue-save">保存身份</button>
  `;

  const sheet = openSheet({
    title: existing ? '编辑 User 身份' : '新建 User 身份',
    content: formWrap,
    footer
  });

  const previewEl = formWrap.querySelector('#ue-avatar-preview');
  const fileInput = formWrap.querySelector('#ue-avatar-file');

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const asset = await saveImageAsset(file, 'avatar', 'user_avatar');
      avatarAssetId = asset.id;
      avatarUrl = await getAssetUrl(asset.id);
      const nameVal = formWrap.querySelector('#ue-name')?.value || '我';
      previewEl.innerHTML = renderAvatarHtml(nameVal, avatarUrl, 'avatar-lg');
      showToast('头像已保存', 'success');
    } catch (err) {
      showToast(err.message || '上传失败', 'error');
    } finally {
      fileInput.value = '';
    }
  });

  formWrap.querySelector('#ue-avatar-clear')?.addEventListener('click', () => {
    avatarAssetId = '';
    avatarUrl = '';
    const nameVal = formWrap.querySelector('#ue-name')?.value || '我';
    previewEl.innerHTML = renderAvatarHtml(nameVal, '', 'avatar-lg');
  });

  footer.querySelector('#ue-cancel')?.addEventListener('click', () => sheet.close());
  footer.querySelector('#ue-save')?.addEventListener('click', async () => {
    const name = formWrap.querySelector('#ue-name').value.trim();
    if (!name) {
      showToast('请填写身份名称', 'error');
      return;
    }
    const tags = formWrap
      .querySelector('#ue-tags')
      .value.split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);

    const record = {
      id: existing?.id || uid('user'),
      name,
      avatarAssetId,
      bio: formWrap.querySelector('#ue-bio').value.trim(),
      tags
    };

    await put(STORES.USERS, record);
    showToast(existing ? '身份已更新' : '身份已创建', 'success');
    sheet.close();
    if (onSaved) onSaved();
  });
}
