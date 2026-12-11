const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const MarkdownIt = require('markdown-it');

const root = path.join(__dirname, '..');
const markdown = new MarkdownIt();
for (const name of ['README.md', 'README_EN.md']) {
  test(name + ' links to existing local documentation and preview images', () => {
    const tokens = markdown.parse(fs.readFileSync(path.join(root, name), 'utf8'), {});
    for (const block of tokens) {
      for (const token of block.children || []) {
        const target = token.attrGet('href') || token.attrGet('src');
        if (!target || /^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(target)) continue;
        const relative = decodeURIComponent(target.split(/[?#]/)[0]).replace(/^\/+/, '');
        assert.ok(fs.existsSync(path.resolve(root, relative)), name + ' → ' + target);
      }
    }
  });
}
