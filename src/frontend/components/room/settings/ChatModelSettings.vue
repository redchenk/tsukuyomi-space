<script setup>
import { translateFeedback } from '../../../i18n/runtime';
import TsButtonLink from '../../TsButtonLink.vue';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsButton from '../../TsButton.vue';
import TsToggle from '../../TsToggle.vue';
import DeepseekTariff from '../../DeepseekTariff.vue';
import RoomModelRuntimePanel from '../RoomModelRuntimePanel.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  setupLlmMode, chooseSetupLlmMode, guidedSetup, setupStep, needsSiteLogin, hasUnsavedSettings, officialSupply, officialMoney,
  officialSelectedModel, emit, modelCatalog, llmProviderKey, selectProviderPreset,
  applyAdvancedLlmPreset, LLM_PRESETS, ALIYUN_LLM_PRESETS, MIMO_LLM_PRESETS,
  queueModelCatalogRefresh, llm, showLlmKey, syncModelCatalog, syncedModelOptions,
  syncedModelSelectValue, copyOllamaRepairCommand, applySyncedModelById,
  recommendedModelText, recommendedModelOption, applyRecommendedModel, selectedModelDeclaration,
  testedConnectionStatus, connectionStatusText, connectionCheck, testLLM
} = useSettingsPanel('llm');
</script>

