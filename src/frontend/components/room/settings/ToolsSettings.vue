<script setup>
import TsButton from '../../TsButton.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  mcp, applyMcpProvider, testMCPWithDialog
} = useSettingsPanel('mcp');
</script>

<template>
  <article
    id="room-mcp-settings"
    class="room-settings-card"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="grid" :size="23"
      /></span>
      <div>
        <h2>工具与扩展<span class="settings-badge">进阶</span></h2>
        <p>有搜索、图片理解或生成需求时，再开启外部工具。</p>
      </div>
    </div>
    <div class="form-grid">
      <label class="settings-toggle-row"
        ><span
          ><strong>允许模型调用 MCP 工具</strong
          ><small>只连接你信任的工具服务。</small></span
        ><input
          v-model="mcp.enabled"
          type="checkbox"
          role="switch"
          aria-label="允许模型调用 MCP 工具"
      /></label>
      <label
        >提供商
        <select
          v-model="mcp.provider"
          @change="applyMcpProvider(mcp.provider)"
        >
          <option value="custom">自定义 MCP</option>
          <option value="minimax-global">MiniMax MCP JS - Global</option>
          <option value="minimax-mainland">
            MiniMax MCP JS - Mainland
          </option>
          <option value="minimax-token-plan">
            MiniMax Token Plan MCP
          </option>
        </select>
      </label>
      <label>
        连接协议
        <select v-model="mcp.transport" :disabled="mcp.endpoint === '/api/mcp/token-plan'">
          <option value="rest">REST 桥接（兼容原设置）</option>
          <option value="streamable-http">MCP Streamable HTTP</option>
        </select>
      </label>
      <label
        >MCP HTTP 端点<input autocomplete="off" name="room-setting-mcp-endpoint"
          v-model="mcp.endpoint"
          type="text"
          placeholder="https://example.com/mcp"
      /></label>
      <label
        >鉴权头<input autocomplete="off" name="room-setting-mcp-authheader"
          v-model="mcp.authHeader"
          type="text"
          placeholder="Authorization"
      /></label>
      <label
        >访问密钥<input autocomplete="off" name="room-setting-mcp-apikey" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true"
          v-model="mcp.apiKey"
          type="password"
          placeholder="Bearer ..."
      /></label>
      <p class="field-hint warning-text">
        密钥保存在当前浏览器，调用时用于连接所选工具服务。
      </p>
      <template v-if="mcp.provider.startsWith('minimax')">
        <label
          >MiniMax API Host<input autocomplete="off" name="room-setting-mcp-apihost"
            v-model="mcp.apiHost"
            type="text"
            placeholder="https://api.minimaxi.chat"
        /></label>
        <label
          >输出目录 / Base Path<input autocomplete="off" name="room-setting-mcp-basepath"
            v-model="mcp.basePath"
            type="text"
            placeholder="可选，留空由 MCP 服务决定"
        /></label>
        <label
          >资源模式
          <select v-model="mcp.resourceMode">
            <option value="url">url</option>
            <option value="local">local</option>
          </select>
        </label>
      </template>
      <label
        >工具白名单<input autocomplete="off" name="room-setting-mcp-toolallowlist"
          v-model="mcp.toolAllowlist"
          type="text"
          placeholder="留空启用搜索与图片理解，或用逗号限定工具名"
      /></label>
      <p class="field-hint">
        已启用的搜索与当前图片理解支持模型自主调用，每轮最多 3 次模型请求、4 次工具执行。
        自定义服务可选 Streamable HTTP，支持初始化、会话头及 JSON/SSE 响应；需要服务允许浏览器 CORS。本机 HTTP 支持 localhost 或 127.0.0.1 的 8790、11434 端口，其他端点请使用 HTTPS。
        REST 桥接保留原 meta.auth 格式；Token Plan 使用本站受限桥接 /api/mcp/token-plan。
        工具失败不会当作成功结果，回复不会在工具调用阶段提前保存。

      </p>
      <div v-if="mcp.tools.length" class="mcp-tool-list">
        <span v-for="tool in mcp.tools" :key="tool.name" class="chip">{{
          tool.name
        }}</span>
      </div>
      <div class="button-row">
        <TsButton variant="secondary"
          class="ghost-btn"
          type="button"
          @click="testMCPWithDialog"
        >
          测试并发现工具
        </TsButton>
      </div>
    </div>
  </article>
</template>
