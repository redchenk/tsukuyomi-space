<script setup>
import TsButtonLink from '../components/TsButtonLink.vue';
import TsButton from '../components/TsButton.vue';
import AfdianTopup from '../components/AfdianTopup.vue';
import AccountFrame from '../components/AccountFrame.vue';
import balanceCover from '../assets/account/sea.webp?banner';
import TsIconButton from '../components/TsIconButton.vue';
const masked = ref(false);
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { loadCurrentSession } from '../api/client';
import { paymentRequest, checkoutDestination, paymentStatus } from '../services/payments';
import { formatDateTime } from '../utils/time';
import { moneyAtoms } from '../services/official-service.mjs';
import OfficialTtsHistory from '../components/OfficialTtsHistory.vue';
import OfficialServicePanel from '../components/OfficialServicePanel.vue';
import TsIcon from '../components/TsIcon.vue';

const route = useRoute();
const catalog = ref({ enabled: false, products: [] }), orders = ref({ items: [], page: 1, totalPages: 1 });
const current = ref(null), authed = ref(false), loading = ref(true), busy = ref(''), error = ref('');
const wallet = ref(null), siteUserId = ref('');
const afdian = ref(null);
const requestKeys = new Map();
let timer, disposed = false, polls = 0;
const canPay = computed(() => current.value && current.value.status === 'pending' && !current.value.expired && catalog.value.enabled);
async function history(page = orders.value.page) {
  const results = await Promise.all([paymentRequest(`/api/payments/orders?page=${page}`), paymentRequest('/api/payments/wallet')]);
  [orders.value, wallet.value] = results;
}
async function loadAfdian() {
  try {
    const data = await paymentRequest('/api/payments/afdian');
    if (data.userId === siteUserId.value) afdian.value = data;
  } catch (cause) { error.value = cause.message; }
}
async function refreshHistory() {
  try { await Promise.all([history(), loadAfdian()]); }
  catch (cause) { error.value = cause.message; }
}
async function refresh(order = current.value) {
  if (!order || busy.value) return;
  busy.value = order.id; error.value = '';
  try {
    current.value = await paymentRequest(`/api/payments/orders/${order.id}/refresh`, { method: 'POST' });
    await history();
  } catch (cause) { error.value = cause.message; }
  finally { busy.value = ''; }
}
async function pay(order) {
  if (disposed) return;
  busy.value = order.id; error.value = '';
  try {
    const checkout = await paymentRequest(`/api/payments/orders/${order.id}/checkout`, { method: 'POST' });
    window.location.assign(checkoutDestination(checkout.url));
  } catch (cause) { error.value = cause.message; }
  finally { busy.value = ''; }
}
async function purchase(product) {
  if (busy.value) return;
  busy.value = product.id; error.value = '';
  try {
    if (!requestKeys.has(product.id)) requestKeys.set(product.id, crypto.randomUUID());
    current.value = await paymentRequest('/api/payments/orders', { method: 'POST', body: JSON.stringify({ productId: product.id, requestKey: requestKeys.get(product.id) }) });
    requestKeys.delete(product.id);
    await history(1);
    await pay(current.value);
  } catch (cause) { error.value = cause.message; }
  finally { busy.value = ''; }
}
function schedule() {
  if (disposed || polls >= 6 || current.value?.status !== 'pending') return;
  timer = window.setTimeout(async () => {
    if (!document.hidden) { polls++; await refresh(); }
    schedule();
  }, 10000);
}
onMounted(async () => {
  try {
    const [products, identity] = await Promise.allSettled([paymentRequest('/api/payments/catalog'), loadCurrentSession()]);
    if (disposed) return;
    if (products.status === 'fulfilled') catalog.value = products.value;
    else error.value = products.reason.message;
    if (identity.status !== 'fulfilled') throw identity.reason;
    const session = identity.value;
    authed.value = Boolean(session && !session.admin);
    siteUserId.value = session?.user?.id || '';
    if (authed.value) {
      await Promise.all([history(1), loadAfdian()]);
      const id = String(route.query.order || '');
      if (id) {
        current.value = await paymentRequest(`/api/payments/orders/${encodeURIComponent(id)}`);
        await refresh(); // The browser return URL is a hint to query, never evidence of payment.
        schedule();
      }
    }
  } catch (cause) { error.value = cause.message; }
  finally { loading.value = false; }
});
onUnmounted(() => { disposed = true; window.clearTimeout(timer); });
</script>

