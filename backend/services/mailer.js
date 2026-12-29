const crypto = require('crypto');
const tls = require('tls');
const { stills } = require('./mail-stills');
const config = require('../config');
const { escapeHtml, renderMailFrame, renderMailHeading, renderMailPanel, renderMailNotice, renderMailAction } = require('./mail-design');

const EMAIL_CODE_TTL_MS = config.emailCodeTtlMs;
const EMAIL_CODE_COOLDOWN_MS = config.emailCodeCooldownMs;
const VERIFICATION_COPY = Object.freeze({
    register: {
        title: '注册验证码',
        englishLead: 'Create your account',
        instruction: '请返回注册页面输入验证码。'
    },
    login: {
        title: '登录验证码',
        englishLead: 'Sign in securely',
        instruction: '请返回登录页面输入验证码。'
    },
    oauth_bind: {
        title: '绑定邮箱验证码',
        englishLead: 'Connect your email',
        instruction: '请返回账户页面完成邮箱绑定。'
    },
    password_reset: {
        title: '重设密码验证码',
        englishLead: 'Reset your password',
        instruction: '请返回重设密码页面输入验证码。'
    }
});

function encodeMimeWord(text) {
    return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

function normalizeMailboxAddress(value) {
    const address = String(value || '').trim();
    if (!/^[^@\s<>\r\n]+@[^@\s<>\r\n]+$/.test(address)) {
        throw new Error('Invalid mailbox address');
    }
    return address;
}

function normalizeSiteUrl(value) {
    const siteUrl = String(value || '').trim();
    try {
        const parsed = new URL(siteUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Unsupported protocol');
        return siteUrl.replace(/\/$/, '');
    } catch (_) {
        return 'https://yachiyo.hk';
    }
}

function wrapBase64(value) {
    return (Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8'))
        .toString('base64')
        .match(/.{1,76}/g)
        ?.join('\r\n') || '';
}

function renderVerificationEmail({
    code,
    purpose = 'register',
    ttlMinutes = 10,
    siteUrl = config.publicSiteUrl
}) {
    const copy = Object.hasOwn(VERIFICATION_COPY, purpose) ? VERIFICATION_COPY[purpose] : VERIFICATION_COPY.register;
    const safeCode = String(code || '').trim();
    const safeTtlMinutes = Math.max(1, Math.ceil(Number(ttlMinutes) || 10));
    const safeSiteUrl = normalizeSiteUrl(siteUrl);
    // Some clients only show the subject. Only a six-digit code belongs in the header.
    const subject = /^\d{6}$/.test(safeCode) ? `${safeCode} · 月读空间${copy.title}` : `【月读空间】${copy.title}`;
    const preheader = `${safeCode} 是你的月读空间${copy.title}，${safeTtlMinutes} 分钟内有效。请勿向他人透露。`;
    const disclaimer = '月读空间不会向你索要密码或验证码。';
    const text = [
        preheader,
        `${copy.instruction} ${copy.englishLead}.`,
        '若非本人操作，请忽略这封邮件。',
        disclaimer,
        '',
        `返回月读空间：${safeSiteUrl}`,
        `Tsukuyomi Space · ${new URL(safeSiteUrl).hostname}`
    ].join('\r\n');
    const body = renderMailHeading({ center: true, label: `✦  ${copy.englishLead}  ✦`, title: copy.title, lead: copy.instruction })
        + renderMailPanel(`<div class="mail-code" dir="ltr" style="color:#20232b; font-family:'Helvetica Neue',Arial,sans-serif; font-variant-numeric:tabular-nums; font-size:42px; line-height:1.2; font-weight:800; letter-spacing:5px; text-shadow:-1px 1px #ffb0c8,1px -1px #79e5e0; text-align:center; -webkit-user-select:all; user-select:all;">${escapeHtml(safeCode)}</div>
            <p style="margin:6px 0 0; color:#006e74; font-size:13px; line-height:1.6; text-align:center;">${safeTtlMinutes} 分钟内有效 · Valid for ${safeTtlMinutes} ${safeTtlMinutes === 1 ? 'minute' : 'minutes'}</p>`, { code: true })
        + renderMailNotice(`请勿分享验证码。非本人操作请忽略。\n${disclaimer}`, true)
        + renderMailAction(safeSiteUrl, '返回月读空间');
    const html = renderMailFrame({ subject: copy.title, preheader, body, siteUrl: safeSiteUrl });
    return { subject, text, html };
}

const NOTIFICATION_COPY = Object.freeze({
    moderation: {
        label: 'CONTENT REVIEW / 待审核留言',
        defaultTitle: '有新的内容需要审核',
        lead: '请核对内容和审核原因后再决定是否公开。',
        action: '前往审核',
        defaultPath: '/terminal?panel=messages'
    },
    reply: {
        label: 'NEW COMMENT OR REPLY / 新评论或回复',
        defaultTitle: '你的内容有了新评论或回复',
        lead: '你分享的内容收到了新评论或回复。',
        action: '查看内容',
        defaultPath: '/notifications'
    },
    like: {
        label: 'NEW LIKE / 新点赞',
        defaultTitle: '你的创作收到了新点赞',
        lead: '有人喜欢你在月读空间分享的内容。',
        action: '查看动态',
        defaultPath: '/notifications'
    },
    login_alert: {
        label: 'ACCOUNT SECURITY / 账户安全',
        defaultTitle: '新地点登录提醒',
        lead: '你的账户在新地点登录。如果是你本人操作，无需处理。',
        action: '检查账户',
        defaultPath: '/user-center'
    }
});

function mailPreview(value, maxLength = 360) {
    const clean = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLength) return clean;
    return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

function notificationActionUrl(link, siteUrl, defaultPath) {
    const base = new URL(normalizeSiteUrl(siteUrl));
    try {
        const candidate = String(link || defaultPath).trim();
        const target = new URL(candidate, base);
        if (target.origin !== base.origin || !['http:', 'https:'].includes(target.protocol)) {
            return new URL(defaultPath, base).href;
        }
        return target.href;
    } catch (_) {
        return new URL(defaultPath, base).href;
    }
}

function notificationDate(value) {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).format(date);
}

function renderNotificationEmail({
    type = 'reply',
    title,
    content,
    link,
    actorName,
    location,
    device,
    ip,
    occurredAt,
    siteUrl = config.publicSiteUrl
} = {}) {
    const copy = Object.hasOwn(NOTIFICATION_COPY, type) ? NOTIFICATION_COPY[type] : NOTIFICATION_COPY.reply;
    const safeTitle = mailPreview(title, 100) || copy.defaultTitle;
    const safeContent = mailPreview(content);
    const safeActorName = mailPreview(actorName, 80);
    const actionUrl = notificationActionUrl(link, siteUrl, copy.defaultPath);
    const details = type === 'login_alert'
        ? [
            ['登录地点', mailPreview(location, 120) || '未知地点'],
            ['设备 / 浏览器', mailPreview(device, 160) || '未知设备'],
            ['IP 地址', mailPreview(ip, 80) || '未提供'],
            ['登录时间', notificationDate(occurredAt) || '未提供']
        ]
        : [];
    const subject = `【月读空间】${safeTitle}`;
    const actor = type === 'login_alert' ? '' : safeActorName;
    const excerpt = type === 'login_alert' ? '' : safeContent;
    const lead = !excerpt || type === 'moderation' ? copy.lead : '';
    const notice = type === 'moderation'
        ? '你已开启审核邮件提醒，可在 Terminal → 通知设置中关闭。'
        : type === 'login_alert'
            ? '若非本人登录，请立即修改密码。\n月读空间不会通过邮件索要密码或验证码。'
            : '';
    const text = [
        safeTitle,
        lead,
        actor && `来自：${actor}`,
        excerpt,
        ...details.map(([label, value]) => `${label}：${value}`),
        notice,
        `${copy.action}：${actionUrl}`,
        '月读空间 · Tsukuyomi Space'
    ].filter(Boolean).join('\r\n');
    const detailRows = details.map(([label, value], index) => `
        <tr><td width="88" valign="top" style="padding:${index ? '10px' : '0'} 12px 0 0; color:#636874; font-size:12px; line-height:1.8;">${escapeHtml(label)}</td>
        <td valign="top" style="padding:${index ? '10px' : '0'} 0 0; color:#20232b; font-size:13px; line-height:1.8; overflow-wrap:anywhere; word-break:break-word;">${escapeHtml(value)}</td></tr>`).join('');
    const body = renderMailHeading({ label: copy.label, title: safeTitle, lead })
        + (actor ? `<p style="margin:14px 0 0; color:#636874; font-size:13px; line-height:1.8; overflow-wrap:anywhere; word-break:break-word;">来自 <strong style="color:#20232b;">${escapeHtml(actor)}</strong></p>` : '')
        + (details.length ? renderMailPanel(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%; table-layout:fixed;">${detailRows}</table>`) : '')
        + (excerpt ? renderMailPanel(escapeHtml(excerpt)) : '')
        + (notice ? renderMailNotice(notice) : '')
        + renderMailAction(actionUrl, copy.action);
    const preheader = [actor, excerpt || copy.lead].filter(Boolean).join(' · ');
    const html = renderMailFrame({ subject, preheader: mailPreview(preheader, 100), body, siteUrl: normalizeSiteUrl(siteUrl) });
    return { subject, text, html };
}

function buildMultipartMessage({ fromName, fromEmail, toEmail, content }) {
    const sender = normalizeMailboxAddress(fromEmail);
    const recipient = normalizeMailboxAddress(toEmail);
    const boundary = `tsukuyomi_${crypto.randomBytes(18).toString('hex')}`;
    const related = 'stills_' + crypto.randomBytes(18).toString('hex');
    const images = stills.filter(({ cid }) => content.html.includes(`src="cid:${cid}"`));
    const messageId = `${crypto.randomBytes(18).toString('hex')}@${sender.split('@')[1]}`;
    return [
        `From: ${encodeMimeWord(fromName || '月读空间')} <${sender}>`,
        `To: <${recipient}>`,
        `Subject: ${encodeMimeWord(content.subject)}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: <${messageId}>`,
        'Auto-Submitted: auto-generated',
        'X-Auto-Response-Suppress: All',
        'MIME-Version: 1.0',
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(content.text),
        `--${boundary}`,
        ...(images.length ? [`Content-Type: multipart/related; type="text/html"; boundary="${related}"`, '', `--${related}`] : []),
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(content.html),
        ...images.flatMap(({ cid, wire }) => [
            `--${related}`,
            'Content-Type: image/jpeg',
            'Content-Transfer-Encoding: base64',
            `Content-ID: <${cid}>`,
            'Content-Disposition: inline',
            '',
            wire
        ]),
        ...(images.length ? [`--${related}--`] : []),
        `--${boundary}--`,
        ''
    ].join('\r\n');
}

function buildNotificationMessage({ fromName, fromEmail, toEmail, notification = {} }) {
    return buildMultipartMessage({
        fromName,
        fromEmail,
        toEmail,
        content: renderNotificationEmail(notification)
    });
}

function renderCampaignEmail({ subject, body, actionUrl = '', actionLabel = '查看详情', siteUrl = config.publicSiteUrl }) {
    const title = String(subject || '');
    const content = String(body || '').replace(/\r\n?/g, '\n');
    const url = actionUrl ? notificationActionUrl(actionUrl, siteUrl, '/') : '';
    const text = [title, '', content, ...(url ? ['', `${actionLabel}：${url}`] : []), '', '月读空间 · 此邮件由管理员发送，请勿直接回复。'].join('\n');
    const html = renderMailFrame({
        subject: `【月读空间】${title}`, preheader: mailPreview(content, 100), siteUrl: normalizeSiteUrl(siteUrl),
        body: renderMailHeading({ label: '来自月读空间', title })
            + renderMailPanel(escapeHtml(content).replace(/\n/g, '<br>'))
            + (url ? renderMailAction(url, actionLabel) : '')
    });
    return { subject: `【月读空间】${title}`, text, html };
}

function buildCampaignMessage({ fromName, fromEmail, toEmail, campaign }) {
    return buildMultipartMessage({ fromName, fromEmail, toEmail, content: renderCampaignEmail(campaign) });
}

async function sendCampaignEmail(toEmail, campaign) {
    const smtp = config.smtp;
    if (!smtp.user || !smtp.pass) throw new Error('SMTP credentials are not configured');
    const message = buildCampaignMessage({ fromName: smtp.fromName, fromEmail: smtp.user, toEmail, campaign });
    await sendSmtpMessage(toEmail, message);
}

function renderPlayTestInvitation(invitationUrl) {
    const content = require('./play-test-invitation-content').build(invitationUrl);
    const { subject, body, actionUrl, actionLabel } = content;
    return {
        subject: `【月读空间】${subject}`,
        text: `${body}\n\n${actionLabel}：${actionUrl}\n\n此邮件由月读空间发送，请使用正文中的联系邮箱反馈。`,
        html: renderMailFrame({ subject, preheader: `使用报名邮箱${actionLabel}，安装月读空间。`, siteUrl: normalizeSiteUrl(config.publicSiteUrl),
            body: renderMailHeading({ label: content.track === 'internal' ? 'GOOGLE PLAY · 内部测试' : 'GOOGLE PLAY · 封闭测试', title: subject })
                + renderMailPanel(escapeHtml(body).replace(/\n/g, '<br>'))
                + renderMailAction(actionUrl, actionLabel) })
    };
}

function buildPlayTestInvitationMessage({ fromName, fromEmail, toEmail, invitationUrl }) {
    return buildMultipartMessage({ fromName, fromEmail, toEmail, content: renderPlayTestInvitation(invitationUrl) });
}

async function sendPlayTestInvitation(toEmail, invitationUrl) {
    const smtp = config.smtp;
    if (!smtp.user || !smtp.pass) throw new Error('SMTP credentials are not configured');
    const message = buildPlayTestInvitationMessage({ fromName: smtp.fromName, fromEmail: smtp.user, toEmail, invitationUrl });
    await sendSmtpMessage(toEmail, message);
}

function buildVerificationMessage({
    fromName,
    fromEmail,
    toEmail,
    code,
    purpose,
    ttlMinutes,
    siteUrl
}) {
    return buildMultipartMessage({
        fromName, fromEmail, toEmail,
        content: renderVerificationEmail({ code, purpose, ttlMinutes, siteUrl })
    });
}

function createSmtpClient() {
    const smtp = config.smtp;
    const socket = tls.connect({
        host: smtp.host,
        port: smtp.port,
        servername: smtp.host,
        rejectUnauthorized: true
    });
    socket.setEncoding('utf8');
    socket.setTimeout(15000);

    let buffer = '';
    const pending = [];

    const failPending = (error) => {
        while (pending.length) pending.shift().reject(error);
    };
    socket.on('error', failPending);
    socket.on('timeout', () => {
        failPending(new Error('SMTP connection timed out'));
        socket.destroy();
    });
    socket.on('close', () => failPending(new Error('SMTP connection closed')));

    socket.on('data', (chunk) => {
        buffer += chunk;
        let index;
        while ((index = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, index + 1).replace(/\r?\n$/, '');
            buffer = buffer.slice(index + 1);
            const waiter = pending[0];
            if (waiter) waiter.lines.push(line);
            if (/^\d{3} /.test(line) && waiter) {
                pending.shift();
                const code = Number(line.slice(0, 3));
                if (waiter.expected.includes(code)) {
                    waiter.resolve(waiter.lines.join('\n'));
                } else {
                    waiter.reject(new Error(`SMTP ${code}: ${waiter.lines.join('\n')}`));
                }
            }
        }
    });

    const read = (expected) => new Promise((resolve, reject) => {
        pending.push({ expected, lines: [], resolve, reject });
    });

    const write = async (line, expected = [250]) => {
        socket.write(`${line}\r\n`);
        return read(expected);
    };

    return { socket, read, write };
}

async function sendVerificationEmail(email, code, purpose) {
    const smtp = config.smtp;
    if (!smtp.user || !smtp.pass) {
        throw new Error('SMTP credentials are not configured');
    }

    const message = buildVerificationMessage({
        fromName: smtp.fromName,
        fromEmail: smtp.user,
        toEmail: email,
        code,
        purpose,
        ttlMinutes: Math.floor(EMAIL_CODE_TTL_MS / 60000),
        siteUrl: config.publicSiteUrl
    });

    await sendSmtpMessage(email, message);
}

async function sendSmtpMessage(email, message) {
    const smtp = config.smtp;
    const recipient = normalizeMailboxAddress(email);
    const client = createSmtpClient();
    try {
        await client.read([220]);
        await client.write(`EHLO ${smtp.host}`, [250]);
        await client.write('AUTH LOGIN', [334]);
        await client.write(Buffer.from(smtp.user).toString('base64'), [334]);
        await client.write(Buffer.from(smtp.pass).toString('base64'), [235]);
        await client.write(`MAIL FROM:<${smtp.user}>`, [250]);
        await client.write(`RCPT TO:<${recipient}>`, [250, 251]);
        await client.write('DATA', [354]);
        client.socket.write(`${message}\r\n.\r\n`);
        await client.read([250]);
        // DATA acceptance is the delivery handoff. A failed session shutdown
        // cannot undo it and must not make callers retry an accepted message.
        try { await client.write('QUIT', [221]); } catch (_) { /* Already accepted. */ }
    } finally {
        client.socket.end();
    }
}

async function sendNotificationEmail(toEmail, notification) {
    const smtp = config.smtp;
    if (!smtp.user || !smtp.pass) throw new Error('SMTP credentials are not configured');
    const message = buildNotificationMessage({
        fromName: smtp.fromName,
        fromEmail: smtp.user,
        toEmail,
        notification: { ...notification, siteUrl: config.publicSiteUrl }
    });
    await sendSmtpMessage(toEmail, message);
}

module.exports = {
    renderPlayTestInvitation,
    buildPlayTestInvitationMessage,
    sendPlayTestInvitation,
    renderCampaignEmail,
    buildCampaignMessage,
    sendCampaignEmail,
    EMAIL_CODE_TTL_MS,
    EMAIL_CODE_COOLDOWN_MS,
    buildVerificationMessage,
    buildNotificationMessage,
    renderVerificationEmail,
    renderNotificationEmail,
    sendVerificationEmail,
    sendNotificationEmail
};
