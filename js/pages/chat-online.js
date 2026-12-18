import {
  DEFAULT_API_PROFILES,
  DEFAULT_CHAT_OPTIONS,
  DEFAULT_THEME_CONFIG,
  STORES,
  deleteMessagesByConversation,
  findOrCreateConversation,
  getAll,
  getAssetUrl,
  getAssetsByType,
  getById,
  getMessagesByConversation,
  getSetting,
  put,
  remove,
  saveImageAsset,
  uid
} from '../db.js';
import { callChatCompletion } from '../api.js';
import { buildPromptMessages } from '../prompt.js';
import { getActiveSwipe, parseAssistantOutput, parseOnlineBlocks } from '../parser.js';
import { escapeHtml, formatTime, icon, navigate, renderAvatarHtml } from '../app.js';
import { openImageViewer, openModal, openSheet } from '../components/modal.js';
import { confirmDialog, showToast } from '../components/toast.js';

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function randomBetween(min, max) {
  const lo = Math.max(0, Number(min) || 0);
  const hi = Math.max(lo, Number(max) || lo);
  return Math.floor(lo + Math.random() * (hi - lo + 1));
}

export async function render(container, { params }) {
  const convId = params[0];
  let destroyed = false;
  let isGenerating = false;
  let abortController = null;
  let openDrawer = null; // null | 'stickers' | 'plus'

  let conversation = await getById(STORES.CONVERSATIONS, convId);
  if (!conversation) {
    showToast('未找到该会话', 'error');
    navigate('#chats');
    return;
  }

  let character = await getById(STORES.CHARACTERS, conversation.characterIds?.[0]);
  let allUsers = await getAll(STORES.USERS);
  const activeUserId = await getSetting('active_user_id', 'user_default');
  let userPersona =
    allUsers.find((u) => u.id === conversation.userPersonaId) ||
    allUsers.find((u) => u.id === activeUserId) ||
    allUsers[0] || { id: 'user_default', name: '我', avatarAssetId: '' };

  let messages = await getMessagesByConversation(conversation.id);
  let stickers = await getAssetsByType('sticker');
  const stickerByLabel = new Map();
  const stickerUrls = new Map();
  const imageUrlCache = new Map();

  const themeCfg = {
    ...DEFAULT_THEME_CONFIG,
    ...((await getSetting('theme_config', DEFAULT_THEME_CONFIG)) || {})
  };
  const chatBgUrl = themeCfg.chatBgAssetId ? await getAssetUrl(themeCfg.chatBgAssetId) : '';
  let charAvatarUrl = character?.avatarAssetId ? await getAssetUrl(character.avatarAssetId) : '';
  let userAvatarUrl = userPersona?.avatarAssetId ? await getAssetUrl(userPersona.avatarAssetId) : '';

  async function refreshStickerIndex() {
    stickers = await getAssetsByType('sticker');
    stickerByLabel.clear();
    for (const s of stickers) {
      const url = await getAssetUrl(s.id);
      stickerUrls.set(s.id, url);
      if (s.label) {
        stickerByLabel.set(s.label.trim().toLowerCase(), { ...s, url });
      }
    }
  }

  async function resolveImageUrl(assetId) {
    if (!assetId) return '';
    if (imageUrlCache.has(assetId)) return imageUrlCache.get(assetId);
    const url = await getAssetUrl(assetId);
    if (url) imageUrlCache.set(assetId, url);
    return url;
  }

  await refreshStickerIndex();

  container.innerHTML = `
    <div class="page chat-page">
      ${chatBgUrl ? `<div class="chat-bg-layer" style="background-image:url('${chatBgUrl}');"></div>` : ''}

      <div class="page-header">
        <div class="page-header-left">
          <button type="button" class="btn-icon" id="co-back-btn" title="返回消息列表">${icon('back', 20)}</button>
        </div>
        <div class="page-header-title">
          <span id="co-title-name">${escapeHtml(character?.name || conversation.title || '线上聊天')}</span>
          <span class="page-header-subtitle" id="co-subtitle">线上消息 · 连发模式</span>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn-icon" id="co-to-offline" title="切换到线下长文模式">${icon('bookOpen', 18)}</button>
          <button type="button" class="btn-icon" id="co-menu-btn" title="聊天选项">${icon('more', 19)}</button>
        </div>
      </div>

      <div class="chat-messages" id="co-messages"></div>

      <div class="chat-composer-wrap">
        <div class="composer-row">
          <button type="button" class="btn-icon" id="co-plus-btn" title="更多功能（图片/转账/语音）" style="width:32px;height:34px;">
            ${icon('plus', 19)}
          </button>
          <button type="button" class="btn-icon" id="co-sticker-btn" title="表情包" style="width:32px;height:34px;">
            ${icon('smile', 19)}
          </button>
          <textarea
            id="co-input"
            class="composer-input"
            rows="1"
            placeholder="发消息（支持连发）..."
          ></textarea>
          <button type="button" class="composer-btn-send" id="co-send-btn" title="仅发送消息，不触发 AI 回复">发送</button>
          <button type="button" class="composer-btn-reply" id="co-reply-btn" title="触发角色回复">
            ${icon('sparkles', 13)} 等回复
          </button>
        </div>
        <div id="co-drawer" class="composer-drawer hidden"></div>
      </div>

      <input type="file" accept="image/*" id="co-img-file" class="hidden" />
    </div>
  `;

  const messagesEl = container.querySelector('#co-messages');
  const subtitleEl = container.querySelector('#co-subtitle');
  const inputEl = container.querySelector('#co-input');
  const replyBtn = container.querySelector('#co-reply-btn');
  const drawerEl = container.querySelector('#co-drawer');
  const imgFileInput = container.querySelector('#co-img-file');

  function scrollToBottom(smooth = false) {
    if (!messagesEl) return;
    messagesEl.scrollTo({
      top: messagesEl.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto'
    });
  }

  function autoResizeInput() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(110, Math.max(36, inputEl.scrollHeight))}px`;
  }

  function setGeneratingUI(active, statusText = '对方正在输入...') {
    isGenerating = active;
    if (subtitleEl) {
      subtitleEl.textContent = active ? statusText : '线上消息 · 连发模式';
    }
    if (replyBtn) {
      if (active) {
        replyBtn.innerHTML = `${icon('stop', 12)} 停止`;
        replyBtn.style.background = 'var(--danger)';
        replyBtn.style.color = '#ffffff';
      } else {
        replyBtn.innerHTML = `${icon('sparkles', 13)} 等回复`;
        replyBtn.style.background = '';
        replyBtn.style.color = '';
      }
    }
  }

  function buildBlockElement(block, isUser) {
    if (block.type === 'transfer') {
      const card = document.createElement('div');
      card.className = 'card-transfer';
      card.innerHTML = `
        <div class="transfer-top">
          <div class="transfer-icon">${icon('wallet', 18)}</div>
          <div class="flex-1" style="min-width:0;">
            <div class="transfer-amount">¥${escapeHtml(String(block.amount || '0.00'))}</div>
            <div class="transfer-note">${escapeHtml(block.note || (isUser ? '已发起转账' : '转账给你'))}</div>
          </div>
        </div>
        <div class="transfer-bottom">
          <span>MiniPay 转账</span>
          <span>${isUser ? '已发出' : '待查收'}</span>
        </div>
      `;
      return card;
    }

    if (block.type === 'voice') {
      const bubble = document.createElement('div');
      bubble.className = 'msg-bubble card-voice';
      const dur = Math.max(1, Math.min(60, Number(block.duration) || 3));
      const extraWidth = Math.min(86, dur * 4);
      bubble.style.minWidth = `${128 + extraWidth}px`;
      bubble.innerHTML = `
        <div class="voice-bar-row">
          <span class="voice-waves"><i></i><i></i><i></i><i></i><i></i></span>
          <span class="voice-duration">${dur}"</span>
          <span class="text-xs" style="opacity:0.68;margin-left:auto;">点击转文字</span>
        </div>
        <div class="voice-transcript hidden">${escapeHtml(block.text || '（无语音文字内容）')}</div>
      `;
      bubble.addEventListener('click', () => {
        const trans = bubble.querySelector('.voice-transcript');
        const wasHidden = trans.classList.contains('hidden');
        trans.classList.toggle('hidden');
        if (wasHidden) {
          bubble.classList.add('playing');
          window.setTimeout(() => bubble.classList.remove('playing'), Math.min(2600, dur * 300));
        }
      });
      return bubble;
    }

    if (block.type === 'sticker') {
      const wrap = document.createElement('div');
      wrap.className = 'card-sticker';
      const key = String(block.label || '').trim().toLowerCase();
      const matched =
        (block.assetId && stickerUrls.has(block.assetId)
          ? { url: stickerUrls.get(block.assetId), label: block.label }
          : null) || stickerByLabel.get(key);

      if (matched && matched.url) {
        wrap.innerHTML = `<img src="${matched.url}" alt="${escapeHtml(block.label || '表情包')}" title="${escapeHtml(block.label || '')}" />`;
      } else {
        wrap.innerHTML = `<div class="sticker-fallback">[表情包：${escapeHtml(block.label || '未知')}]</div>`;
      }
      return wrap;
    }

    if (block.type === 'image') {
      const wrap = document.createElement('div');
      wrap.className = 'card-image';
      wrap.innerHTML = `<div class="msg-bubble text-xs text-muted">加载图片中...</div>`;
      resolveImageUrl(block.assetId).then((url) => {
        if (destroyed) return;
        if (url) {
          wrap.innerHTML = `<img src="${url}" alt="${escapeHtml(block.caption || '聊天图片')}" />`;
          wrap.addEventListener('click', () => openImageViewer(url, block.caption || ''));
        } else {
          wrap.innerHTML = `<div class="sticker-fallback">[图片已不可用]</div>`;
        }
      });
      return wrap;
    }

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = block.text || '';
    return bubble;
  }

  function buildMessageMetaBar(msg) {
    const swipe = getActiveSwipe(msg);
    const totalSwipes = Array.isArray(msg.swipes) ? msg.swipes.length : 1;
    const currentIdx = Math.max(0, Math.min(msg.activeSwipeIndex || 0, totalSwipes - 1));
    const isAi = msg.role === 'assistant';

    const bar = document.createElement('div');
    bar.className = 'msg-meta-bar';

    if (isAi && totalSwipes > 1) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'msg-mini-btn';
      prevBtn.innerHTML = icon('chevronLeft', 11);
      prevBtn.title = '上一个版本';
      prevBtn.addEventListener('click', () => switchSwipe(msg, -1));

      const countSpan = document.createElement('span');
      countSpan.className = 'text-xs text-muted';
      countSpan.style.padding = '0 2px';
      countSpan.textContent = `${currentIdx + 1}/${totalSwipes}`;

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'msg-mini-btn';
      nextBtn.innerHTML = icon('chevronRight', 11);
      nextBtn.title = '下一个版本';
      nextBtn.addEventListener('click', () => switchSwipe(msg, 1));

      bar.appendChild(prevBtn);
      bar.appendChild(countSpan);
      bar.appendChild(nextBtn);
    }

    if (isAi && swipe.reasoning) {
      const thinkBtn = document.createElement('button');
      thinkBtn.type = 'button';
      thinkBtn.className = 'msg-mini-btn';
      thinkBtn.title = '查看思考链';
      thinkBtn.innerHTML = `${icon('brain', 11)}`;
      thinkBtn.addEventListener('click', () => {
        const pre = document.createElement('div');
        pre.style.whiteSpace = 'pre-wrap';
        pre.style.wordBreak = 'break-word';
        pre.className = 'text-sm text-secondary';
        pre.textContent = swipe.reasoning;
        openModal({ title: '思考链（Reasoning）', content: pre });
      });
      bar.appendChild(thinkBtn);
    }

    if (isAi) {
      const regenBtn = document.createElement('button');
      regenBtn.type = 'button';
      regenBtn.className = 'msg-mini-btn';
      regenBtn.title = '重摇此条回复';
      regenBtn.innerHTML = `${icon('refresh', 11)}`;
      regenBtn.addEventListener('click', () => handleRegenerate(msg));
      bar.appendChild(regenBtn);
    }

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'msg-mini-btn';
    editBtn.title = '编辑原文';
    editBtn.innerHTML = `${icon('edit', 11)}`;
    editBtn.addEventListener('click', () => openEditMessageSheet(msg));
    bar.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'msg-mini-btn';
    delBtn.title = '删除消息';
    delBtn.innerHTML = `${icon('trash', 11)}`;
    delBtn.addEventListener('click', () => handleDeleteMessage(msg));
    bar.appendChild(delBtn);

    return bar;
  }

  function createMessageGroupElement(msg, { onlyEmptyStack = false } = {}) {
    const isUser = msg.role === 'user';
    const group = document.createElement('div');
    group.className = `msg-group ${isUser ? 'is-user' : 'is-ai'}`;
    group.dataset.msgId = msg.id;

    const avatarWrap = document.createElement('div');
    avatarWrap.innerHTML = renderAvatarHtml(
      isUser ? userPersona.name : character?.name || '角',
      isUser ? userAvatarUrl : charAvatarUrl,
      'avatar-sm'
    );
    group.appendChild(avatarWrap.firstElementChild);

    const stack = document.createElement('div');
    stack.className = 'msg-stack';

    if (!onlyEmptyStack) {
      const swipe = getActiveSwipe(msg);
      const blocks =
        Array.isArray(swipe.blocks) && swipe.blocks.length
          ? swipe.blocks
          : parseOnlineBlocks(swipe.rawText || '');

      for (const block of blocks) {
        stack.appendChild(buildBlockElement(block, isUser));
      }
      stack.appendChild(buildMessageMetaBar(msg));
    }

    group.appendChild(stack);
    return { group, stack };
  }

  function createTypingIndicator() {
    const row = document.createElement('div');
    row.className = 'typing-row';
    row.id = 'co-typing-indicator';
    row.innerHTML = `
      ${renderAvatarHtml(character?.name || '角', charAvatarUrl, 'avatar-sm')}
      <div class="typing-bubble">
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
        <span class="typing-dot"></span>
      </div>
    `;
    return row;
  }

  function renderAllMessages(keepScroll = false) {
    if (!messagesEl) return;
    const prevTop = messagesEl.scrollTop;
    messagesEl.innerHTML = '';

    if (!messages.length) {
      messagesEl.innerHTML = `
        <div class="empty-state" style="margin:auto;">
          <div class="empty-state-icon">${icon('chat', 22)}</div>
          <div class="text-sm">发一条消息试试，或直接点「等回复」让对方先开口</div>
        </div>
      `;
      return;
    }

    let lastDividerTs = 0;
    for (const msg of messages) {
      if (!lastDividerTs || msg.createdAt - lastDividerTs > 5 * 60 * 1000) {
        const div = document.createElement('div');
        div.className = 'chat-time-divider';
        div.innerHTML = `<span>${formatTime(msg.createdAt)}</span>`;
        messagesEl.appendChild(div);
        lastDividerTs = msg.createdAt;
      }
      const { group } = createMessageGroupElement(msg);
      messagesEl.appendChild(group);
    }

    if (keepScroll) {
      messagesEl.scrollTop = prevTop;
    } else {
      scrollToBottom(false);
    }
  }

  async function appendUserMessage({ rawText, blocks }) {
    const now = Date.now();
    const msg = {
      id: uid('msg'),
      conversationId: conversation.id,
      role: 'user',
      swipes: [
        {
          rawText,
          reasoning: '',
          blocks,
          timestamp: now
        }
      ],
      activeSwipeIndex: 0,
      isSummarized: false,
      createdAt: now
    };

    await put(STORES.MESSAGES, msg);
    messages.push(msg);

    conversation.updatedAt = now;
    await put(STORES.CONVERSATIONS, conversation);

    const emptyEl = messagesEl.querySelector('.empty-state');
    if (emptyEl) emptyEl.remove();

    const { group } = createMessageGroupElement(msg);
    messagesEl.appendChild(group);
    scrollToBottom(true);
  }

  async function sendPendingInputIfAny() {
    const text = inputEl.value.trim();
    if (!text) return false;
    inputEl.value = '';
    autoResizeInput();
    await appendUserMessage({
      rawText: text,
      blocks: [{ type: 'text', text }]
    });
    return true;
  }

  async function getActiveApiProfile() {
    const apiCfg = await getSetting('api_profiles', DEFAULT_API_PROFILES);
    const profiles = Array.isArray(apiCfg?.profiles) ? apiCfg.profiles : DEFAULT_API_PROFILES.profiles;
    return profiles.find((p) => p.id === apiCfg?.activeId) || profiles[0];
  }

  async function requestAiReply({ targetMessage = null } = {}) {
    if (isGenerating) {
      abortController?.abort();
      return;
    }

    const profile = await getActiveApiProfile();
    if (!profile || !profile.baseUrl || !profile.model) {
      showToast('请先在「设置 → API」中配置接口地址与模型', 'error', 3000);
      return;
    }

    if (!targetMessage) {
      await sendPendingInputIfAny();
    }

    const [regexRules, chatOptions] = await Promise.all([
      getSetting('regex_rules', []),
      getSetting('chat_options', DEFAULT_CHAT_OPTIONS)
    ]);

    let historySlice = messages;
    if (targetMessage) {
      const idx = messages.findIndex((m) => m.id === targetMessage.id);
      if (idx !== -1) {
        historySlice = messages.slice(0, idx);
      }
    }

    const { messages: promptMsgs, params } = await buildPromptMessages({
      conversation,
      character,
      userPersona,
      messages: historySlice
    });

    abortController = new AbortController();
    setGeneratingUI(true, '对方正在输入...');
    closeDrawer();

    const typingEl = createTypingIndicator();
    if (!targetMessage) {
      messagesEl.appendChild(typingEl);
      scrollToBottom(true);
    }

    try {
      const result = await callChatCompletion({
        profile,
        messages: promptMsgs,
        params,
        signal: abortController.signal
      });

      if (destroyed) return;

      const parsed = parseAssistantOutput({
        rawText: result.text,
        reasoningContent: result.reasoning,
        mode: 'online',
        regexRules
      });

      if (!parsed.blocks.length) {
        throw new Error('模型返回了空内容');
      }

      const now = Date.now();
      const swipeObj = {
        rawText: parsed.rawText,
        reasoning: parsed.reasoning,
        blocks: parsed.blocks,
        timestamp: now
      };

      if (targetMessage) {
        targetMessage.swipes.push(swipeObj);
        targetMessage.activeSwipeIndex = targetMessage.swipes.length - 1;
        await put(STORES.MESSAGES, targetMessage);
        renderAllMessages(true);
        showToast(`已生成第 ${targetMessage.swipes.length} 个版本`, 'success');
      } else {
        const aiMsg = {
          id: uid('msg'),
          conversationId: conversation.id,
          role: 'assistant',
          swipes: [swipeObj],
          activeSwipeIndex: 0,
          isSummarized: false,
          createdAt: now
        };
        await put(STORES.MESSAGES, aiMsg);
        messages.push(aiMsg);
        conversation.updatedAt = now;
        await put(STORES.CONVERSATIONS, conversation);

        const emptyEl = messagesEl.querySelector('.empty-state');
        if (emptyEl) emptyEl.remove();

        const { group, stack } = createMessageGroupElement(aiMsg, { onlyEmptyStack: true });
        messagesEl.insertBefore(group, typingEl);

        const minDelay = chatOptions?.bubbleDelayMin ?? 400;
        const maxDelay = chatOptions?.bubbleDelayMax ?? 780;

        for (let i = 0; i < parsed.blocks.length; i++) {
          if (destroyed) return;
          if (i > 0) {
            await sleep(randomBetween(minDelay, maxDelay));
            if (destroyed) return;
          }
          stack.appendChild(buildBlockElement(parsed.blocks[i], false));
          scrollToBottom(true);
        }

        typingEl.remove();
        stack.appendChild(buildMessageMetaBar(aiMsg));
        scrollToBottom(true);
      }
    } catch (err) {
      typingEl.remove();
      if (err?.name === 'AbortError') {
        showToast('已停止生成');
      } else {
        showToast(err?.message || '请求模型失败', 'error', 3400);
      }
    } finally {
      abortController = null;
      if (!destroyed) {
        setGeneratingUI(false);
      }
    }
  }

  async function switchSwipe(msg, delta) {
    if (!Array.isArray(msg.swipes) || msg.swipes.length <= 1) return;
    const next = (msg.activeSwipeIndex + delta + msg.swipes.length) % msg.swipes.length;
    msg.activeSwipeIndex = next;
    await put(STORES.MESSAGES, msg);
    renderAllMessages(true);
  }

  async function handleRegenerate(msg) {
    if (isGenerating) {
      showToast('正在生成中，请稍候');
      return;
    }
    await requestAiReply({ targetMessage: msg });
  }

  async function handleDeleteMessage(msg) {
    const ok = await confirmDialog({
      title: '删除消息',
      message: '确定删除这条消息吗？',
      confirmText: '删除',
      danger: true
    });
    if (!ok) return;
    await remove(STORES.MESSAGES, msg.id);
    messages = messages.filter((m) => m.id !== msg.id);
    renderAllMessages(true);
  }

  function openEditMessageSheet(msg) {
    const swipe = getActiveSwipe(msg);
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="em-text">消息原文（支持 [MSG] / [TRANSFER:金额:备注] / [VOICE:秒数:内容] / [STICKER:标签]）</label>
        <textarea id="em-text" class="textarea" rows="6">${escapeHtml(swipe.rawText || '')}</textarea>
      </div>
    `;
    const footer = document.createElement('div');
    footer.className = 'flex gap-sm';
    footer.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="em-cancel">取消</button>
      <button type="button" class="btn btn-primary btn-sm" id="em-save">保存修改</button>
    `;

    const sheet = openSheet({ title: '编辑消息原文', content: wrap, footer });
    footer.querySelector('#em-cancel')?.addEventListener('click', () => sheet.close());
    footer.querySelector('#em-save')?.addEventListener('click', async () => {
      const nextRaw = wrap.querySelector('#em-text').value.trim();
      if (!nextRaw) {
        showToast('内容不能为空', 'error');
        return;
      }
      const regexRules = await getSetting('regex_rules', []);
      const idx = Math.max(0, Math.min(msg.activeSwipeIndex || 0, msg.swipes.length - 1));
      if (msg.role === 'assistant') {
        const parsed = parseAssistantOutput({
          rawText: nextRaw,
          reasoningContent: msg.swipes[idx].reasoning || '',
          mode: 'online',
          regexRules
        });
        msg.swipes[idx] = {
          ...msg.swipes[idx],
          rawText: parsed.rawText,
          reasoning: parsed.reasoning,
          blocks: parsed.blocks
        };
      } else {
        msg.swipes[idx] = {
          ...msg.swipes[idx],
          rawText: nextRaw,
          blocks: parseOnlineBlocks(nextRaw)
        };
      }
      await put(STORES.MESSAGES, msg);
      sheet.close();
      renderAllMessages(true);
      showToast('已更新消息', 'success');
    });
  }

  function closeDrawer() {
    openDrawer = null;
    drawerEl.classList.add('hidden');
    drawerEl.innerHTML = '';
  }

  async function toggleDrawer(name) {
    if (openDrawer === name) {
      closeDrawer();
      return;
    }
    openDrawer = name;
    drawerEl.classList.remove('hidden');

    if (name === 'stickers') {
      await refreshStickerIndex();
      if (!stickers.length) {
        drawerEl.innerHTML = `
          <div class="text-center text-sm text-muted" style="padding:18px 0;">
            暂无表情包，前往「设置 → 表情包」上传
            <div class="mt-sm">
              <button type="button" class="btn btn-secondary btn-xs" id="co-go-stk-set">去添加表情包</button>
            </div>
          </div>
        `;
        drawerEl.querySelector('#co-go-stk-set')?.addEventListener('click', () => navigate('#settings'));
        return;
      }

      drawerEl.innerHTML = `
        <div class="sticker-grid">
          ${stickers
            .map(
              (s) => `
            <button type="button" class="sticker-tile" data-send-stk="${s.id}" data-label="${escapeHtml(s.label)}">
              <img src="${stickerUrls.get(s.id) || ''}" alt="${escapeHtml(s.label)}" />
              <span class="sticker-tile-label">${escapeHtml(s.label)}</span>
            </button>
          `
            )
            .join('')}
        </div>
      `;

      drawerEl.querySelectorAll('[data-send-stk]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const assetId = btn.getAttribute('data-send-stk');
          const label = btn.getAttribute('data-label');
          await appendUserMessage({
            rawText: `[STICKER:${label}]`,
            blocks: [{ type: 'sticker', label, assetId }]
          });
          closeDrawer();
        });
      });
      return;
    }

    if (name === 'plus') {
      drawerEl.innerHTML = `
        <div class="plus-actions-grid">
          <button type="button" class="plus-action-tile" id="co-act-image">
            <span class="plus-action-icon">${icon('image', 20)}</span>
            <span>发图片</span>
          </button>
          <button type="button" class="plus-action-tile" id="co-act-transfer">
            <span class="plus-action-icon">${icon('wallet', 20)}</span>
            <span>发转账</span>
          </button>
          <button type="button" class="plus-action-tile" id="co-act-voice">
            <span class="plus-action-icon">${icon('mic', 20)}</span>
            <span>发语音</span>
          </button>
          <button type="button" class="plus-action-tile" id="co-act-offline">
            <span class="plus-action-icon">${icon('bookOpen', 20)}</span>
            <span>切线下</span>
          </button>
        </div>
      `;

      drawerEl.querySelector('#co-act-image')?.addEventListener('click', () => {
        closeDrawer();
        imgFileInput.click();
      });
      drawerEl.querySelector('#co-act-transfer')?.addEventListener('click', () => {
        closeDrawer();
        openTransferModal();
      });
      drawerEl.querySelector('#co-act-voice')?.addEventListener('click', () => {
        closeDrawer();
        openVoiceModal();
      });
      drawerEl.querySelector('#co-act-offline')?.addEventListener('click', switchToOffline);
    }
  }

  function openTransferModal() {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="tr-amount">转账金额（元）*</label>
        <input id="tr-amount" class="input" type="number" step="0.01" min="0.01" placeholder="52.00" />
      </div>
      <div class="form-group">
        <label class="form-label" for="tr-note">转账备注</label>
        <input id="tr-note" class="input" type="text" placeholder="请你喝咖啡" />
      </div>
    `;
    const footer = document.createElement('div');
    footer.className = 'flex gap-sm';
    footer.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="tr-cancel">取消</button>
      <button type="button" class="btn btn-primary btn-sm" id="tr-send">发出转账</button>
    `;

    const modal = openModal({ title: '向对方转账', content: wrap, footer });
    footer.querySelector('#tr-cancel')?.addEventListener('click', () => modal.close());
    footer.querySelector('#tr-send')?.addEventListener('click', async () => {
      const amountRaw = wrap.querySelector('#tr-amount').value.trim();
      const num = parseFloat(amountRaw);
      if (Number.isNaN(num) || num <= 0) {
        showToast('请输入有效金额', 'error');
        return;
      }
      const amount = num.toFixed(2);
      const note = wrap.querySelector('#tr-note').value.trim() || '转账给你';
      modal.close();
      await appendUserMessage({
        rawText: `[TRANSFER:${amount}:${note}]`,
        blocks: [{ type: 'transfer', amount, note }]
      });
    });
  }

  function openVoiceModal() {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="vc-text">语音内容（会转为语音气泡发送）*</label>
        <textarea id="vc-text" class="textarea" rows="3" placeholder="想对对方说的话..."></textarea>
      </div>
      <div class="form-group">
        <label class="form-label" for="vc-dur">语音时长（秒，留空按字数自动估算）</label>
        <input id="vc-dur" class="input" type="number" min="1" max="60" placeholder="自动" />
      </div>
    `;
    const footer = document.createElement('div');
    footer.className = 'flex gap-sm';
    footer.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="vc-cancel">取消</button>
      <button type="button" class="btn btn-primary btn-sm" id="vc-send">发送语音</button>
    `;

    const modal = openModal({ title: '发送语音消息', content: wrap, footer });
    footer.querySelector('#vc-cancel')?.addEventListener('click', () => modal.close());
    footer.querySelector('#vc-send')?.addEventListener('click', async () => {
      const text = wrap.querySelector('#vc-text').value.trim();
      if (!text) {
        showToast('请输入语音内容', 'error');
        return;
      }
      const customDur = parseInt(wrap.querySelector('#vc-dur').value, 10);
      const duration =
        Number.isFinite(customDur) && customDur > 0
          ? Math.min(60, customDur)
          : Math.max(2, Math.min(60, Math.ceil(text.length / 4)));
      modal.close();
      await appendUserMessage({
        rawText: `[VOICE:${duration}:${text}]`,
        blocks: [{ type: 'voice', duration, text }]
      });
    });
  }

  async function switchToOffline() {
    if (!character) {
      showToast('该会话未关联角色卡', 'error');
      return;
    }
    const target = await findOrCreateConversation({
      characterId: character.id,
      type: 'offline',
      userPersonaId: conversation.userPersonaId
    });
    navigate(`#chat-offline/${target.id}`);
  }

  function openChatMenuSheet() {
    const wrap = document.createElement('div');
    wrap.className = 'flex-col gap-md';
    wrap.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="cm-user-sel">当前会话使用的 User 身份</label>
        <select id="cm-user-sel" class="select">
          ${allUsers
            .map(
              (u) =>
                `<option value="${u.id}" ${u.id === userPersona.id ? 'selected' : ''}>${escapeHtml(u.name)}</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="flex-col gap-sm">
        <button type="button" class="btn btn-secondary btn-block" id="cm-go-offline">
          ${icon('bookOpen', 15)} 切换到线下长文模式
        </button>
        <button type="button" class="btn btn-secondary btn-block" id="cm-go-chars">
          ${icon('users', 15)} 查看/编辑角色与记忆
        </button>
        <button type="button" class="btn btn-danger btn-block" id="cm-clear-msgs">
          ${icon('trash', 15)} 清空当前聊天记录
        </button>
      </div>
    `;

    const sheet = openSheet({ title: '线上聊天选项', content: wrap });

    wrap.querySelector('#cm-user-sel')?.addEventListener('change', async (e) => {
      conversation.userPersonaId = e.target.value;
      await put(STORES.CONVERSATIONS, conversation);
      userPersona = allUsers.find((u) => u.id === e.target.value) || userPersona;
      userAvatarUrl = userPersona?.avatarAssetId ? await getAssetUrl(userPersona.avatarAssetId) : '';
      renderAllMessages(true);
      showToast(`已切换本会话身份为「${userPersona.name}」`, 'success');
    });

    wrap.querySelector('#cm-go-offline')?.addEventListener('click', () => {
      sheet.close();
      switchToOffline();
    });

    wrap.querySelector('#cm-go-chars')?.addEventListener('click', () => {
      sheet.close();
      navigate('#characters');
    });

    wrap.querySelector('#cm-clear-msgs')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '清空聊天记录',
        message: '确定清空当前线上会话的全部消息吗？角色档案与长期记忆会保留。',
        confirmText: '确认清空',
        danger: true
      });
      if (!ok) return;
      await deleteMessagesByConversation(conversation.id);
      messages = [];
      sheet.close();
      renderAllMessages(false);
      showToast('聊天记录已清空');
    });
  }

  container.querySelector('#co-back-btn')?.addEventListener('click', () => navigate('#chats'));
  container.querySelector('#co-to-offline')?.addEventListener('click', switchToOffline);
  container.querySelector('#co-menu-btn')?.addEventListener('click', openChatMenuSheet);

  container.querySelector('#co-plus-btn')?.addEventListener('click', () => toggleDrawer('plus'));
  container.querySelector('#co-sticker-btn')?.addEventListener('click', () => toggleDrawer('stickers'));

  inputEl.addEventListener('input', autoResizeInput);
  inputEl.addEventListener('focus', () => closeDrawer());
  inputEl.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      sendPendingInputIfAny();
    }
  });

  container.querySelector('#co-send-btn')?.addEventListener('click', async () => {
    const sent = await sendPendingInputIfAny();
    if (!sent) showToast('先输入点什么再发送吧');
  });

  replyBtn.addEventListener('click', () => requestAiReply());

  imgFileInput.addEventListener('change', async () => {
    const file = imgFileInput.files?.[0];
    if (!file) return;
    try {
      const asset = await saveImageAsset(file, 'chat_image', 'chat_photo');
      const caption = window.prompt('给这张图片加一句简短描述（可选，便于 AI 理解图片内容）：', '') || '';
      await appendUserMessage({
        rawText: `[IMAGE:${asset.id}:${caption.trim()}]`,
        blocks: [{ type: 'image', assetId: asset.id, caption: caption.trim() }]
      });
    } catch (err) {
      showToast(err?.message || '发送图片失败', 'error');
    } finally {
      imgFileInput.value = '';
    }
  });

  renderAllMessages(false);

  return () => {
    destroyed = true;
    abortController?.abort();
  };
}