<template>
  <main data-ui-layout="content" class="page edition-page account-page payments-page">
    <AccountFrame section="payment">
      <template #actions>
        <TsButtonLink variant="ghost" to="/room"><span>{{ $ui('前往房间') }}</span><TsIcon name="arrowUpRight" :size="16" /></TsButtonLink>
      </template>
    <p v-if="error" class="form-message error" role="alert">{{ error }}</p>
    <div v-if="loading" class="panel payment-access ui-panel" role="status">
      <p>正在读取支付中心…</p>
    </div>
    <template v-else>
      <section v-if="!authed" class="panel payment-access payments-notice ui-panel">
        <h2>登录后查看支付中心</h2>
        <p>充值、余额和用量均关联到你的月读空间账号。</p>
        <TsButtonLink variant="primary" class="primary-btn" to="/login?redirect=/payments">登录</TsButtonLink>
      </section>
      <template v-else>
        <section v-if="wallet" class="panel payment-wallet ui-panel" aria-label="网站统一余额">
          <img class="suite-background" :src="balanceCover" alt="" fetchpriority="high" decoding="async" data-image-bloom="off">
          <div class="payment-wallet-main"><div class="balance-label"><span class="eyebrow">网站可用余额</span>
            <TsIconButton :icon="masked ? 'eyeOff' : 'eye'" :label="masked ? $ui('显示余额') : $ui('隐藏余额')" @click="masked = !masked" />
          </div><strong class="payment-balance">{{ masked ? '••••••' : wallet.unlimited ? '不限额度' : `¥${moneyAtoms(wallet.available_atoms)}` }}</strong><p v-if="wallet.unlimited" class="payment-muted">超级管理员免扣余额，用量照常记录。</p><p v-else class="payment-muted">充值到账后，可直接在 Room 使用站内直供。</p><TsButtonLink variant="primary" class="primary-btn" href="#topup">查看充值选项<TsIcon name="chevronRight" :size="16" /></TsButtonLink></div>
          <dl class="payment-wallet-detail"><div><dt>账面余额</dt><dd>{{ masked ? '••••••' : '¥' + moneyAtoms(wallet.balance_atoms) }}</dd></div><div><dt>待结算冻结</dt><dd>{{ masked ? '••••••' : '¥' + moneyAtoms(wallet.held_atoms) }}</dd></div></dl>
          <p class="payment-wallet-note">全站共用一份余额，冻结金额尚未扣费。</p>
        </section>
        <nav class="payment-section-nav" aria-label="支付中心导航"><TsButtonLink variant="choice" href="#topup">充值</TsButtonLink><TsButtonLink variant="choice" href="#orders">我的订单</TsButtonLink><TsButtonLink variant="choice" href="#models">直供模型</TsButtonLink><TsButtonLink variant="choice" href="#usage">用量账单</TsButtonLink></nav>
        <section v-if="current" class="panel payment-receipt ui-panel" aria-live="polite">
          <h2>{{ paymentStatus(current) }}</h2><p>{{ current.title }} · ¥{{ current.amount }}</p><p class="payment-order-id">{{ current.id }}</p>
          <p v-if="current.status === 'pending'">付款后会自动核对结果。若状态未更新，可点击“核对支付结果”。</p>
          <p v-if="current.status === 'paid'">{{ current.walletCredited ? `已充值 ¥${current.walletCreditAmount} 到网站余额。` : '已收到支付结果，服务交付请以商品说明为准。' }}</p>
          <div class="payment-actions ui-actions"><TsButton variant="primary" v-if="canPay" class="primary-btn" type="button" :disabled="Boolean(busy)" @click="pay(current)">前往支付宝付款</TsButton><TsButton variant="secondary" v-if="current.status !== 'paid'" class="ghost-btn" type="button" :disabled="Boolean(busy)" @click="refresh()">{{ busy === current.id ? '核对中…' : '核对支付结果' }}</TsButton></div>
        </section>
        <section id="topup" aria-labelledby="payment-topup-title"><div class="payment-section-heading"><div><span class="eyebrow">TOP UP & SERVICES</span><h2 id="payment-topup-title">充值与服务</h2></div><span v-if="catalog.enabled && !afdian?.enabled" class="payment-fine">支付宝安全支付</span></div>
          <AfdianTopup v-if="afdian?.enabled" v-model="afdian" @wallet-updated="wallet = $event" />
          <h3 v-if="catalog.enabled && afdian?.enabled" class="payment-channel-title">支付宝</h3>
          <p v-if="!catalog.enabled && !afdian?.enabled" class="panel payments-notice ui-panel">在线收款暂未开放，已有订单仍可在下方查看。</p>
          <div v-if="catalog.enabled" class="payment-products"><article v-for="product in catalog.products" :key="product.id" class="panel payment-product ui-panel"><h3>{{ product.title }}</h3><p>{{ product.description }}</p><p v-if="product.walletCredit">支付成功后充值 ¥{{ product.price }} 到网站余额。</p><strong class="payment-price">¥{{ product.price }}</strong><TsButton variant="primary" class="primary-btn" type="button" :disabled="Boolean(busy)" @click="purchase(product)">{{ busy === product.id ? '创建订单中…' : '使用支付宝支付' }}</TsButton></article></div>
        </section>
        <section id="orders" class="panel payment-history ui-panel"><div class="payment-actions ui-actions"><h2>我的订单</h2><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="Boolean(busy)" @click="refreshHistory">刷新列表</TsButton></div>
          <template v-if="afdian?.orders.length">
            <h3 class="payment-channel-title">爱发电 · 最近到账</h3>
            <article v-for="order in afdian.orders" :key="order.id" class="payment-history-row">
              <div><h3>{{ order.title }}</h3><p>{{ formatDateTime(order.creditedAt) }}</p><code class="payment-order-id">{{ order.id }}</code></div>
              <div><strong>¥{{ order.amount }}</strong><p>{{ $ui('到账 ¥{0}', [order.credit]) }}</p></div>
            </article>
            <h3 v-if="orders.items.length" class="payment-channel-title">支付宝</h3>
          </template>
          <p v-if="!orders.items.length && !afdian?.orders.length">暂无订单。</p>
          <article v-for="order in orders.items" :key="order.id" class="payment-history-row"><div><h3>{{ order.title }}</h3><p>{{ formatDateTime(order.createdAt, 'zh-CN') }}</p><code class="payment-order-id">{{ order.id }}</code></div><div><strong>¥{{ order.amount }}</strong><p>{{ paymentStatus(order) }}</p><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="Boolean(busy)" @click="current = order; refresh(order)">查看并核对</TsButton></div></article>
          <div v-if="orders.totalPages > 1" class="payment-actions ui-actions"><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="orders.page <= 1" @click="history(orders.page - 1).catch(cause => error = cause.message)">上一页</TsButton><span>{{ orders.page }} / {{ orders.totalPages }}</span><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="orders.page >= orders.totalPages" @click="history(orders.page + 1).catch(cause => error = cause.message)">下一页</TsButton></div>
        </section>
        <OfficialServicePanel v-if="siteUserId" :site-user-id="siteUserId" @wallet-updated="wallet = $event" />
        <OfficialTtsHistory v-if="siteUserId" :account="siteUserId" />
      </template>
    </template>
    </AccountFrame>
  </main>
</template>
