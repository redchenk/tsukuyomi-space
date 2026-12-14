import { readJson } from '../../../services/room/roomStorage';
import { callRoomMcp, validateMcpEndpoint } from '../../../services/room/roomMcp.mjs';
import { reactive } from 'vue';
import { authFetch } from '../../../api/client';

export function useToolsSettings({ showToast, persistSettings, rememberSaved, openTestDialog }) {
  const MINIMAX_MCP_TOOLS = 'text_to_audio,list_voices,voice_clone,voice_design,music_generation,generate_video,image_to_video,query_video_generation,text_to_image';
  const MINIMAX_TOKEN_PLAN_TOOLS = 'web_search,understand_image';
  const mcp = reactive({
    enabled: false,
    provider: 'custom',
    transport: 'rest',
    endpoint: '',
    apiKey: '',
    authHeader: 'Authorization',
    apiHost: 'https://api.minimaxi.chat',
    basePath: '',
    resourceMode: 'url',
    toolAllowlist: '',
    tools: []
  });
  const initialMcpSettings = { ...mcp };

  function applyMcpProvider(provider) {
    mcp.provider = provider;
    if (provider === 'minimax-global') {
      mcp.enabled = true;
      mcp.authHeader = 'Authorization';
      mcp.apiHost = 'https://api.minimaxi.chat';
      mcp.resourceMode = 'url';
      mcp.toolAllowlist = mcp.toolAllowlist || MINIMAX_MCP_TOOLS;
      showToast('已应用 MiniMax Global MCP 预设，请填写你的 MCP REST 端点和 MiniMax API Key');
    } else if (provider === 'minimax-mainland') {
      mcp.enabled = true;
      mcp.authHeader = 'Authorization';
      mcp.apiHost = 'https://api.minimax.chat';
      mcp.resourceMode = 'url';
      mcp.toolAllowlist = mcp.toolAllowlist || MINIMAX_MCP_TOOLS;
      showToast('已应用 MiniMax Mainland MCP 预设，请填写你的 MCP REST 端点和 MiniMax API Key');
    } else if (provider === 'minimax-token-plan') {
      mcp.enabled = true;
      mcp.authHeader = 'Authorization';
      mcp.endpoint = '/api/mcp/token-plan';
      mcp.apiHost = 'https://api.minimaxi.com';
      mcp.resourceMode = 'url';
      mcp.toolAllowlist = MINIMAX_TOKEN_PLAN_TOOLS;
      showToast('已应用 MiniMax Token Plan MCP 站内桥接预设');
    }
  }

  async function callMcp(method, params = {}) {
    return callRoomMcp(mcp, method, params, { request: mcp.endpoint === '/api/mcp/token-plan' ? authFetch : fetch });
  }

  function saveMCP(showDialog = true) {
    const endpoint = String(mcp.endpoint || '').trim();
    if (mcp.enabled) {
      try {
        if (!endpoint) throw new Error();
        validateMcpEndpoint(endpoint);
      } catch (error) {
        showToast(error.code === 'MCP_CSP' ? error.message : '请填写有效的 MCP 端点，或关闭 MCP', 'error');
        return false;
      }
    }
    const toolAllowlist = String(mcp.toolAllowlist || '').trim();
    if (!persistSettings('roomMCPSettings', {
      enabled: Boolean(mcp.enabled),
      provider: String(mcp.provider || 'custom'),
      transport: mcp.transport === 'streamable-http' ? 'streamable-http' : 'rest',
      endpoint,
      apiKey: String(mcp.apiKey || '').trim(),
      authHeader: String(mcp.authHeader || 'Authorization').trim() || 'Authorization',
      apiHost: String(mcp.apiHost || '').trim(),
      basePath: String(mcp.basePath || '').trim(),
      resourceMode: String(mcp.resourceMode || 'url').trim() || 'url',
      toolAllowlist,
      tools: Array.isArray(mcp.tools) ? mcp.tools : []
    }, 'MCP 设置')) return false;
    rememberSaved('mcp');
    if (showDialog) openTestDialog(
      'mcp',
      mcp.enabled && endpoint ? 'success' : 'warning',
      'MCP 设置已保存',
      mcp.enabled
        ? (endpoint ? 'MCP 设置已保存并启用。' : 'MCP 已启用并保存，但还没有填写端点。')
        : 'MCP 设置已保存，当前未启用。',
      `Provider：${mcp.provider || 'custom'}\n端点：${endpoint || '未填写'}\n认证头：${String(mcp.authHeader || 'Authorization').trim() || 'Authorization'}\n工具白名单：${toolAllowlist || '仅搜索与当前图片理解'}\n已发现工具：${Array.isArray(mcp.tools) ? mcp.tools.length : 0}`
    );
    showToast(mcp.enabled ? 'MCP 设置已保存并启用' : 'MCP 设置已保存（当前未启用）');
    return true;
  }

  async function testMCPWithDialog() {
    if (!saveMCP(false)) return;
    openTestDialog(
      'mcp',
      'loading',
      'MCP 工具测试',
      '正在请求 MCP tools/list...',
      `端点：${mcp.endpoint || '未填写'}\nProvider：${mcp.provider || 'custom'}\n启用状态：${mcp.enabled ? '已启用' : '未启用'}`
    );
    try {
      const result = await callMcp('tools/list');
      const tools = Array.isArray(result.tools) ? result.tools : [];
      mcp.tools = tools.map((tool) => ({
        name: tool.name,
        description: tool.description || '',
        inputSchema: tool.inputSchema || tool.input_schema || { type: 'object', properties: {} }
      })).filter((tool) => tool.name);
      if (!saveMCP(false)) return;
      openTestDialog(
        'mcp',
        mcp.tools.length ? 'success' : 'warning',
        'MCP 工具测试',
        mcp.tools.length ? `连接成功，发现 ${mcp.tools.length} 个工具。` : 'MCP 已响应，但未发现可用工具。',
        mcp.tools.length
          ? mcp.tools.map((tool, index) => `${index + 1}. ${tool.name}${tool.description ? ` - ${tool.description}` : ''}`).join('\n')
          : JSON.stringify(result, null, 2).slice(0, 800)
      );
      showToast(mcp.tools.length ? `MCP 已连接，发现 ${mcp.tools.length} 个工具` : 'MCP 已连接，但未发现工具');
    } catch (error) {
      openTestDialog(
        'mcp',
        'error',
        'MCP 工具测试',
        'MCP 测试失败。',
        `${error.message}\n\n请确认 MCP 端点可访问、支持 JSON-RPC tools/list，并且如果由浏览器直连则需要允许 CORS。`
      );
      showToast(`MCP 测试失败：${error.message}`, 'error');
    }
  }

  function restore() {
    Object.assign(mcp, { ...initialMcpSettings, ...readJson('roomMCPSettings', {}) });
    if (!Array.isArray(mcp.tools)) mcp.tools = [];
  }

  return {
    mcp, saveMCP, restore,
    panel: {
      mcp, applyMcpProvider, testMCPWithDialog
    }
  };
}
