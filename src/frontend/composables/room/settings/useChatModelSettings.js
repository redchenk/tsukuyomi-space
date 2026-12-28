import { deepseek, deepseekRequest } from '../../../services/room/roomDeepseek.mjs';
import { readJson } from '../../../services/room/roomStorage';
import { uiText, translateFeedback } from '../../../i18n/runtime';
import llmRuntime from '../../../../../shared/model-runtime.cjs';
import llmProtocol from '../../../../../shared/llm-protocol.cjs';
import { officialChatUrl, isOfficialRoomApi, OFFICIAL_SESSION_MARKER, fetchOfficialRoomDashboard, officialRoomSettings, officialRoomRequestBody } from '../../../services/room/roomOfficialApi.mjs';
import { detectProvider, catalogPlan, catalogScope, readCatalogCache, writeCatalogCache, fetchModelCatalog } from '../../../services/room/roomModelCatalog.mjs';
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { apiFetch, apiUrl } from '../../../api/client';
import { pickReply, chatTemperatureFor, isOpenAIResponsesApi, isAnthropicChatApi, openRouterHeaders } from '../../../services/room/modelEndpoints.mjs';
import { isOllamaApi, normalizeOllamaUrl, isOllamaNativeApi, fetchWithLocalOllamaGuidance, localOllamaWindowsCommand, normalizeLocalOllamaBaseUrl } from '../../../services/room/localOllamaTransport';

