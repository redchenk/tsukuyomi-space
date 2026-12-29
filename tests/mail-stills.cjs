const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function assertInlineStills({ attachments, html }) {
    assert.equal(attachments.length, 1);
    const [image] = attachments;
    const match = html.match(/src="cid:(still-yachiyo-(dusk|prism|breeze|sky|bloom|leap)-v3@yachiyo\.hk)"/);
    assert.ok(match, 'Expected one Yachiyo portrait from the mail collection');
    const [, cid, scene] = match;
    assert.equal(image.contentId, `<${cid}>`);
    assert.equal(image.mimeType, 'image/jpeg');
    assert.equal(image.related, true);
    assert.equal(image.disposition, 'inline');
    assert.ok(html.includes(`src="cid:${cid}" alt="月见八千代"`));
    assert.deepEqual(Buffer.from(image.content), fs.readFileSync(path.join(__dirname, '../backend/services/mail-assets', scene + '.jpg')));
    assert.equal(html.match(/<img\b/g)?.length, 1);
    assert.doesNotMatch(html, /src="(?:https?:|data:)|url\s*\(/i);
    assert.match(html, /月見ヤチヨ/);
    assert.doesNotMatch(html, /still-(?:kaguya|iroha)|超时空辉夜姬！|超かぐや姫！/);
}

function assertLocalPreview(html) {
    assert.match(html, /default-src 'none'; style-src 'unsafe-inline'; img-src data:/);
    assert.equal(html.match(/<img src="data:image\/jpeg;base64,[A-Za-z0-9+/=]+"/g)?.length, 1);
    assert.equal(html.match(/<img\b/g)?.length, 1);
    assert.doesNotMatch(html, /<script|src="(?:https?:|cid:)|url\s*\(/i);
}

module.exports = { assertInlineStills, assertLocalPreview };
