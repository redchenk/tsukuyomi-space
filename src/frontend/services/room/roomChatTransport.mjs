import llmProtocol from '../../../../shared/llm-protocol.cjs';
import agentProtocol from '../../../../shared/agent-protocol.cjs';
import { authFetch, getSession } from '../../api/client';
import { deepseek, requestDeepseekReply } from './roomDeepseek.mjs';
import { readRoomChatStream } from './roomChatStream.mjs';
import { isOllamaApi, isOllamaNativeApi, fetchWithLocalOllamaGuidance } from './localOllamaTransport.js';
import { roomChatConfigured, isOfficialRoomApi, fetchOfficialRoomDashboard, officialRoomSettings, officialRoomRequestBody } from './roomOfficialApi.mjs';
import { bearerHeaders, isOpenAIResponsesApi, isAnthropicChatApi, chatTemperatureFor, normalizeOpenAIUrl } from './modelEndpoints.mjs';

// Diagnostics, game commentary and chat share one transport. Calling it
// does not require mounting a Room or initializing chat history or TTS.
export function chatRequestHeaders(apiUrl = '', apiKey = '', modelName = '', workspaceId = '') {
  const normalized = normalizeOpenAIUrl(apiUrl);
  if (/api\.anthropic\.com/i.test(normalized)) {
    return llmProtocol.messagesHeaders(normalized, apiKey, modelName, { browser: true, workspaceId, respectRefusal: true });
  }
  return bearerHeaders(normalized, apiKey);
}

function dataUrlBase64(dataUrl = '') {
  const match = String(dataUrl || '').match(/^data:[^;,]+;base64,(.+)$/);
  return match?.[1] || '';
}

function openAIResponsesContent(text, image) {
  const content = [{ type: 'input_text', text: String(text || (image ? '\u8bf7\u63cf\u8ff0\u8fd9\u5f20\u56fe\u7247\u3002' : '')) }];
  if (image?.dataUrl) content.push({ type: 'input_image', image_url: image.dataUrl });
  return content;
}

function makeBaseLLMRequestBody(settings, systemPrompt, conversation, message, image, stream = false) {
  const apiUrl = normalizeOpenAIUrl(settings.apiUrl || '');
  const model = isOllamaApi(apiUrl) ? (settings.model || 'qwen2.5:7b') : (settings.model || 'gpt-4o-mini');
  if (isOllamaNativeApi(apiUrl)) {
    const userMessage = {
      role: 'user',
      content: String(message || (image ? '\u8bf7\u63cf\u8ff0\u8fd9\u5f20\u56fe\u7247\u3002' : ''))
    };
    const imageBase64 = dataUrlBase64(image?.dataUrl);
    if (imageBase64) userMessage.images = [imageBase64];
    return {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...conversation.map((item) => ({ role: item.role, content: String(item.content || '') })),
        userMessage
      ],
      stream,
      options: {
        temperature: chatTemperatureFor(apiUrl, model, 0.4)
      }
    };
  }
  if (isOpenAIResponsesApi(apiUrl)) {
    return {
      model: settings.model || 'gpt-5.5',
      instructions: systemPrompt,
      input: [
        ...conversation.map((item) => ({ role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '') })),
        { role: 'user', content: openAIResponsesContent(message, image) }
      ],
      ...(stream ? { stream: true } : {})
    };
  }
  if (isAnthropicChatApi(apiUrl, model)) {
    const imageBase64 = dataUrlBase64(image?.dataUrl);
    const userContent = imageBase64
      ? [
          { type: 'text', text: String(message || '\u8bf7\u63cf\u8ff0\u8fd9\u5f20\u56fe\u7247\u3002') },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: image?.type || 'image/png',
              data: imageBase64
            }
          }
        ]
      : String(message || '');
    return {
      model,
      system: systemPrompt,
      messages: [
        ...conversation.map((item) => ({ role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '') })),
        { role: 'user', content: userContent }
      ],
      max_tokens: 16384,
      ...llmProtocol.messagesOptions(apiUrl, model, { respectRefusal: true }),
      stream
    };
  }
  const userContent = image?.dataUrl
    ? [
        { type: 'text', text: String(message || '\u8bf7\u63cf\u8ff0\u8fd9\u5f20\u56fe\u7247\u3002') },
        { type: 'image_url', image_url: { url: image.dataUrl } }
      ]
    : String(message || '');
  return {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      ...conversation.map((item) => ({ role: item.role, content: String(item.content || '') })),
      { role: 'user', content: userContent }
    ],
    ...llmProtocol.chatOptions(apiUrl, model),
    ...(stream ? { stream: true } : {})
  };
}

