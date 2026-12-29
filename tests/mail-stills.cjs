const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function assertInlineStills({ attachments, html }) {
    assert.equal(attachments.length, 3);
    for (const [i, name] of ['kaguya', 'iroha', 'yachiyo'].entries()) {
        const image = attachments[i];
        const cid = `still-${name}-v1@yachiyo.hk`;
        assert.equal(image.contentId, `<${cid}>`);
        assert.equal(image.mimeType, 'image/jpeg');
        assert.equal(image.related, true);
        assert.equal(image.disposition, 'inline');
        assert.ok(html.includes(`src="cid:${cid}"`));
        assert.deepEqual(Buffer.from(image.content), fs.readFileSync(path.join(__dirname, '../backend/services/mail-assets', name + '.jpg')));
    }
    assert.equal(html.match(/<img\b/g)?.length, 3);
    assert.doesNotMatch(html, /src="(?:https?:|data:)|url\s*\(/i);
    assert.match(html, /超时空辉夜姬！/);
}

function assertLocalPreview(html) {
    assert.match(html, /default-src 'none'; style-src 'unsafe-inline'; img-src data:/);
    assert.equal(html.match(/<img src="data:image\/jpeg;base64,[A-Za-z0-9+/=]+"/g)?.length, 3);
    assert.equal(html.match(/<img\b/g)?.length, 3);
    assert.doesNotMatch(html, /<script|src="(?:https?:|cid:)|url\s*\(/i);
}

module.exports = { assertInlineStills, assertLocalPreview };
