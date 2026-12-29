const { assertInlineStills } = require('./mail-stills.cjs');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const PostalMime = require('postal-mime');

process.env.NODE_ENV = 'test';

const {
    buildVerificationMessage,
    renderVerificationEmail,
    buildNotificationMessage,
    renderNotificationEmail
} = require('../backend/services/mailer');

function assertLightweightHtml(html) {
    assert.doesNotMatch(html, /<(?:script|iframe|form|link|source|object)\b|<[a-z][^<>]*\bonerror\s*=|url\s*\(|data:image/i);
    assert.equal(html.match(/<img\b/g)?.length, 1);
    assert.equal(html.match(/src="cid:still-yachiyo-[a-z]+-v3@yachiyo\.hk"/g)?.length, 1);
    assert.doesNotMatch(html, /src="https?:/);
    assert.match(html, /name="color-scheme" content="light only"/);
    assert.doesNotMatch(html, /prefers-color-scheme:dark/);
    assert.match(html, /Tsukuyomi Space/);
    assert.match(html, /background-color:#fafafb/);
    assert.match(html, /background-color:#22242b/);
}

function assertLightweightMessage(parsed, message) {
    assertInlineStills(parsed);
    assert.match(message, /multipart\/related; type="text\/html"/i);
    assertLightweightHtml(parsed.html);
    assert.ok(Buffer.byteLength(message) < 32 * 1024, 'Sample mail exceeds the delivery size budget');
}

describe('verification email template', () => {
    it('renders every verification purpose as a branded bilingual email', () => {
        const purposes = [
            ['register', '注册验证码', 'Create your account'],
            ['login', '登录验证码', 'Sign in securely'],
            ['oauth_bind', '绑定邮箱验证码', 'Connect your email'],
            ['password_reset', '重设密码验证码', 'Reset your password']
        ];

        for (const [purpose, title, englishLead] of purposes) {
            const email = renderVerificationEmail({
                code: '123456',
                purpose,
                ttlMinutes: 10,
                siteUrl: 'https://yachiyo.hk'
            });

            assert.equal(email.subject, `123456 · 月读空间${title}`);
            const firstLine = email.text.split('\r\n')[0];
            assert.ok(firstLine.startsWith(`123456 是你的月读空间${title}，10 分钟内有效。`));
            assert.equal(email.html.match(/<body[^>]*>\s*<div aria-hidden="true"[^>]*>([^<]+)<\/div>/)?.[1], firstLine);
            assert.doesNotMatch(email.html, /href="[^"]*123456/);
            assert.match(email.text, new RegExp(englishLead));
            assert.match(email.html, /Tsukuyomi Space/);
            assert.match(email.html, new RegExp(title));
            assert.match(email.html, /123456/);
            assert.match(email.html, /10 分钟/);
            assert.match(email.html, /href="https:\/\/yachiyo\.hk"/);
            assertLightweightHtml(email.html);
        }
    });

    it('escapes dynamic values in the HTML version', () => {
        const email = renderVerificationEmail({
            code: '<123&456>',
            purpose: 'login',
            ttlMinutes: 10,
            siteUrl: 'https://yachiyo.hk/?next="login"&source=mail'
        });

        assert.equal(email.subject, '【月读空间】登录验证码');
        assert.match(email.html, /&lt;123&amp;456&gt;/);
        assert.match(email.html, /next=&quot;login&quot;&amp;source=mail/);
        assert.doesNotMatch(email.html, /<123&456>/);
    });

    it('puts verification details first in previews and keeps the code as selectable text', () => {
        const email = renderVerificationEmail({
            code: '123456',
            purpose: 'login',
            ttlMinutes: 10,
            siteUrl: 'https://yachiyo.hk'
        });

        assert.match(email.text, /^123456 是你的月读空间登录验证码，10 分钟内有效。/);
        assert.match(email.html, /aria-hidden="true" style="[^"]*mso-hide:all/);
        assert.match(email.html, /class="mail-code"[^>]*>123456<\/div>/);
        assert.match(email.html, /请返回登录页面输入验证码/);
        assertLightweightHtml(email.html);
    });

    it('builds a standards-compatible multipart message with text and HTML fallbacks', async () => {
        const message = buildVerificationMessage({
            fromName: '月读空间',
            fromEmail: 'notice@example.com',
            toEmail: 'user@example.com',
            code: '654321',
            purpose: 'password_reset',
            ttlMinutes: 10,
            siteUrl: 'https://yachiyo.hk'
        });

        assert.match(message, /^From: =\?UTF-8\?B\?/);
        assert.match(message, /MIME-Version: 1\.0/);
        assert.match(message, /Content-Type: multipart\/alternative;/);
        assert.match(message, /Content-Type: text\/plain; charset=UTF-8/);
        assert.match(message, /Content-Type: text\/html; charset=UTF-8/);
        assert.match(message, /Content-Transfer-Encoding: base64/);
        assert.match(message, /Message-ID: <[^>]+@example\.com>/);
        assert.doesNotMatch(message, /\r?\nBcc:/i);

        const parsed = await PostalMime.parse(Buffer.from(message));
        assert.match(parsed.text, /654321/);
        assert.match(parsed.html, /654321/);
        assert.equal(parsed.subject, '654321 · 月读空间重设密码验证码');
        assertLightweightMessage(parsed, message);
    });

    it('keeps leading zeroes and the configured expiration in all notification previews', async () => {
        for (const purpose of ['login', 'register', 'oauth_bind', 'password_reset']) {
            const message = buildVerificationMessage({
                fromEmail: 'notice@example.com', toEmail: 'user@example.com',
                code: '008123', purpose, ttlMinutes: 5
            });
            const parsed = await PostalMime.parse(message);
            assert.match(parsed.subject, /^008123 · 月读空间/);
            assert.match(parsed.text, /^008123 [^\n]*5 分钟内有效/);
            assert.match(parsed.html, /<body[^>]*>\s*<div [^>]*>008123 [^<]*5 分钟内有效/);
            assert.match(parsed.html, /class="mail-code"[^>]*>008123<\/div>/);
            assert.ok(Buffer.byteLength(message) < 29 * 1024);
            assertLightweightMessage(parsed, message);
        }
    });

    it('never puts unexpected code data into the subject', () => {
        for (const code of ['12345', '1234567', '123456\r\nBcc: stranger@example.com']) {
            assert.equal(renderVerificationEmail({ code, purpose: 'login' }).subject, '【月读空间】登录验证码');
        }
    });

    it('draws once per message and keeps the matching artwork, palette and preview together', async t => {
        const { stills, previewHtml } = require('../backend/services/mail-stills');
        let index = 0;
        const draws = t.mock.method(require('node:crypto'), 'randomInt', limit => {
            assert.equal(limit, stills.length);
            return index++;
        });
        const seen = new Set();
        for (const scene of stills) {
            const message = buildVerificationMessage({
                fromEmail: 'notice@example.com', toEmail: 'user@example.com',
                code: '008123', purpose: 'login', ttlMinutes: 5
            });
            const parsed = await PostalMime.parse(message);
            assertInlineStills(parsed);
            seen.add(parsed.attachments[0].contentId);
            assert.ok(parsed.html.includes(scene.cid));
            assert.ok(parsed.html.includes(scene.ink) && parsed.html.includes(scene.accent));
            assert.equal(parsed.subject, '008123 · 月读空间登录验证码');
            assert.match(parsed.html, /class="mail-code"[^>]*>008123<\/div>/);
            const preview = previewHtml(parsed.html);
            assert.ok(preview.includes(scene.base64));
            assert.doesNotMatch(preview, /src="cid:/);
            assert.ok(Buffer.byteLength(message) < 29 * 1024);
        }
        assert.equal(seen.size, 6);
        assert.equal(draws.mock.callCount(), 6);
    });

    it('preserves the text, code and action when artwork is unavailable', async () => {
        const { stills } = require('../backend/services/mail-stills');
        const saved = stills.splice(0);
        try {
            const message = buildVerificationMessage({
                fromEmail: 'notice@example.com', toEmail: 'user@example.com',
                code: '009123', purpose: 'login', ttlMinutes: 5, siteUrl: 'https://yachiyo.hk'
            });
            const parsed = await PostalMime.parse(message);
            assert.equal(parsed.attachments.length, 0);
            assert.doesNotMatch(message, /multipart\/related/i);
            assert.doesNotMatch(parsed.html, /<img|cid:|data:image/);
            assert.match(parsed.text, /^009123 .*5 分钟内有效/);
            assert.match(parsed.html, /class="mail-code"[^>]*>009123<\/div>/);
            assert.match(parsed.html, /href="https:\/\/yachiyo\.hk"/);
        } finally {
            stills.push(...saved);
        }
    });

    it('rejects mailbox header injection', () => {
        assert.throws(() => buildVerificationMessage({
            fromName: '月读空间',
            fromEmail: 'notice@example.com',
            toEmail: 'user@example.com\r\nBcc: attacker@example.com',
            code: '123456',
            purpose: 'login',
            ttlMinutes: 10,
            siteUrl: 'https://yachiyo.hk'
        }), /Invalid mailbox address/);
    });
});

describe('notification email template', () => {
    it('renders branded reply, like and login alerts with readable text fallbacks', async () => {
        for (const type of ['reply', 'like', 'login_alert', 'moderation']) {
            const notification = {
                type,
                title: '月下有新消息',
                content: '一条新的站内动态',
                link: '/notifications',
                actorName: '八千代',
                location: 'CN · 江苏 · 苏州',
                device: 'Safari / iPhone',
                ip: '203.0.113.2',
                occurredAt: '2026-09-23T12:00:00Z',
                siteUrl: 'https://yachiyo.hk'
            };
            const content = renderNotificationEmail(notification);
            assert.match(content.html, /background-color:#fafafb/);
            assert.match(content.html, /月读空间/);
            assert.match(content.html, /border-radius:16px/);
            assert.ok(content.text.startsWith('月下有新消息\r\n'));
            assert.match(content.html, /aria-hidden="true" style="[^"]*mso-hide:all/);
            assert.match(content.text, /https:\/\/yachiyo\.hk\/notifications/);
            assertLightweightHtml(content.html);
            const message = buildNotificationMessage({
                fromName: '月读空间',
                fromEmail: 'notice@example.com',
                toEmail: 'user@example.com',
                notification
            });
            const parsed = await PostalMime.parse(Buffer.from(message));
            assert.match(parsed.subject, /月下有新消息/);
            assert.match(parsed.html, /月读空间/);
            assert.match(parsed.text, /月下有新消息/);
            assertLightweightMessage(parsed, message);
            if (type === 'moderation') {
                assert.match(parsed.html, /待审核留言/);
                assert.match(parsed.text, /通知设置中关闭/);
                assert.match(parsed.html, /前往审核/);
            }
            if (type === 'reply') assert.match(parsed.html, /新评论或回复/);
            if (type === 'login_alert') assert.match(parsed.text, /江苏/);
        }
    });

    it('escapes user content and confines action links to the configured site', () => {
        const content = renderNotificationEmail({
            type: 'reply',
            title: '<img src=x onerror=alert(1)>',
            content: '<script>alert(1)</script>',
            actorName: '"坏人"',
            link: 'https://attacker.example/phish',
            siteUrl: 'https://yachiyo.hk'
        });
        assert.match(content.html, /&lt;script&gt;/);
        assert.match(content.html, /&quot;坏人&quot;/);
        assert.doesNotMatch(content.html, /<script|attacker\.example/i);
        assertLightweightHtml(content.html);
        assert.match(content.html, /href="https:\/\/yachiyo\.hk\/notifications"/);
        assert.throws(() => buildNotificationMessage({
            fromEmail: 'notice@example.com',
            toEmail: 'user@example.com\r\nBcc: attacker@example.com',
            notification: { type: 'like' }
        }), /Invalid mailbox address/);
    });

    it('falls back safely for unknown types and treats long user content as text', () => {
        for (const type of ['constructor', '__proto__', 'unknown']) {
            const mail = renderNotificationEmail({ type, content: 'x'.repeat(10000), actorName: '<img src=x>', link: 'javascript:alert(1)' });
            assert.match(mail.subject, /你的内容有了新评论或回复/);
            assert.match(mail.text, /…/);
            assert.doesNotMatch(mail.html, /href="javascript:/);
            assertLightweightHtml(mail.html);
            const verification = renderVerificationEmail({ purpose: type, code: '628104' });
            assert.match(verification.subject, /注册验证码/);
            assert.match(verification.text, /请返回注册页面输入验证码/);
        }
    });
});
