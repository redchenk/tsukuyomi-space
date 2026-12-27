<script setup>
import TsButton from '../components/TsButton.vue';
import { computed, onMounted, ref } from 'vue';
import { apiFetch, loadCurrentSession, parseResponse } from '../api/client';
import FushiFrame from '../components/FushiFrame.vue';
import TsIcon from '../components/TsIcon.vue';
import StatusLoader from '../components/StatusLoader.vue';
import { uiText } from '../i18n/runtime';

const emit = defineEmits(['go']);
const session = ref(null);
const ready = ref(false);
const busy = ref(false);
const error = ref('');
const request = Object.fromEntries(new URLSearchParams(window.location.search));
const scopes = new Set(String(request.scope || '').split(' ').filter(Boolean));
const canStart = Boolean(request.client_id && request.redirect_uri && request.state && scopes.size);
const accepted = ref(false);
const clientLabel = computed(() => request.client_id === 'tsukuyomi-fushi-astrbot' ? 'AstrBot' : uiText('社区助手客户端'));
const loginPath = computed(() => `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
async function checkSession() {
  ready.value = false;
  error.value = '';
  try { session.value = await loadCurrentSession(); }
  catch (_) { error.value = '暂时无法确认登录状态，请稍后重试。'; }
  finally { ready.value = true; }
}
onMounted(checkSession);
async function authorize(approve) {
  if (!canStart || busy.value || !session.value || (approve && !accepted.value)) return;
  busy.value = true; error.value = '';
  try {
    const response = await apiFetch('/api/fushi/oauth/authorize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, approve })
    });
    const result = await parseResponse(response);
    if (!response.ok || !result.success) throw new Error(result.message || '授权失败');
    // The backend validates the configured OAuth client and exact redirect URI.
    window.location.assign(result.data.redirect);
  } catch (cause) { error.value = cause.message === 'access_denied' ? '请使用 Fushi 专属普通账号登录，再确认授权。' : cause.message; }
  finally { busy.value = false; }
}
</script>

<template>
  <FushiFrame data-ui-layout="content" class="fushi-connect" :title="$ui('连接社区助手')">
    <ul class="permit-list">
      <li v-if="scopes.has('fushi:read') || !canStart">
        <TsIcon name="messages" :size="18" />读取与 Fushi 有关的公开回复与上下文
      </li>
      <li v-if="scopes.has('fushi:reply') || !canStart">
        <TsIcon name="send" :size="18" />以 Fushi 身份提交普通回复，接受站点审核
      </li>
      <li v-if="scopes.has('fushi:events') || !canStart">
        <TsIcon name="bell" :size="18" />订阅已通过审核的回复事件
      </li>
      <li v-if="scopes.has('fushi:read') || !canStart">
        <TsIcon name="check" :size="18" />查询回复的保存状态
      </li>
    </ul>
    <div v-if="!canStart" class="pairing-hint"><TsIcon name="info" :size="16" />
      <p>没有待确认的连接。请从客户端发起授权，再查看本次请求的权限。</p>
    </div>
    <template v-else>
      <div class="pairing-hint"><TsIcon name="info" :size="16" />
        <div>
          <p>允许 {{ clientLabel }} 使用 Fushi 专属账号处理相关讨论。网页账号的管理权限不会授予插件。</p>
          <details>
            <summary>授权期限与撤销</summary>
            <p>访问令牌有效 15 分钟，插件自动刷新并续期授权，持续使用无需手动更换令牌。连续 180 天未续期后需要重新连接。可撤销授权或修改账号密码以终止访问。</p>
          </details>
        </div>
      </div>
      <p v-if="error" role="alert" class="pairing-error">{{ error }}</p>
      <StatusLoader v-if="!ready" :label="$ui('正在确认登录状态…')" compact />
      <div v-else-if="!session" class="pairing-actions">
        <TsButton v-if="error" @click="checkSession">重试</TsButton>
        <TsButton variant="primary" @click="emit('go', loginPath)">登录 Fushi 账号</TsButton>
      </div>
      <template v-else>
        <label class="pairing-check">
          <input v-model="accepted" :disabled="busy" type="checkbox">已了解上述权限范围
        </label>
        <div class="pairing-actions" :aria-busy="busy">
          <TsButton :disabled="busy" @click="authorize(false)">取消授权</TsButton>
          <TsButton variant="primary" :disabled="!accepted || busy" @click="authorize(true)">{{ busy ? '正在处理…' : '确认连接' }}</TsButton>
        </div>
      </template>
    </template>
  </FushiFrame>
</template>
