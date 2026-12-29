const fs = require('node:fs');
const path = require('node:path');
const PostalMime = require('postal-mime');
const { buildVerificationMessage, buildNotificationMessage, buildCampaignMessage, buildPlayTestInvitationMessage } = require('../backend/services/mailer');
const { escapeHtml } = require('../backend/services/mail-design');

// Render the real MIME output with fixture data.
// This script never connects to SMTP or sends a message.
const samples = [
    ['login', '登录验证码', { purpose: 'login' }],
    ['register', '注册验证码', { purpose: 'register' }],
    ['oauth_bind', '绑定邮箱', { purpose: 'oauth_bind' }],
    ['password_reset', '重设密码', { purpose: 'password_reset' }],
    ['reply', '评论与回复', { type: 'reply', title: '你的文章有了新回复', content: '月色真好。谢谢你分享的故事，下次也一起看看樱花吧。', actorName: '月下访客', link: '/articles/247#comments' }],
    ['like', '点赞提醒', { type: 'like', title: '你的创作收到了新点赞', content: '有人喜欢你分享的「月下樱花」。', actorName: '月下访客', link: '/notifications' }],
    ['moderation', '待审核提醒', { type: 'moderation', content: '一条新的留言需要人工审核，请在网站核对内容与审核原因。', actorName: '月下访客', link: '/terminal?panel=messages' }],
    ['login_alert', '异地登录', { type: 'login_alert', location: 'CN · 江苏 · 苏州', device: 'Safari / iPhone', ip: '203.0.113.2', occurredAt: '2026-10-06T10:00:00Z' }],
    ['campaign', '自定义邮件', { campaign: { subject: '本周更新', body: '欢迎回到月读空间。\n\n现在可以在房间设置中预览开场动画了。', actionUrl: '/room/settings', actionLabel: '打开房间设置' } }],
    ['internal', '内部测试', { invitationUrl: 'https://play.google.com/apps/internaltest/123456789' }],
    ['closed', '封闭测试', { invitationUrl: `https://play.google.com/apps/testing/${require('../shared/play-testing.json').packageName}` }]
];

function buildSample(data) {
    const common = { fromName: '月读空间', fromEmail: 'notice@example.test', toEmail: 'reader@example.test' };
    const siteUrl = 'https://yachiyo.hk';
    if (data.purpose) return buildVerificationMessage({ ...common, ...data, code: '628104', ttlMinutes: 10, siteUrl });
    if (data.campaign) return buildCampaignMessage({ ...common, campaign: { ...data.campaign, siteUrl } });
    if (data.invitationUrl) return buildPlayTestInvitationMessage({ ...common, ...data });
    return buildNotificationMessage({ ...common, notification: { ...data, siteUrl } });
}

async function main() {
    const out = path.resolve(process.argv[2] || '.codex_tmp/email-preview');
    fs.mkdirSync(out, { recursive: true });
    const fixtures = [];
    for (const [name, label, data] of samples) {
        const message = buildSample(data);
        const parsed = await PostalMime.parse(Buffer.from(message));
        let html = parsed.html;
        for (const asset of parsed.attachments) {
            if (asset.mimeType !== 'image/jpeg' || !asset.contentId) throw new Error('Unexpected preview resource');
            const cid = asset.contentId.replace(/^<|>$/g, '');
            html = html.replace(`src="cid:${cid}"`, `src="data:image/jpeg;base64,${Buffer.from(asset.content).toString('base64')}"`);
        }
        if (html.includes('src="cid:')) throw new Error('Unresolved preview resource');
        fs.writeFileSync(path.join(out, `${name}.html`), html);
        fs.writeFileSync(path.join(out, `${name}.eml`), message);
        const preview = parsed.html.match(/<div aria-hidden="true"[^>]*>([^<]*)<\/div>/)?.[1] || '';
        fixtures.push({ name, label, subject: parsed.subject, preview, bytes: Buffer.byteLength(message) });
    }
    fs.writeFileSync(path.join(out, 'samples.json'), JSON.stringify(fixtures, null, 2) + '\n');
    const links = fixtures.map(({ name, label, subject, preview, bytes }, i) =>
        `<a href="${name}.html" target="mail-preview" data-subject="${escapeHtml(subject)}" data-preview="${preview}" data-file="${name}.eml" data-size="${(bytes / 1024).toFixed(1)} KiB" aria-current="${i === 0}">${escapeHtml(label)}</a>`
    ).join('');
    fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>月读空间 · 邮件预览</title><style>
      :root{color-scheme:light only}*{box-sizing:border-box}body{margin:0;background:#fafafb;color:#20232b;font:14px/1.6 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif}
      main{display:grid;grid-template-columns:minmax(290px,350px) minmax(0,1fr);gap:8px;max-width:1000px;margin:auto}section{padding:32px 16px}
      h1{margin:0;font-size:21px}p{color:#636874;margin:8px 0 18px}nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:28px}
      a{color:#006e74;font-weight:600;text-decoration:none}nav a{padding:7px 13px;background:#f0f2f5;border-radius:99px;color:#343946;font-size:13px}nav a[aria-current=true]{background:#22242b;color:white}
      article{border:1px solid #e4e6ea;border-radius:16px;background:white;padding:14px 16px;margin:8px 0 12px}article strong{display:block;font-size:16px;margin:2px 0}small{font-size:12px;color:#636874}#snippet{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
      iframe{display:block;border:0;width:100%;height:100vh;min-height:600px}
      @media(max-width:760px){main{display:block}section{padding:16px 12px 0}nav{flex-wrap:nowrap;overflow:auto;white-space:nowrap;padding-bottom:6px;margin-bottom:10px}}
    </style></head><body><main><section><h1>月读空间 · 邮件预览</h1><p>使用示例数据，仅供本地预览。</p><nav>${links}</nav>
    <small>通知示意 · 实际显示取决于邮箱和系统设置</small>
    <article aria-live="polite"><small>月读空间</small><strong id="subject"></strong><div id="snippet"></div></article>
    <a id="download" download></a></section><iframe name="mail-preview" title="邮件正文预览" src="login.html"></iframe></main>
    <script>
      const links = document.querySelectorAll('nav a');
      function show(link) {
        links.forEach(item => item.setAttribute('aria-current', String(item === link)));
        document.querySelector('#subject').textContent = link.dataset.subject;
        document.querySelector('#snippet').textContent = link.dataset.preview;
        const download = document.querySelector('#download');
        download.href = link.dataset.file;
        download.textContent = '下载示例邮件 · ' + link.dataset.size;
      }
      links.forEach(link => link.addEventListener('click', () => show(link)));
      show(links[0]);
    </script></body></html>`);
    console.log(`Email previews: ${path.join(out, 'index.html')}`);
    console.log(`Types: ${fixtures.length}; MIME size: ${Math.min(...fixtures.map(row => row.bytes))}–${Math.max(...fixtures.map(row => row.bytes))} bytes`);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = { samples };
