const DB_NAME = 'MiniPhoneDB';
const DB_VERSION = 1;

export const STORES = {
  KV: 'kv_settings',
  USERS: 'user_personas',
  CHARACTERS: 'characters',
  CONVERSATIONS: 'conversations',
  MESSAGES: 'messages',
  PRESETS: 'presets',
  WORLDBOOKS: 'worldbooks',
  ASSETS: 'assets',
  LEDGER: 'ledger_entries'
};

let dbPromise = null;
const assetUrlCache = new Map();

export function uid(prefix = 'id') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORES.KV)) {
        db.createObjectStore(STORES.KV, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.USERS)) {
        db.createObjectStore(STORES.USERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.CHARACTERS)) {
        const store = db.createObjectStore(STORES.CHARACTERS, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.CONVERSATIONS)) {
        const store = db.createObjectStore(STORES.CONVERSATIONS, { keyPath: 'id' });
        store.createIndex('type', 'type', { unique: false });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.MESSAGES)) {
        const store = db.createObjectStore(STORES.MESSAGES, { keyPath: 'id' });
        store.createIndex('conversationId_createdAt', ['conversationId', 'createdAt'], { unique: false });
        store.createIndex('conversationId', 'conversationId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.PRESETS)) {
        db.createObjectStore(STORES.PRESETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.WORLDBOOKS)) {
        db.createObjectStore(STORES.WORLDBOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.ASSETS)) {
        const store = db.createObjectStore(STORES.ASSETS, { keyPath: 'id' });
        store.createIndex('type', 'type', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.LEDGER)) {
        const store = db.createObjectStore(STORES.LEDGER, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
  });

  return dbPromise;
}

function runTx(storeName, mode, executor) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try {
          result = executor(store, tx);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
        tx.onerror = () => reject(tx.error || new Error('数据库事务执行失败'));
        tx.onabort = () => reject(tx.error || new Error('数据库事务已中止'));
      })
  );
}

