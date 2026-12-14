// Server renderers are synchronous. Load the optional engines only when
// the parser actually encounters a formula or a named fenced code block.
const core = require('./markdown-core.cjs');
const math = (source, block) => require('./markdown-math.cjs').mathHtml(source, block);
const highlight = (source, language) => require('./markdown-highlight.cjs').highlightCode(source, language);

function renderMarkdown(source, { lang } = {}) {
    return core.renderMarkdown(source, { lang, math, highlight });
}

module.exports = { renderMarkdown };
