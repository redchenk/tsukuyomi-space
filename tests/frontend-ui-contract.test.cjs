const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse, babelParse, walk } = require('vue/compiler-sfc');

const frontend = path.resolve(__dirname, '../src/frontend');
const variants = new Set('primary secondary accent ghost quiet danger choice icon'.split(' '));
const widgetParts = new Set('navigation disclosure row canvas media overlay tool'.split(' '));
function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(file) : /\.(?:vue|[cm]?[jt]s)$/.test(file) ? [file] : [];
  });
}
const files = sourceFiles(frontend);
const icons = import('../src/frontend/components/uiIcons.mjs').then(module => new Set(Object.keys(module.icons)));
function inspect(node, file, issues, iconKeys) {
  if (node.tag) {
    const attr = name => node.props.find(p => p.name === name)?.value?.content;
    const role = attr('data-ui'), part = attr('data-ui-part');
    const issue = message => issues.push(path.relative(frontend, file) + ':' + node.loc.start.line + ' ' + message);
    const icon = node.tag === 'TsIcon' ? attr('name') : node.tag === 'TsIconButton' ? attr('icon') : attr('title-icon');
    if (icon && !iconKeys.has(icon)) issue('Unknown Lucide key: ' + icon);
    if (['tab', 'tablist', 'tabpanel', 'listbox', 'option', 'toolbar'].includes(attr('role'))) {
      issue('Use Reka Tabs, Listbox or Toolbar to bind roles, focus and keyboard behavior.');
    }
    if (['div', 'span', 'i', 'strong', 'p', 'small', 'em'].includes(node.tag)) {
      const has = name => node.props.some(p => p.name === name || p.arg?.content === name);
      if (!has('role') && (has('aria-label') || has('aria-labelledby'))) {
        issue('Name a semantic element or a supported role. Generic containers cannot be labelled.');
      }
    }
    if (node.props.some(p => p.name === 'aria-pressed' || p.arg?.content === 'aria-pressed')) {
      issue('Use TsToggle, Toggle or ToggleGroup to bind the pressed state.');
    }
    if (role !== undefined && !variants.has(role)) issue('Unknown data-ui variant: ' + role);
    if (part !== undefined && !widgetParts.has(part)) issue('Unknown data-ui-part: ' + part);
    const sharedControl = ['TsButton', 'TsButtonLink', 'TsToggle', 'TsFilterChip', 'TsIconButton'].includes(node.tag);
    const variant = sharedControl ? attr('variant') : role;
    const size = sharedControl ? attr('size') : attr('data-size');
    if ((sharedControl || role) && size && !['sm', 'md', 'lg'].includes(size) && (sharedControl || size !== 'compact')) issue('Unknown control size: ' + size);
    if (node.tag === 'TsIconButton' && !node.props.some(p => p.name === 'label' || p.arg?.content === 'label')) issue('An icon button needs its action name.');
    if (variant && !variants.has(variant)) issue('Unknown button variant: ' + variant);
    if (variant === 'icon') {
      const labelled = node.props.some(p => ['aria-label', 'aria-labelledby', 'title'].includes(p.name) ||
        ['aria-label', 'aria-labelledby', 'title'].includes(p.arg?.content));
      if (!labelled) issue('Give the icon button an accessible name.');
    }
    if ((variant || node.tag === 'TsButton') && /(?:^|;)\s*(?:background(?:-color)?|border-radius|font(?:-size)?|white-space|height)\s*:/.test(attr('style') || '')) {
      issue('Use design tokens and control variants for the button appearance.');
    }
    if (role && part) issue('Choose one control contract.');
    if (node.tag === 'button' && !part) issue('Use TsButton, TsToggle or a library primitive for standard actions.');
    if (['RouterLink', 'a'].includes(node.tag) && !part && (role ||
      /(?:^|\s)(?:primary-btn|ghost-btn|danger-btn|chip|tab-btn|filter-btn|stage-new-btn|stage-page-btn)(?:$|\s)/.test(attr('class')))) {
      issue('Use TsButtonLink for links styled as actions.');
    }
    if (node.tag === 'svg' && !['SeasonDotPlate.vue', 'DriftBottle.vue'].includes(path.basename(file))) {
      issue('Use TsIcon for UI graphics. Review standalone illustrations separately.');
    }
    if (node.props.some(prop => prop.name === 'on' && ['dragenter', 'dragover', 'dragleave', 'drop'].includes(prop.arg?.content))) {
      issue('Use VueUse useDropZone on the target so drag state and cleanup stay together.');
    }
  }
  for (const child of node.children || []) inspect(child, file, issues, iconKeys);
}
test('Vue controls declare a shared action or the role of a specialized widget', async () => {
  const issues = [];
  const iconKeys = await icons;
  for (const file of files.filter(file => file.endsWith('.vue'))) {
    const result = parse(fs.readFileSync(file, 'utf8'), { filename: file });
    assert.equal(result.errors.length, 0, file);
    const ast = result.descriptor.template?.ast;
    if (!ast) continue;
    if (path.dirname(file) === path.join(frontend, 'pages')) {
      const root = ast.children.find(node => node.type === 1);
      const layout = root?.props?.find(prop => prop.name === 'data-ui-layout')?.value?.content;
      if (!['content', 'scene', 'workspace'].includes(layout)) {
        issues.push(path.basename(file) + ': declare the page layout on its root.');
      }
    }
    inspect(ast, file, issues, iconKeys);
  }
  assert.deepEqual(issues, []);
});