export async function getAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getById(storeName, key) {
  if (!key) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function put(storeName, value) {
  await runTx(storeName, 'readwrite', (store) => store.put(value));
  return value;
}

export async function remove(storeName, key) {
  if (storeName === STORES.ASSETS) {
    revokeAssetUrl(key);
  }
  await runTx(storeName, 'readwrite', (store) => store.delete(key));
}

export async function clearStore(storeName) {
  if (storeName === STORES.ASSETS) {
    clearAssetUrlCache();
  }
  await runTx(storeName, 'readwrite', (store) => store.clear());
}

/* ================= KV 设置快捷方法 ================= */
export async function getSetting(key, fallback = null) {
  const row = await getById(STORES.KV, key);
  return row ? row.value : fallback;
}

export async function setSetting(key, value) {
  await put(STORES.KV, { key, value, updatedAt: Date.now() });
  return value;
}

/* ================= 消息与资产专用查询 ================= */
export async function getMessagesByConversation(conversationId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MESSAGES, 'readonly');
    const index = tx.objectStore(STORES.MESSAGES).index('conversationId_createdAt');
    const range = IDBKeyRange.bound([conversationId, 0], [conversationId, Number.MAX_SAFE_INTEGER]);
    const req = index.getAll(range);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteMessagesByConversation(conversationId) {
  const msgs = await getMessagesByConversation(conversationId);
  if (!msgs.length) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MESSAGES, 'readwrite');
    const store = tx.objectStore(STORES.MESSAGES);
    for (const m of msgs) {
      store.delete(m.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAssetsByType(type) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.ASSETS, 'readonly');
    const index = tx.objectStore(STORES.ASSETS).index('type');
    const req = index.getAll(type);
    req.onsuccess = () => {
      const list = req.result || [];
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getConversationsByType(type = null) {
  const all = await getAll(STORES.CONVERSATIONS);
  const filtered = type ? all.filter((c) => c.type === type) : all;
  filtered.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
  return filtered;
}

export async function findOrCreateConversation({ characterId, type = 'online', userPersonaId = null }) {
  const all = await getAll(STORES.CONVERSATIONS);
  const existing = all.find(
    (c) => c.type === type && Array.isArray(c.characterIds) && c.characterIds[0] === characterId
  );
  if (existing) return existing;

  const char = await getById(STORES.CHARACTERS, characterId);
  const activeUserId = userPersonaId || (await getSetting('active_user_id', 'user_default'));
  const conv = {
    id: uid('conv'),
    type,
    title: char ? char.name : '新对话',
    characterIds: [characterId],
    userPersonaId: activeUserId,
    parallelOverride: null,
    pinned: false,
    updatedAt: Date.now()
  };
  await put(STORES.CONVERSATIONS, conv);

  // 若角色有开场白，写入第一条消息
  if (char && char.firstMessage && char.firstMessage.trim()) {
    const rawText = char.firstMessage.trim();
    const blocks =
      type === 'online'
        ? rawText
            .split('\n')
            .map((l) => l.replace(/^\[MSG\]\s*/i, '').trim())
            .filter(Boolean)
            .map((text) => ({ type: 'text', text }))
        : [{ type: 'prose', text: rawText }];

    await put(STORES.MESSAGES, {
      id: uid('msg'),
      conversationId: conv.id,
      role: 'assistant',
      swipes: [
        {
          rawText,
          reasoning: '',
          blocks,
          timestamp: Date.now()
        }
      ],
      activeSwipeIndex: 0,
      isSummarized: false,
      createdAt: Date.now()
    });
  }

  return conv;
}

/* ================= 图片压缩与资产管理 ================= */
const IMAGE_PRESETS = {
  avatar: { maxWidth: 360, maxHeight: 360, quality: 0.84 },
  icon: { maxWidth: 256, maxHeight: 256, quality: 0.86 },
  sticker: { maxWidth: 360, maxHeight: 360, quality: 0.84 },
  chat_image: { maxWidth: 1080, maxHeight: 1080, quality: 0.82 },
  wallpaper: { maxWidth: 1200, maxHeight: 2200, quality: 0.82 }
};

export async function compressImageFile(file, options = {}) {
  if (!file) throw new Error('未选择图片文件');
  // SVG 与动图 GIF 原样保留
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return file;
  }

  const maxWidth = options.maxWidth || 960;
  const maxHeight = options.maxHeight || 960;
  const quality = options.quality || 0.82;

  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片解码失败'));
      el.src = tempUrl;
    });

    let { naturalWidth: w, naturalHeight: h } = img;
    const ratio = Math.min(1, maxWidth / w, maxHeight / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    // 保留 PNG/WebP 透明通道（头像、图标、表情包优先 webp）
    const preferPngOrWebp = file.type === 'image/png' || file.type === 'image/webp';
    const targetMime = preferPngOrWebp ? 'image/webp' : 'image/jpeg';

    const blob = await new Promise((resolve) => {
      canvas.toBlob(
        (b) => {
          if (b) {
            resolve(b);
          } else {
            canvas.toBlob((fallbackBlob) => resolve(fallbackBlob || file), 'image/jpeg', quality);
          }
        },
        targetMime,
        quality
      );
    });

    return blob;
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

export async function saveImageAsset(file, type = 'chat_image', label = '') {
  const preset = IMAGE_PRESETS[type] || IMAGE_PRESETS.chat_image;
  const blob = await compressImageFile(file, preset);
  const asset = {
    id: uid(`ast_${type}`),
    type,
    blob,
    label: label || (file.name ? file.name.replace(/\.[^.]+$/, '') : type),
    createdAt: Date.now()
  };
  await put(STORES.ASSETS, asset);
  return asset;
}

export async function getAssetUrl(assetId) {
  if (!assetId) return '';
  if (assetUrlCache.has(assetId)) return assetUrlCache.get(assetId);
  const asset = await getById(STORES.ASSETS, assetId);
  if (!asset || !asset.blob) return '';
  const url = URL.createObjectURL(asset.blob);
  assetUrlCache.set(assetId, url);
  return url;
}

export function revokeAssetUrl(assetId) {
  if (!assetId || !assetUrlCache.has(assetId)) return;
  URL.revokeObjectURL(assetUrlCache.get(assetId));
  assetUrlCache.delete(assetId);
}

export function clearAssetUrlCache() {
  for (const url of assetUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  assetUrlCache.clear();
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Blob 转换失败'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl || '').split(',');
  if (parts.length < 2) return new Blob([]);
  const mimeMatch = parts[0].match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/* ================= 双档备份与恢复 ================= */
export async function exportBackup(mode = 'light') {
  const isFull = mode === 'full';
  const [
    kv_settings,
    user_personas,
    characters,
    conversations,
    messages,
    presets,
    worldbooks,
    rawAssets,
    ledger_entries
  ] = await Promise.all([
    getAll(STORES.KV),
    getAll(STORES.USERS),
    getAll(STORES.CHARACTERS),
    getAll(STORES.CONVERSATIONS),
    getAll(STORES.MESSAGES),
    getAll(STORES.PRESETS),
    getAll(STORES.WORLDBOOKS),
    getAll(STORES.ASSETS),
    getAll(STORES.LEDGER)
  ]);

  const includedAssets = rawAssets.filter((a) => {
    if (isFull) return true;
    return a.type === 'avatar' || a.type === 'sticker';
  });

  const assets = [];
  for (const item of includedAssets) {
    const dataUrl = item.blob ? await blobToDataUrl(item.blob) : '';
    assets.push({
      id: item.id,
      type: item.type,
      label: item.label || '',
      createdAt: item.createdAt || Date.now(),
      dataUrl
    });
  }

  return {
    schema: 'MiniPhoneBackup',
    version: 1,
    mode: isFull ? 'full' : 'light',
    exportedAt: new Date().toISOString(),
    data: {
      kv_settings,
      user_personas,
      characters,
      conversations,
      messages,
      presets,
      worldbooks,
      assets,
      ledger_entries
    }
  };
}

export async function importBackup(payload, { replace = true } = {}) {
  if (!payload || payload.schema !== 'MiniPhoneBackup' || !payload.data) {
    throw new Error('备份文件格式不正确，无法导入');
  }

  const d = payload.data;
  const storeEntries = [
    [STORES.KV, d.kv_settings || []],
    [STORES.USERS, d.user_personas || []],
    [STORES.CHARACTERS, d.characters || []],
    [STORES.CONVERSATIONS, d.conversations || []],
    [STORES.MESSAGES, d.messages || []],
    [STORES.PRESETS, d.presets || []],
    [STORES.WORLDBOOKS, d.worldbooks || []],
    [STORES.LEDGER, d.ledger_entries || []]
  ];

  clearAssetUrlCache();

  for (const [storeName, rows] of storeEntries) {
    if (replace) {
      await clearStore(storeName);
    }
    for (const row of rows) {
      await put(storeName, row);
    }
  }

  // 轻量备份恢复时：仅清空头像与表情包（若 replace=true 则保留原有高清壁纸避免丢失）
  const importAssets = d.assets || [];
  if (replace) {
    if (payload.mode === 'full') {
      await clearStore(STORES.ASSETS);
    } else {
      const existingAssets = await getAll(STORES.ASSETS);
      for (const item of existingAssets) {
        if (item.type === 'avatar' || item.type === 'sticker') {
          await remove(STORES.ASSETS, item.id);
        }
      }
    }
  }

  for (const item of importAssets) {
    if (!item.dataUrl) continue;
    await put(STORES.ASSETS, {
      id: item.id,
      type: item.type,
      label: item.label || '',
      createdAt: item.createdAt || Date.now(),
      blob: dataUrlToBlob(item.dataUrl)
    });
  }
}

/* ================= 首次启动开箱体验初始化 ================= */
export const DEFAULT_THEME_CONFIG = {
  theme: 'minimal-light',
  accent: '',
  bubbleUserBg: '',
  bubbleAiBg: '',
  radiusBase: 14,
  onlineFontSize: 15,
  onlineLineHeight: 1.5,
  offlineFontSize: 16,
  offlineLineHeight: 1.85,
  offlineFontFamily: 'sans',
  wallpaperAssetId: '',
  chatBgAssetId: '',
  appIcons: {},
  customCss: ''
};

export const DEFAULT_CHAT_OPTIONS = {
  mergeConsecutiveUser: true,
  historyLimit: 32,
  syncSummaryCount: 8,
  bubbleDelayMin: 400,
  bubbleDelayMax: 780
};

export const DEFAULT_API_PROFILES = {
  activeId: 'profile_default',
  profiles: [
    {
      id: 'profile_default',
      name: '默认 OpenAI 兼容',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
      stream: true,
      useProxy: false,
      proxyUrl: ''
    }
  ],
  imageApi: {
    enabled: false,
    baseUrl: '',
    apiKey: '',
    model: 'dall-e-3'
  },
  ttsApi: {
    enabled: false,
    baseUrl: '',
    apiKey: '',
    model: 'tts-1',
    voice: 'alloy'
  }
};

function makeSampleSvgBlob(svgMarkup) {
  return new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
}

export async function ensureSeedData() {
  await openDB();

  const existingUsers = await getAll(STORES.USERS);
  const existingChars = await getAll(STORES.CHARACTERS);
  const existingPresets = await getAll(STORES.PRESETS);

  if (!existingUsers.length) {
    await put(STORES.USERS, {
      id: 'user_default',
      name: '旅人',
      avatarAssetId: '',
      bio: '平时用手机和熟悉的人闲聊，偶尔也会一起出门散步或分享日常。',
      tags: ['日常', '轻松']
    });
  }

  if (!existingPresets.length) {
    await put(STORES.PRESETS, {
      id: 'preset_default',
      name: '默认沉浸对话预设',
      params: {
        temperature: 0.85,
        topP: 0.95,
        maxTokens: 2048
      },
      entries: [
        {
          id: 'pe_1',
          name: '角色扮演核心原则',
          role: 'system',
          content:
            '你正在以角色「{{char}}」的身份与「{{user}}」进行自然真实的互动。请严格贴合角色设定、说话习惯与情绪状态，不要跳出角色，不要自称 AI 或语言模型。',
          enabled: true,
          position: 'top',
          order: 10
        },
        {
          id: 'pe_2',
          name: '对话连贯性提醒',
          role: 'system',
          content:
            '保持前后逻辑与记忆一致，细腻回应对方话语中的重点与情绪，避免机械复读和空洞套话。',
          enabled: true,
          position: 'top',
          order: 20
        },
        {
          id: 'pe_3',
          name: '防抢话与节奏控制',
          role: 'system',
          content:
            '严禁替「{{user}}」做决定、代写台词或擅自推进对方行动，将回应自然停留在等待对方接话的位置。',
          enabled: true,
          position: 'bottom',
          order: 10
        }
      ]
    });
  }

  const stickers = await getAssetsByType('sticker');
  if (!stickers.length) {
    const svgHappy = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="34" fill="#fff7ed"/>
      <circle cx="80" cy="80" r="54" fill="#fde68a" stroke="#d97706" stroke-width="5"/>
      <path d="M56 72 Q64 62 72 72" fill="none" stroke="#92400e" stroke-width="5" stroke-linecap="round"/>
      <path d="M88 72 Q96 62 104 72" fill="none" stroke="#92400e" stroke-width="5" stroke-linecap="round"/>
      <path d="M58 94 Q80 114 102 94" fill="none" stroke="#92400e" stroke-width="5" stroke-linecap="round"/>
      <circle cx="48" cy="86" r="7" fill="#fca5a5" opacity="0.7"/>
      <circle cx="112" cy="86" r="7" fill="#fca5a5" opacity="0.7"/>
      <text x="80" y="148" text-anchor="middle" font-size="18" font-family="sans-serif" font-weight="700" fill="#b45309">开心!</text>
    </svg>`;

    const svgSleepy = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="34" fill="#eef2ff"/>
      <circle cx="80" cy="84" r="52" fill="#dbeafe" stroke="#3b82f6" stroke-width="5"/>
      <line x1="54" y1="80" x2="70" y2="80" stroke="#1e3a8a" stroke-width="5" stroke-linecap="round"/>
      <line x1="90" y1="80" x2="106" y2="80" stroke="#1e3a8a" stroke-width="5" stroke-linecap="round"/>
      <ellipse cx="80" cy="100" rx="8" ry="6" fill="#60a5fa"/>
      <text x="116" y="42" font-size="22" font-family="sans-serif" font-weight="700" fill="#3b82f6">Z</text>
      <text x="132" y="28" font-size="15" font-family="sans-serif" font-weight="700" fill="#60a5fa">z</text>
      <text x="80" y="148" text-anchor="middle" font-size="18" font-family="sans-serif" font-weight="700" fill="#1d4ed8">摸鱼中</text>
    </svg>`;

    await put(STORES.ASSETS, {
      id: 'sticker_demo_happy',
      type: 'sticker',
      label: '开心',
      blob: makeSampleSvgBlob(svgHappy),
      createdAt: Date.now() - 2000
    });
    await put(STORES.ASSETS, {
      id: 'sticker_demo_sleepy',
      type: 'sticker',
      label: '摸鱼',
      blob: makeSampleSvgBlob(svgSleepy),
      createdAt: Date.now() - 1000
    });
  }

  if (!existingChars.length) {
    const demoChar = {
      id: 'char_demo',
      name: '林屿',
      avatarAssetId: '',
      persona:
        '林屿，26岁，独立建筑摄影师，常在城市的老街巷和海边游走。性格温和松弛，带一点克制的冷幽默，擅长观察微小细节，记性很好，对熟悉的人会流露出不动声色的体贴。',
      firstMessage:
        '[MSG] 刚把相机里的照片导出来\n[MSG] 你那边今天天气怎么样？\n[STICKER:开心]',
      onlineStyleNote:
        '发消息偏短句，偶尔连发两三条，语气温和自然，很少用夸张感叹号，喜欢随手分享看到的街景或咖啡。',
      offlineStyleNote:
        '注重光影、温度与细微肢体动作的描写，节奏从容有呼吸感，对话简练而有留白。',
      boundWorldbookIds: [],
      syncOnlineToOffline: true,
      longTermMemory: '',
      updatedAt: Date.now()
    };
    await put(STORES.CHARACTERS, demoChar);

    const conv = {
      id: 'conv_demo_online',
      type: 'online',
      title: demoChar.name,
      characterIds: [demoChar.id],
      userPersonaId: 'user_default',
      parallelOverride: null,
      pinned: false,
      updatedAt: Date.now()
    };
    await put(STORES.CONVERSATIONS, conv);

    await put(STORES.MESSAGES, {
      id: 'msg_demo_1',
      conversationId: conv.id,
      role: 'assistant',
      swipes: [
        {
          rawText: demoChar.firstMessage,
          reasoning: '',
          blocks: [
            { type: 'text', text: '刚把相机里的照片导出来' },
            { type: 'text', text: '你那边今天天气怎么样？' },
            { type: 'sticker', label: '开心' }
          ],
          timestamp: Date.now()
        }
      ],
      activeSwipeIndex: 0,
      isSummarized: false,
      createdAt: Date.now()
    });
  }

  // 确保基础配置项存在
  if (!(await getSetting('api_profiles'))) {
    await setSetting('api_profiles', DEFAULT_API_PROFILES);
  }
  if (!(await getSetting('active_user_id'))) {
    await setSetting('active_user_id', 'user_default');
  }
  if (!(await getSetting('active_preset_id'))) {
    await setSetting('active_preset_id', 'preset_default');
  }
  if (!(await getSetting('theme_config'))) {
    await setSetting('theme_config', DEFAULT_THEME_CONFIG);
  }
  if (!(await getSetting('regex_rules'))) {
    await setSetting('regex_rules', []);
  }
  if (!(await getSetting('chat_options'))) {
    await setSetting('chat_options', DEFAULT_CHAT_OPTIONS);
  }
}
