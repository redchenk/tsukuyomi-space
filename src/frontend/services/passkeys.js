import { authFetch, parseResponse } from '../api/client';
import { uiText } from '../i18n/runtime';

export const supported = () => Boolean(window.isSecureContext && window.PublicKeyCredential && navigator.credentials);

export async function send(path, body = {}) {
  const response = await authFetch('/api/auth/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const result = await parseResponse(response);
  if (response.status === 428 && result.twoFactorRequired) return { twoFactorRequired: true };
  if (!result.success) throw Object.assign(new Error(result.message || uiText('请求失败，请重试')), { status: response.status });
  return result.data;
}

export async function passkey(action, params) {
  if (!supported()) throw new Error(uiText('请使用支持通行密钥的浏览器'));
  const path = 'passkeys/' + action;
  const [{ startRegistration, startAuthentication }, { flow, options }] = await Promise.all([
    import('@simplewebauthn/browser'), send(path + '/options', params)
  ]);
  let response;
  try {
    const prompt = action === 'enroll' ? startRegistration : startAuthentication;
    response = await prompt({ optionsJSON: options });
  } catch (e) {
    throw new Error(e.name === 'InvalidStateError' ? uiText('这把通行密钥已添加') : uiText('未完成设备验证，请重试或使用其他登录方式'));
  }
  return send(path, { flow, response, redirect: params.redirect });
}
