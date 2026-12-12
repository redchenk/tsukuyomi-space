<script setup>
import TsButton from './TsButton.vue';
import { withRequestTimeout } from '../utils/requestTimeout.mjs';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { moneyAtoms, rateAtoms, usageStatus } from '../services/official-service.mjs';
const props = defineProps({ request: { type: Function, required: true } });
const account = ref('');
const settings = ref(null), draft = ref(null), key = ref(''), replaceKey = ref(false), removeKey = ref(false);
const busy = ref(false), error = ref(''), notice = ref(''), reviews = ref([]), proofs = ref({});
const provider = computed(() => settings.value?.providers.find(item => item.id === draft.value?.provider));
const controller = new AbortController();
onUnmounted(() => { controller.abort(); key.value = ''; });
const api = (path, { body } = {}) => withRequestTimeout(signal => props.request('/official-services/llm/' + path, {
  method: body ? 'POST' : 'GET', headers: account.value ? { 'X-Official-Expected-Account': account.value } : {},
  ...(body ? { body: JSON.stringify(body) } : {}), signal
}), { signal: controller.signal });
function apply(data) {
  settings.value = data; draft.value = { ...data, rates: Object.fromEntries(Object.entries(data.rates).map(([name, value]) => [name, moneyAtoms(value)])) };
  const apps = data.deepseekApps || { enabled: false, markupNumerator: '11', markupDenominator: '10', reservationAtoms: '1000000000', tokenRates: { input_uncached: '2200000000', input_cached: '44000000', output: '8800000000' } };
  draft.value.deepseekApps = { ...apps, reservationAtoms: moneyAtoms(apps.reservationAtoms), tokenRates: Object.fromEntries(Object.entries(apps.tokenRates).map(([name, value]) => [name, moneyAtoms(value)])) };
  key.value = ''; replaceKey.value = false; removeKey.value = false;
}
async function run(action) {
  if (busy.value) return;
  busy.value = true; error.value = ''; notice.value = '';
  try { await action(); } catch (cause) { if (!controller.signal.aborted) error.value = cause.message; }
  finally { busy.value = false; }
}
async function load() {
  await run(async () => {
    account.value = ''; settings.value = null; draft.value = null; reviews.value = []; key.value = '';
    account.value = (await api('me')).account;
    const [data, records] = await Promise.all([api('settings'), api('reconciliation')]);
    apply(data); reviews.value = records.items; proofs.value = {};
  });
}
onMounted(load);
function changeProvider() { key.value = ''; replaceKey.value = false; removeKey.value = false; if (draft.value.provider !== settings.value.provider) draft.value.model = ''; }
async function save() {
  await run(async () => {
    const value = draft.value;
    const body = Object.fromEntries(['revision', 'enabled', 'provider', 'model', 'maxInputTokens', 'maxOutputTokens', 'perUserConcurrent', 'requestsPerMinute', 'published', 'usageVerified', 'boundVerified'].map(name => [name, value[name]]));
    // Payment products and amounts remain solely in the existing site manager.
    body.paymentsEnabled = value.paymentsEnabled;
    body.rates = Object.fromEntries(Object.entries(value.rates).map(([name, price]) => [name, rateAtoms(price)]));
    body.deepseekApps = { ...value.deepseekApps, markupNumerator: String(value.deepseekApps.markupNumerator), markupDenominator: String(value.deepseekApps.markupDenominator), reservationAtoms: rateAtoms(value.deepseekApps.reservationAtoms), tokenRates: Object.fromEntries(Object.entries(value.deepseekApps.tokenRates).map(([name, price]) => [name, rateAtoms(price)])) };
    if (replaceKey.value && key.value) body.apiKey = key.value;
    if (removeKey.value) body.removeKey = true;
    apply(await api('settings', { body }));
    notice.value = '服务配置已保存，新请求采用新设置。';
  });
}
async function reconcile(item, action) {
  await run(async () => {
    const result = await api('reconcile', { body: { request_id: item.request_id, action, proof_ref: proofs.value[item.request_id] || '' } });
    const records = await api('reconciliation'); reviews.value = records.items;
    notice.value = result.status === 'settled' ? '核对完成，最终用量已结算。' : result.status === 'released' ? '冻结已释放，核对凭据已留档。' : '核对证据已记录，冻结仍保留，请继续核查。';
  });
}
</script>

