import llmProtocol from '../../../../shared/llm-protocol.cjs';
import { apiFetch } from '../../api/client';
import { readJson } from './roomStorage';
import { buildGptSovitsAudioUrl, ensureGptSovitsWeights, normalizeGptSovitsLang } from './gptSovitsControl.mjs';
import { isOfficialRoomApi } from './roomOfficialApi.mjs';
import { ONECLICK_TTS_DEFAULTS } from './oneclickTts.mjs';
import { requestTtsAudioBlob, ttsUsesProxy } from './ttsTransport';
import { cleanTtsText } from './roomReplyText.mjs';
import { isOllamaApi, isOllamaNativeApi, fetchWithLocalOllamaGuidance } from './localOllamaTransport.js';
import { chatTemperatureFor, pickReply, isOpenAIResponsesApi, isAnthropicChatApi, normalizeOpenAIUrl } from './modelEndpoints.mjs';
import { requestRoomReply, makeLLMRequestBody, chatRequestHeaders, postRoomJson } from './roomChatTransport.mjs';
import { inferLive2DIntentFromText } from './live2dControl';

function wantsJapaneseTts(settings) {
  const configured = normalizeGptSovitsLang(settings.textLang || settings.model, 'auto');
  return configured === 'ja' || configured === 'all_ja';
}

function compactSpeechText(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, '')
    .replace(/[，。！？、,.!?~～…—\-"'“”‘’()[\]{}<>《》【】]/g, '')
    .trim();
}

function prepareGptSovitsText(text) {
  const raw = String(text || '').trim();
  const compact = compactSpeechText(raw);
  const shortReplies = {
    '\u55ef': '\u55ef\uff0c\u6211\u5728\u3002',
    '\u6069': '\u55ef\uff0c\u6211\u5728\u3002',
    '\u5509': '\u55ef\uff0c\u6211\u5728\u542c\u3002',
    '\u563f': '\u563f\uff0c\u6211\u5728\u3002',
    '\u55e8': '\u55e8\uff0c\u6211\u5728\u3002',
    '\u54c8': '\u54c8\uff0c\u6211\u5728\u3002',
    '\u54e6': '\u54e6\uff0c\u6211\u77e5\u9053\u4e86\u3002',
    '\u5662': '\u54e6\uff0c\u6211\u77e5\u9053\u4e86\u3002',
    '\u554a': '\u554a\uff0c\u6211\u5728\u542c\u3002',
    '\u8bf6': '\u8bf6\uff0c\u6211\u5728\u542c\u3002',
    '\u6b38': '\u8bf6\uff0c\u6211\u5728\u542c\u3002',
    '\u597d': '\u597d\u7684\u3002',
    '\u884c': '\u597d\u7684\u3002',
    '\u662f': '\u662f\u7684\u3002'
  };
  if (shortReplies[compact]) return shortReplies[compact];
  if (compact.length > 0 && compact.length <= 2) return `${compact}\uff0c\u6211\u5728\u3002`;
  return raw || '\u55ef\uff0c\u6211\u5728\u3002';
}

function pickGptSovitsSplitMethod(text) {
  return compactSpeechText(text).length <= 4 ? 'cut0' : 'cut5';
}

async function translateForJapaneseTts(text, signal) {
  signal?.throwIfAborted();
  const source = cleanTtsText(text);
  if (!source) return '';
  const settings = readJson('roomLLMSettings', {});
  const apiUrl = normalizeOpenAIUrl(settings.apiUrl || '');
  const useLocalOllama = isOllamaApi(apiUrl);
  if (!settings.apiUrl || (!settings.apiKey && !useLocalOllama && !isOfficialRoomApi(settings.apiUrl))) {
    throw new Error('请先在 Room 设置中配置 LLM，用于把回复翻译成日文后再播放语音。');
  }
  const systemPrompt = [
    '你是给 TTS 使用的日文翻译器。',
    '把用户提供的文本翻译成自然、适合朗读的日文。',
    '只输出日文正文，不要解释，不要 Markdown，不要括号里的动作提示，不要舞台提示。',
    '如果原文含有动作、表情、姿态、语气、旁白提示，请彻底删除，只保留角色真正要说出口的话。'
  ].join('\n');
  if (isOfficialRoomApi(settings.apiUrl)) {
    const result = await requestRoomReply({ settings, systemPrompt, message: source, signal, stream: false });
    return cleanTtsText(result.reply || '');
  }
  llmProtocol.runtime.requireCapability({ ...settings, apiUrl }, 'text');

  if (settings.useProxy && !useLocalOllama) {
    const result = await postRoomJson('/api/chat', {
      message: source,
      conversation: [],
      apiKey: settings.apiKey,
      apiUrl: settings.apiUrl,
      model: settings.model,
      workspaceId: settings.catalogWorkspaceId,
      systemPrompt,
      runtimeConfig: llmProtocol.runtime.transportRuntime(settings)
    }, signal);
    return cleanTtsText(result.reply || '');
  }

  const response = await fetchWithLocalOllamaGuidance(apiUrl, {
    method: 'POST', signal,
    headers: chatRequestHeaders(apiUrl, settings.apiKey, settings.model, settings.catalogWorkspaceId),
    // Messages endpoints have no system role in messages; reuse the chat builder.
    body: JSON.stringify(llmProtocol.runtime.applyParameters(isOllamaNativeApi(apiUrl) || isAnthropicChatApi(apiUrl, settings.model)
      ? makeLLMRequestBody({ ...settings, apiUrl }, systemPrompt, [], source, null)
      : (isOpenAIResponsesApi(apiUrl)
        ? { model: settings.model || 'gpt-5.5', instructions: systemPrompt, input: source, max_output_tokens: 240 }
        : {
            model: settings.model || 'gpt-4o-mini',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: source }
            ],
            temperature: chatTemperatureFor(apiUrl, settings.model || 'gpt-4o-mini', 0.2)
          }), settings).payload)
  });
  if (!response.ok) throw new Error(`日文翻译失败：LLM ${response.status}`);
  const data = await response.json();
  // Claude reports refusals and length cuts as HTTP 200; never speak a partial reply.
  if (isAnthropicChatApi(apiUrl, settings.model)) llmProtocol.checkStatus(data);
  return cleanTtsText(pickReply(data));
}

