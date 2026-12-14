const hljs = require('highlight.js/lib/core');
for (const [name, language] of Object.entries({
    javascript: require('highlight.js/lib/languages/javascript'),
    typescript: require('highlight.js/lib/languages/typescript'),
    python: require('highlight.js/lib/languages/python'),
    json: require('highlight.js/lib/languages/json'),
    bash: require('highlight.js/lib/languages/bash'),
    css: require('highlight.js/lib/languages/css'),
    xml: require('highlight.js/lib/languages/xml'),
    sql: require('highlight.js/lib/languages/sql'),
    java: require('highlight.js/lib/languages/java'),
    cpp: require('highlight.js/lib/languages/cpp'),
    yaml: require('highlight.js/lib/languages/yaml'),
    markdown: require('highlight.js/lib/languages/markdown'),
    diff: require('highlight.js/lib/languages/diff')
})) hljs.registerLanguage(name, language);

function highlightCode(source, language) {
    if (source.length > 20000 || !language || !hljs.getLanguage(language)) return null;
    try {
        return hljs.highlight(source, { language, ignoreIllegals: true }).value;
    } catch (_) {
        return null;
    }
}
module.exports = { highlightCode };
