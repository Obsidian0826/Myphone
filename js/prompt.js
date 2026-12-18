import {
  STORES,
  getAll,
  getAssetsByType,
  getById,
  getMessagesByConversation,
  getSetting,
  DEFAULT_CHAT_OPTIONS
} from './db.js';
import { applyRegexRules, extractReasoning, getActiveSwipe } from './parser.js';

function formatCurrentDateTime() {
  const now = new Date();
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm} (${weekdays[now.getDay()]})`;
}

function replaceMacros(text, { charName, userName, timeStr }) {
  return String(text || '')
    .replace(/\{\{char\}\}/gi, charName || '角色')
    .replace(/\{\{user\}\}/gi, userName || '我')
    .replace(/\{\{time\}\}/gi, timeStr || '');
}

function formatMessageForHistory(msg, mode, regexRules) {
  const swipe = getActiveSwipe(msg);
  if (msg.role === 'user' && Array.isArray(swipe.blocks) && swipe.blocks.length) {
    const lines = swipe.blocks.map((b) => {
      if (b.type === 'transfer') return `[转账 ¥${b.amount}，备注：${b.note || '无'}]`;
      if (b.type === 'voice') return `[发送语音 ${b.duration}秒：${b.text || ''}]`;
      if (b.type === 'sticker') return `[发送表情包：${b.label}]`;
      if (b.type === 'image') return `[发送了一张图片${b.caption ? `：${b.caption}` : ''}]`;
      return b.text || '';
    });
    const combined = lines.filter(Boolean).join('\n');
    return applyRegexRules(combined, regexRules, { mode, stage: 'history' }).trim();
  }

  const { content } = extractReasoning(swipe.rawText || '');
  return applyRegexRules(content, regexRules, { mode, stage: 'history' }).trim();
}

function normalizeKeys(keys) {
  if (Array.isArray(keys)) {
    return keys.map((k) => String(k || '').trim()).filter(Boolean);
  }
  if (typeof keys === 'string') {
    return keys
      .split(/[,，\n]/)
      .map((k) => k.trim())
      .filter(Boolean);
  }
  return [];
}

function matchWorldbookEntries(worldbooks, character, recentTexts, position) {
  const boundSet = new Set(Array.isArray(character?.boundWorldbookIds) ? character.boundWorldbookIds : []);
  const haystack = recentTexts.join('\n').toLowerCase();
  const matched = [];

  for (const wb of worldbooks) {
    if (!wb) continue;
    const isActive = Boolean(wb.enabled) || boundSet.has(wb.id);
    if (!isActive || !Array.isArray(wb.entries)) continue;

    for (const entry of wb.entries) {
      if (!entry || entry.enabled === false) continue;
      if ((entry.position || 'before_char') !== position) continue;
      if (!entry.content || !entry.content.trim()) continue;

      if (entry.constant) {
        matched.push(entry);
        continue;
      }

      const keys = normalizeKeys(entry.keys);
      if (keys.some((k) => haystack.includes(k.toLowerCase()))) {
        matched.push(entry);
      }
    }
  }

  matched.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  return matched;
}

async function buildCrossModeSyncText(conversation, character, syncCount = 8) {
  if (!character || !character.syncOnlineToOffline) return '';
  const targetType = conversation.type === 'online' ? 'offline' : 'online';
  const allConvs = await getAll(STORES.CONVERSATIONS);
  const otherConv = allConvs.find(
    (c) =>
      c.type === targetType &&
      Array.isArray(c.characterIds) &&
      c.characterIds[0] === character.id
  );
  if (!otherConv) return '';

  const otherMsgs = await getMessagesByConversation(otherConv.id);
  if (!otherMsgs.length) return '';

  const slice = otherMsgs.slice(-syncCount);
  const lines = slice
    .map((m) => {
      const who = m.role === 'user' ? '{{user}}' : character.name;
      const text = formatMessageForHistory(m, targetType, []).replace(/\s+/g, ' ').slice(0, 140);
      return text ? `- ${who}：${text}` : '';
    })
    .filter(Boolean);

  if (!lines.length) return '';
  const modeLabel = targetType === 'online' ? '手机线上聊天' : '线下见面剧情';
  return `【近期${modeLabel}同步片段（仅供参考，保持记忆连贯）】\n${lines.join('\n')}`;
}

function buildModeProtocol(mode, stickerLabels = []) {
  if (mode === 'online') {
    const stickerHint = stickerLabels.length
      ? `可用表情包标签仅限：[${stickerLabels.join('、')}]，严禁编造不存在的标签。`
      : '当前表情包库为空，请不要输出 [STICKER:...] 标签。';

    return [
      '【线上手机聊天输出协议（必须严格遵守）】',
      '1. 你正在手机聊天软件上给对方发消息。请按自然聊天节奏输出 1~5 条口语化短消息，每条独占一行并以 [MSG] 开头。',
      '2. 严禁出现小说式旁白、环境描写、动作括号（如 *笑了笑*、（叹气））或大段书面长文。',
      '3. 可按语境适度使用以下功能卡片（各自独占一行，无需 [MSG] 前缀）：',
      '   - 转账：[TRANSFER:金额:备注]（例如 [TRANSFER:52.00:请你喝奶茶]）',
      '   - 语音：[VOICE:秒数:语音文字内容]（例如 [VOICE:6:刚到家，你吃饭没]）',
      `   - 表情包：[STICKER:标签]（${stickerHint}）`,
      '4. 普通对话优先使用 [MSG] 短气泡，特殊卡片仅在贴合情境时偶尔触发。'
    ].join('\n');
  }

  return [
    '【线下当面互动输出协议（必须严格遵守）】',
    '1. 当前处于面对面的线下场景，请使用舒展、细腻、具有文学质感的叙述与对话来推进互动。',
    '2. 严禁使用 [MSG]、[TRANSFER:...]、[VOICE:...]、[STICKER:...] 等任何手机聊天标签。',
    '3. 可自然融入神态、环境氛围、肢体细节与心理留白，段落清晰易读。'
  ].join('\n');
}

/**
 * 组装完整 LLM messages 数组
 * 顺序：
 * 1. Preset (top)
 * 2. Worldbook (before_char)
 * 3. Character & User Persona (+ parallelOverride)
 * 4. Dynamic Context (现实时间 + longTermMemory + 跨模式同步 + 可用表情包)
 * 5. Worldbook (after_char)
 * 6. Mode Protocol (online / offline)
 * 7. History Sliding Window (支持合并连续同角色 user 消息)
 * 8. Preset (bottom)
 */
export async function buildPromptMessages({
  conversation,
  character,
  userPersona = null,
  messages = []
}) {
  const mode = conversation.type === 'offline' ? 'offline' : 'online';
  const [activePresetId, allPresets, allWorldbooks, regexRules, chatOptions, stickers] =
    await Promise.all([
      getSetting('active_preset_id', 'preset_default'),
      getAll(STORES.PRESETS),
      getAll(STORES.WORLDBOOKS),
      getSetting('regex_rules', []),
      getSetting('chat_options', DEFAULT_CHAT_OPTIONS),
      mode === 'online' ? getAssetsByType('sticker') : Promise.resolve([])
    ]);

  const preset = allPresets.find((p) => p.id === activePresetId) || allPresets[0] || null;
  const resolvedUser =
    userPersona ||
    (await getById(STORES.USERS, conversation.userPersonaId)) ||
    (await getById(STORES.USERS, await getSetting('active_user_id', 'user_default'))) || {
      name: '我',
      bio: '',
      tags: []
    };

  const timeStr = formatCurrentDateTime();
  const macros = {
    charName: character?.name || '角色',
    userName: resolvedUser?.name || '我',
    timeStr
  };

  // 取近 6 条消息作为世界书关键词扫描池
  const recent6Texts = messages
    .slice(-6)
    .map((m) => formatMessageForHistory(m, mode, regexRules))
    .filter(Boolean);

  const wbBefore = matchWorldbookEntries(allWorldbooks, character, recent6Texts, 'before_char');
  const wbAfter = matchWorldbookEntries(allWorldbooks, character, recent6Texts, 'after_char');

  const out = [];

  // 1. Preset (top)
  if (preset && Array.isArray(preset.entries)) {
    const topEntries = preset.entries
      .filter((e) => e.enabled !== false && (e.position || 'top') === 'top' && e.content?.trim())
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const entry of topEntries) {
      out.push({
        role: entry.role || 'system',
        content: replaceMacros(entry.content, macros)
      });
    }
  }

  // 2. Worldbook (before_char)
  if (wbBefore.length) {
    const wbText = wbBefore
      .map((e) => replaceMacros(e.content, macros))
      .join('\n\n');
    out.push({ role: 'system', content: `【世界观设定（前置）】\n${wbText}` });
  }

  // 3. 角色卡 & User 身份（含 parallelOverride 叠加覆写）
  const personaBlocks = [];
  if (character) {
    personaBlocks.push(`【角色档案：${character.name}】\n${character.persona || '（无详细设定）'}`);
    const styleNote = mode === 'online' ? character.onlineStyleNote : character.offlineStyleNote;
    if (styleNote && styleNote.trim()) {
      personaBlocks.push(
        `【${mode === 'online' ? '线上聊天风格' : '线下互动风格'}】\n${styleNote.trim()}`
      );
    }
  }
  if (resolvedUser) {
    const tagsStr =
      Array.isArray(resolvedUser.tags) && resolvedUser.tags.length
        ? `\n标签：${resolvedUser.tags.join('、')}`
        : '';
    personaBlocks.push(
      `【对话对象（User）：${resolvedUser.name}】\n${resolvedUser.bio || '普通日常身份'}${tagsStr}`
    );
  }
  if (conversation.parallelOverride && typeof conversation.parallelOverride === 'object') {
    const ov = conversation.parallelOverride;
    const ovLines = [];
    if (ov.title) ovLines.push(`平行世界标题：${ov.title}`);
    if (ov.setting) ovLines.push(`世界观覆写：${ov.setting}`);
    if (ov.charOverride) ovLines.push(`角色设定覆写：${ov.charOverride}`);
    if (ovLines.length) {
      personaBlocks.push(`【平行世界覆写设定（优先级高于原设定）】\n${ovLines.join('\n')}`);
    }
  }
  if (personaBlocks.length) {
    out.push({
      role: 'system',
      content: replaceMacros(personaBlocks.join('\n\n'), macros)
    });
  }

  // 4. 动态上下文（现实时间 + longTermMemory + 跨模式同步 + 线上表情包列表）
  const dynamicBlocks = [`【当前现实时间】${timeStr}`];
  if (character?.longTermMemory && character.longTermMemory.trim()) {
    dynamicBlocks.push(`【长期记忆摘要】\n${character.longTermMemory.trim()}`);
  }
  const syncText = await buildCrossModeSyncText(
    conversation,
    character,
    chatOptions?.syncSummaryCount || 8
  );
  if (syncText) {
    dynamicBlocks.push(replaceMacros(syncText, macros));
  }
  const stickerLabels = stickers.map((s) => s.label).filter(Boolean);
  if (mode === 'online' && stickerLabels.length) {
    dynamicBlocks.push(`【可用表情包标签】${stickerLabels.join('、')}`);
  }
  out.push({ role: 'system', content: dynamicBlocks.join('\n\n') });

  // 5. Worldbook (after_char)
  if (wbAfter.length) {
    const wbText = wbAfter
      .map((e) => replaceMacros(e.content, macros))
      .join('\n\n');
    out.push({ role: 'system', content: `【补充设定与触发信息】\n${wbText}` });
  }

  // 6. 模式协议
  out.push({
    role: 'system',
    content: buildModeProtocol(mode, stickerLabels)
  });

  // 7. 历史消息滑动窗口（优先未总结消息；若全部已总结则取尾部若干条保持语境）
  const limit = Math.max(4, Number(chatOptions?.historyLimit) || 32);
  const unsummarized = messages.filter((m) => !m.isSummarized);
  const windowSource = unsummarized.length ? unsummarized.slice(-limit) : messages.slice(-Math.min(limit, 10));

  const mergeUser = chatOptions?.mergeConsecutiveUser !== false;
  const historyMsgs = [];

  for (const m of windowSource) {
    const text = formatMessageForHistory(m, mode, regexRules);
    if (!text) continue;
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user';

    if (mergeUser && role === 'user' && historyMsgs.length && historyMsgs[historyMsgs.length - 1].role === 'user') {
      historyMsgs[historyMsgs.length - 1].content += `\n${text}`;
    } else {
      historyMsgs.push({ role, content: text });
    }
  }
  out.push(...historyMsgs);

  // 8. Preset (bottom)
  if (preset && Array.isArray(preset.entries)) {
    const bottomEntries = preset.entries
      .filter((e) => e.enabled !== false && e.position === 'bottom' && e.content?.trim())
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const entry of bottomEntries) {
      out.push({
        role: entry.role || 'system',
        content: replaceMacros(entry.content, macros)
      });
    }
  }

  return {
    messages: out,
    params: preset?.params || { temperature: 0.85, topP: 0.95, maxTokens: 2048 }
  };
}

/**
 * 线下长文一键总结记忆 Prompt
 */
export function buildMemorySummaryPrompt({ character, userPersona, messages }) {
  const charName = character?.name || '角色';
  const userName = userPersona?.name || '我';
  const existingMemory = character?.longTermMemory?.trim() || '（暂无历史记忆）';

  const transcript = messages
    .map((m) => {
      const speaker = m.role === 'user' ? userName : charName;
      const { content } = extractReasoning(getActiveSwipe(m).rawText || '');
      return `${speaker}：${content.trim()}`;
    })
    .filter(Boolean)
    .join('\n\n');

  return [
    {
      role: 'system',
      content:
        '你是一名精准的剧情记忆整理助手。请将新的互动记录与旧长期记忆合并，提炼为精炼、客观、按时间线索整理的长期记忆备忘（约 200~450 字）。保留关键事件、约定、情绪转折、人物关系变化与重要物品/地点，去除冗余对话，直接输出合并后的记忆正文，不要附加多余解释。'
    },
    {
      role: 'user',
      content: `【已有长期记忆】\n${existingMemory}\n\n【待总结的新增对话】\n${transcript}`
    }
  ];
}
