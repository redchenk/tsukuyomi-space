// Keep the backend-only package usable without installing the frontend toolchain.
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');
const { wrap } = require('node:module');

const filters = {
    all: /./,
    moderation: /moderation|message-review|management-response|content-management|content-cache|article-write/,
    migrations: /^db\/(?:migrations|postgres)\//
};
const scope = process.argv[2] || 'all';
if (!Object.hasOwn(filters, scope)) throw new Error('Unknown check group: ' + scope);
let count = 0;
function check(directory) {
    for (const item of fs.readdirSync(path.join(__dirname, directory), { withFileTypes: true })) {
        const file = directory ? directory + '/' + item.name : item.name;
        if (item.name.startsWith('.') || ['data', 'node_modules', 'venv', '__pycache__'].includes(item.name)) continue;
        if (item.isDirectory()) check(file);
        if (!item.isFile() || !/\.c?js$/.test(file) || !filters[scope].test(file)) continue;
        const source = fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/^#!.*/, '');
        new Script(wrap(source), { filename: file });
        count++;
    }
}
check('');
if (!count) throw new Error('No matching backend sources');
console.log(`Checked ${count} backend files (${scope}).`);
