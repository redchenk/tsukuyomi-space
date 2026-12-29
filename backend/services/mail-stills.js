const fs = require('node:fs');
const path = require('node:path');

// Cache the single inline portrait. A missing decoration must never block a code.
const stills = [];
try {
    const base64 = fs.readFileSync(path.join(__dirname, 'mail-assets', 'yachiyo.jpg'), 'base64');
    if (base64) stills.push({
        cid: 'still-yachiyo-v2@yachiyo.hk', alt: '月见八千代',
        base64, wire: base64.match(/.{1,76}/g).join('\r\n')
    });
} catch (error) {
    console.warn('Mail portrait unavailable', error.code);
}

function previewHtml(html) {
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;
    for (const { cid, base64 } of stills) {
        html = html.replace(`src="cid:${cid}"`, `src="data:image/jpeg;base64,${base64}"`);
    }
    return html.replace('<head>', '<head>' + csp);
}

module.exports = { stills, previewHtml };