export function makeLLMRequestBody(settings, systemPrompt, conversation, message, image, stream = false, { tools = [], agentTurns = [] } = {}) {
  const body = llmProtocol.runtime.applyParameters(makeBaseLLMRequestBody(settings, systemPrompt, conversation, message, image, stream), settings).payload;
  const provider = roomProvider(normalizeOpenAIUrl(settings.apiUrl || ''), settings.model);
  const validated = agentProtocol.wireOptions(tools, agentTurns, provider);
  return validated.tools.length || validated.turns.length ? llmProtocol.withTools(body, provider, validated.tools, validated.turns, validated) : body;
}

export async function postRoomJson(path, payload, signal) {
  const response = await authFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal
  });
  const result = await llmProtocol.readJson(response, signal);
  if (!response.ok || !result.success) throw Object.assign(new Error(result.message || `HTTP ${response.status}`), { statusCode: response.status,
    ...(/^[A-Z0-9_]{1,48}$/.test(result.code || '') ? { code: result.code } : {}) });
  return result.data || {};
}

function roomProvider(apiUrl, model = '') {
  if (isOllamaNativeApi(apiUrl)) return 'ollama';
  if (isOpenAIResponsesApi(apiUrl)) return 'responses';
  if (isAnthropicChatApi(apiUrl, model)) return 'anthropic';
  return 'openai';
}

