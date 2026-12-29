const { pickPortrait } = require('./mail-stills');

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const table = 'role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed"';

function renderMailHeading({ label, title, lead }) {
    return `<p style="margin:0 0 5px;color:#545970;font-size:12px;line-height:1.6;font-weight:600;letter-spacing:.6px">${escapeHtml(label)}</p>
    <h1 style="margin:0;color:#1d2031;font-size:23px;line-height:1.4;font-weight:800;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(title)}</h1>
    ${lead ? `<p style="margin:6px 0 0;color:#515669;font-size:14px;line-height:1.6">${escapeHtml(lead)}</p>` : ''}`;
}

function renderMailPanel(content) {
    return `<div style="margin-top:16px;padding:16px;background-color:#f5f5fc;border-radius:16px;color:#20232b;font-size:15px;line-height:1.8;overflow-wrap:anywhere;word-break:break-word">${content}</div>`;
}

function renderMailNotice(text, center = false) {
    return `<p style="margin:${center ? 8 : 16}px 0 0;text-align:${center ? 'center' : 'left'};color:#606479;font-size:13px;line-height:1.75">${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
}

function renderMailAction(url, label, accent) {
    return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:20px auto 3px;max-width:100%">
      <tr><td align="center" bgcolor="#22242b" style="background-color:#22242b;border-radius:99px;box-shadow:-3px 2px ${accent},3px -2px #81e5df;mso-padding-alt:12px 25px">
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;overflow-wrap:anywhere;word-break:break-word;padding:12px 25px;border-radius:99px;color:#fff;font-size:15px;line-height:1.4;font-weight:600;text-align:center;text-decoration:none">${escapeHtml(label)}&nbsp;&nbsp;→</a>
      </td></tr>
    </table>`;
}

const fallback = { ink: '#201f38', light: '#46446e', highlight: '#d9d5ff', accent: '#a899e6' };

function wordmark(color) {
    return `<div style="font-size:22px;line-height:1.2;font-weight:900;font-style:italic;letter-spacing:-1px;color:${color};text-shadow:-1.5px 1px #ff93b4,1.5px -1px #6de5df">月读空间<span style="color:#fe507d">✦</span></div>
      <div style="margin-top:4px;font:800 9px/1.35 Arial,sans-serif;color:${color};letter-spacing:1px;text-transform:uppercase">Tsukuyomi Space</div>`;
}

// Keep the complete code in a separate text cell. The curved edge also works
// in clients that strip masks, and the cell falls back to a solid ink colour.
function renderStage(subject, verification, portrait) {
    const { ink, light, highlight } = portrait || fallback;
    const caption = verification ? `
      <div class="mail-label" style="color:${highlight};font-size:9px;font-weight:700;line-height:1.3;letter-spacing:.6px;text-transform:uppercase">${escapeHtml(verification.label)}</div>
      <h1 class="mail-title" style="margin:3px 0 0;font-size:18px;line-height:1.3;color:#fff;font-weight:750">${escapeHtml(subject)}</h1>
      <div class="mail-code" dir="ltr" style="margin:6px 0 5px;font:800 29px/1.15 Arial,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:2px;color:#fff;-webkit-user-select:all;user-select:all">${escapeHtml(verification.code)}</div>
      <div style="color:${highlight};font-size:13px;line-height:1.5">${verification.ttl} 分钟内有效</div>`
        : wordmark('#ffffff') + `<div style="margin-top:18px;color:${highlight};font-size:12px;letter-spacing:2px">✦　月見ヤチヨ</div>`;
    const fade = 'linear-gradient(90deg,transparent 0%,rgba(0,0,0,.25) 16%,#000 47%)';
    return `<tr><td bgcolor="${ink}" style="background-color:${ink};background-image:radial-gradient(ellipse at 64% 105%,${light} 0%,transparent 73%),radial-gradient(circle at 37% 16%,#ffffff80 1px,transparent 1.5px),radial-gradient(circle at 43% 73%,#ffffffa6 1px,transparent 1.5px);border-radius:${verification ? 0 : '18px 18px 0 0'}">
      <table ${table}><tr>
        <td class="${portrait ? 'mail-copy' : ''}" align="${portrait ? 'left' : 'center'}" valign="middle" style="padding:6px 0 6px ${portrait ? 14 : 0}px;color:white;overflow-wrap:anywhere">${caption}</td>
        ${portrait ? `<td width="48%" valign="middle" style="width:48%"><img src="cid:${portrait.cid}" alt="月见八千代" width="246" class="mail-portrait" style="display:block;border:0;width:100%;height:auto;color:#fff;border-radius:40% ${verification ? 0 : '18px'} 0 40% / 65% ${verification ? 0 : '18px'} 0 65%;-webkit-mask-image:${fade};mask-image:${fade}"></td>` : ''}
      </tr></table></td></tr>`;
}

