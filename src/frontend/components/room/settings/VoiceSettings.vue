<script setup>
import { isOneclickApiUrl } from '../../../services/room/oneclickTts.mjs';
import fishAudio from '../../../../../shared/fish-audio.cjs';
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui';
import TsButton from '../../TsButton.vue';
import OfficialTtsStatus from '../OfficialTtsStatus.vue';
import TsIcon from '../../TsIcon.vue';
import { useSettingsPanel } from '../../../composables/room/useSettingsPanels';

const {
  tts, selectedOfficialTts, user, ttsSourceGroup, activeSection,
  officialTtsStatus, presetGroup, TTS_PRESETS, ttsPresetKey, applySetupTtsProvider,
  visibleTtsPresets, capacityFor, fishControls, GPT_SOVITS_LANGUAGE_OPTIONS,
  gptSovitsPathWarning, testTTS, officialTtsTesting, saveTTS
} = useSettingsPanel('tts');
</script>

<template>
  <article
    id="room-tts-settings"
    class="room-settings-card"
  >
    <div class="room-card-head">
      <span class="room-card-icon"
        ><TsIcon name="audioLines" :size="23"
      /></span>
      <div>
        <h2>语音与朗读<span class="settings-badge">可选</span></h2>
        <p>让回复拥有声音；关闭语音也能正常聊天。</p>
      </div>
    </div>
    <label class="settings-toggle-row"
      ><span
        ><strong>开启语音合成</strong
        ><small>为八千代的回复播放合成语音。</small></span
      ><input
        v-model="tts.enabled"
        type="checkbox"
        role="switch"
        aria-label="开启语音合成"
        :disabled="tts.provider === 'official' && !tts.enabled && (!selectedOfficialTts.online || !user?.id)"
    /></label>
    <p v-if="tts.enabled && isOneclickApiUrl(tts.apiUrl)" class="field-hint">八千代一键包已自动连接，可以直接朗读。请保持启动器运行。</p>
    <ToggleGroupRoot class="tts-source-tabs" aria-label="语音来源" type="single" :model-value="ttsSourceGroup"
      @update:model-value="value => { if (value !== undefined) ttsSourceGroup = value }">
      <ToggleGroupItem data-ui="choice" :value="source.id" v-for="source in [{ id: 'official', label: '站内直供' }, { id: 'personal', label: '个人 API' }, { id: 'local', label: '本机语音' }]" :key="source.id">{{ $ui(source.label) }}</ToggleGroupItem>
    </ToggleGroupRoot>
    <OfficialTtsStatus v-if="activeSection === 'tts'" :compact="true" :engine="tts.officialEngine" @status="officialTtsStatus = $event" />
    <div class="settings-section-fields">
      <label>语音服务<select name="room-setting-tts-provider" aria-label="语音服务" :value="presetGroup(TTS_PRESETS[ttsPresetKey]) === ttsSourceGroup ? ttsPresetKey : ''" @change="applySetupTtsProvider($event.target.value)">
        <option value="" disabled>选择音源</option>
        <option v-for="[name, preset] in visibleTtsPresets" :key="name" :value="name" :disabled="preset.provider === 'official' && (!capacityFor(preset.officialEngine).online || !user?.id)">{{ $ui(preset.label) }}</option>
      </select></label>
      <p v-if="ttsSourceGroup === 'official' && !user?.id" class="field-hint">官方语音需要登录账号。<a href="/login?redirect=/room/settings?section=tts">前往登录</a></p>
      <p v-if="presetGroup(TTS_PRESETS[ttsPresetKey]) !== ttsSourceGroup" class="field-hint">选择音源后切换；当前配置仍保留。</p>
      <p v-if="tts.provider === 'official' && selectedOfficialTts.language === 'ja'" class="field-hint">官方音色采用日语朗读。中文回复会先通过当前聊天模型翻译为日语，翻译按该模型的规则计费。</p>
      <label v-if="tts.enabled && fishControls && tts.provider === 'official'">Fish Audio 模型<select name="room-setting-official-fish-model" :value="tts.officialFishModel || ''" @change="tts.officialFishModel = $event.target.value">
        <option value="">{{ $ui('跟随站内默认') }}{{ selectedOfficialTts.defaultModel ? ' · ' + selectedOfficialTts.defaultModel : '' }}</option>
        <option v-if="tts.officialFishModel && !selectedOfficialTts.models?.includes(tts.officialFishModel)" :value="tts.officialFishModel" disabled>{{ tts.officialFishModel }}</option>
        <option v-for="id in selectedOfficialTts.models" :key="id" :value="id">{{ id }}</option>
      </select></label>
      <label v-if="tts.enabled && fishControls">朗读语气<select v-model="tts.fishStyle" name="room-setting-fish-style">
        <option value="auto">跟随八千代表情</option><option value="none">不加情感提示</option>
        <option v-for="(label, value) in fishAudio.styles" :key="value" :value="value">{{ $ui(label) }}</option>
      </select></label>
      <p v-if="tts.enabled && fishControls" class="field-hint">语气只用于朗读，不会写进聊天正文。</p>
      <template v-if="tts.enabled && tts.provider !== 'official'">
      <label v-if="tts.provider !== 'gpt-sovits'"
        >API 密钥<input name="room-setting-tts-apikey" autocapitalize="off" autocorrect="off" spellcheck="false" data-form-type="other" data-lpignore="true" data-1p-ignore="true"
          v-model="tts.apiKey"
          type="password"
          autocomplete="off"
          placeholder="粘贴语音服务密钥" /></label
      ><label
        >音色 / Voice ID<input autocomplete="off" name="room-setting-tts-voice"
          v-model="tts.voice"
          type="text"
          placeholder="音色名称或 Voice ID"
      /></label>
      <label v-if="tts.provider === 'fish-audio'">朗读语言<select v-model="tts.textLang" name="room-setting-fish-language">
        <option value="ja">日语</option><option value="auto">聊天原文</option>
      </select></label>
      <p v-if="tts.provider === 'fish-audio' && tts.textLang === 'ja'" class="field-hint">回复由当前聊天模型翻译成日语后朗读，翻译按该模型的规则计费。</p>
      <label v-if="tts.provider === 'fish-audio'">Fish Audio 模型<select v-model="tts.model" name="room-setting-tts-model">
        <option v-for="id in fishAudio.models" :key="id" :value="id">{{ id }}</option>
      </select></label>
      <details class="settings-disclosure">
        <summary>
          <TsIcon name="sliders" :size="18" /><span
            ><strong>高级语音设置</strong
            ><small>端点、模型、语言与本机参数</small></span
          ><TsIcon name="chevronDown" :size="17" />
        </summary>
        <div class="settings-disclosure-body form-grid">
          <label
            >API 端点<input :readonly="tts.provider === 'fish-audio'" autocomplete="off" name="room-setting-tts-apiurl"
              v-model="tts.apiUrl"
              :type="isOneclickApiUrl(tts.apiUrl) ? 'password' : 'url'"
              spellcheck="false"
              placeholder="https://…/audio/speech" /></label
          ><label v-if="tts.provider !== 'fish-audio'"
            >模型名称<input autocomplete="off" name="room-setting-tts-model"
              v-model="tts.model"
              type="text"
              placeholder="tts-1 / speech-02-hd / eleven_multilingual_v2"
          /></label>

          <template
            v-if="
              tts.provider === 'gpt-sovits' || tts.provider === 'minimax'
            "
          >
            <label
              >文本语言<select v-model="tts.textLang">
                <option
                  v-for="option in GPT_SOVITS_LANGUAGE_OPTIONS"
                  :key="`text-${option.value}`"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select></label
            >
          </template>
          <template v-if="tts.provider === 'gpt-sovits'">
            <label
              >参考音频路径<input autocomplete="off" name="room-setting-tts-refaudiopath"
                v-model="tts.refAudioPath"
                type="text"
                placeholder="reference/cankao.wav"
            /></label>
            <label
              >参考音频文本<input autocomplete="off" name="room-setting-tts-prompttext"
                v-model="tts.promptText"
                type="text"
                placeholder="参考音频里说的话"
            /></label>
            <label
              >参考音频语言<select v-model="tts.promptLang">
                <option
                  v-for="option in GPT_SOVITS_LANGUAGE_OPTIONS"
                  :key="`prompt-${option.value}`"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select></label
            >
            <label
              >GPT 权重路径<input autocomplete="off" name="room-setting-tts-gptweightpath"
                v-model="tts.gptWeightPath"
                type="text"
                placeholder="GPT_weights_v2ProPlus/yachiyo-new-e20.ckpt"
            /></label>
            <label
              >SoVITS 权重路径<input autocomplete="off" name="room-setting-tts-sovitsweightpath"
                v-model="tts.sovitsWeightPath"
                type="text"
                placeholder="SoVITS_weights_v2ProPlus/yachiyo-new_e12_s684.pth"
            /></label>
            <p
              v-if="gptSovitsPathWarning(tts.refAudioPath)"
              class="field-hint warning-text"
            >
              {{ gptSovitsPathWarning(tts.refAudioPath) }}
            </p>
          </template>
          <label v-if="tts.provider !== 'gpt-sovits'" class="check-row"
            ><input v-model="tts.useProxy" type="checkbox" />
            使用服务器受限代理规避 CORS</label
          >
          <p class="field-hint" v-if="tts.provider === 'gpt-sovits'">
            localhost / 127.0.0.1 使用浏览器直连；公网 IP 或域名自动使用站内代理，支持 HTTP(S) /tts 端点，需要登录账号。
            公网服务须允许网站服务器连接对应端口；参考音频路径属于运行 GPT-SoVITS 的设备。
          </p>
          <p class="field-hint" v-else>
            关闭时由浏览器直连供应商；开启后请求会经过本站后端，仅允许预设供应商域名，用于处理
            CORS 限制。
          </p>
        </div>
      </details>
      </template>
      <div class="button-row">
        <TsButton variant="secondary" class="ghost-btn" type="button" @click="testTTS" :disabled="!tts.enabled || officialTtsTesting || (tts.provider === 'official' && (!selectedOfficialTts.online || !user?.id))">
          <TsIcon name="play" :size="16" />{{ officialTtsTesting ? '正在合成…' : tts.provider === 'official' ? '保存并试听 · ¥0.05' : '保存并试听' }}
        </TsButton>
        <TsButton variant="secondary" v-if="tts.provider === 'official'" class="ghost-btn" type="button" @click="saveTTS()">仅保存设置</TsButton>
      </div>
    </div>
  </article>
</template>
