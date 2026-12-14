import { isOllamaApi, normalizeOllamaUrl, normalizeLocalOllamaBaseUrl } from './localOllamaTransport.js';

// Only wire conventions shared across conversation, diary, diagnostics
// and character controls live here. Each caller keeps its own model
// defaults, capabilities, token budgets and provider-specific policy.
export function pickReply(data) {
  if (data?.output_text) return String(data.output_text || '').trim();
  if (Array.isArray(data?.output)) {
    return data.output
      .flatMap(item => Array.isArray(item?.content) ? item.content : [])
      .filter(block => block?.type === 'output_text' || block?.type === 'text')
      .map(block => block.text || '')
      .join('\n')
      .trim();
  }
  if (Array.isArray(data?.content)) {
    return data.content
      .filter((block) => block?.type === 'text')
      .map((block) => block.text || '')
      .join('\n')
      .trim();
  }
  return data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text || data?.message?.content || data?.response || data?.reply || '';
}

export function isOpenAIResponsesApi(apiUrl = '') {
  return /(api\.openai\.com|api\.x\.ai)\/v1\/responses\/?$/i.test(String(apiUrl || '').replace(/\/$/, ''));
}

function isOpenRouterApi(apiUrl = '') {
  return /openrouter\.ai\/api\/v1\/chat\/completions\/?$/i.test(String(apiUrl || '').replace(/\/$/, ''));
}

export function isAnthropicChatApi(apiUrl = '') {
  return /api\.anthropic\.com|anthropic\.com\/v1\/messages|minimaxi\.com\/anthropic|\/anthropic\/v1\/messages/i
    .test(String(apiUrl || ''));
}

export function isKimiChatTarget(apiUrl = '', modelName = '') {
  return /api\.moonshot\.cn|moonshot|kimi/i.test(`${apiUrl || ''} ${modelName || ''}`);
}

export function chatTemperatureFor(apiUrl = '', modelName = '', fallback = null) {
  return isKimiChatTarget(apiUrl, modelName) ? 1 : fallback;
}

export function openRouterHeaders(apiUrl = '') {
  if (typeof window === 'undefined' || !isOpenRouterApi(apiUrl)) return {};
  return {
    'HTTP-Referer': window.location.origin,
    'X-OpenRouter-Title': 'Tsukuyomi Space'
  };
}

export function normalizeOpenAIUrl(apiUrl = '') {
  const url = normalizeLocalOllamaBaseUrl(apiUrl);
  if (isOllamaApi(url)) return normalizeOllamaUrl(url);
  if (/(api\.openai\.com|api\.x\.ai)\/v1\/?$/i.test(url)) return `${url.replace(/\/$/, '')}/responses`;
  if (/(xiaomimimo\.com|token-plan-cn\.xiaomimimo\.com)\/v1\/?$/i.test(url)) return `${url.replace(/\/$/, '')}/chat/completions`;
  return url;
}

export function bearerHeaders(apiUrl, apiKey = '') {
  if (isOllamaApi(apiUrl)) return { 'Content-Type': 'application/json' };
  return {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    ...openRouterHeaders(apiUrl)
  };
}
