const { stills } = require('./mail-stills');

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const table = 'role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed"';

function renderMailHeading({ label, title, lead, center = false }) {
    return `<div style="text-align:${center ? 'center' : 'left'}">
    <p style="margin:0 0 5px;color:#176e77;font-size:12px;line-height:1.6;font-weight:600;letter-spacing:.6px">${escapeHtml(label)}</p>
    <h1 style="margin:0;color:#1d2031;font-size:25px;line-height:1.4;font-weight:850;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(title)}</h1>
    ${lead ? `<p style="margin:6px 0 0;color:#515669;font-size:14px;line-height:1.6">${escapeHtml(lead)}</p>` : ''}</div>`;
}

function renderMailPanel(content, { code = false } = {}) {
    const style = code
        ? 'padding:15px 3px;background-color:#f2f1ff;background-image:linear-gradient(115deg,#ffedf4,#f1f0ff 52%,#def9f7);border:1px solid #d7d9f5;text-align:center'
        : 'padding:16px;background-color:#f5f5fc;border-left:4px solid #ada0f6';
    return `<div style="margin-top:16px;${style};border-radius:16px;color:#20232b;font-size:15px;line-height:1.8;overflow-wrap:anywhere;word-break:break-word">${content}</div>`;
}

function renderMailNotice(text, center = false) {
    return `<p style="margin:16px 0 0;text-align:${center ? 'center' : 'left'};color:#555a70;font-size:13px;line-height:1.75">${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
}

function renderMailAction(url, label) {
    return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:20px auto 3px;max-width:100%">
      <tr><td align="center" bgcolor="#22242b" style="background-color:#22242b;border-radius:99px;box-shadow:-3px 2px #ff9bb5,3px -2px #6ee1d9;mso-padding-alt:12px 25px">
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;overflow-wrap:anywhere;word-break:break-word;padding:12px 25px;border-radius:99px;color:#fff;font-size:15px;line-height:1.4;font-weight:600;text-align:center;text-decoration:none">${escapeHtml(label)}&nbsp;&nbsp;→</a>
      </td></tr>
    </table>`;
}

function renderFilmStrip() {
    if (!stills.length) return '';
    return `<tr><td><table ${table}><tr>${stills.map(({ alt, cid, color }) =>
        `<td valign="middle" align="center" bgcolor="#28243e" style="border-bottom:5px solid ${color};color:white;font-size:12px"><img src="cid:${cid}" width="186" alt="${alt}" style="display:block;border:0;width:100%;height:auto;color:white"></td>`
    ).join('')}</tr></table></td></tr>`;
}

// The text comes first in both inbox previews. No remote styles or images.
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
      .mail-pad{padding:20px 16px 24px!important}
      .mail-brand{padding:15px 14px!important}
      .mail-code{font-size:38px!important;letter-spacing:4px!important}
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#fafafb">
  <div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;mso-hide:all">${escapeHtml(preheader)}</div>
  <table ${table} bgcolor="#fafafb">
    <tr><td class="mail-outer" align="center" style="padding:28px 8px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif;color:#20232b;background-image:linear-gradient(125deg,#fff2f5 0%,#f3f2ff 48%,#e5faf6 100%)">
      <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:560px;table-layout:fixed;background-color:#fff;border:1px solid #e5e4f0;border-radius:20px;box-shadow:0 8px 26px #2920490d">
        <tr><td class="mail-brand" style="padding:18px 24px">
          <table ${table}><tr>
            <td align="left" width="132" style="font-size:23px;line-height:1.25;font-weight:900;font-style:italic;letter-spacing:-1px;color:#181a2d;text-shadow:-1.5px 1px #ff93b4,1.5px -1px #6de5df">月读空间<span style="color:#fe507d">✦</span>
              <div style="margin-top:3px;font:800 9px/1.4 Arial,sans-serif;color:#38394f;text-shadow:none;letter-spacing:1px;text-transform:uppercase">Tsukuyomi Space</div>
            </td><td align="right" style="color:#312b54;font-size:14px;line-height:1.4;font-weight:800;font-style:italic">超时空辉夜姬！<div lang="ja" style="font-size:10px;letter-spacing:2px;color:#9d3c64">超かぐや姫！</div></td>
          </tr></table>
        </td></tr>
        ${renderFilmStrip()}
        <tr><td class="mail-pad" align="left" style="padding:24px 28px 28px">
          ${body}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
      <p style="margin:14px 0 0;color:#60657b;font-size:12px;line-height:1.8;overflow-wrap:anywhere">${escapeHtml(domain)} &nbsp;✦&nbsp; 月读空间同好站<br>此邮件由月读空间发送，请勿直接回复。</p>
    </td></tr>
  </table>
</body>
</html>`;
}

module.exports = { escapeHtml, renderMailFrame, renderMailHeading, renderMailPanel, renderMailNotice, renderMailAction };
