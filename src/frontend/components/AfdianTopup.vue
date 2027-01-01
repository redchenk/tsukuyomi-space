<script setup>
import { computed, onUnmounted, ref, watch } from 'vue';
import { useDocumentVisibility, useTimeoutFn } from '@vueuse/core';
import { useRoute } from 'vue-router';
import { paymentRequest } from '../services/payments';
import { uiText } from '../i18n/runtime';
import TsButton from './TsButton.vue';
import TsButtonLink from './TsButtonLink.vue';
import TsField from './TsField.vue';
import TsIcon from './TsIcon.vue';

const info = defineModel({ type: Object, required: true });
const emit = defineEmits(['wallet-updated']);
const route = useRoute();
const visible = useDocumentVisibility();
const origin = window.location.origin;
const canBindHere = computed(() => info.value.bindingOrigins.includes(origin));
const bindUrl = computed(() => canBindHere.value
  ? '/api/auth/oauth/afdian/start?site=' + encodeURIComponent(origin)
  : info.value.bindingOrigins[0] + '/payments#topup');
const polling = ref(false), checking = ref(false), waiting = ref(false), orderId = ref(''), message = ref(''), error = ref('');
const controller = new AbortController();
const callbackError = computed(() => {
  if (route.query.afdian === 'conflict') return uiText('账号绑定冲突，请确认两个账号是否已有其他绑定。');
  if (route.query.afdian === 'failed') return uiText('未能完成绑定，请在同一浏览器重新授权。');
  if (route.query.afdian === 'retry' && info.value.linked) return uiText('已绑定，订单核对未完成，请手动恢复订单。');
  return '';
});

let remaining = 0;
const { start, stop } = useTimeoutFn(poll, 5000, { immediate: false });
function watchOrder() {
  error.value = message.value = '';
  waiting.value = true;
  remaining = 24;
  start();
}

async function reload(force) {
  const next = await paymentRequest('/api/payments/afdian', { signal: controller.signal });
  if (next.userId !== info.value.userId) throw new Error(uiText('账号已变化，请刷新页面'));
  const changed = next.orders.some(order => !info.value.orders.some(old => old.id === order.id));
  if (changed || force) {
    const wallet = await paymentRequest('/api/payments/wallet', { signal: controller.signal });
    if (wallet.user_id !== info.value.userId) throw new Error(uiText('账号已变化，请刷新页面'));
    emit('wallet-updated', wallet);
  }
  info.value = next;
  return changed;
}

async function poll() {
  if (visible.value !== 'visible' || !waiting.value || checking.value || polling.value) return;
  polling.value = true;
  try {
    // Limit external lookups. Most checks only read locally verified receipts.
    if (remaining === 21 || remaining === 12) await sync('');
    if (await reload(false)) {
      message.value = uiText('爱发电充值已到账，余额已更新。');
      waiting.value = false;
    }
  } catch { /* A temporary read error can be retried on the next tick. */ }
  finally {
    polling.value = false;
    if (waiting.value && !controller.signal.aborted) {
      if (--remaining > 0) start();
      else {
        waiting.value = false;
        message.value = uiText('暂未查到新充值。如已付款，请恢复订单。');
      }
    }
  }
}
watch(visible, state => { if (state === 'visible') poll(); else stop(); });
onUnmounted(() => { stop(); controller.abort(); });

function sync(id) {
  return paymentRequest('/api/payments/afdian/sync', {
    method: 'POST', body: JSON.stringify(id ? { orderId: id } : {}), signal: controller.signal
  });
}
async function restore(id = '') {
  if (checking.value || polling.value) return;
  checking.value = true;
  waiting.value = false;
  stop();
  error.value = message.value = '';
  try {
    const result = await sync(id);
    const changed = await reload(true);
    message.value = result.credited || changed ? uiText('爱发电充值已到账，余额已更新。')
      : uiText('没有新增到账记录。请确认付款账号和商品，或按订单号核对。');
  } catch (cause) { error.value = cause.message; }
  finally { checking.value = false; }
}
</script>

<template>
  <section class="panel ui-panel payment-receipt afdian-topup" aria-labelledby="afdian-title">
    <div class="payment-actions ui-actions">
      <h2 id="afdian-title">爱发电充值</h2>
      <span v-if="info.linked" class="payment-badge">已绑定</span>
      <TsButtonLink v-else variant="primary" :href="bindUrl" data-native-navigation>
        {{ canBindHere ? '绑定爱发电账号' : '前往主站绑定爱发电' }}<TsIcon name="arrowUpRight" :size="16" />
      </TsButtonLink>
    </div>
    <template v-if="!info.linked">
      <p class="payment-muted">首次充值前请绑定付款用的爱发电账号。已购买指定商品的用户，绑定后会自动核对订单。</p>
      <p class="payment-fine">每个账号只能绑定一次。本站保存爱发电账号标识的摘要和订单信息，用于核对和入账。</p>
    </template>
    <template v-else>
      <p v-if="info.products.length" class="payment-muted">请用已绑定的爱发电账号购买下方商品，每次只买一件。付款后额度自动到账，自愿赞助不计入余额。</p>
      <p v-else class="payment-muted">暂无在售商品，已付款的订单仍可核对。</p>
      <div v-if="info.products.length" class="payment-products">
        <article v-for="(product, index) in info.products" :key="index" class="payment-model-card payment-product">
          <h3>{{ product.title }}</h3>
          <strong class="payment-price">¥{{ product.price }}</strong>
          <p>{{ $ui('到账 ¥{0}', [product.credit]) }}</p>
          <TsButtonLink variant="primary" :href="product.url" target="_blank" rel="noopener noreferrer" @click="watchOrder">
            前往爱发电购买<TsIcon name="arrowUpRight" :size="16" />
          </TsButtonLink>
        </article>
      </div>
      <div class="payment-actions ui-actions afdian-restore">
        <TsButton variant="secondary" :loading="checking" :disabled="polling" @click="restore()">{{ checking ? '核对中…' : '我已付款，恢复订单' }}</TsButton>
        <details>
          <summary>按订单号核对</summary>
          <form class="afdian-lookup" @submit.prevent="restore(orderId.trim())">
            <TsField v-model="orderId" :label="$ui('爱发电订单号')" inputmode="numeric" required pattern="[0-9]{10,64}" maxlength="64" autocomplete="off" />
            <TsButton type="submit" variant="secondary" :loading="checking" :disabled="polling">核对订单</TsButton>
          </form>
        </details>
      </div>
    </template>
    <p v-if="error || (callbackError && !message && !waiting)" class="form-message error" role="alert">{{ error || callbackError }}</p>
    <p v-if="message || waiting" role="status">{{ waiting ? '付款后请回到此页，系统会自动核对到账记录。' : message }}</p>
  </section>
</template>
