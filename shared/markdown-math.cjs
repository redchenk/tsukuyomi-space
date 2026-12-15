const katex = require('katex');
const { escapeHtml } = require('./markdown-media.cjs');

function mathHtml(source, displayMode) {
    // MathML is native, accessible and needs no font downloads or browser runtime.
    if (source.length > 4000) return `<code>${escapeHtml(source)}</code>`;
    try {
        return katex.renderToString(source, { displayMode, output: 'mathml', trust: false, strict: 'ignore', throwOnError: true, maxExpand: 300, maxSize: 10, macros: {} });
    } catch (_) {
        return `<code class="markdown-math-error" title="Check formula syntax">${escapeHtml(source)}</code>`;
    }
}
module.exports = { mathHtml };
