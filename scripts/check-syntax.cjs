// Parse first-party code once, without executing it or loading credentials.
// Keep targeted checks available to the smaller component workflows.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Script } = require('node:vm');
const { wrap } = require('node:module');
const { babelParse, compileScript, compileTemplate, parse, walk: walkAst } = require('vue/compiler-sfc');

const root = path.resolve(__dirname, '..');
const roots = ['backend', 'deploy', 'live2d-studio', 'scripts', 'shared', 'src', 'tests'];
const groups = {
    seo: /seo|wiki|indexnow|middleware\/static|overseas-translation/,
    moderation: /moderation|message-review|management-response|content-management|content-cache|article-write/,
    migrations: /db\/migrations|db\/postgres|friend[-_]link|room-chat/,
    'memory-sync': /room-memory/,
    mail: /mail/,
    notifications: /notification|login[-_]location|reply[-_]targets/,
    fushi: /fushi|message-submission|outbound-url-security|pinned-connection/,
    'memory-local': /local[-_]memory|room-local|local_room|room-memory-worker|unicode-slice/,
    'llm-agent': /llm|agent-protocol|mcp/i,
    game: /game|kaguya|gomoku/i,
    music: /music/i
};
function walk(dir) {
    const files = [];
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        if (entry.name.startsWith('.') || ['node_modules', 'dist', '__pycache__', 'venv'].includes(entry.name)) continue;
        const file = dir + '/' + entry.name;
        if (entry.isDirectory()) files.push(...walk(file));
        else if (entry.isFile() && /\.(?:[cm]?js|vue|py)$/.test(file)) files.push(file);
    }
    return files;
}

function discover(group = 'all') {
    if (group !== 'all' && !Object.hasOwn(groups, group)) throw new Error('Unknown check group: ' + group);
    const files = [...roots.flatMap(walk), ...fs.readdirSync(root).filter(name => /\.config\.[cm]?js$/.test(name))];
    return files.filter(file => group === 'all' || groups[group].test(file)).sort();
}

function checkTemplateBindings(file, descriptor) {
    if (!descriptor.scriptSetup || !descriptor.template) return;
    const id = 'check';
    const { bindings } = compileScript(descriptor, { id });
    const { code, errors } = compileTemplate({
        source: descriptor.template.content, filename: file, id,
        compilerOptions: { bindingMetadata: bindings }
    });
    if (errors.length) throw errors[0];
    // An unknown name in <script setup> falls through to the component proxy.
    // Vue still produces valid JS, but that field is undefined at runtime.
    const unknown = new Set();
    walkAst(babelParse(code, { sourceType: 'module' }), {
        enter(node) {
            if (node.type !== 'MemberExpression' || node.computed || node.object.name !== '_ctx') return;
            const name = node.property.name;
            if (!name.startsWith('$')) unknown.add(name);
        }
    });
    if (unknown.size) throw new Error('Unbound Vue template names: ' + [...unknown].join(', '));
}

function check(file, source) {
    if (file.endsWith('.vue')) {
        const { descriptor, errors } = parse(source, { filename: file });
        if (errors.length) throw errors[0];
        if (descriptor.scriptSetup && descriptor.template) return checkTemplateBindings(file, descriptor);
        for (const block of [descriptor.script, descriptor.scriptSetup]) {
            if (block) babelParse(block.content, { sourceType: 'module', plugins: block.lang === 'ts' ? ['typescript'] : [] });
        }
        return;
    }
    const module = file.endsWith('.mjs') || (!file.endsWith('.cjs') &&
        (/^(src|live2d-studio)\/|^vite\./.test(file) || /^(?:export|import)\s/m.test(source)));
    if (module) babelParse(source, { sourceType: 'module', sourceFilename: file });
    else new Script(wrap(source.replace(/^#!.*/, '')), { filename: file });
}

function main(group) {
    const files = discover(group);
    if (!files.length) throw new Error('No matching sources found.');
    const python = [];
    for (const file of files) {
        if (file.endsWith('.py')) { python.push(file); continue; }
        try { check(file, fs.readFileSync(path.join(root, file), 'utf8')); }
        catch (error) {
            console.error(file, error);
            process.exitCode = 1;
        }
    }
    if (python.length) {
        const script = 'import ast, pathlib, sys\nfor file in sys.argv[1:]: ast.parse(pathlib.Path(file).read_bytes(), file)';
        const result = spawnSync('python3', ['-B', '-c', script, ...python], { cwd: root, stdio: 'inherit' });
        if (result.error) throw result.error;
        if (result.status !== 0) process.exitCode = 1;
    }
    if (!process.exitCode) console.log('Checked ' + files.length + ' source files (' + (group || 'all') + ').');
}

if (require.main === module) main(process.argv[2]);
module.exports = { check, discover };
