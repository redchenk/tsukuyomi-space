const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const MarkdownIt = require('markdown-it');

const root = path.join(__dirname, '..');
const markdown = new MarkdownIt();
for (const name of ['README.md', 'README_EN.md', 'docs/qa/2026-12-refactor/README.md']) {
  test(name + ' links to existing local documentation and preview images', () => {
    const file = path.join(root, name);
    const tokens = markdown.parse(fs.readFileSync(file, 'utf8'), {});
    for (const block of tokens) {
      for (const token of block.children || []) {
        const target = token.attrGet('href') || token.attrGet('src');
        if (!target || /^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(target)) continue;
        const relative = decodeURIComponent(target.split(/[?#]/)[0]).replace(/^\/+/, '');
        const base = target.startsWith('/') ? root : path.dirname(file);
        assert.ok(fs.existsSync(path.resolve(base, relative)), name + ' → ' + target);
      }
    }
  });
}