export function useChatModelSettings({ sectionSnapshot, testDialog, showToast, persistSettings, rememberSaved, openTestDialog }) {
  let modelCatalogController = null;
  let modelCatalogRevision = 0;
  let modelCatalogReady = false;
  let modelCatalogTimer = 0;
  const LLM_PRESETS = {
    ollama: { label: 'Ollama 本机', apiUrl: 'http://localhost:11434/api/chat', model: 'qwen2.5:7b', useProxy: false, apiKey: '' },
    openai: { label: 'OpenAI Responses', apiUrl: 'https://api.openai.com/v1/responses', model: 'gpt-5.5' },
    openaiChat: { label: 'OpenAI Chat', apiUrl: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
    claude: { label: 'Claude (Anthropic)', apiUrl: 'https://api.anthropic.com/v1/messages', model: 'claude-opus-5-5' },
    openrouter: { label: 'OpenRouter', apiUrl: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-5.2' },
    deepseek: { label: 'DeepSeek', apiUrl: 'https://api.deepseek.com/chat/completions', model: 'deepseek-flash' },
    kimi: { label: 'Kimi', apiUrl: 'https://api.moonshot.cn/v1/chat/completions', model: 'kimi-k2.6' },
    zhipu: { label: '智谱 GLM', apiUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-5.1' },
    siliconflow: { label: 'SiliconFlow', apiUrl: 'https://api.siliconflow.cn/v1/chat/completions', model: 'deepseek-ai/DeepSeek-V3' },
    volcengine: { label: '火山方舟', apiUrl: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions', model: 'ep-替换为你的接入点ID' },
    minimax: { label: 'MiniMax', apiUrl: 'https://api.minimaxi.com/anthropic/v1/messages', model: 'MiniMax-M2.7' },
    groq: { label: 'Groq', apiUrl: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.1-8b-instant' },
    mistral: { label: 'Mistral', apiUrl: 'https://api.mistral.ai/v1/chat/completions', model: 'mistral-small-latest' },
    together: { label: 'Together', apiUrl: 'https://api.together.xyz/v1/chat/completions', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
    perplexity: { label: 'Perplexity', apiUrl: 'https://api.perplexity.ai/chat/completions', model: 'sonar' },
    xai: { label: 'Grok', apiUrl: 'https://api.x.ai/v1/responses', model: 'grok-4.3' },
    gemini: { label: 'Gemini', apiUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.5-flash' }
  };
  const ALIYUN_LLM_PRESETS = {
    cn: { label: '北京 · 通用 qwen-plus', apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-plus' },
    cnVision: { label: '北京 · 视觉 qwen-vl-plus', apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-vl-plus' },
    cnVisionMax: { label: '北京 · 视觉 qwen-vl-max', apiUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-vl-max' },
    intl: { label: '国际/新加坡 · qwen-plus', apiUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-plus' },
    us: { label: '美国 · qwen-plus', apiUrl: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-plus' }
  };
  const MIMO_LLM_PRESETS = {
    standardPro: { label: '标准模式 · mimo-v2.5-pro', apiUrl: 'https://api.xiaomimimo.com/v1/chat/completions', model: 'mimo-v2.5-pro' },
    standardFlash: { label: '标准模式 · mimo-v2-flash', apiUrl: 'https://api.xiaomimimo.com/v1/chat/completions', model: 'mimo-v2-flash' },
    tokenPlan: { label: 'Token Plan · mimo-v2.5', apiUrl: 'https://token-plan-cn.xiaomimimo.com/v1/chat/completions', model: 'mimo-v2.5' },
    tokenPlanPro: { label: 'Token Plan · mimo-v2.5-pro', apiUrl: 'https://token-plan-cn.xiaomimimo.com/v1/chat/completions', model: 'mimo-v2.5-pro' }
  };
  const BEGINNER_LLM_PROVIDERS = [
    { value: 'openaiChat', label: 'OpenAI', detail: '通用稳定' },
    { value: 'deepseek', label: 'DeepSeek', detail: '中文友好' },
    { value: 'kimi', label: 'Kimi', detail: '长文本' },
    { value: 'openrouter', label: 'OpenRouter', detail: '模型丰富' },
    { value: 'zhipu', label: '智谱 GLM', detail: '国内服务' }
  ];

  const modelCatalog = reactive({ loading: false, message: '', error: '', updatedAt: '', models: [] });
  const setupLlmMode = ref('ollama');
  const officialSupply = reactive({ dashboard: null });
  const llmModeDrafts = new Map();
  const officialSelectedModel = computed(() => officialSupply.dashboard?.models.find(item => item.id === llm.model));
  function officialMoney(atoms) { return Number(atoms || 0) / 1e9; }
  const setupCloudProvider = ref('openaiChat');
  const showLlmKey = ref(false);
  const connectionCheck = reactive({ status: 'idle', snapshot: '' });
  const llm = reactive({ apiUrl: '', apiKey: '', model: '', useProxy: false, deepseekApps: false, visionMode: 'auto', systemPrompt: '', catalogWorkspaceId: '', runtimeConfig: {} });
  const selectedModelDeclaration = computed(() => modelCatalog.models.find(item => item.nativeId === llm.model)?.capabilities);
  const llmSetupReady = computed(() => Boolean(llm.apiUrl && llm.model) && (!llmNeedsApiKey(llm.apiUrl) || Boolean(llm.apiKey)));
  const llmProviderKey = computed(() => detectLLMProvider(llm.apiUrl, llm.model));
  const syncedModelOptions = computed(() => modelOptionsForProvider(llmProviderKey.value));
  const recommendedModelOption = computed(() => recommendedModelForProvider(llmProviderKey.value));
  const recommendedModelText = computed(() => {
    const option = recommendedModelOption.value;
    if (!option) return '暂无可用推荐；请先同步模型列表，或使用供应商预设。';
    const value = syncedModelSelectValue(option);
    return `${value}（${uiText(option.source === 'provider' ? '来自当前服务商目录；请测试可用性' : '本地预设示例')}）`;
  });
  const testedConnectionStatus = computed(() => connectionCheck.snapshot === sectionSnapshot('llm') ? connectionCheck.status : 'idle');
  const connectionStatusText = computed(() => ({ idle: llmSetupReady.value ? '尚未测试连接' : '待完成配置', loading: '正在测试连接', success: '连接测试通过', warning: '已响应，未返回文本', error: '连接测试失败' })[testedConnectionStatus.value]);
  const ollamaRepairCommand = computed(() => localOllamaWindowsCommand(
    typeof window === 'undefined' ? '' : window.location.origin
  ));
  const showOllamaRepairAction = computed(() => (
    testDialog.target === 'llm'
    && testDialog.status === 'error'
    && isOllamaApi(llm.apiUrl)
  ));

  function detectLLMProvider(apiUrl = '') { return detectProvider(apiUrl); }

  function llmNeedsApiKey(apiUrl = llm.apiUrl) {
    return !isOllamaApi(apiUrl) && !isOfficialRoomApi(apiUrl);
  }

  function providerStaticModelOptions(provider) {
    return [...Object.values(LLM_PRESETS), ...Object.values(ALIYUN_LLM_PRESETS), ...Object.values(MIMO_LLM_PRESETS)]
      .filter(preset => detectLLMProvider(preset.apiUrl) === provider)
      .map(preset => ({ id: preset.model, nativeId: preset.model, label: preset.label, detail: '预设示例，实际可用性以服务商为准',
        contextLength: 0, created: 0, inputModalities: ['text'], outputModalities: ['text'], source: 'preset' }));
  }

  function modelOptionsForProvider(provider) {
    const synced = [...modelCatalog.models].sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
    const options = synced.length ? synced.map(model => ({ ...model, detail: [model.id, model.contextLength ? `${Math.round(model.contextLength / 1000)}k ctx` : ''].filter(Boolean).join(' · ') })) : providerStaticModelOptions(provider);
    const seen = new Set();
    return options.filter(option => { if (seen.has(option.nativeId)) return false; seen.add(option.nativeId); return true; });
  }

  function recommendedModelForProvider(provider) {
    // A catalogue cannot tell us which model is best for a user's budget/task.
    // Prefer their current selection; never replace it during a refresh.
    const options = modelOptionsForProvider(provider);
    return options.find(option => option.nativeId === llm.model) || options.find(option => /(?:latest|stable)$/.test(option.id)) || options[0] || null;
  }

  function cancelModelCatalog() {
    modelCatalogRevision++;
    modelCatalogController?.abort();
    modelCatalogController = null;
    modelCatalog.loading = false;
  }

  function queueModelCatalogRefresh() {
    if (!modelCatalogReady) return;
    clearTimeout(modelCatalogTimer);
    modelCatalogTimer = setTimeout(() => { void syncModelCatalog(false); }, 200);
  }

  async function syncModelCatalog(force = true) {
    clearTimeout(modelCatalogTimer);
    if (typeof force !== 'boolean') force = true; // Vue click event.
    cancelModelCatalog();
    const revision = modelCatalogRevision;
    const settings = { apiUrl: llm.apiUrl, apiKey: llm.apiKey, workspaceId: llm.catalogWorkspaceId || '' };
    modelCatalog.error = '';
    if (isOfficialRoomApi(llm.apiUrl)) {
      officialSupply.dashboard = null;
      modelCatalog.models = [];
      modelCatalog.loading = true;
      modelCatalog.message = '正在读取当前账号的站内模型与余额…';
      const controller = new AbortController();
      modelCatalogController = controller;
      try {
        const dashboard = await fetchOfficialRoomDashboard({ signal: controller.signal });
        if (revision !== modelCatalogRevision) return;
        officialSupply.dashboard = dashboard;
        modelCatalog.models = dashboard.models.map(item => ({ ...item, nativeId: item.id, label: item.id, source: 'site', capabilities: { text: true, image: item.capabilities?.vision === true, tools: true, streaming: true } }));
        if (!llm.model && dashboard.models[0]) llm.model = dashboard.models[0].id;
        modelCatalog.message = dashboard.enabled && dashboard.models.length ? '使用当前登录账号，无需填写 API 密钥。' : '站内直供暂未开放，请稍后再试或选择其他连接方式。';
      } catch (error) {
        if (revision === modelCatalogRevision && !controller.signal.aborted) { modelCatalog.error = error.message; modelCatalog.message = ''; }
      } finally {
        if (revision === modelCatalogRevision) { modelCatalog.loading = false; modelCatalogController = null; }
      }
      return;
    }
    try { catalogPlan(settings); }
    catch (error) {
      modelCatalog.models = []; modelCatalog.updatedAt = ''; modelCatalog.message = error.message;
      if (force && !['UNSUPPORTED', 'KEY_REQUIRED', 'WORKSPACE_REQUIRED'].includes(error.code)) modelCatalog.error = error.message;
      return;
    }
    modelCatalog.loading = true;
    modelCatalogController = new AbortController();
    const controller = modelCatalogController;
    try {
      const scope = await catalogScope(settings);
      if (revision !== modelCatalogRevision) return;
      const cached = readCatalogCache(scope);
      modelCatalog.models = cached?.models || [];
      modelCatalog.updatedAt = cached?.updatedAt || '';
      modelCatalog.message = cached ? `已载入当前账号的模型缓存 ${cached.models.length} 个${cached.fresh ? '' : '，正在更新…'}` : '正在读取当前服务商模型列表…';
      if (!force && cached?.fresh) return;
      const result = await fetchModelCatalog(settings, { signal: controller.signal,
        relay: (body, signal) => apiFetch('/api/room/models/list', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }) });
      if (revision !== modelCatalogRevision) return;
      modelCatalog.models = result.models; modelCatalog.updatedAt = result.updatedAt;
      writeCatalogCache(scope, result);
      const missing = llm.model && !result.models.some(model => model.id === llm.model);
      modelCatalog.message = `已更新 ${result.models.length} 个聊天模型${result.truncated ? '（目录较大，已限制条数）' : ''}。${missing ? '当前模型未出现在目录中，已保留原值，可测试或手动调整。' : '已保留当前模型。'}`;
      if (force) showToast('模型列表已更新');
    } catch (error) {
      if (revision !== modelCatalogRevision || controller.signal.aborted) return;
      modelCatalog.error = `模型列表更新失败：${translateFeedback(error.message)} 已有模型与手动输入仍可使用。`;
      modelCatalog.message = modelCatalog.models.length ? `保留 ${modelCatalog.models.length} 个缓存模型。` : '';
      if (force) showToast('模型列表更新失败，请查看提示', 'error');
    } finally {
      if (revision === modelCatalogRevision) { modelCatalog.loading = false; modelCatalogController = null; }
    }
  }

  function applySyncedModel(option) {
    if (!option?.nativeId) return;
    llm.model = option.nativeId;
    if (option.source === 'openrouter' && llmProviderKey.value === 'openrouter') {
      llm.model = option.id;
    }
    showToast(`已选择模型：${llm.model}`);
  }

  function applyRecommendedModel() {
    const option = recommendedModelOption.value;
    if (!option) {
      showToast('暂无推荐模型，请先同步模型列表', 'error');
      return;
    }
    applySyncedModel(option);
  }

  function applySyncedModelById(modelId) {
    const option = syncedModelOptions.value.find((item) => item.nativeId === modelId || item.id === modelId);
    applySyncedModel(option);
  }

  function syncedModelSelectValue(option) {
    return option.source === 'openrouter' && llmProviderKey.value === 'openrouter' ? option.id : option.nativeId;
  }

  async function copyOllamaRepairCommand() {
    const command = ollamaRepairCommand.value;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(command);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = command;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
      showToast('Ollama 修复命令已复制');
    } catch (_) {
      showToast('复制失败，请手动复制测试窗口中的命令', 'error');
    }
  }

  function normalizeChatUrl(apiUrl, modelName) {
    let url = normalizeLocalOllamaBaseUrl(apiUrl || 'https://api.moonshot.cn/v1/chat/completions');
    if (isOllamaApi(url)) return normalizeOllamaUrl(url);
    if (/(api\.openai\.com|api\.x\.ai)\/v1\/responses\/?$/i.test(url)) return url.replace(/\/$/, '');
    if (/(api\.openai\.com|api\.x\.ai)\/v1\/?$/i.test(url)) return url.replace(/\/$/, '') + '/responses';
    if (/minimaxi\.com\/anthropic|\/anthropic\/v1\/messages/i.test(url)) {
      return url.replace(/\/$/, '').replace(/\/anthropic$/, '/anthropic/v1/messages');
    }
    if (/\/v1\/messages\/?$/.test(url)) return url;
    if (/api\.anthropic\.com/i.test(url)) {
      return url.replace(/\/$/, '') + (/\/v1\/?$/.test(url) ? '/messages' : '/v1/messages');
    }
    const needsChatPath = /deepseek|dashscope|aliyuncs|openai|openrouter|moonshot|minimax|minimaxi|bigmodel|zhipu|siliconflow|volces|ark|groq|mistral|together|perplexity|x\.ai|generativelanguage|xiaomimimo|token-plan-cn/i.test(`${url} ${modelName || ''}`)
      && !/\/chat\/completions\/?$/.test(url);
    if (needsChatPath) url = url.replace(/\/$/, '') + '/chat/completions';
    return url;
  }

  function makeBaseTestRequestBody(modelName, messages, limit = 240, apiUrl = llm.apiUrl) {
    const defaultModel = /api\.moonshot\.cn|kimi/i.test(`${apiUrl || ''} ${modelName || ''}`) ? 'kimi-k2.6' : 'moonshot-v1-8k';
    if (isOllamaNativeApi(apiUrl)) {
      return {
        model: modelName || 'qwen2.5:7b',
        messages,
        stream: false,
        think: false,
        options: {
          temperature: chatTemperatureFor(apiUrl, modelName || 'qwen2.5:7b', 0.4),
          num_predict: limit
        }
      };
    }
    if (isOpenAIResponsesApi(normalizeChatUrl(apiUrl || '', ''))) {
      const instructions = messages.filter(item => item.role === 'system').map(item => String(item.content || '')).join('\n\n');
      return {
        model: modelName || 'gpt-5.5',
        instructions: instructions || undefined,
        input: messages
          .filter(item => item.role !== 'system')
          .map(item => ({ role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '') })),
        max_output_tokens: limit
      };
    }
    if (isAnthropicChatApi(apiUrl, modelName)) {
      const system = messages.filter(item => item.role === 'system').map(item => String(item.content || '')).join('\n\n');
      return {
        model: modelName || 'MiniMax-M2.7',
        system,
        messages: messages
          .filter(item => item.role !== 'system')
          .map(item => ({ role: item.role, content: String(item.content || '') })),
        ...llmProtocol.messagesOptions(apiUrl, modelName, { maxTokens: limit }),
        stream: false
      };
    }
    const body = {
      model: modelName || defaultModel,
      messages,
      temperature: chatTemperatureFor(apiUrl, modelName || defaultModel, 0.4)
    };
    body.max_tokens = limit;
    return body;
  }

  function makeChatRequestBody(modelName, messages, limit = 240, apiUrl = llm.apiUrl) {
    const settings = { ...normalizedLLMSettings(), apiUrl, model: modelName };
    llmRuntime.requireCapability(settings, 'text');
    return llmRuntime.applyParameters(makeBaseTestRequestBody(modelName, messages, limit, apiUrl), settings).payload;
  }

  function chatRequestHeaders(apiUrl, apiKey, modelName = llm.model, workspaceId = llm.catalogWorkspaceId) {
    const normalized = normalizeChatUrl(apiUrl, modelName);
    if (isOllamaApi(normalized)) return { 'Content-Type': 'application/json' };
    if (isAnthropicChatApi(normalized, modelName)) return llmProtocol.messagesHeaders(normalized, apiKey, modelName, { browser: true, workspaceId });
    return {
      'Content-Type': 'application/json',
      ...openRouterHeaders(normalizeChatUrl(normalized, '')),
      Authorization: `Bearer ${apiKey}`
    };
  }

  function chooseSetupLlmMode(mode) {
    if (mode === setupLlmMode.value) return;
    llmModeDrafts.set(setupLlmMode.value, JSON.parse(JSON.stringify(llm)));
    setupLlmMode.value = mode;
    if (llmModeDrafts.has(mode)) {
      Object.assign(llm, llmModeDrafts.get(mode));
    } else if (mode === 'site') {
      Object.assign(llm, { apiUrl: officialChatUrl(), apiKey: OFFICIAL_SESSION_MARKER, model: '', useProxy: false, catalogWorkspaceId: '' });
    } else if (mode === 'ollama') {
      applyPreset('ollama');
    } else {
      applySetupCloudProvider(setupCloudProvider.value);
    }
    cancelModelCatalog();
    modelCatalog.models = [];
    queueModelCatalogRefresh();
    if (mode === 'site' && modelCatalogReady) void syncModelCatalog(false);
    return;
  }

  function applySetupCloudProvider(provider) {
    setupCloudProvider.value = provider;
    applyPreset(provider);
  }

  // Selecting the current preset again restores its endpoint after manual edits.
  function selectProviderPreset(key) {
    const selected = key || llmProviderKey.value;
    if (selected === 'aliyun') applyAliyunPreset('cn');
    else if (selected === 'deepseek' || selected === 'openai') applySetupCloudProvider(selected === 'openai' ? 'openaiChat' : selected);
  }

  function applyAdvancedLlmPreset(value) {
    const [group, name] = String(value || '').split(':');
    if (!name) return;
    if (group === 'aliyun') applyAliyunPreset(name);
    else if (group === 'mimo') applyMimoPreset(name);
    else applyPreset(name);
    setupLlmMode.value = isOllamaApi(llm.apiUrl) ? 'ollama' : 'cloud';
  }

  function safeModelOrigin(value) { try { return new URL(value).origin; } catch (_) { return ''; } }
  watch(() => llm.apiUrl, (value, previous) => {
    if (!modelCatalogReady) return;
    if (safeModelOrigin(value) !== safeModelOrigin(previous)) { llm.apiKey = ''; llm.catalogWorkspaceId = ''; }
    cancelModelCatalog(); modelCatalog.models = []; modelCatalog.updatedAt = ''; modelCatalog.error = '';
    queueModelCatalogRefresh();
  }, { flush: 'sync' });
  watch(() => llm.apiKey, () => {
    if (!modelCatalogReady) return;
    clearTimeout(modelCatalogTimer);
    cancelModelCatalog(); modelCatalog.models = []; modelCatalog.updatedAt = ''; modelCatalog.error = '';
    modelCatalog.message = '完成密钥输入后会更新模型列表。';
  }, { flush: 'sync' });
  watch(() => llm.catalogWorkspaceId, () => { if (modelCatalogReady) { cancelModelCatalog(); modelCatalog.models = []; queueModelCatalogRefresh(); } }, { flush: 'sync' });

  function applyPreset(name) {
    const preset = LLM_PRESETS[name];
    if (!preset) return;
    if (new URL(preset.apiUrl).origin !== safeModelOrigin(llm.apiUrl)) llm.apiKey = '';
    llm.apiUrl = preset.apiUrl;
    llm.model = preset.model;
    if ('apiKey' in preset) llm.apiKey = preset.apiKey;
    if ('useProxy' in preset) llm.useProxy = Boolean(preset.useProxy);
  }

  function applyAliyunPreset(name) {
    const preset = ALIYUN_LLM_PRESETS[name];
    if (!preset) return;
    if (new URL(preset.apiUrl).origin !== safeModelOrigin(llm.apiUrl)) llm.apiKey = '';
    llm.apiUrl = preset.apiUrl;
    llm.model = preset.model;
  }

  function applyMimoPreset(name) {
    const preset = MIMO_LLM_PRESETS[name];
    if (!preset) return;
    if (new URL(preset.apiUrl).origin !== safeModelOrigin(llm.apiUrl)) llm.apiKey = '';
    llm.apiUrl = preset.apiUrl;
    llm.model = preset.model;
  }

  function normalizedLLMSettings() {
    if (setupLlmMode.value === 'site') {
      if (!officialSupply.dashboard) throw new Error(modelCatalog.error || '请等待站内模型加载完成，或点击刷新模型。');
      return { ...officialRoomSettings(llm, officialSupply.dashboard), needsApiKey: false };
    }
    const apiUrl = isOllamaApi(llm.apiUrl)
      ? normalizeOllamaUrl(llm.apiUrl)
      : String(llm.apiUrl || '').trim();
    const modelName = String(llm.model || '').trim() || (isOllamaApi(apiUrl) ? 'qwen2.5:7b' : '');
    const needsApiKey = llmNeedsApiKey(apiUrl);
    const runtimeConfig = llmRuntime.normalizeRuntime(llm.runtimeConfig);
    const scope = llmRuntime.scopes({ apiUrl, model: modelName }).model;
    if (scope && selectedModelDeclaration.value) runtimeConfig.declarations[scope] = llmRuntime.normalizeCapabilities(selectedModelDeclaration.value);
    return {
      apiUrl,
      apiKey: needsApiKey ? String(llm.apiKey || '').trim() : '',
      model: modelName,
      useProxy: needsApiKey ? Boolean(llm.useProxy) : false,
      deepseekApps: Boolean(llm.deepseekApps),
      visionMode: ['auto', 'llm', 'mcp'].includes(llm.visionMode) ? llm.visionMode : 'auto',
      systemPrompt: String(llm.systemPrompt || '').trim(),
      catalogWorkspaceId: String(llm.catalogWorkspaceId || '').trim(),
      runtimeConfig,
      needsApiKey
    };
  }

  function saveLLM(showDialog = true) {
    let settings;
    try { settings = normalizedLLMSettings(); llmRuntime.resolveParameters(settings); }
    catch (error) { showToast(error.message, 'error'); return false; }
    try {
      const endpoint = new URL(settings.apiUrl);
      if (!['http:', 'https:'].includes(endpoint.protocol) || !settings.model) throw new Error();
    } catch (_) {
      showToast('请填写有效的 HTTP(S) API 端点和模型名称', 'error');
      return false;
    }
    llm.apiUrl = settings.apiUrl;
    llm.model = settings.model;
    llm.useProxy = settings.useProxy;
    llm.apiKey = settings.apiKey;
    if (!persistSettings('roomLLMSettings', {
      ...readJson('roomLLMSettings', {}),
      apiUrl: settings.apiUrl,
      apiKey: settings.apiKey,
      model: settings.model,
      useProxy: settings.useProxy,
      deepseekApps: settings.deepseekApps,
      visionMode: settings.visionMode,
      systemPrompt: settings.systemPrompt,
      catalogWorkspaceId: settings.catalogWorkspaceId,
      runtimeConfig: settings.runtimeConfig
    }, 'LLM 设置')) return false;
    llm.runtimeConfig = settings.runtimeConfig;
    rememberSaved('llm');
    queueModelCatalogRefresh();
    const ready = !settings.needsApiKey || Boolean(settings.apiKey);
    if (showDialog) {
      openTestDialog(
        'llm',
        ready ? 'success' : 'warning',
        'LLM 设置已保存',
        ready ? (isOfficialRoomApi(settings.apiUrl) ? '站内直供已保存，使用当前登录账号及网站统一余额。' : settings.needsApiKey ? 'LLM API 设置已保存到当前浏览器。' : 'Ollama 本机设置已保存，无需 API Key。') : 'LLM API 设置已保存，但还没有填写 API Key。',
        `端点：${settings.apiUrl || '未填写'}\n模型：${settings.model || '未填写'}\n请求方式：${settings.useProxy ? '服务器受限代理' : '浏览器直连'}\n图片理解策略：${settings.visionMode || 'auto'}`
      );
    }
    showToast('LLM API 设置已保存');
    return true;
  }

  async function testLLM() {
    if (connectionCheck.status === 'loading') return;
    let settings;
    try { settings = normalizedLLMSettings(); llmRuntime.resolveParameters(settings); llmRuntime.requireCapability(settings, 'text'); }
    catch (error) { openTestDialog('llm', 'error', 'LLM 连接测试', error.message); return; }
    connectionCheck.snapshot = sectionSnapshot('llm');
    connectionCheck.status = 'error';
    try {
      if (!['http:', 'https:'].includes(new URL(settings.apiUrl).protocol) || !settings.model) throw new Error();
    } catch (_) {
      openTestDialog('llm', 'error', 'LLM 连接测试', '请填写有效的 API 端点和模型名称。');
      return;
    }
    if (settings.needsApiKey && !settings.apiKey) {
      openTestDialog('llm', 'error', 'LLM 连接测试', '请先填写 LLM API Key。', 'API Key 只保存在当前浏览器，用于直接请求你选择的模型供应商。');
      showToast('请先填写 LLM API Key', 'error');
      return;
    }
    const useDeepseek = deepseek.supported(settings) && (!isOfficialRoomApi(settings.apiUrl) || officialSelectedModel.value?.capabilities?.apps);
    const requestUrl = useDeepseek ? deepseek.endpoint(settings) : settings.useProxy ? apiUrl('/api/chat') : normalizeChatUrl(settings.apiUrl, settings.model);
    const requestFetch = settings.useProxy
      ? (options) => apiFetch('/api/chat', options)
      : (options) => fetchWithLocalOllamaGuidance(requestUrl, options);
    openTestDialog('llm', 'loading', 'LLM 连接测试', settings.useProxy ? '正在通过站内受限代理请求模型供应商...' : '正在请求模型供应商...', `${requestUrl}\n模型：${settings.model || '未填写'}`);
    connectionCheck.status = 'loading';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = useDeepseek ? await deepseekRequest(settings, '/chat/completions', { signal: controller.signal, body: { ...deepseek.buildRequest({ settings, message: '请只回复：连接成功', stream: false, features: { readUrl: false } }), max_tokens: 120 } }) : await requestFetch({
        method: 'POST',
        signal: controller.signal,
        headers: settings.useProxy ? { 'Content-Type': 'application/json' } : chatRequestHeaders(settings.apiUrl, settings.apiKey, settings.model, settings.catalogWorkspaceId),
        body: JSON.stringify(settings.useProxy
          ? { message: '请用一句话回复连接测试。', apiKey: settings.apiKey, apiUrl: settings.apiUrl, model: settings.model, workspaceId: settings.catalogWorkspaceId, runtimeConfig: llmRuntime.transportRuntime(settings) }
          : isOfficialRoomApi(settings.apiUrl) ? officialRoomRequestBody({ model: settings.model, messages: [{ role: 'user', content: '请只回复：连接成功' }], max_tokens: Math.min(120, officialSelectedModel.value.max_output_tokens) }, officialSelectedModel.value)
            : makeChatRequestBody(settings.model, [{ role: 'user', content: '请用一句话回复连接测试。' }], 120, settings.apiUrl))
      });
      const raw = await response.json().catch(() => ({}));
      const data = settings.useProxy ? raw.data || raw : raw;
      if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
      if (!settings.useProxy && isAnthropicChatApi(settings.apiUrl, settings.model)) llmProtocol.checkStatus(data);
      const reply = pickReply(data);
      connectionCheck.status = reply ? 'success' : 'warning';
      openTestDialog(
        'llm',
        reply ? 'success' : 'warning',
        'LLM 连接测试',
        reply ? '连接成功，模型已返回文本。' : '连接成功，但没有解析到文本内容。',
        reply ? `模型：${data.model || settings.model || '未知'}\n回复：${reply.slice(0, 300)}` : JSON.stringify(data).slice(0, 500)
      );
      showToast(reply ? 'LLM 连接测试成功' : 'LLM 已响应，但未返回文本', reply ? 'success' : 'error');
    } catch (error) {
      connectionCheck.status = 'error';
      const corsHint = isOfficialRoomApi(settings.apiUrl) ? '请检查登录状态和网站余额；可前往「支付中心」充值并查看模型、用量和订单。' : settings.needsApiKey
        ? '如果浏览器控制台显示 CORS，说明该供应商不允许浏览器直连，需要改用受限后端桥接。'
        : `请允许浏览器访问本地网络。Windows PowerShell 运行：\n${ollamaRepairCommand.value}\n\n然后从任务栏完全退出并重新打开 Ollama。`;
      openTestDialog('llm', 'error', 'LLM 连接测试', '连接失败。', `${error.message}\n\n${corsHint}`);
      showToast(`LLM 测试失败：${error.message}`, 'error');
    } finally {
      clearTimeout(timeout);
    }
  }

  function restore() {
    Object.assign(llm, { apiUrl: '', apiKey: '', model: '', useProxy: false, deepseekApps: false, visionMode: 'auto', systemPrompt: '', catalogWorkspaceId: '', runtimeConfig: {}, ...readJson('roomLLMSettings', {}) });
    if (isOllamaApi(llm.apiUrl)) {
      llm.apiUrl = normalizeOllamaUrl(llm.apiUrl);
      llm.useProxy = false;
      if (!llm.model) llm.model = 'qwen2.5:7b';
    }
    setupLlmMode.value = isOfficialRoomApi(llm.apiUrl) ? 'site' : isOllamaApi(llm.apiUrl) ? 'ollama' : 'cloud';
    llmModeDrafts.clear();
    const activePreset = BEGINNER_LLM_PROVIDERS.find(({ value }) => {
      const preset = LLM_PRESETS[value];
      return preset && detectLLMProvider(preset.apiUrl, preset.model) === llmProviderKey.value;
    });
    if (activePreset) setupCloudProvider.value = activePreset.value;
  }

  function start() {
    if (modelCatalogReady) return;
    modelCatalogReady = true;
    // Saved settings can use the scoped cache right away. Only edits need debouncing.
    void syncModelCatalog(false);
  }

  onBeforeUnmount(() => {
    modelCatalogReady = false;
    clearTimeout(modelCatalogTimer);
    cancelModelCatalog();
  });

  return {
    llm, connectionCheck, llmSetupReady, connectionStatusText, showOllamaRepairAction,
    copyOllamaRepairCommand, saveLLM, setupLlmMode, officialSupply, queueModelCatalogRefresh,
    applyPreset, testedConnectionStatus, restore, start,
    panel: {
      setupLlmMode, chooseSetupLlmMode, officialSupply, officialMoney, officialSelectedModel,
      modelCatalog, llmProviderKey, selectProviderPreset, applyAdvancedLlmPreset, LLM_PRESETS,
      ALIYUN_LLM_PRESETS, MIMO_LLM_PRESETS, queueModelCatalogRefresh, llm, showLlmKey,
      syncModelCatalog, syncedModelOptions, syncedModelSelectValue, copyOllamaRepairCommand,
      applySyncedModelById, recommendedModelText, recommendedModelOption, applyRecommendedModel,
      selectedModelDeclaration, testedConnectionStatus, connectionStatusText, connectionCheck, testLLM
    }
  };
}
