const express = require('express');
const { newYear2027Enabled } = require('../services/new-year-edition');
const config = require('../config');
const adminRepository = require('../repositories/admin-repository');
const objectStorage = require('../services/object-storage');
const { prepareOssSettingsUpdate } = require('../services/oss-settings');
const {
    EMAIL_NOTIFICATION_KEYS,
    EMAIL_NOTIFICATION_KEY_SET,
    emailNotificationSettings,
    MODERATION_EMAIL_PREFIX
} = require('../services/notification-settings');
const { requireSuperAdmin } = require('../middleware/auth');
const { ok, fail } = require('../utils/management-response');

const router = express.Router();

const SITE_SETTING_KEYS = [
    'newYear2027Enabled',
    'siteTitle',
    'siteAnnouncement',
    'sakuraEffect',
    'scanlineEffect',
    'visitPopupEnabled',
    'visitPopupTitle',
    'visitPopupContent',
    'visitPopupButton',
    'messageReviewKeywords',
    'beianText',
    'beianUrl',
    'mpsBeianText',
    'mpsBeianUrl',
    'mpsBeianIcon'
];
const OSS_SETTING_KEYS = [
    'ossEnabled',
    'ossProvider',
    'ossEndpoint',
    'ossRegion',
    'ossBucket',
    'ossAccessKeyId',
    'ossAccessKeySecret',
    'ossPublicBaseUrl',
    'ossPrefix',
    'ossUploadPath',
    'ossDefaultStorage',
    'ossFileNameMode',
    'ossForcePathStyle'
];
const OSS_SETTING_KEY_SET = new Set(OSS_SETTING_KEYS);

function parseSettingValue(value) {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
}

function normalizePublicBaseUrl(value) {
    const url = String(value || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) return '';
    try {
        return new URL(url).toString().replace(/\/+$/, '');
    } catch (_) {
        return '';
    }
}

function normalizeEndpointUrl(value) {
    const endpoint = String(value || '').trim().replace(/\/+$/, '');
    if (!endpoint) return '';
    const url = /^https?:\/\//i.test(endpoint) ? endpoint : `http://${endpoint}`;
    try {
        return new URL(url).toString().replace(/\/+$/, '');
    } catch (_) {
        return '';
    }
}

async function testPublicResourceUrl(publicBaseUrl) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const startedAt = Date.now();
    try {
        let response = await objectStorage.fetchOutbound(publicBaseUrl, {
            method: 'HEAD',
            redirect: 'error',
            signal: controller.signal
        });
        if (response.status === 405 || response.status === 403) {
            response = await objectStorage.fetchOutbound(publicBaseUrl, {
                method: 'GET',
                redirect: 'error',
                signal: controller.signal
            });
        }
        return {
            ok: response.ok || response.status === 403,
            status: response.status,
            statusText: response.statusText,
            url: response.url || publicBaseUrl,
            elapsedMs: Date.now() - startedAt
        };
    } finally {
        clearTimeout(timeout);
    }
}

router.get('/settings', (req, res) => {
    try {
        const superAdmin = req.user.role === 'super_admin';
        const allowed = superAdmin ? null : new Set(SITE_SETTING_KEYS);
        const rows = adminRepository.listSettings().filter(row => (
            row.key !== 'ossAccessKeySecret' && !row.key.startsWith(MODERATION_EMAIL_PREFIX) && (!allowed || allowed.has(row.key))
        ));
        const settings = Object.fromEntries(rows.map(row => [row.key, parseSettingValue(row.value)]));
        ok(res, {
            ...settings,
            newYear2027Enabled: newYear2027Enabled(settings.newYear2027Enabled, config),
            ...(superAdmin ? { ...emailNotificationSettings(), mailConfigured: Boolean(config.smtp.user && config.smtp.pass), ossCredentialsConfigured: objectStorage.hasUploadParams() } : {})
        });
    } catch (error) {
        console.error('Admin settings get error:', error);
        fail(res, 500, '无法读取系统配置');
    }
});

router.post('/settings', async (req, res) => {
    try {
        let settings = { ...(req.body || {}) };
        const superAdmin = req.user.role === 'super_admin';
        if (!superAdmin && Object.keys(settings).some(key => OSS_SETTING_KEY_SET.has(key) || key === 'ossUpdateCredentials' || EMAIL_NOTIFICATION_KEY_SET.has(key))) {
            return fail(res, 403, '需要超级管理员权限');
        }
        if (Object.hasOwn(settings, 'newYear2027Enabled') && typeof settings.newYear2027Enabled !== 'boolean') {
            return fail(res, 400, '元旦特别版设置必须为布尔值');
        }
        if (superAdmin && EMAIL_NOTIFICATION_KEYS.some(key =>
            Object.prototype.hasOwnProperty.call(settings, key) && typeof settings[key] !== 'boolean'
        )) {
            return fail(res, 400, '邮件通知设置必须为布尔值');
        }
        const allowed = superAdmin
            ? [...SITE_SETTING_KEYS, ...OSS_SETTING_KEYS, ...EMAIL_NOTIFICATION_KEYS]
            : SITE_SETTING_KEYS;
        if (superAdmin) settings = prepareOssSettingsUpdate(settings, objectStorage.getSettings());
        if (superAdmin) await objectStorage.validateSettingsUrls(settings);
        adminRepository.saveSettings(settings, allowed);
        ok(res, null, '配置已保存');
    } catch (error) {
        if (error.code === 'OSS_CREDENTIAL_UPDATE_INVALID') return fail(res, 400, error.message);
        console.error('Admin settings save error:', error);
        fail(res, error.message?.includes('对象存储') || error.message?.includes('HTTPS') || error.message?.includes('禁止访问') ? 400 : 500, '无法保存系统配置：对象存储地址不安全或无效');
    }
});

