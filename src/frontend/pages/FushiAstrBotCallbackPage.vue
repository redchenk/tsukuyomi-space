<script setup>
import TsButton from '../components/TsButton.vue';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import FushiFrame from '../components/FushiFrame.vue';
import TsIcon from '../components/TsIcon.vue';
import TsButtonLink from '../components/TsButtonLink.vue';

const params = new URLSearchParams(window.location.search);
const valid = !params.has('error')
  && ['code', 'state', 'iss'].every(key => params.getAll(key).length === 1)
  && params.get('iss') === window.location.origin
  && /^[A-Za-z0-9_-]{43}$/.test(params.get('code') || '')
  && /^[A-Za-z0-9_-]{43}$/.test(params.get('state') || '');
const command = valid ? `/Fushi确认 ${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({
  code: params.get('code'), state: params.get('state'), iss: params.get('iss')
})))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}` : '';
const denied = params.get('error') === 'access_denied';
const copied = ref(false);
// The one-use code stays in memory, never localStorage or subsequent navigation.
window.history.replaceState(window.history.state, '', window.location.pathname);
useRouter().replace({ path: window.location.pathname });
const codeField = ref(null);
const manual = ref(false);
async function copy() {
  try { await navigator.clipboard.writeText(command); copied.value = true; manual.value = false; }
  catch {
    copied.value = false;
    manual.value = true;
    codeField.value?.focus();
    codeField.value?.select();
  }
}
</script>

<template>
  <FushiFrame data-ui-layout="content" class="fushi-callback" :title="command ? $ui('最后一步，回到机器人私聊') : $ui('返回机器人私聊')">
    <template v-if="command">
      <p>复制下方指令，在发起登录的机器人私聊中发送。请在 90 秒内完成，超时后重新发送 /Fushi登录。</p>
      <textarea ref="codeField" :aria-label="$ui('一次性授权确认指令')" readonly spellcheck="false" :value="command" rows="5"></textarea>
      <p v-if="manual" role="status" class="pairing-error">无法自动复制，请手动复制已选中的指令。</p>
      <TsButton variant="primary" @click="copy"><TsIcon :name="copied ? 'check' : 'copy'" :size="16" />{{ copied ? '已复制' : '复制确认指令' }}</TsButton>
      <div class="pairing-hint">
        <TsIcon name="shield" :size="16" />
        <p>指令只包含一次性授权码。请在自己的机器人私聊中完成连接，切勿转发。</p>
      </div>
    </template>
    <div v-else class="pairing-result">
      <TsIcon name="link" :size="30" />
      <h2>{{ denied ? '已取消连接' : '授权链接已失效' }}</h2>
      <p>返回机器人私聊，发送 /Fushi登录 后重新打开授权页面。</p>
      <TsButtonLink variant="primary" to="/fushi/connect">查看权限</TsButtonLink>
    </div>
  </FushiFrame>
</template>