async function localSpeech(text, settings, signal) {
  const translated = await translateForJapaneseTts(text, signal);
  if (!translated) throw new Error('日文翻译结果为空，已取消语音播放。');
  await ensureGptSovitsWeights(settings, signal);
  const speechText = prepareGptSovitsText(translated);
  const url = buildGptSovitsAudioUrl(speechText, {
    ...settings, textLang: 'ja', promptLang: settings.promptLang || 'ja'
  }, { splitMethod: pickGptSovitsSplitMethod(speechText) });
  return { text: translated, url, localEndpoint: settings.apiUrl || ONECLICK_TTS_DEFAULTS.apiUrl };
}

export async function prepareRoomSpeech(text, settings, live2dIntent, signal) {
  signal.throwIfAborted();
  if (settings.provider === 'gpt-sovits') {
    settings.useProxy = ttsUsesProxy(settings);
    if (!settings.useProxy) return localSpeech(text, settings, signal);
  }
  const translate = settings.provider === 'gpt-sovits' ||
    (['minimax', 'fish-audio'].includes(settings.provider) && wantsJapaneseTts(settings));
  const spoken = translate ? await translateForJapaneseTts(text, signal) : cleanTtsText(text);
  signal.throwIfAborted();
  if (!spoken) throw new Error('TTS 文本为空，已取消语音播放。');
  // Old synced turns store text only. Recover a cue for voices that support it.
  const fishVoice = settings.provider === 'fish-audio' || settings.officialEngine === 'fish-audio' || settings.supportsEmotion;
  const intent = live2dIntent || (fishVoice ? inferLive2DIntentFromText(text) : null);
  // An official job may already be in progress for another consumer. Its
  // shared promise and request key survive a single player being stopped.
  const official = settings.provider === 'official';
  const blob = await requestTtsAudioBlob(spoken, {
    ...settings,
    replyEmotion: intent?.emotion || intent?.expression,
    textLang: settings.provider === 'gpt-sovits' ? 'ja' : (settings.textLang || 'auto')
  }, {
    fetchDirect: (url, options) => fetch(url, { ...options, signal }),
    fetchProxy: official ? apiFetch : (url, options) => apiFetch(url, { ...options, signal }),
    prepareText: official ? (value, language) => (language || settings.textLang) === 'ja'
      ? translateForJapaneseTts(value) : cleanTtsText(value) : undefined
  });
  return { text: spoken, blob };
}
