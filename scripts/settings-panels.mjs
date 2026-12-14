import path from 'node:path';

// Preserve Vite's lazy imports and CSS preloading. A manual retry after a
// network error needs a fresh module URL, even in browsers that memoize a
// failed import. Reuse the same output chunks, including their content hashes.
export function settingsPanels() {
  const marker = '__TS_PANEL_RETRIES__';
  return {
    name: 'tsukuyomi-settings-panels',
    apply: 'build',
    renderChunk(code, chunk) {
      if (!code.includes(marker)) return null;
      const loaders = [];
      for (const file of chunk.dynamicImports) {
        const match = /^([A-Za-z0-9]+Settings)-/.exec(path.posix.basename(file));
        if (!match) continue;
        const url = './' + path.posix.relative(path.posix.dirname(chunk.fileName), file);
        const attempts = [1, 2, 3].map(n => '()=>import(' + JSON.stringify(url + '?retry=' + n) + ')');
        loaders.push(JSON.stringify(match[1]) + ':[' + attempts.join(',') + ']');
      }
      if (!loaders.length) this.error('No settings panels found in ' + chunk.fileName);
      return { code: code.replaceAll(marker, () => '({' + loaders.join(',') + '})'), map: null };
    }
  };
}
