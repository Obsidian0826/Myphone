import {
  STORES,
  deleteMessagesByConversation,
  findOrCreateConversation,
  getAll,
  getAssetUrl,
  getConversationsByType,
  getMessagesByConversation,
  put,
  remove
} from '../db.js';
import { getMessagePreview } from '../parser.js';
import { escapeHtml, formatTime, icon, navigate, renderAvatarHtml } from '../app.js';
import { openSheet } from '../components/modal.js';
import { confirmDialog, showToast } from '../components/toast.js';

export async function render(container) {
  let modeFilter = 'all';

  async function draw() {
    const [conversations, characters] = await Promise.all([
      getConversationsByType(modeFilter === 'all' ? null : modeFilter),
      getAll(STORES.CHARACTERS)
    ]);

    const charMap = new Map(characters.map((c) => [c.id, c]));
    const avatarMap = new Map();
    for (const c of characters) {
      if (c.avatarAssetId) {
        avatarMap.set(c.avatarAssetId, await getAssetUrl(c.avatarAssetId));
      }
    }

    // 读取每条会话的最后一条消息用于预览
    const rows = await Promise.all(
      conversations.map(async (conv) => {
        const char = charMap.get(conv.characterIds?.[0]) || null;
        const msgs = await getMessagesByConversation(conv.id);
        const lastMsg = msgs.length ? msgs[msgs.length - 1] : null;
        const preview = lastMsg ? getMessagePreview(lastMsg) : '暂无消息，点击开始对话';
        const lastTime = lastMsg?.createdAt || conv.updatedAt;
        return { conv, char, preview, lastTime, count: msgs.length };
      })
    );

    container.innerHTML = `
      <div class="page">
        <div class="page-header">
          <div class="page-header-left">
            <button type="button" class="btn-icon" id="cl-home-btn" title="返回桌面">${icon('back', 20)}</button>
          </div>
          <div class="page-header-title">消息</div>
          <div class="page-header-actions">
            <button type="button" class="btn-icon" id="cl-new-btn" title="发起新对话">${icon('plus', 20)}</button>
          </div>
        </div>

        <div class="chat-list-toolbar">
          <div class="tab-bar">
            <button type="button" class="tab-btn${modeFilter === 'all' ? ' active' : ''}" data-filter="all">全部</button>
            <button type="button" class="tab-btn${modeFilter === 'online' ? ' active' : ''}" data-filter="online">线上消息</button>
            <button type="button" class="tab-btn${modeFilter === 'offline' ? ' active' : ''}" data-filter="offline">线下长文</button>
          </div>
        </div>

        <div class="page-body">
          ${
            rows.length
              ? rows
                  .map(({ conv, char, preview, lastTime }) => {
                    const name = char?.name || conv.title || '未知角色';
                    const avatarUrl = char?.avatarAssetId ? avatarMap.get(char.avatarAssetId) || '' : '';
                    const isOffline = conv.type === 'offline';
                    return `
                      <div class="chat-list-item${conv.pinned ? ' is-pinned' : ''}" data-open-conv="${conv.id}" data-type="${conv.type}">
                        ${renderAvatarHtml(name, avatarUrl, 'avatar-md')}
                        <div class="chat-item-body">
                          <div class="chat-item-top">
                            <div class="chat-item-name">
                              ${conv.pinned ? `<span style="color:var(--accent);display:inline-flex;">${icon('pin', 12)}</span>` : ''}
                              <span class="truncate">${escapeHtml(name)}</span>
                              <span class="mode-tag ${isOffline ? 'offline' : 'online'}">${isOffline ? '线下' : '线上'}</span>
                            </div>
                            <span class="chat-item-time">${formatTime(lastTime)}</span>
                          </div>
                          <div class="chat-item-preview">${escapeHtml(preview)}</div>
                        </div>
                        <button type="button" class="btn-icon" data-conv-menu="${conv.id}" title="更多操作" style="width:30px;height:30px;flex-shrink:0;">
                          ${icon('more', 16)}
                        </button>
                      </div>
                    `;
                  })
                  .join('')
              : `
                <div class="empty-state">
                  <div class="empty-state-icon">${icon('chat', 22)}</div>
                  <div>这里还没有对话记录</div>
                  <button type="button" class="btn btn-primary btn-sm mt-xs" id="cl-empty-new">选择角色开始聊天</button>
                </div>
              `
          }
        </div>
      </div>
    `;

    container.querySelector('#cl-home-btn')?.addEventListener('click', () => navigate('#home'));

    const openPicker = () => openNewChatSheet(characters, avatarMap);
    container.querySelector('#cl-new-btn')?.addEventListener('click', openPicker);
    container.querySelector('#cl-empty-new')?.addEventListener('click', openPicker);

    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        modeFilter = btn.getAttribute('data-filter') || 'all';
        draw();
      });
    });

    container.querySelectorAll('[data-open-conv]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-conv-menu]')) return;
        const id = row.getAttribute('data-open-conv');
        const type = row.getAttribute('data-type');
        navigate(type === 'offline' ? `#chat-offline/${id}` : `#chat-online/${id}`);
      });
    });

    container.querySelectorAll('[data-conv-menu]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const convId = btn.getAttribute('data-conv-menu');
        const conv = conversations.find((c) => c.id === convId);
        if (!conv) return;
        openConvActionsSheet(conv, charMap.get(conv.characterIds?.[0]), draw);
      });
    });
  }

  await draw();
}

