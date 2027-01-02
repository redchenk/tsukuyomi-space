import { computed, onMounted, ref } from 'vue';
import names from '../../../shared/email-oauth-providers.json';
import google from '../assets/icons/google-login.png?provider-icon';
import microsoft from '../assets/icons/microsoft-login.svg';
import linuxdo from '../assets/icons/linuxdo-login.svg';
import cloudflare from '../assets/icons/cloudflare-login.svg';
import discord from '../assets/icons/discord-login.svg';
import { loadPublicSettings } from '../api/client';
import { uiText } from '../i18n/runtime';

const images = { google, microsoft, linuxdo, cloudflare, discord };
const providers = Object.entries(names).map(([id, name]) => ({ id, name, image: images[id] }));

export function useEmailProviders(accounts) {
  const settings = ref({});
  onMounted(async () => {
    try { settings.value = await loadPublicSettings(); }
    catch { /* Keep existing links manageable if settings cannot be loaded. */ }
  });
  return computed(() => providers.map(provider => ({
    ...provider,
    account: accounts?.value.find(row => row?.provider === provider.id)
  })).filter(({ id, account }) => account || id === 'github' || settings.value[`${id}OAuthEnabled`] === true));
}

export function oauthErrorMessage(id, error) {
  const name = id === 'qq' ? 'QQ' : names[id];
  switch (error) {
    case `${id}_not_configured`: return uiText('{0} 登录暂未配置，请稍后再试', [name]);
    case `${id}_start_failed`: return uiText('{0} 登录启动失败，请稍后再试', [name]);
    case `${id}_missing_code`: return uiText('{0} 回调缺少授权码，请重新登录', [name]);
    case `${id}_callback_failed`: return uiText('{0} 回调处理失败，请稍后再试', [name]);
    case `${id}_denied`: return uiText('{0} 授权已取消', [name]);
    case `${id}_already_bound`: return uiText('该 {0} 或当前账号已有其他绑定，请检查后重试', [name]);
    case `${id}_invalid_state`: return uiText('{0} 登录状态已过期，请重新授权', [name]);
    case `${id}_account_unavailable`: return uiText('账号不可用');
    case `${id}_login_required`: return uiText('请先登录网站，再在用户中心绑定 {0}', [name]);
    case `${id}_email_required`: return uiText('请先为当前账号绑定邮箱');
    default: return uiText('{0} 登录暂时无法连接，请稍后重试', [name]);
  }
}