function renderMailFrame({ subject, preheader, body, siteUrl, verification, actionUrl, actionLabel }) {
    const portrait = pickPortrait();
    const { accent, highlight } = portrait || fallback;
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
    @supports (mask-image:linear-gradient(black,transparent)) or (-webkit-mask-image:linear-gradient(black,transparent)){
      .mail-portrait{border-top-left-radius:0!important;border-bottom-left-radius:0!important}
    }
    @media(min-width:501px){
      .mail-copy{padding-left:28px!important}
      .mail-label{font-size:11px!important;letter-spacing:1.4px!important}
      .mail-title{font-size:23px!important}
      .mail-code{font-size:45px!important;letter-spacing:4px!important;margin:8px 0 6px!important}
    }
    @media(max-width:500px){
      .mail-outer{padding:12px 8px!important}
      .mail-pad{padding:20px 16px 24px!important}
      .mail-brand{padding:14px 16px!important}
    }
    @media(min-width:360px) and (max-width:500px){
      .mail-copy{padding-left:16px!important}
      .mail-label{font-size:10px!important;letter-spacing:.6px!important}
      .mail-title{font-size:19px!important}
      .mail-code{font-size:34px!important;letter-spacing:2px!important}
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#fafafb">
  <div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;mso-hide:all">${escapeHtml(preheader)}</div>
  <table ${table} bgcolor="#fafafb">
    <tr><td class="mail-outer" align="center" style="padding:28px 8px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;color:#20232b;background-image:linear-gradient(145deg,${highlight},#f6f7fb 45%,#effafa)">
      <!--[if mso]><table role="presentation" width="512" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:512px;table-layout:fixed;background-color:#fff;border:1px solid #e5e4f0;border-radius:20px;box-shadow:0 8px 26px #2920490d">
        ${verification ? `<tr><td class="mail-brand" style="padding:17px 26px"><table ${table}><tr>
          <td width="132">${wordmark('#181a2d')}</td>
          <td align="right" style="font-size:12px;color:#545970;font-weight:600;letter-spacing:1px"><span style="color:${accent}">✦</span>　月見ヤチヨ</td>
        </tr></table></td></tr>` : ''}
        ${renderStage(subject, verification, portrait)}
        <tr><td height="3" bgcolor="${accent}" style="height:3px;line-height:0;font-size:0;background-image:linear-gradient(90deg,${accent},${highlight},#78e1da)">&nbsp;</td></tr>
        <tr><td class="mail-pad" align="left" style="padding:24px 28px 28px">
          ${body}
          ${actionUrl ? renderMailAction(actionUrl, actionLabel, accent) : ''}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
      <p style="margin:14px 0 0;color:#60657b;font-size:12px;line-height:1.8;overflow-wrap:anywhere">${escapeHtml(domain)} &nbsp;✦&nbsp; 月读空间同好站<br>此邮件由月读空间发送，请勿直接回复。</p>
    </td></tr>
  </table>
</body>
</html>`;
}

module.exports = { escapeHtml, renderMailFrame, renderMailHeading, renderMailPanel, renderMailNotice };
