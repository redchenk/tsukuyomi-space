const fs = require('node:fs');
const path = require('node:path');

// These are the three existing website thumbnails, encoded as JPEG for mail.
// Do not read per recipient, fetch remote content, or resolve a path from mail text.
const stills = [
    ['kaguya', '辉夜', '#ff8386'],
    ['iroha', '彩叶', '#70dacf'],
    ['yachiyo', '八千代', '#b9a8ff']
].map(([name, alt, color]) => {
    const cid = `still-${name}-v1@yachiyo.hk`;
    try {
        const base64 = fs.readFileSync(path.join(__dirname, 'mail-assets', name + '.jpg'), 'base64');
        return { alt, color, cid, base64, wire: base64.match(/.{1,76}/g).join('\r\n') };
    } catch (error) {
        // A missing decoration must never prevent delivery of a sign-in code.
        console.warn('Mail still unavailable', name, error.code);
        return null;
    }
}).filter(Boolean);

function previewHtml(html) {
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;
    for (const { cid, base64 } of stills) {
        html = html.replace(`src="cid:${cid}"`, `src="data:image/jpeg;base64,${base64}"`);
    }
    return html.replace('<head>', '<head>' + csp);
}

module.exports = { stills, previewHtml };
