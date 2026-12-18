/**
 * OpenAI 兼容 LLM 请求模块
 * - 支持流式 SSE 与非流式 JSON
 * - 支持自定义反代 URL
 * - 兼容 reasoning_content 思考链字段
 * - 预留生图（imageApi）与语音合成（ttsApi）槽位
 */

export function resolveEndpointUrl(baseUrl, pathSuffix, useProxy = false, proxyUrl = '') {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanBase) {
    throw new Error('请先在「设置」中配置 API Base URL');
  }

  let targetUrl = cleanBase;
  if (!cleanBase.endsWith(pathSuffix)) {
    targetUrl = `${cleanBase}${pathSuffix}`;
  }

  if (useProxy && proxyUrl && String(proxyUrl).trim()) {
    const proxy = String(proxyUrl).trim();
    if (proxy.includes('{url}')) {
      return proxy.replace('{url}', encodeURIComponent(targetUrl));
    }
    const cleanProxy = proxy.endsWith('/') || proxy.endsWith('?') || proxy.endsWith('=') ? proxy : `${proxy}/`;
    return `${cleanProxy}${targetUrl}`;
  }

  return targetUrl;
}

export async function callChatCompletion({
  profile,
  messages,
  params = {},
  onDelta = null,
  signal = null
}) {
  if (!profile) {
    throw new Error('未找到可用的 API 配置，请先前往「设置」填写');
  }
  if (!profile.model || !profile.model.trim()) {
    throw new Error('请先在「设置」中填写模型名称');
  }

  const url = resolveEndpointUrl(
    profile.baseUrl,
    '/chat/completions',
    Boolean(profile.useProxy),
    profile.proxyUrl
  );

  const shouldStream = profile.stream !== false;
  const headers = {
    'Content-Type': 'application/json'
  };
  if (profile.apiKey && profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }

  const body = {
    model: profile.model.trim(),
    messages,
    stream: shouldStream
  };

  if (typeof params.temperature === 'number' && !Number.isNaN(params.temperature)) {
    body.temperature = params.temperature;
  }
  if (typeof params.topP === 'number' && !Number.isNaN(params.topP)) {
    body.top_p = params.topP;
  }
  if (typeof params.maxTokens === 'number' && params.maxTokens > 0) {
    body.max_tokens = Math.round(params.maxTokens);
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    let msg = `请求失败 (${response.status})`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error?.message) msg = `${msg}: ${parsed.error.message}`;
    } catch {
      if (errText) msg = `${msg}: ${errText.slice(0, 180)}`;
    }
    throw new Error(msg);
  }

  const contentType = response.headers.get('content-type') || '';

  // 非流式或服务端未返回事件流
  if (!shouldStream || !response.body || contentType.includes('application/json')) {
    const data = await response.json();
    const choice = data?.choices?.[0];
    const text = extractMessageText(choice?.message?.content);
    const reasoning =
      choice?.message?.reasoning_content ||
      choice?.message?.reasoning ||
      '';
    if (onDelta) {
      onDelta({ text, reasoning, done: true });
    }
    return { text, reasoning, raw: data };
  }

  // 流式 SSE 解析
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  let fullReasoning = '';

  const processLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;

    try {
      const json = JSON.parse(dataStr);
      const delta = json?.choices?.[0]?.delta || {};
      const chunkText = typeof delta.content === 'string' ? delta.content : '';
      const chunkReasoning =
        typeof delta.reasoning_content === 'string'
          ? delta.reasoning_content
          : typeof delta.reasoning === 'string'
            ? delta.reasoning
            : '';

      if (chunkText || chunkReasoning) {
        fullText += chunkText;
        fullReasoning += chunkReasoning;
        if (onDelta) {
          onDelta({
            text: fullText,
            reasoning: fullReasoning,
            deltaText: chunkText,
            deltaReasoning: chunkReasoning,
            done: false
          });
        }
      }
    } catch {
      // 忽略残缺注释行或心跳帧
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      processLine(line);
    }
  }

  if (buffer.trim()) {
    processLine(buffer);
  }

  if (onDelta) {
    onDelta({ text: fullText, reasoning: fullReasoning, done: true });
  }

  return { text: fullText, reasoning: fullReasoning };
}

function extractMessageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('');
  }
  return '';
}

export async function fetchModelList(profile) {
  const url = resolveEndpointUrl(
    profile.baseUrl,
    '/models',
    Boolean(profile.useProxy),
    profile.proxyUrl
  );
  const headers = {};
  if (profile.apiKey && profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }

  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    throw new Error(`拉取模型列表失败 (${res.status})`);
  }
  const json = await res.json();
  const list = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
  return list
    .map((m) => (typeof m === 'string' ? m : m?.id))
    .filter(Boolean)
    .sort();
}

/* ================= 预留槽位：生图 API ================= */
export async function callImageGeneration(imageApi, prompt, size = '1024x1024') {
  if (!imageApi || !imageApi.enabled || !imageApi.baseUrl) {
    throw new Error('生图 API 尚未启用，请在「设置」中配置 imageApi');
  }
  const url = resolveEndpointUrl(imageApi.baseUrl, '/images/generations');
  const headers = { 'Content-Type': 'application/json' };
  if (imageApi.apiKey) headers.Authorization = `Bearer ${imageApi.apiKey.trim()}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: imageApi.model || 'dall-e-3',
      prompt,
      size,
      n: 1
    })
  });
  if (!res.ok) throw new Error(`生图请求失败 (${res.status})`);
  const data = await res.json();
  return data?.data?.[0]?.url || data?.data?.[0]?.b64_json || '';
}

/* ================= 预留槽位：TTS 语音 API ================= */
export async function callTextToSpeech(ttsApi, text) {
  if (!ttsApi || !ttsApi.enabled || !ttsApi.baseUrl) {
    throw new Error('语音 TTS API 尚未启用，请在「设置」中配置 ttsApi');
  }
  const url = resolveEndpointUrl(ttsApi.baseUrl, '/audio/speech');
  const headers = { 'Content-Type': 'application/json' };
  if (ttsApi.apiKey) headers.Authorization = `Bearer ${ttsApi.apiKey.trim()}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: ttsApi.model || 'tts-1',
      voice: ttsApi.voice || 'alloy',
      input: text
    })
  });
  if (!res.ok) throw new Error(`语音合成请求失败 (${res.status})`);
  return await res.blob();
}