<template>
  <section class="terminal-settings-block llm-settings" aria-labelledby="llm-heading">
    <div class="terminal-settings-title"><h2 id="llm-heading">语言模型</h2><span>LLM</span></div>
    <p v-if="error && !draft" class="form-message error" role="alert">{{ error }}</p>
    <div class="payment-actions ui-actions"><TsButton variant="secondary" type="button" class="ghost-btn" :disabled="busy" @click="load">重新读取配置</TsButton></div>
    <form v-if="draft" class="payment-settings-form" @submit.prevent="save">
      <fieldset :disabled="busy"><legend>供应商与模型</legend><div class="payment-form-grid"><label>供应商<select v-model="draft.provider" @change="changeProvider"><option v-for="item in settings.providers" :key="item.id" :value="item.id">{{ item.name }}</option></select></label><label>模型 ID<input v-model="draft.model" required maxlength="128" pattern="[A-Za-z0-9][A-Za-z0-9._:\/\-]{0,127}" /></label></div>
        <p class="payment-fine">{{ provider?.host }} · {{ provider?.hasKey ? '已加密保存密钥' : '尚未配置密钥' }}</p>
        <label class="payment-check"><input v-model="replaceKey" type="checkbox" :disabled="settings.simulation || removeKey" @change="key = ''" />更换供应商密钥</label><label v-if="replaceKey">新供应商密钥<input v-model="key" type="password" autocomplete="new-password" placeholder="留空保留已保存的密钥" /></label><label class="payment-check"><input v-model="removeKey" type="checkbox" @change="replaceKey = false; key = ''" />删除所选供应商密钥</label>
      </fieldset>
      <fieldset :disabled="busy"><legend>每百万 Token 售价（元）</legend><div class="payment-form-grid payment-form-three"><label>未缓存输入<input v-model="draft.rates.input_uncached" inputmode="decimal" required /></label><label>缓存输入<input v-model="draft.rates.input_cached" inputmode="decimal" required /></label><label>输出<input v-model="draft.rates.output" inputmode="decimal" required /></label></div></fieldset>
      <fieldset :disabled="busy"><legend>DeepSeek 对话与工具</legend>
        <label class="payment-check"><input v-model="draft.deepseekApps.enabled" type="checkbox" />开放 DeepSeek 应用能力</label>
        <p class="payment-fine">使用已保存的 DeepSeek 密钥，与其他站内模型并行提供。工具费按倍率收取；下方 Token 售价已含加价。</p>
        <div class="payment-form-grid">
          <label>工具倍率分子<input v-model="draft.deepseekApps.markupNumerator" type="number" min="1" required /></label>
          <label>工具倍率分母<input v-model="draft.deepseekApps.markupDenominator" type="number" min="1" required /></label>
          <label>每次预留金额（元）<input v-model="draft.deepseekApps.reservationAtoms" inputmode="decimal" required /></label>
        </div>
        <div class="payment-form-grid payment-form-three">
          <label>DeepSeek 未缓存输入 / 百万 Token<input v-model="draft.deepseekApps.tokenRates.input_uncached" inputmode="decimal" required /></label>
          <label>DeepSeek 缓存输入 / 百万 Token<input v-model="draft.deepseekApps.tokenRates.input_cached" inputmode="decimal" required /></label>
          <label>DeepSeek 输出 / 百万 Token<input v-model="draft.deepseekApps.tokenRates.output" inputmode="decimal" required /></label>
        </div>
        <p class="payment-fine">工具基准价为 2026-11-13 版本，包含语音识别限时折扣。供应商调价时须更新价目版本；预留不足或用量缺失的请求转入待核对。</p>
      </fieldset>
      <fieldset :disabled="busy"><legend>请求限制</legend><div class="payment-form-grid"><label>输入 Token 上限<input v-model.number="draft.maxInputTokens" type="number" min="4096" max="262144" required /></label><label>输出 Token 上限<input v-model.number="draft.maxOutputTokens" type="number" min="16" max="16384" required /></label><label>每人并发数<input v-model.number="draft.perUserConcurrent" type="number" min="1" max="4" required /></label><label>每分钟请求数<input v-model.number="draft.requestsPerMinute" type="number" min="1" max="60" required /></label></div></fieldset>
      <fieldset :disabled="busy"><legend>服务状态</legend><label class="payment-check"><input v-model="draft.published" type="checkbox" />公布售价</label><label class="payment-check"><input v-model="draft.usageVerified" type="checkbox" />已核验供应商最终用量协议</label><label class="payment-check"><input v-model="draft.boundVerified" type="checkbox" />已核验请求费用上限</label><label class="payment-check"><input v-model="draft.enabled" type="checkbox" />启用站内直供</label></fieldset>
      <p class="payment-fine">保存后仅影响新请求。充值金额、商品和支付开关沿用网站支付管理。</p>
      <p v-if="error" class="form-message error" role="alert">{{ error }}</p><p v-if="notice" class="form-message success" role="status">{{ notice }}</p>
      <TsButton variant="primary" class="primary-btn" type="submit" :disabled="busy">{{ busy ? '处理中…' : '保存服务配置' }}</TsButton>
    </form>
    <section v-if="settings" class="payment-reconciliation"><h3>待核对请求</h3><p v-if="!reviews.length" class="payment-muted">目前没有待核对的请求。</p>
      <article v-for="item in reviews" :key="item.request_id" class="payment-review-row"><h4>{{ item.model }} · {{ usageStatus(item.state) }}</h4><code>{{ item.request_id }}</code><p>冻结 ¥{{ moneyAtoms(item.hold_atoms) }} · {{ item.error_code }}</p><p v-if="item.final_usage || item.observed_usage" class="payment-fine">{{ JSON.stringify(item.final_usage || item.observed_usage) }}</p><label>供应商核对凭据编号<input v-model="proofs[item.request_id]" required minlength="8" maxlength="200" /></label><TsButton variant="secondary" class="ghost-btn" type="button" :disabled="busy" @click="reconcile(item, item.final_usage || item.observed_usage ? 'settle' : 'release')">{{ item.final_usage || item.observed_usage ? '按凭据结算' : '凭未消费证明释放' }}</TsButton></article>
    </section>
  </section>
</template>


<style scoped>
.llm-settings { min-width: 0; }
.payment-settings-form { display: grid; gap: 1rem; margin-top: 1rem; }
.payment-settings-form fieldset { min-width: 0; border: 1px solid var(--ts-border); border-radius: 12px; padding: 1rem; }
.payment-settings-form legend { padding: 0 .4rem; }
.payment-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: .8rem; }
.payment-form-three { grid-template-columns: repeat(3, minmax(0,1fr)); }
.payment-settings-form label,.payment-review-row label { display: grid; gap: .3rem; min-width: 0; }
.payment-settings-form .payment-check { display: flex; align-items: center; gap: .5rem; margin-top: .55rem; }
.payment-check input { width: 1rem; height: 1rem; flex: none; }
.payment-fine,.payment-muted { color: var(--ts-muted); }
.payment-reconciliation { margin-top: 1.2rem; }
.payment-review-row { padding-block: .8rem; border-top: 1px solid var(--ts-border); overflow-wrap: anywhere; }
@media(max-width:640px){ .payment-form-grid,.payment-form-three { grid-template-columns: 1fr; } }
</style>