router.post('/settings/oss-test', requireSuperAdmin, async (req, res) => {
    try {
        const savedSettings = objectStorage.getSettings();
        const providedSettings = prepareOssSettingsUpdate(req.body || {}, savedSettings);
        const settings = { ...savedSettings, ...providedSettings };
        const checks = [];
        let hasFailure = false;
        let hasPassedNetworkCheck = false;

        const addCheck = (name, status, message, detail = {}) => {
            if (status === 'failed') hasFailure = true;
            if (status === 'passed' && detail.network === true) hasPassedNetworkCheck = true;
            checks.push({ name, status, message, ...detail });
        };

        const rawPublicBaseUrl = String(settings.ossPublicBaseUrl || '').trim();
        if (!rawPublicBaseUrl) {
            addCheck('CDN / 公开访问域名', 'skipped', '未填写，已跳过；不影响保存，会继续使用本站本地静态资源');
        } else {
            const publicBaseUrl = normalizePublicBaseUrl(rawPublicBaseUrl);
            if (!publicBaseUrl) {
                addCheck('CDN / 公开访问域名', 'failed', '格式无效，请填写 http:// 或 https:// 开头的地址');
            } else {
                const result = await testPublicResourceUrl(publicBaseUrl);
                addCheck(
                    'CDN / 公开访问域名',
                    result.ok ? 'passed' : 'failed',
                    result.ok ? `可访问：HTTP ${result.status}` : `访问异常：HTTP ${result.status}`,
                    { ...result, publicBaseUrl, network: true }
                );
            }
        }

        const rawEndpoint = String(settings.ossEndpoint || '').trim();
        if (!rawEndpoint) {
            addCheck('Endpoint', 'skipped', '未填写，无法测试对象存储服务端点连通性');
        } else {
            const endpoint = normalizeEndpointUrl(rawEndpoint);
            if (!endpoint) {
                addCheck('Endpoint', 'failed', '格式无效，请填写域名、IP、IP:端口或完整 http(s) 地址');
            } else {
                const result = await testPublicResourceUrl(endpoint);
                addCheck(
                    'Endpoint',
                    result.ok || result.status < 500 ? 'passed' : 'failed',
                    result.ok || result.status < 500 ? `端点可达：HTTP ${result.status}` : `端点异常：HTTP ${result.status}`,
                    { ...result, endpoint, network: true }
                );
            }
        }

        const missingFields = [
            ['ossBucket', 'Bucket'],
            ['ossAccessKeyId', 'AccessKey ID'],
            ['ossAccessKeySecret', 'AccessKey Secret']
        ].filter(([key]) => !String(settings[key] || '').trim()).map(([, label]) => label);

        if (missingFields.length) {
            addCheck('基础配置', 'failed', `缺少 ${missingFields.join('、')}，后续上传资源前需要补齐`);
        } else {
            addCheck('基础配置', 'passed', 'Bucket 与 AccessKey 已填写');
        }

        try {
            const writeResult = await objectStorage.testWrite(settings);
            if (writeResult.ok) {
                addCheck('上传权限', 'passed', `测试文件上传成功，并已尝试清理：${writeResult.key}`, {
                    elapsedMs: writeResult.elapsedMs,
                    url: writeResult.url,
                    network: true
                });
            } else if (writeResult.skipped) {
                addCheck('上传权限', 'skipped', writeResult.message || '参数不完整，已跳过上传测试');
            }
        } catch (error) {
            addCheck('上传权限', 'failed', `测试文件上传失败：${error.message || '未知错误'}`);
        }

        const usable = !hasFailure && hasPassedNetworkCheck;
        ok(res, {
            usable,
            skipped: !hasPassedNetworkCheck,
            checks
        }, usable ? '对象存储测试通过' : '对象存储测试完成，请查看检查结果');
    } catch (error) {
        if (error.code === 'OSS_CREDENTIAL_UPDATE_INVALID') return fail(res, 400, error.message);
        const aborted = error?.name === 'AbortError';
        ok(res, {
            publicBaseUrl: normalizePublicBaseUrl(req.body?.ossPublicBaseUrl),
            usable: false,
            error: aborted ? '请求超时' : (error.message || '连接失败')
        }, aborted ? '对象存储公开域名测试失败：请求超时' : '对象存储公开域名测试失败：无法连接');
    }
});

module.exports = router;