function openNewChatSheet(characters, avatarMap) {
  const wrap = document.createElement('div');
  if (!characters.length) {
    wrap.innerHTML = `
      <div class="empty-state">
        <div>还没有创建角色卡</div>
        <button type="button" class="btn btn-primary btn-sm" id="nc-go-chars">前往通讯录创建</button>
      </div>
    `;
  } else {
    wrap.innerHTML = characters
      .map((c) => {
        const avatarUrl = c.avatarAssetId ? avatarMap.get(c.avatarAssetId) || '' : '';
        return `
          <div class="card">
            <div class="flex items-center gap-md">
              ${renderAvatarHtml(c.name, avatarUrl, 'avatar-md')}
              <div class="flex-1" style="min-width:0;">
                <div class="list-row-title truncate">${escapeHtml(c.name)}</div>
                <div class="list-row-sub truncate">${escapeHtml(c.persona || '暂无设定')}</div>
              </div>
            </div>
            <div class="flex gap-sm mt-sm">
              <button type="button" class="btn btn-primary btn-xs flex-1" data-start-online="${c.id}">
                ${icon('chat', 13)} 进入线上聊天
              </button>
              <button type="button" class="btn btn-secondary btn-xs flex-1" data-start-offline="${c.id}">
                ${icon('bookOpen', 13)} 进入线下长文
              </button>
            </div>
          </div>
        `;
      })
      .join('');
  }

  const sheet = openSheet({ title: '发起对话', content: wrap });

  wrap.querySelector('#nc-go-chars')?.addEventListener('click', () => {
    sheet.close();
    navigate('#characters');
  });

  wrap.querySelectorAll('[data-start-online]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const charId = btn.getAttribute('data-start-online');
      const conv = await findOrCreateConversation({ characterId: charId, type: 'online' });
      sheet.close();
      navigate(`#chat-online/${conv.id}`);
    });
  });

  wrap.querySelectorAll('[data-start-offline]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const charId = btn.getAttribute('data-start-offline');
      const conv = await findOrCreateConversation({ characterId: charId, type: 'offline' });
      sheet.close();
      navigate(`#chat-offline/${conv.id}`);
    });
  });
}

function openConvActionsSheet(conv, char, onChanged) {
  const otherType = conv.type === 'offline' ? 'online' : 'offline';
  const otherLabel = otherType === 'offline' ? '线下长文' : '线上聊天';

  const wrap = document.createElement('div');
  wrap.className = 'flex-col gap-sm';
  wrap.innerHTML = `
    <button type="button" class="btn btn-secondary btn-block" id="ca-pin">
      ${icon('pin', 15)} ${conv.pinned ? '取消置顶' : '置顶该会话'}
    </button>
    ${
      char
        ? `<button type="button" class="btn btn-secondary btn-block" id="ca-switch">
            ${icon('swap', 15)} 切换到「${escapeHtml(char.name)}」的${otherLabel}
          </button>`
        : ''
    }
    <button type="button" class="btn btn-danger btn-block" id="ca-delete">
      ${icon('trash', 15)} 删除会话及全部记录
    </button>
  `;

  const sheet = openSheet({
    title: char ? `${char.name} · 会话选项` : '会话选项',
    content: wrap
  });

  wrap.querySelector('#ca-pin')?.addEventListener('click', async () => {
    conv.pinned = !conv.pinned;
    await put(STORES.CONVERSATIONS, conv);
    sheet.close();
    showToast(conv.pinned ? '已置顶' : '已取消置顶');
    onChanged();
  });

  wrap.querySelector('#ca-switch')?.addEventListener('click', async () => {
    const target = await findOrCreateConversation({ characterId: char.id, type: otherType });
    sheet.close();
    navigate(otherType === 'offline' ? `#chat-offline/${target.id}` : `#chat-online/${target.id}`);
  });

  wrap.querySelector('#ca-delete')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '删除会话',
      message: '确定删除该会话及其全部聊天记录吗？此操作不可撤销。',
      confirmText: '确认删除',
      danger: true
    });
    if (!ok) return;
    await deleteMessagesByConversation(conv.id);
    await remove(STORES.CONVERSATIONS, conv.id);
    sheet.close();
    showToast('已删除会话');
    onChanged();
  });
}
