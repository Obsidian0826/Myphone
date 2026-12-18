import {
  DEFAULT_API_PROFILES,
  STORES,
  deleteMessagesByConversation,
  findOrCreateConversation,
  getAll,
  getAssetUrl,
  getById,
  getMessagesByConversation,
  getSetting,
  put,
  remove,
  uid
} from '../db.js';
import { callChatCompletion } from '../api.js';
import { buildMemorySummaryPrompt, buildPromptMessages } from '../prompt.js';
import { extractReasoning, getActiveSwipe, parseAssistantOutput, parseOfflineBlocks } from '../parser.js';
import { escapeHtml, formatTime, icon, navigate, renderAvatarHtml } from '../app.js';
import { openSheet } from '../components/modal.js';
import { confirmDialog, showToast } from '../components/toast.js';

function renderProseParagraphs(text = '') {
  const clean = String(text || '').trim();
  if (!clean) return '<p class="text-muted">…</p>';
  return clean
    .split(/\n{2,}|\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para)}</p>`)
    .join('');
}

export async function render(container, { params }) {
  const convId = params[0];
  let destroyed = false;
  let isGenerating = false;
  let isSummarizing = false;
  let abortController = null;

  let conversation = await getById(STORES.CONVERSATIONS, convId);
  if (!conversation) {
    showToast('未找到该会话', 'error');
    navigate('#chats');
    return;
  }

  let character = await getById(STORES.CHARACTERS, conversation.characterIds?.[0]);
  let allUsers = await getAll(STORES.USERS);
  let userPersona =
    allUsers.find((u) => u.id === conversation.userPersonaId) ||
    allUsers.find((u) => u.id === (await getSetting('active_user_id', 'user_default'))) ||
    allUsers[0] || { id: 'user_default', name: '我', avatarAssetId: '' };

  let messages = await getMessagesByConversation(conversation.id);
  let charAvatarUrl = character?.avatarAssetId ? await getAssetUrl(character.avatarAssetId) : '';
  let userAvatarUrl = userPersona?.avatarAssetId ? await getAssetUrl(userPersona.avatarAssetId) : '';

  container.innerHTML = `
    <div class="page offline-page">
      <div class="page-header">
        <div class="page-header-left">
          <button type="button" class="btn-icon" id="cf-back-btn" title="返回消息列表">${icon('back', 20)}</button>
        </div>
        <div class="page-header-title">
          <span>${escapeHtml(character?.name || conversation.title || '线下长文')}</span>
          <span class="page-header-subtitle" id="cf-subtitle">线下模式 · 沉浸叙事</span>
        </div>
        <div class="page-header-actions">
          <button type="button" class="btn-icon" id="cf-summarize-btn" title="一键总结长期记忆">${icon('fileText', 18)}</button>
          <button type="button" class="btn-icon" id="cf-to-online" title="切换到线上手机聊天">${icon('chat', 18)}</button>
          <button type="button" class="btn-icon" id="cf-menu-btn" title="更多选项">${icon('more', 19)}</button>
        </div>
      </div>

      <div class="offline-stream" id="cf-stream"></div>

      <div class="offline-composer">
        <textarea
          id="cf-input"
          rows="2"
          placeholder="描写你的动作、神态或台词..."
        ></textarea>
        <div class="offline-composer-bar">
          <div class="flex gap-xs">
            <button type="button" class="btn btn-secondary btn-xs" id="cf-mem-btn">
              ${icon('brain', 13)} 记忆库
            </button>
            <button type="button" class="btn btn-secondary btn-xs" id="cf-continue-btn">
              ${icon('sparkles', 13)} 直接续写
            </button>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="cf-send-btn">
            ${icon('send', 14)} 发送并续写
          </button>
        </div>
      </div>
    </div>
  `;

  const streamEl = container.querySelector('#cf-stream');
  const subtitleEl = container.querySelector('#cf-subtitle');
  const inputEl = container.querySelector('#cf-input');
  const sendBtn = container.querySelector('#cf-send-btn');

  function scrollToBottom(smooth = false) {
    if (!streamEl) return;
    streamEl.scrollTo({
      top: streamEl.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto'
    });
  }

  function autoResizeInput() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(120, Math.max(44, inputEl.scrollHeight))}px`;
  }

  function setGeneratingUI(active, text = '正在书写回应...') {
    isGenerating = active;
    if (subtitleEl) {
      subtitleEl.textContent = active ? text : '线下模式 · 沉浸叙事';
    }
    if (sendBtn) {
      if (active) {
        sendBtn.innerHTML = `${icon('stop', 13)} 停止生成`;
        sendBtn.classList.remove('btn-primary');
        sendBtn.classList.add('btn-danger-solid');
      } else {
        sendBtn.innerHTML = `${icon('send', 14)} 发送并续写`;
        sendBtn.classList.remove('btn-danger-solid');
        sendBtn.classList.add('btn-primary');
      }
    }
  }

  async function getActiveApiProfile() {
    const apiCfg = await getSetting('api_profiles', DEFAULT_API_PROFILES);
    const profiles = Array.isArray(apiCfg?.profiles) ? apiCfg.profiles : DEFAULT_API_PROFILES.profiles;
    return profiles.find((p) => p.id === apiCfg?.activeId) || profiles[0];
  }

  function buildOfflineEntryEl(msg) {
    const isUser = msg.role === 'user';
    const swipe = getActiveSwipe(msg);
    const totalSwipes = Array.isArray(msg.swipes) ? msg.swipes.length : 1;
    const currentIdx = Math.max(0, Math.min(msg.activeSwipeIndex || 0, totalSwipes - 1));

    const proseText =
      swipe.blocks?.[0]?.text || extractReasoning(swipe.rawText || '').content || swipe.rawText || '';

    const entry = document.createElement('article');
    entry.className = `offline-entry ${isUser ? 'is-user' : 'is-ai'}`;
    entry.dataset.msgId = msg.id;

    const speakerName = isUser ? userPersona.name : character?.name || '角色';
    const speakerAvatar = isUser ? userAvatarUrl : charAvatarUrl;

    entry.innerHTML = `
      <div class="offline-entry-header">
        <div class="offline-speaker">
          ${renderAvatarHtml(speakerName, speakerAvatar, 'avatar-sm')}
          <span>${escapeHtml(speakerName)}</span>
          ${msg.isSummarized ? '<span class="badge">已入记忆</span>' : ''}
        </div>
        <span class="text-xs text-muted">${formatTime(msg.createdAt)}</span>
      </div>

      <div class="offline-card">
        ${
          !isUser && swipe.reasoning
            ? `
              <details class="collapse-box offline-think">
                <summary>思考过程（${swipe.reasoning.length} 字）</summary>
                <div class="collapse-content">${escapeHtml(swipe.reasoning)}</div>
              </details>
            `
            : ''
        }
        <div class="offline-prose">${renderProseParagraphs(proseText)}</div>
      </div>

      <div class="offline-entry-footer">
        <div class="flex items-center gap-xs">
          ${
            !isUser && totalSwipes > 1
              ? `
                <button type="button" class="msg-mini-btn" data-act="prev">${icon('chevronLeft', 11)}</button>
                <span class="text-xs text-muted">${currentIdx + 1}/${totalSwipes}</span>
                <button type="button" class="msg-mini-btn" data-act="next">${icon('chevronRight', 11)}</button>
              `
              : ''
          }
        </div>
        <div class="flex items-center gap-xs">
          ${
            !isUser
              ? `<button type="button" class="msg-mini-btn" data-act="regen" title="重摇">${icon('refresh', 11)} 重摇</button>`
              : ''
          }
          <button type="button" class="msg-mini-btn" data-act="edit" title="编辑">${icon('edit', 11)} 编辑</button>
          <button type="button" class="msg-mini-btn" data-act="delete" title="删除">${icon('trash', 11)}</button>
        </div>
      </div>
    `;

    entry.querySelector('[data-act="prev"]')?.addEventListener('click', () => switchSwipe(msg, -1));
    entry.querySelector('[data-act="next"]')?.addEventListener('click', () => switchSwipe(msg, 1));
    entry.querySelector('[data-act="regen"]')?.addEventListener('click', () => handleGenerate({ targetMessage: msg }));
    entry.querySelector('[data-act="edit"]')?.addEventListener('click', () => openEditEntrySheet(msg));
    entry.querySelector('[data-act="delete"]')?.addEventListener('click', () => handleDeleteEntry(msg));

    return entry;
  }

  function renderStream(keepScroll = false) {
    if (!streamEl) return;
    const prevTop = streamEl.scrollTop;
    streamEl.innerHTML = '';

    if (!messages.length) {
      streamEl.innerHTML = `
        <div class="empty-state" style="margin:auto;">
          <div class="empty-state-icon">${icon('bookOpen', 22)}</div>
          <div class="text-sm">线下场景尚未开始，写下第一段描写或点击「直接续写」</div>
        </div>
      `;
      return;
    }

    for (const msg of messages) {
      streamEl.appendChild(buildOfflineEntryEl(msg));
    }

    if (keepScroll) {
      streamEl.scrollTop = prevTop;
    } else {
      scrollToBottom(false);
    }
  }

  async function switchSwipe(msg, delta) {
    if (!Array.isArray(msg.swipes) || msg.swipes.length <= 1) return;
    msg.activeSwipeIndex = (msg.activeSwipeIndex + delta + msg.swipes.length) % msg.swipes.length;
    await put(STORES.MESSAGES, msg);
    renderStream(true);
  }

  async function handleDeleteEntry(msg) {
    const ok = await confirmDialog({
      title: '删除楼层',
      message: '确定删除这段互动记录吗？',
      confirmText: '删除',
      danger: true
    });
    if (!ok) return;
    await remove(STORES.MESSAGES, msg.id);
    messages = messages.filter((m) => m.id !== msg.id);
    renderStream(true);
  }

  function openEditEntrySheet(msg) {
    const swipe = getActiveSwipe(msg);
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="oe-text">编辑正文内容</label>
        <textarea id="oe-text" class="textarea" rows="8">${escapeHtml(swipe.rawText || '')}</textarea>
      </div>
    `;
    const footer = document.createElement('div');
    footer.className = 'flex gap-sm';
    footer.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="oe-cancel">取消</button>
      <button type="button" class="btn btn-primary btn-sm" id="oe-save">保存</button>
    `;

    const sheet = openSheet({ title: '编辑楼层原文', content: wrap, footer });
    footer.querySelector('#oe-cancel')?.addEventListener('click', () => sheet.close());
    footer.querySelector('#oe-save')?.addEventListener('click', async () => {
      const nextRaw = wrap.querySelector('#oe-text').value.trim();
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
          mode: 'offline',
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
          blocks: parseOfflineBlocks(nextRaw)
        };
      }
      await put(STORES.MESSAGES, msg);
      sheet.close();
      renderStream(true);
      showToast('修改已保存', 'success');
    });
  }

  async function handleGenerate({ targetMessage = null, sendInputFirst = false } = {}) {
    if (isGenerating) {
      abortController?.abort();
      return;
    }

    const profile = await getActiveApiProfile();
    if (!profile || !profile.baseUrl || !profile.model) {
      showToast('请先在「设置 → API」中配置接口地址与模型', 'error', 3000);
      return;
    }

    if (sendInputFirst) {
      const text = inputEl.value.trim();
      if (text) {
        inputEl.value = '';
        autoResizeInput();
        const now = Date.now();
        const userMsg = {
          id: uid('msg'),
          conversationId: conversation.id,
          role: 'user',
          swipes: [
            {
              rawText: text,
              reasoning: '',
              blocks: parseOfflineBlocks(text),
              timestamp: now
            }
          ],
          activeSwipeIndex: 0,
          isSummarized: false,
          createdAt: now
        };
        await put(STORES.MESSAGES, userMsg);
        messages.push(userMsg);
        conversation.updatedAt = now;
        await put(STORES.CONVERSATIONS, conversation);
        renderStream(false);
      }
    }

    const regexRules = await getSetting('regex_rules', []);
    let historySlice = messages;
    if (targetMessage) {
      const idx = messages.findIndex((m) => m.id === targetMessage.id);
      if (idx !== -1) historySlice = messages.slice(0, idx);
    }

    const { messages: promptMsgs, params } = await buildPromptMessages({
      conversation,
      character,
      userPersona,
      messages: historySlice
    });

    abortController = new AbortController();
    setGeneratingUI(true);

    // 准备流式实时渲染节点
    const emptyEl = streamEl.querySelector('.empty-state');
    if (emptyEl) emptyEl.remove();

    let liveCard = null;
    let liveThinkDetails = null;
    let liveThinkSummary = null;
    let liveThinkBody = null;
    let liveProse = null;

    if (!targetMessage) {
      liveCard = document.createElement('article');
      liveCard.className = 'offline-entry is-ai';
      liveCard.innerHTML = `
        <div class="offline-entry-header">
          <div class="offline-speaker">
            ${renderAvatarHtml(character?.name || '角色', charAvatarUrl, 'avatar-sm')}
            <span>${escapeHtml(character?.name || '角色')}</span>
            <span class="spinner" style="width:12px;height:12px;"></span>
          </div>
          <span class="text-xs text-muted">生成中</span>
        </div>
        <div class="offline-card">
          <details class="collapse-box offline-think hidden">
            <summary>思考过程</summary>
            <div class="collapse-content"></div>
          </details>
          <div class="offline-prose"><p class="text-muted">正在构思…</p></div>
        </div>
      `;
      streamEl.appendChild(liveCard);
      liveThinkDetails = liveCard.querySelector('.offline-think');
      liveThinkSummary = liveCard.querySelector('.offline-think summary');
      liveThinkBody = liveCard.querySelector('.offline-think .collapse-content');
      liveProse = liveCard.querySelector('.offline-prose');
      scrollToBottom(true);
    }

    try {
      const result = await callChatCompletion({
        profile,
        messages: promptMsgs,
        params,
        signal: abortController.signal,
        onDelta: ({ text, reasoning }) => {
          if (destroyed || !liveCard) return;
          const extracted = extractReasoning(text, reasoning);
          if (extracted.reasoning) {
            liveThinkDetails.classList.remove('hidden');
            liveThinkSummary.textContent = `思考过程（${extracted.reasoning.length} 字）`;
            liveThinkBody.textContent = extracted.reasoning;
          }
          if (extracted.content) {
            liveProse.innerHTML = renderProseParagraphs(extracted.content);
          }
          scrollToBottom(false);
        }
      });

      if (destroyed) return;

      const parsed = parseAssistantOutput({
        rawText: result.text,
        reasoningContent: result.reasoning,
        mode: 'offline',
        regexRules
      });

      if (!parsed.displayText && !parsed.reasoning) {
        throw new Error('模型返回了空内容');
      }

      const now = Date.now();
      const swipeObj = {
        rawText: parsed.rawText,
        reasoning: parsed.reasoning,
        blocks: parsed.blocks.length ? parsed.blocks : [{ type: 'prose', text: parsed.displayText }],
        timestamp: now
      };

      if (targetMessage) {
        targetMessage.swipes.push(swipeObj);
        targetMessage.activeSwipeIndex = targetMessage.swipes.length - 1;
        await put(STORES.MESSAGES, targetMessage);
        renderStream(true);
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
        renderStream(false);
      }
    } catch (err) {
      if (liveCard) liveCard.remove();
      if (err?.name === 'AbortError') {
        showToast('已停止生成');
      } else {
        showToast(err?.message || '生成失败', 'error', 3400);
      }
    } finally {
      abortController = null;
      if (!destroyed) setGeneratingUI(false);
    }
  }

  /* ================= 一键总结长期记忆 ================= */
  async function handleSummarizeMemory() {
    if (isSummarizing || isGenerating) {
      showToast('当前有进行中的请求，请稍候');
      return;
    }
    if (!character) {
      showToast('未关联角色卡，无法保存记忆', 'error');
      return;
    }

    const unsummarized = messages.filter((m) => !m.isSummarized);
    if (!unsummarized.length) {
      showToast('当前所有楼层均已总结过');
      return;
    }

    const profile = await getActiveApiProfile();
    if (!profile || !profile.baseUrl || !profile.model) {
      showToast('请先在「设置 → API」中配置接口地址与模型', 'error', 3000);
      return;
    }

    const ok = await confirmDialog({
      title: '一键总结长期记忆',
      message: `将把未总结的 ${unsummarized.length} 段线下记录与已有长期记忆合并提炼，并标记这些楼层为「已入记忆」以节省后续上下文 Token。\n\n生成后你仍可手动微调再保存。是否开始？`,
      confirmText: '开始总结'
    });
    if (!ok) return;

    isSummarizing = true;
    subtitleEl.textContent = '正在提炼长期记忆...';
    showToast('正在请求模型总结记忆...');

    try {
      const summaryMsgs = buildMemorySummaryPrompt({
        character,
        userPersona,
        messages: unsummarized
      });

      const res = await callChatCompletion({
        profile: { ...profile, stream: false },
        messages: summaryMsgs,
        params: { temperature: 0.4, topP: 0.9, maxTokens: 1024 }
      });

      if (destroyed) return;

      const { content } = extractReasoning(res.text || '', res.reasoning || '');
      const draftSummary = content.trim();
      if (!draftSummary) {
        throw new Error('模型未返回有效的记忆摘要');
      }

      openMemoryEditorSheet({
        title: '确认并保存长期记忆',
        initialText: draftSummary,
        hint: `保存后将同步把本次 ${unsummarized.length} 段消息标记为「已入记忆」。`,
        onSave: async (finalText) => {
          character.longTermMemory = finalText;
          character.updatedAt = Date.now();
          await put(STORES.CHARACTERS, character);

          for (const m of unsummarized) {
            m.isSummarized = true;
            await put(STORES.MESSAGES, m);
          }
          renderStream(true);
          showToast('长期记忆已更新，并释放了历史上下文窗口', 'success');
        }
      });
    } catch (err) {
      showToast(err?.message || '记忆总结失败', 'error', 3400);
    } finally {
      isSummarizing = false;
      if (!destroyed && !isGenerating) {
        subtitleEl.textContent = '线下模式 · 沉浸叙事';
      }
    }
  }

  function openMemoryEditorSheet({ title = '角色长期记忆库', initialText, hint = '', onSave }) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      ${hint ? `<div class="text-xs text-muted mb-sm">${escapeHtml(hint)}</div>` : ''}
      <div class="form-group">
        <textarea id="mem-edit-area" class="textarea" rows="10" placeholder="暂无长期记忆...">${escapeHtml(initialText || '')}</textarea>
      </div>
    `;
    const footer = document.createElement('div');
    footer.className = 'flex gap-sm';
    footer.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="mem-cancel">取消</button>
      <button type="button" class="btn btn-primary btn-sm" id="mem-save">保存记忆</button>
    `;

    const sheet = openSheet({ title, content: wrap, footer });
    footer.querySelector('#mem-cancel')?.addEventListener('click', () => sheet.close());
    footer.querySelector('#mem-save')?.addEventListener('click', async () => {
      const val = wrap.querySelector('#mem-edit-area').value.trim();
      sheet.close();
      await onSave(val);
    });
  }

  async function switchToOnline() {
    if (!character) {
      showToast('该会话未关联角色卡', 'error');
      return;
    }
    const target = await findOrCreateConversation({
      characterId: character.id,
      type: 'online',
      userPersonaId: conversation.userPersonaId
    });
    navigate(`#chat-online/${target.id}`);
  }

  function openOfflineMenuSheet() {
    const wrap = document.createElement('div');
    wrap.className = 'flex-col gap-md';
    wrap.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="ofm-user-sel">当前会话使用的 User 身份</label>
        <select id="ofm-user-sel" class="select">
          ${allUsers
            .map(
              (u) =>
                `<option value="${u.id}" ${u.id === userPersona.id ? 'selected' : ''}>${escapeHtml(u.name)}</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="flex-col gap-sm">
        <button type="button" class="btn btn-secondary btn-block" id="ofm-summarize">
          ${icon('fileText', 15)} 一键总结长期记忆
        </button>
        <button type="button" class="btn btn-secondary btn-block" id="ofm-reset-sum">
          ${icon('refresh', 15)} 取消全部「已入记忆」标记
        </button>
        <button type="button" class="btn btn-secondary btn-block" id="ofm-to-online">
          ${icon('chat', 15)} 切换到线上手机聊天
        </button>
        <button type="button" class="btn btn-danger btn-block" id="ofm-clear">
          ${icon('trash', 15)} 清空当前线下记录
        </button>
      </div>
    `;

    const sheet = openSheet({ title: '线下长文选项', content: wrap });

    wrap.querySelector('#ofm-user-sel')?.addEventListener('change', async (e) => {
      conversation.userPersonaId = e.target.value;
      await put(STORES.CONVERSATIONS, conversation);
      userPersona = allUsers.find((u) => u.id === e.target.value) || userPersona;
      userAvatarUrl = userPersona?.avatarAssetId ? await getAssetUrl(userPersona.avatarAssetId) : '';
      renderStream(true);
      showToast(`已切换本会话身份为「${userPersona.name}」`, 'success');
    });

    wrap.querySelector('#ofm-summarize')?.addEventListener('click', () => {
      sheet.close();
      handleSummarizeMemory();
    });

    wrap.querySelector('#ofm-reset-sum')?.addEventListener('click', async () => {
      for (const m of messages) {
        if (m.isSummarized) {
          m.isSummarized = false;
          await put(STORES.MESSAGES, m);
        }
      }
      sheet.close();
      renderStream(true);
      showToast('已恢复全部楼层进入历史上下文窗口');
    });

    wrap.querySelector('#ofm-to-online')?.addEventListener('click', () => {
      sheet.close();
      switchToOnline();
    });

    wrap.querySelector('#ofm-clear')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '清空线下记录',
        message: '确定清空当前线下会话的全部楼层吗？角色的长期记忆会保留。',
        confirmText: '确认清空',
        danger: true
      });
      if (!ok) return;
      await deleteMessagesByConversation(conversation.id);
      messages = [];
      sheet.close();
      renderStream(false);
      showToast('线下记录已清空');
    });
  }

  /* ================= 绑定事件 ================= */
  container.querySelector('#cf-back-btn')?.addEventListener('click', () => navigate('#chats'));
  container.querySelector('#cf-summarize-btn')?.addEventListener('click', handleSummarizeMemory);
  container.querySelector('#cf-to-online')?.addEventListener('click', switchToOnline);
  container.querySelector('#cf-menu-btn')?.addEventListener('click', openOfflineMenuSheet);

  container.querySelector('#cf-mem-btn')?.addEventListener('click', () => {
    if (!character) {
      showToast('未关联角色卡', 'error');
      return;
    }
    openMemoryEditorSheet({
      title: `${character.name} · 长期记忆`,
      initialText: character.longTermMemory || '',
      hint: '此处内容会自动注入该角色的线上与线下 Prompt 中。',
      onSave: async (val) => {
        character.longTermMemory = val;
        character.updatedAt = Date.now();
        await put(STORES.CHARACTERS, character);
        showToast('长期记忆已保存', 'success');
      }
    });
  });

  container.querySelector('#cf-continue-btn')?.addEventListener('click', () => {
    handleGenerate({ sendInputFirst: false });
  });

  sendBtn.addEventListener('click', () => {
    handleGenerate({ sendInputFirst: true });
  });

  inputEl.addEventListener('input', autoResizeInput);
  inputEl.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleGenerate({ sendInputFirst: true });
    }
  });

  renderStream(false);

  return () => {
    destroyed = true;
    abortController?.abort();
  };
}
