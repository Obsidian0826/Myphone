/**
 * 协议解析与正则管线
 * - 思考链提取（兼容 <think>...</think> 与 API reasoning_content）
 * - 正则替换管线（支持线上/线下/全局，支持仅显示/同步历史）
 * - 线上协议解析（[MSG]、[TRANSFER:金额:备注]、[VOICE:秒数:内容]、[STICKER:标签]、[IMAGE:assetId:说明]）
 * - 线下协议解析（舒展长文，自动剔除泄露的手机标签）
 */

export function extractReasoning(rawText = '', apiReasoning = '') {
  const text = String(rawText || '');
  const parts = [];

  if (apiReasoning && String(apiReasoning).trim()) {
    parts.push(String(apiReasoning).trim());
  }

  // 提取所有闭合的 <think>...</think>
  let cleaned = text.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
    if (inner && inner.trim()) parts.push(inner.trim());
    return '';
  });

  // 兼容流式输出中尚未闭合的 <think>
  const openIdx = cleaned.search(/<think>/i);
  if (openIdx !== -1) {
    const tail = cleaned.slice(openIdx).replace(/^<think>/i, '').trim();
    if (tail) parts.push(tail);
    cleaned = cleaned.slice(0, openIdx);
  }

  return {
    reasoning: parts.join('\n\n').trim(),
    content: cleaned.trim()
  };
}

export function applyRegexRules(text, rules = [], { mode = 'online', stage = 'display' } = {}) {
  let output = String(text || '');
  if (!Array.isArray(rules) || !rules.length) return output;

  for (const rule of rules) {
    if (!rule || !rule.enabled || !rule.pattern) continue;
    const scope = rule.scope || 'all';
    if (scope !== 'all' && scope !== mode) continue;

    const target = rule.target || 'display';
    if (stage === 'history' && target !== 'both') continue;

    try {
      const flags = typeof rule.flags === 'string' && rule.flags.trim() ? rule.flags.trim() : 'g';
      const re = new RegExp(rule.pattern, flags);
      output = output.replace(re, rule.replacement ?? '');
    } catch {
      // 用户输入的非法正则静默跳过，防止页面崩溃
    }
  }
  return output;
}

const TRANSFER_RE = /^\[TRANSFER[:：]([^:\]：]+)(?:[:：]([^\]]*))?\]$/i;
const VOICE_RE = /^\[VOICE[:：]([^:\]：]+)(?:[:：]([\s\S]*))?\]$/i;
const STICKER_RE = /^\[STICKER[:：]([^\]]+)\]$/i;
const IMAGE_RE = /^\[IMAGE[:：]([^:\]：]+)(?:[:：]([^\]]*))?\]$/i;

export function parseOnlineBlocks(text = '') {
  const source = String(text || '').trim();
  if (!source) return [];

  // 预处理：若模型把多个标签粘在同一行，先自动拆行
  const normalized = source
    .replace(/\s+(?=\[(?:MSG|TRANSFER|VOICE|STICKER|IMAGE)(?:[:：\]\s]))/gi, '\n')
    .replace(/\r\n/g, '\n');

  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const blocks = [];

  for (const line of lines) {
    // 去掉可能并存的 [MSG] 前缀再判断卡片
    const stripped = line.replace(/^\[MSG\]\s*/i, '').trim();
    if (!stripped) continue;

    let match = stripped.match(TRANSFER_RE);
    if (match) {
      blocks.push({
        type: 'transfer',
        amount: match[1].trim(),
        note: (match[2] || '转账给你').trim()
      });
      continue;
    }

    match = stripped.match(VOICE_RE);
    if (match) {
      const dur = parseInt(match[1].replace(/[^\d]/g, ''), 10) || 3;
      blocks.push({
        type: 'voice',
        duration: Math.max(1, Math.min(60, dur)),
        text: (match[2] || '').trim()
      });
      continue;
    }

    match = stripped.match(STICKER_RE);
    if (match) {
      blocks.push({
        type: 'sticker',
        label: match[1].trim()
      });
      continue;
    }

    match = stripped.match(IMAGE_RE);
    if (match) {
      blocks.push({
        type: 'image',
        assetId: match[1].trim(),
        caption: (match[2] || '').trim()
      });
      continue;
    }

    blocks.push({
      type: 'text',
      text: stripped
    });
  }

  // 终极兜底：保证至少返回一个普通气泡，绝不白屏
  if (!blocks.length && source) {
    blocks.push({ type: 'text', text: source });
  }

  return blocks;
}

export function parseOfflineBlocks(text = '') {
  const cleaned = String(text || '')
    .replace(/^\[MSG\]\s*/gim, '')
    .trim();
  if (!cleaned) return [];
  return [{ type: 'prose', text: cleaned }];
}

export function parseAssistantOutput({
  rawText = '',
  reasoningContent = '',
  mode = 'online',
  regexRules = []
}) {
  const { reasoning, content } = extractReasoning(rawText, reasoningContent);
  const displayText = applyRegexRules(content, regexRules, { mode, stage: 'display' }).trim();
  const blocks =
    mode === 'online' ? parseOnlineBlocks(displayText) : parseOfflineBlocks(displayText);

  return {
    rawText: String(rawText || ''),
    reasoning,
    displayText,
    blocks
  };
}

export function getActiveSwipe(msg) {
  if (!msg || !Array.isArray(msg.swipes) || !msg.swipes.length) {
    return { rawText: '', reasoning: '', blocks: [], timestamp: msg?.createdAt || Date.now() };
  }
  const idx = Math.max(0, Math.min(msg.activeSwipeIndex || 0, msg.swipes.length - 1));
  return msg.swipes[idx];
}

export function getMessagePreview(msg) {
  const swipe = getActiveSwipe(msg);
  const blocks = swipe.blocks || [];
  if (blocks.length) {
    const last = blocks[blocks.length - 1];
    if (last.type === 'transfer') return `[转账 ¥${last.amount}] ${last.note || ''}`.trim();
    if (last.type === 'voice') return `[语音 ${last.duration}"] ${last.text || ''}`.trim();
    if (last.type === 'sticker') return `[表情包: ${last.label}]`;
    if (last.type === 'image') return `[图片] ${last.caption || ''}`.trim();
    if (last.type === 'prose' || last.type === 'text') {
      return (last.text || '').replace(/\s+/g, ' ').slice(0, 60);
    }
  }
  const { content } = extractReasoning(swipe.rawText || '');
  return content.replace(/^\[MSG\]\s*/gim, '').replace(/\s+/g, ' ').slice(0, 60) || '…';
}