<template>
  <article
    id="room-llm-settings"
    class="room-settings-card"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="message" :size="23"
      /></span>
      <div>
        <h2>聊天模型<span class="settings-badge">必需</span></h2>
        <p>连接一个模型，让八千代开始回应你。</p>
      </div>
    </div>
    <div v-show="!guidedSetup || setupStep === 1" class="settings-mode-grid">
      <label class="settings-mode" :class="{ selected: setupLlmMode === 'site' }">
        <TsIcon name="moon" :size="26" /><span><strong>站内直供</strong><small>账号直接使用 · 统一余额计费</small></span>
        <input type="radio" name="settings-llm-mode" :checked="setupLlmMode === 'site'" @change="chooseSetupLlmMode('site')" />
      </label>
      <label
        class="settings-mode"
        :class="{ selected: setupLlmMode === 'cloud' }"
        ><TsIcon name="cloud" :size="26" /><span
          ><strong>云端 API</strong
          ><small>无需安装 · 使用服务商密钥</small></span
        ><input
          type="radio"
          name="settings-llm-mode"
          :checked="setupLlmMode === 'cloud'"
          @change="chooseSetupLlmMode('cloud')"
      /></label>
      <label
        class="settings-mode"
        :class="{ selected: setupLlmMode === 'ollama' }"
        ><TsIcon name="layers" :size="26" /><span
          ><strong>本机 Ollama</strong
          ><small>已安装本机模型 · 无需密钥</small></span
        ><input
          type="radio"
          name="settings-llm-mode"
          :checked="setupLlmMode === 'ollama'"
          @change="chooseSetupLlmMode('ollama')"
      /></label>
    </div>
    <div v-if="needsSiteLogin" v-show="setupStep === 2" class="settings-note settings-official-supply">
      <TsIcon name="shield" :size="19" />
      <div>
        <strong>用月读空间账号直接聊天</strong>
        <p>登录后读取可用模型，使用网站现有余额；无需购买或填写服务商密钥。</p>
        <p v-if="hasUnsavedSettings">将在新标签页登录，保留此页未保存的修改。</p>
      </div>
    </div>
    <div v-else v-show="!guidedSetup || setupStep === 2">
    <div v-if="setupLlmMode === 'site'" class="settings-note settings-official-supply">
      <TsIcon name="shield" :size="19" />
      <div>
        <strong>用月读空间账号直接聊天</strong>
        <p v-if="officialSupply.dashboard">
          {{ officialSupply.dashboard.me.nickname }} · {{ officialSupply.dashboard.me.unlimited ? '超级管理员不限额度' : `可用余额 ¥${officialMoney(officialSupply.dashboard.wallet.available_atoms).toFixed(2)}` }}
        </p>
        <p v-else>登录后读取可用模型，使用网站现有余额；无需购买或填写服务商密钥。</p>
        <p v-if="officialSelectedModel?.price">
          每百万 Token：输入 ¥{{ officialMoney(officialSelectedModel.price.rates_per_million_money_atoms.input_uncached) }}，缓存输入 ¥{{ officialMoney(officialSelectedModel.price.rates_per_million_money_atoms.input_cached) }}，输出 ¥{{ officialMoney(officialSelectedModel.price.rates_per_million_money_atoms.output) }}。按实际用量结算，测试连接也会产生用量。
        </p>
        <p v-if="officialSelectedModel">单次输出上限 {{ officialSelectedModel.max_output_tokens }} Token；{{ officialSelectedModel.capabilities?.vision ? '支持文字、图片与工具调用。图片会自动压缩，按实际 Token 用量计费。' : '支持文字聊天和工具调用；图片请配合 MCP 识图。' }}</p>
        <DeepseekTariff v-if="officialSelectedModel" :model="officialSelectedModel" />
        <div class="settings-official-links">
          <TsButtonLink variant="secondary" class="ghost-btn compact" href="/payments" @click.prevent="emit('go', '/payments')">支付中心</TsButtonLink>
          <TsButtonLink variant="secondary" v-if="!officialSupply.dashboard && !modelCatalog.loading" class="ghost-btn compact" href="/login?redirect=%2Froom%2Fsettings">登录账号</TsButtonLink>
        </div>
      </div>
    </div>
    <div v-if="setupLlmMode === 'cloud'" class="settings-field ui-field-group">
      <div class="settings-field-title">
        <span>服务商</span><small>选择后自动填写接口地址</small>
      </div>
      <ToggleGroupRoot class="settings-providers" type="single" aria-label="服务商"
        :model-value="llmProviderKey" @update:model-value="selectProviderPreset">
        <ToggleGroupItem v-for="provider in ['deepseek', 'openai', 'aliyun']" :key="provider" :value="provider"
          class="ghost-btn" data-ui="secondary" :class="{ selected: llmProviderKey === provider }">
          {{ provider === 'deepseek' ? 'DeepSeek' : provider === 'openai' ? 'OpenAI' : '阿里云百炼' }}
          <TsIcon v-if="llmProviderKey === provider" name="check" :size="16" />
        </ToggleGroupItem>
        <select class="ui-field"
          aria-label="更多服务商"
          :value="''"
          @change="applyAdvancedLlmPreset($event.target.value)"
        >
          <option value="">更多服务商</option>
          <optgroup label="服务商">
            <option
              v-for="(preset, name) in LLM_PRESETS"
              :key="name"
              :value="`llm:${name}`"
            >
              {{ preset.label }}
            </option>
          </optgroup>
          <optgroup label="阿里云百炼">
            <option
              v-for="(preset, name) in ALIYUN_LLM_PRESETS"
              :key="name"
              :value="`aliyun:${name}`"
            >
              {{ preset.label }}
            </option>
          </optgroup>
          <optgroup label="Xiaomi MiMo">
            <option
              v-for="(preset, name) in MIMO_LLM_PRESETS"
              :key="name"
              :value="`mimo:${name}`"
            >
              {{ preset.label }}
            </option>
          </optgroup>
        </select>
      </ToggleGroupRoot>
    </div>
    <div v-if="setupLlmMode === 'cloud'" class="settings-field ui-field-group">
      <label for="settings-llm-key"
        >API 密钥 <small>API Key</small></label
      >
      <div class="settings-secret">
        <TsIcon name="lock" :size="18" /><input name="room-setting-llm-apikey" autocapitalize="off" autocorrect="off" data-form-type="other" data-lpignore="true" data-1p-ignore="true"
          @change="queueModelCatalogRefresh"
          id="settings-llm-key"
          v-model="llm.apiKey"
          :type="showLlmKey ? 'text' : 'password'"
          autocomplete="off"
          spellcheck="false"
          placeholder="粘贴服务商提供的密钥"
        /><TsToggle variant="secondary"
          type="button"
          class="ghost-btn"
          :aria-label="showLlmKey ? '隐藏 API 密钥' : '显示 API 密钥'"
          v-model:pressed="showLlmKey"
        >
          <TsIcon :name="showLlmKey ? 'eyeOff' : 'eye'" :size="18" />
        </TsToggle>
      </div>
      <p class="field-hint">
        <TsIcon
          name="shield"
          :size="14"
        />密钥保存在当前浏览器，调用时发送给所选服务。
      </p>
    </div>
    <div class="settings-field ui-field-group">
      <div class="settings-field-title">
        <label for="settings-llm-model">模型 <small>Model</small></label
        ><TsButton variant="secondary"
          class="ghost-btn settings-text-btn"
          type="button"
          :disabled="modelCatalog.loading"
          @click="syncModelCatalog"
        >
          <TsIcon name="refresh" :size="15" />{{
            modelCatalog.loading ? '刷新中…' : '刷新模型'
          }}
        </TsButton>
      </div>
      <select class="ui-field" v-if="setupLlmMode === 'site'" id="settings-llm-model" v-model="llm.model" :disabled="modelCatalog.loading || !modelCatalog.models.length">
        <option value="">{{ modelCatalog.loading ? '正在加载站内模型…' : '请选择站内模型' }}</option>
        <option v-for="option in modelCatalog.models" :key="option.id" :value="option.id">{{ option.label }}</option>
      </select>
      <input class="ui-field" v-else autocomplete="off" name="room-setting-llm-model"
        id="settings-llm-model"
        v-model="llm.model"
        type="text"
        list="llmSyncedModels"
        spellcheck="false"
        placeholder="输入完整模型名称"
      /><datalist id="llmSyncedModels">
        <option
          v-for="option in syncedModelOptions"
          :key="`${option.source}-${option.id}`"
          :value="syncedModelSelectValue(option)"
        >
          {{ option.label }}
        </option>
      </datalist>
      <p class="field-hint">
        {{
          setupLlmMode === 'site' ? '选择站内已开放的模型，保存后返回房间即可使用。' : setupLlmMode === 'ollama'
            ? '填写当前设备中已下载的模型名称。'
            : '选择服务商提供的模型，或粘贴完整模型名称。'
        }}
      </p>
      <p v-if="modelCatalog.message" class="field-hint" role="status">{{ translateFeedback(modelCatalog.message) }}</p>
      <p v-if="modelCatalog.error" class="field-hint error" role="alert">
        {{ translateFeedback(modelCatalog.error) }}
      </p>
    </div>
    <div v-if="setupLlmMode === 'ollama'" class="settings-note">
      <TsIcon name="info" :size="19" />
      <div>
        <strong>在访问设备上运行 Ollama</strong>
        <p>
          手机上的 localhost
          指手机本身。连接电脑模型时，请在高级设置填写可访问的地址，并允许本站跨域访问。
        </p>
        <TsButton variant="secondary"
          class="ghost-btn compact"
          type="button"
          @click="copyOllamaRepairCommand"
        >
          复制 Windows 配置命令
        </TsButton>
      </div>
    </div>
    <details class="settings-disclosure">
      <summary>
        <TsIcon name="sliders" :size="18" /><span
          ><strong>高级连接设置</strong
          ><small>API 端点 · 图片理解 · 代理 · 补充指令</small></span
        ><TsIcon name="chevronDown" :size="17" />
      </summary>
      <div class="settings-disclosure-body form-grid">
        <label
          >API 端点<input name="room-setting-llm-apiurl"
            v-model="llm.apiUrl"
            :readonly="setupLlmMode === 'site'"
            type="url"
            autocomplete="off"
            spellcheck="false"
            placeholder="https://…/chat/completions"
        /></label>
        <label v-if="llmProviderKey === 'aliyun'">模型列表工作空间 ID（北京 / 美国地域）
          <input v-model="llm.catalogWorkspaceId" autocomplete="off" name="room-model-catalog-workspace" spellcheck="false" placeholder="百炼控制台中的工作空间 ID" />
        </label>
        <label v-else-if="llmProviderKey === 'anthropic'">Anthropic 工作区 ID（可选，密钥未绑定工作区时填写）
          <input v-model="llm.catalogWorkspaceId" autocomplete="off" name="room-model-catalog-workspace" spellcheck="false" placeholder="wrkspc_…" />
        </label>
        <label v-if="setupLlmMode === 'ollama'"
          >API 密钥（可选）<input name="room-setting-llm-apikey" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true"
            v-model="llm.apiKey"
            type="password"
            autocomplete="off"
            placeholder="本机 Ollama 可留空"
        /></label>
        <label
          >图片理解<select v-model="llm.visionMode">
            <option value="auto">自动识别视觉模型</option>
            <option value="llm">强制发送给 LLM</option>
            <option value="mcp">使用 MCP understand_image</option>
          </select></label
        >
        <label class="check-row"
          ><input
            v-model="llm.useProxy"
            type="checkbox"
            :disabled="llmProviderKey === 'ollama' || setupLlmMode === 'site'"
          />使用服务器受限代理</label
        >
        <label v-if="setupLlmMode !== 'site' && setupLlmMode !== 'ollama'" class="check-row"><input v-model="llm.deepseekApps" type="checkbox" />自定义网关支持 DeepSeek 应用接口</label>
        <p v-if="llm.deepseekApps && setupLlmMode !== 'site'" class="field-hint">网关须支持 DeepSeek 文件、搜索、OCR 和语音识别接口；自定义网关使用浏览器直连。DeepSeek 官方地址自动启用。</p>
        <p v-if="setupLlmMode === 'site'" class="field-hint">站内直供通过当前网站安全连接，使用登录 Cookie 验证身份。</p>
        <p v-else class="field-hint">
          关闭时由浏览器直连服务商；开启时请求经过本站后端，仅支持已允许的服务商。Ollama
          从当前设备直接连接。
        </p>
        <label
          >对话补充指令<textarea autocomplete="off"
            v-model="llm.systemPrompt"
            placeholder="可选：回复长度、语言或交流偏好"
          ></textarea>
        </label>
        <p class="field-hint">只用于聊天，与日记人设分开保存。</p>
        <label
          >模型目录<select
            :value="llm.model"
            @change="applySyncedModelById($event.target.value)"
          >
            <option value="">选择目录中的模型</option>
            <option
              v-for="option in syncedModelOptions"
              :key="`${option.source}-${option.id}`"
              :value="syncedModelSelectValue(option)"
            >
              {{ option.label }} · {{ option.detail }}
            </option>
          </select></label
        >
        <p v-if="setupLlmMode !== 'site'" class="field-hint">
          目录优先直连当前服务商；跨域受限时经本站只读转发，密钥不保存。缓存有效 6 小时，进入设置自动更新；实际可用性请测试确认。
        </p>
        <div class="model-recommend-card">
          <span>推荐模型</span><strong>{{ recommendedModelText }}</strong
          ><TsButton variant="secondary"
            class="ghost-btn"
            type="button"
            :disabled="!recommendedModelOption"
            @click="applyRecommendedModel"
          >
            应用推荐
          </TsButton>
        </div>
      </div>
    </details>
    <RoomModelRuntimePanel v-if="!guidedSetup" v-model="llm.runtimeConfig" :settings="llm" :declaration="selectedModelDeclaration" />
    </div>
    <div v-if="guidedSetup && setupStep === 3" class="settings-note"><TsIcon name="info" :size="18" /><div><strong>接下来，确认能收到回复</strong><p>当前模型：{{ llm.model }}。测试会调用所选服务，可能产生用量；不会自动发送聊天。</p><p>通过后点击“保存，去说第一句话”。也可以跳过测试，保存后直接尝试聊天。</p><p v-if="testedConnectionStatus === 'error'">请查看测试结果中的原因。可以回到上一步修改信息，或保留设置后稍后重试。</p></div></div>
    <div v-show="!guidedSetup || setupStep === 3" class="settings-test-footer">
      <div class="settings-connection" role="status">
        <span class="settings-status" :class="testedConnectionStatus"
          ><TsIcon
            :name="
              testedConnectionStatus === 'success' ? 'check' : 'info'
            "
            :size="16"
          />{{ $ui(connectionStatusText) }}</span
        ><small>使用当前表单测试，修改后记得保存。</small>
      </div>
      <TsButton variant="secondary"
        class="ghost-btn"
        type="button"
        :disabled="connectionCheck.status === 'loading'"
        @click="testLLM"
      >
        <TsIcon name="play" :size="16" />{{
          testedConnectionStatus === 'loading' ? '测试中…' : '测试连接'
        }}
      </TsButton>
    </div>
  </article>
</template>