// Only packages imported by the website belong here. Server, Markdown and
// build-time dependencies have separate owners and are not a second UI stack.
const uiPackages = {
  '@simplewebauthn/browser': 'WebAuthn ceremonies and credential serialization',
  vue: 'components and reactive state',
  'vue-router': 'navigation and URL state',
  'reka-ui': 'accessible controls, focus, splitters and toolbars',
  '@vueuse/core': 'gestures, file drops and reactive browser APIs',
  '@lucide/vue': 'icons',
  animejs: 'animation timelines',
  three: 'the 3D entrance'
};
function checkScript(source, file, iconKeys, issues) {
  const ast = babelParse(source, { sourceType: 'module', createImportExpressions: true, plugins: ['typescript'] });
  walk(ast, { enter(node) {
    const issue = reason => issues.push(file + ':' + node.loc.start.line + ' ' + reason);
    if (node.type === 'ObjectProperty' && node.key.name === 'icon' && node.value.type === 'StringLiteral' && !iconKeys.has(node.value.value)) {
      issue('Unknown menu or toolbar icon: ' + node.value.value);
    }
    const specifier = node.type === 'CallExpression' && node.callee.name === 'require' ? node.arguments[0]
      : ['ImportDeclaration', 'ImportExpression', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type) ? node.source : null;
    if (!specifier) return;
    const id = specifier.value;
    if (typeof id !== 'string') return issue('Use statically discoverable imports.');
    if (/^(?:\.{1,2}\/|\/|virtual:tsukuyomi-interface-(?:en|ja)$)/.test(id)) return;
    const name = id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/');
    if (!Object.hasOwn(uiPackages, name)) issue('Review the existing package for this responsibility before adding ' + id);
    if (name === '@lucide/vue' && (file !== 'components/uiIcons.mjs' || node.type !== 'ImportDeclaration'
      || node.specifiers.some(s => s.type !== 'ImportSpecifier' || s.imported.name === 'icons'))) {
      issue('Use named Lucide imports in the reviewed icon registry.');
    }
  } });
}

function checkUiInstalls(packages) {
  // Traverse the widget packages as well as direct imports. A second copy of
  // a positioning or gesture helper can otherwise hide below another widget.
  const widgets = new Set(['reka-ui', '@lucide/vue', '@vueuse/core']);
  for (const name of widgets) {
    const entry = packages['node_modules/' + name];
    for (const dependency of Object.keys(entry?.dependencies || {})) widgets.add(dependency);
  }
  const names = new Set([...Object.keys(uiPackages), ...widgets, '@vue/runtime-core', '@vue/runtime-dom', '@vue/reactivity']);
  for (const name of names) {
    const installs = Object.keys(packages).filter(key => key === 'node_modules/' + name || key.endsWith('/node_modules/' + name));
    // The server certificate parser depends on tsyringe, whose internal
    // TypeScript helpers are v1. No frontend import resolves through it.
    if (name === 'tslib' && packages['node_modules/tsyringe']?.dependencies?.tslib) {
      const serverOnly = installs.indexOf('node_modules/tsyringe/node_modules/tslib');
      if (serverOnly >= 0) installs.splice(serverOnly, 1);
    }
    assert.deepEqual(installs, ['node_modules/' + name], 'Deduplicate ' + name + ' in the lockfile.');
  }
}

test('the website uses one approved package per UI responsibility and one installed runtime', async () => {
  const issues = [];
  const iconKeys = await icons;
  for (const file of files) {
    const name = path.relative(frontend, file).split(path.sep).join('/');
    if (name === 'runtime/live2d-room-neuro-live.20260925-mobile-r11.iife.js') continue; // vendored player
    const source = fs.readFileSync(file, 'utf8');
    if (name.endsWith('.vue')) {
      const { script, scriptSetup } = parse(source, { filename: file }).descriptor;
      for (const block of [script, scriptSetup]) if (block) checkScript(block.content, name, iconKeys, issues);
    } else checkScript(source, name, iconKeys, issues);
  }
  checkUiInstalls(require('../package-lock.json').packages);
  assert.deepEqual(issues, []);
});

test('the UI guard rejects raw controls, unknown icons, a second library and full icon imports', async () => {
  const issues = [];
  const keys = await icons;
  const fixture = '<template><span :aria-label="copy.status" /><div aria-labelledby="title" /><a class="ghost-btn">Visit</a><button>Save</button><TsIcon name="missing" /><div role="tab" /><div @drop="onDrop" /><TsButton :aria-pressed="enabled" /><div role="toolbar" /></template>';
  inspect(parse(fixture).descriptor.template.ast, path.join(frontend, 'fixture.vue'), issues, keys);
  checkScript("import * as all from '@lucide/vue'; import('other-layout');", 'fixture.js', keys, issues);
  assert.equal(issues.filter(issue => issue.includes('Generic containers')).length, 2);
  assert.equal(issues.length, 11);
});

test('nested copies of an indirect UI dependency fail the same lockfile check', () => {
  const { packages } = require('../package-lock.json');
  assert.throws(() => checkUiInstalls({
    ...packages,
    'node_modules/reka-ui/node_modules/@floating-ui/core': { version: '0.0.0' }
  }), /Deduplicate @floating-ui\/core/);
});
