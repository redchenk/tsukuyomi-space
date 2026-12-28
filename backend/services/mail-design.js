function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderMailHeading({ label, title, lead }) {
    return `<p style="margin:0 0 6px; color:#006e74; font-size:12px; line-height:1.6; font-weight:600;">${escapeHtml(label)}</p>
    <h1 style="margin:0; color:#20232b; font-size:25px; line-height:1.4; font-weight:800; font-style:italic; text-shadow:-1px 0 #ffb8b4,1px 0 #9ee7df; overflow-wrap:anywhere; word-break:break-word;">${escapeHtml(title)}</h1>
    ${lead ? `<p style="margin:8px 0 0; color:#515663; font-size:15px; line-height:1.7;">${escapeHtml(lead)}</p>` : ''}`;
}

function renderMailPanel(content, { code = false } = {}) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f0f2f5" style="width:100%; margin-top:18px; background-color:#f0f2f5; border-radius:14px; table-layout:fixed;">
      <tr><td style="padding:${code ? '18px 6px' : '16px'}; color:#20232b; font-size:15px; line-height:1.8; overflow-wrap:anywhere; word-break:break-word;">${content}</td></tr>
    </table>`;
}

function renderMailNotice(text) {
    return `<p style="margin:16px 0 0; color:#515663; font-size:13px; line-height:1.8;">${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
}

function renderMailAction(url, label) {
    return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:22px auto 0; max-width:100%;">
      <tr><td align="center" bgcolor="#22242b" style="background-color:#22242b; border-radius:999px; mso-padding-alt:12px 24px;">
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block; overflow-wrap:anywhere; word-break:break-word; padding:12px 24px; border-radius:999px; color:#ffffff; font-size:15px; line-height:1.4; font-weight:600; text-align:center; text-decoration:none;">${escapeHtml(label)}&nbsp;&nbsp;→</a>
      </td></tr>
    </table>`;
}

// Use the site's light palette without relying on remote fonts, styles or images.
// The inline layout also works when a client strips the head or the gradient.
function renderMailFrame({ subject, preheader, body, siteUrl }) {
    const domain = new URL(siteUrl).hostname;
    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(subject)}</title>
  <style>
    :root{color-scheme:light only}
    body{margin:0;padding:0;-webkit-text-size-adjust:100%}
    table{border-spacing:0;mso-table-lspace:0;mso-table-rspace:0}
    @media(max-width:480px){
      .mail-outer{padding:12px 8px!important}
      .mail-pad{padding:20px 18px!important}
      .mail-code{font-size:38px!important}
    }
  </style>
</head>
<body style="margin:0; padding:0; background-color:#fafafb;">
  <div aria-hidden="true" style="display:none; max-height:0; overflow:hidden; opacity:0; font-size:1px; line-height:1px; mso-hide:all;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fafafb" style="width:100%; table-layout:fixed;">
    <tr><td class="mail-outer" align="center" style="padding:32px 10px; font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif; color:#20232b;">
      <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%; max-width:560px; table-layout:fixed; background-color:#ffffff; border:1px solid #e4e6ea; border-radius:16px;">
        <tr><td class="mail-pad" align="left" style="padding:26px 32px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;">
            <tr><td width="145" style="color:#20232b; font-size:21px; font-weight:900; font-style:italic; line-height:1.3;">月读空间<span aria-hidden="true" style="color:#006e74;"> ✦</span>
              <div style="font:700 10px/1.6 Arial,sans-serif; color:#515663; text-transform:uppercase; letter-spacing:1px;">Tsukuyomi Space</div>
            </td><td align="right" style="color:#636874; font-size:13px; overflow-wrap:anywhere; word-break:break-word;">${escapeHtml(domain)}</td></tr>
          </table>
          <div style="margin:16px 0 22px; height:3px; line-height:3px; font-size:1px; border-radius:3px; background-color:#5fcaaf; background-image:linear-gradient(90deg,#e6645e,#ff8477 16%,#ffce9c 34%,#ffe789 50%,#a2e677 68%,#5fcaaf 84%,#38c0c2);">&nbsp;</div>
          ${body}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
      <p style="margin:16px 0 0; color:#636874; font-size:12px; line-height:1.7;">此邮件由月读空间发送，请勿直接回复。</p>
    </td></tr>
  </table>
</body>
</html>`;
}

module.exports = { escapeHtml, renderMailFrame, renderMailHeading, renderMailPanel, renderMailNotice, renderMailAction };