export async function requestRoomReply({ settings, systemPrompt, conversation = [], message, image, signal, onDelta = () => {}, onDiagnostic = () => {}, onUpdate = () => {}, files = [], features, stream = true, tools = [], agentTurns = [] }) {
  if (!roomChatConfigured(settings)) throw Object.assign(new Error('请先在房间设置中选择并配置聊天模型。'), { code: 'ROOM_MODEL_NOT_CONFIGURED' });
  if (deepseek.supported(settings) && !isOfficialRoomApi(settings.apiUrl)) return requestDeepseekReply({ settings, systemPrompt, conversation, message, image, files, features, stream, tools, agentTurns, signal, onDelta, onUpdate });
  let officialModel, officialAccount;
  if (isOfficialRoomApi(settings.apiUrl)) {
    const owner = String(getSession()?.user?.id || '');
    const dashboard = await fetchOfficialRoomDashboard({ signal });
    if (String(getSession()?.user?.id || '') !== owner) throw new Error('账号已切换，请重新发送。');
    settings = officialRoomSettings(settings, dashboard);
    officialModel = dashboard.models.find(model => model.id === settings.model);
    officialAccount = dashboard.me.account_id;
    if (officialModel.capabilities?.apps && deepseek.supported(settings)) return requestDeepseekReply({ dashboard, settings, systemPrompt, conversation, message, image, files, features, stream, tools, agentTurns, signal, onDelta, onUpdate });
    if (image && settings.visionMode !== 'mcp' && officialModel.capabilities?.vision !== true) throw new Error('当前站内模型不支持图片，请选择支持图片的模型，或在设置中选择 MCP 识图。');
  }
  if (files.length) throw new Error('当前模型无法读取这些附件，请选择支持文件的模型后重新发送。');
  const apiUrl = settings.apiUrl ? normalizeOpenAIUrl(settings.apiUrl) : '';
  const useLocalOllama = isOllamaApi(apiUrl);
  const activeSettings = { ...settings, apiUrl };
  llmProtocol.runtime.requireCapability(activeSettings, 'text');
  if (image && settings.visionMode !== 'mcp') llmProtocol.runtime.requireCapability(activeSettings, 'image');
  if (tools.length) llmProtocol.runtime.requireCapability(activeSettings, 'tools');
  stream = stream && llmProtocol.runtime.resolveCapabilities(activeSettings).streaming.value !== false;
  onDiagnostic({ type: 'request', protocol: roomProvider(apiUrl, settings.model), parameters: llmProtocol.runtime.resolveParameters(activeSettings) });

  const proxyPayload = {
    message: message || (image ? '\u8bf7\u770b\u8fd9\u5f20\u56fe\u7247\u3002' : ''),
    conversation,
    apiKey: settings.apiKey,
    apiUrl: settings.apiUrl,
    model: settings.model,
    workspaceId: settings.catalogWorkspaceId,
    systemPrompt,
    image: settings.visionMode === 'mcp' ? null : image,
    tools, agentTurns, runtimeConfig: llmProtocol.runtime.transportRuntime(activeSettings), diagnostic: true, respectRefusal: true
  };
  if (settings.useProxy && !useLocalOllama) {
    // Older WebViews without readable response bodies still use the established
    // one-shot proxy. This also keeps the legacy Room transport compatible.
    if (!stream || typeof ReadableStream === 'undefined') {
      let result;
      try { result = await postRoomJson('/api/chat', proxyPayload, signal); }
      catch (error) { if (error.statusCode) onDiagnostic({ type: 'response', httpStatus: error.statusCode }); throw error; }
      onDiagnostic({ type: 'response', ...result.diagnostics });
      onDelta(result.reply || '');
      return result;
    }
    const response = await authFetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(proxyPayload),
      signal
    });
    onDiagnostic({ type: 'response', httpStatus: response.status, contentType: response.headers.get('content-type') || '' });
    if (!response.ok) {
      const data = await llmProtocol.readJson(response, signal).catch(() => ({}));
      throw Object.assign(new Error(data.message || `LLM ${response.status}`), { statusCode: response.status,
        ...(/^[A-Z0-9_]{1,48}$/.test(data.code || '') ? { code: data.code } : {}) });
    }
    const result = await readRoomChatStream(response, { provider: 'proxy', onDelta, signal, allowTools: Boolean(tools.length), onEvent: () => onDiagnostic({ type: 'event' }) });
    if (result.diagnostics) onDiagnostic({ type: 'response', ...result.diagnostics });
    return result;
  }

  const provider = roomProvider(apiUrl, settings.model);
  const providerImage = settings.visionMode === 'mcp' ? null : image;
  const rawBody = makeLLMRequestBody({ ...settings, apiUrl }, systemPrompt, conversation, message, providerImage, stream, { tools, agentTurns });
  const body = officialModel ? officialRoomRequestBody(rawBody, officialModel) : rawBody;
  const options = {
    method: 'POST',
    headers: {
      ...chatRequestHeaders(apiUrl, settings.apiKey, body.model, settings.catalogWorkspaceId),
      ...(officialAccount ? { 'X-Official-Expected-Account': officialAccount, 'Idempotency-Key': crypto.randomUUID() } : {})
    },
    ...(officialAccount ? { credentials: 'same-origin', redirect: 'error' } : {}),
    body: JSON.stringify(body),
    signal
  };
  let response = await fetchWithLocalOllamaGuidance(apiUrl, options);
  onDiagnostic({ type: 'response', httpStatus: response.status, contentType: response.headers.get('content-type') || '' });
  if (!response.ok) {
    const errorText = await llmProtocol.readText(response, signal, 8192).catch(() => '');
    // Some OpenAI-compatible providers reject the stream flag. A no-stream
    // retry is safe only when the response explicitly says that is why it
    // rejected the request, before any reply bytes have been accepted.
    if (!officialModel && [400, 422].includes(response.status) && /(?:stream[^.]{0,80}(?:unsupported|not supported|not available)|(?:unsupported|not supported)[^.]{0,80}stream)/i.test(errorText)) {
      response = await fetchWithLocalOllamaGuidance(apiUrl, {
        ...options,
        body: JSON.stringify(makeLLMRequestBody({ ...settings, apiUrl }, systemPrompt, conversation, message, providerImage, false, { tools, agentTurns }))
      });
      onDiagnostic({ type: 'fallback' });
      onDiagnostic({ type: 'response', httpStatus: response.status, contentType: response.headers.get('content-type') || '' });
      if (!response.ok) throw new Error(`LLM ${response.status}`);
    } else {
      if (officialModel) {
        let error; try { error = JSON.parse(errorText)?.error; } catch {}
        const message = response.status === 401 ? '登录已失效，请重新登录后使用站内直供。' : response.status === 402 ? '网站余额不足，请前往「余额与支付」充值后重试。' : error?.message || '站内直供暂时无法响应，请稍后重试。';
        throw Object.assign(new Error(message), { statusCode: response.status });
      }
      throw new Error(`LLM ${response.status}，请检查模型设置或稍后重试`);
    }
  }
  return readRoomChatStream(response, { provider, onDelta, signal, allowTools: Boolean(tools.length), onEvent: () => onDiagnostic({ type: 'event' }) });
}
