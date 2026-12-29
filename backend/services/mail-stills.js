const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Each local frame has its own ink, stage lighting and accent colours.
// Keep the media pool independent of recipients, message content and codes.
const scenes = [
    ['dusk',   '#18162f', '#49355c', '#efc9ff', '#9a85dd'],
    ['prism',  '#24183d', '#60406f', '#ffcfdf', '#ee84b8'],
    ['breeze', '#182144', '#465785', '#bfdcff', '#829ce9'],
    ['sky',    '#102d44', '#356b87', '#adf6f7', '#5dc6d4'],
    ['bloom',  '#401e36', '#824449', '#ffe1b8', '#f6a38a'],
    ['leap',   '#2f1831', '#693144', '#ffc4d2', '#fa759b']
];

const stills = [];
for (const [name, ink, light, highlight, accent] of scenes) {
    try {
        const base64 = fs.readFileSync(path.join(__dirname, 'mail-assets', name + '.jpg'), 'base64');
        if (base64) stills.push({
            cid: `still-yachiyo-${name}-v3@yachiyo.hk`, ink, light, highlight, accent,
            base64, wire: base64.match(/.{1,76}/g).join('\r\n')
        });
    } catch (error) {
        // One missing decoration must not disable the rest or prevent delivery.
        console.warn('Mail portrait unavailable', name, error.code);
    }
}

function pickPortrait() {
    return stills.length ? stills[crypto.randomInt(stills.length)] : null;
}

function previewHtml(html) {
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;
    for (const { cid, base64 } of stills) {
        html = html.replace(`src="cid:${cid}"`, `src="data:image/jpeg;base64,${base64}"`);
    }
    return html.replace('<head>', '<head>' + csp);
}

module.exports = { stills, pickPortrait, previewHtml };
