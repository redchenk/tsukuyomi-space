// Inspect shipped files, not the human-readable Vite summary. The baseline
// flag allows an older uncompressed build to be measured without changing it.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');

function inspect(root, { baseline = false } = {}) {
    const directory = path.join(root, 'assets');
    const files = fs.readdirSync(directory).sort();
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const initial = new Set([...html.matchAll(/<(?:link|script)\b[^>]*?\s(?:href|src)="\/assets\/([^"?#]+\.(?:js|css))"/gi)].map(m => m[1]));
    assert.ok(initial.size, 'No entrypoints in index.html');
    for (const name of initial) assert.ok(files.includes(name), 'Missing HTML dependency ' + name);
    const result = { js: 0, css: 0, total: 0, initial: 0, br: 0, gz: 0, initialBr: 0, initialGz: 0, variants: 0, entries: [] };
    for (const file of files) {
        const extension = path.extname(file).slice(1);
        if (['gz', 'br'].includes(extension)) {
            assert.ok(files.includes(file.slice(0, -3)), 'Orphaned variant ' + file);
            continue;
        }
        if (!['js', 'css'].includes(extension)) continue;
        const absolute = path.join(directory, file);
        const data = fs.readFileSync(absolute);
        const entry = { file, size: data.length, initial: initial.has(file) };
        result.total += entry.size;
        result[extension] += entry.size;
        if (entry.initial) result.initial += entry.size;
        const eligible = /^[\w.-]+-[\w-]{8,}\.(js|css)$/.test(file) && entry.size >= 2048;
        for (const format of ['br', 'gz']) {
            const variant = absolute + '.' + format;
            const exists = fs.existsSync(variant);
            if (eligible && !baseline && !exists) {
                const available = format === 'br' ? zlib.brotliCompressSync(data, {
                    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 }
                }) : zlib.gzipSync(data, { level: 9 });
                assert.ok(available.length >= data.length, 'Missing variant ' + variant);
            }
            entry[format] = data.length;
            if (exists) {
                const buffer = fs.readFileSync(variant);
                const decoded = format === 'br' ? zlib.brotliDecompressSync(buffer) : zlib.gunzipSync(buffer);
                assert.ok(decoded.equals(data), 'Corrupted variant ' + variant);
                assert.ok(buffer.length < data.length, 'Larger than source ' + variant);
                entry[format] = buffer.length;
                result.variants++;
            }
            result[format] += entry[format];
            if (entry.initial) result[format === 'br' ? 'initialBr' : 'initialGz'] += entry[format];
        }
        result.entries.push(entry);
    }
    if (!baseline) assert.ok(result.variants, 'No precompressed JavaScript or CSS');
    return result;
}

if (require.main === module) {
    const args = process.argv.slice(2).filter(arg => arg !== '--baseline');
    const report = inspect(path.resolve(args[0] || 'dist/frontend'), { baseline: process.argv.includes('--baseline') });
    const output = path.resolve(args[1] || '.codex_tmp/assets.json');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    const { entries, ...totals } = report;
    console.log(JSON.stringify({ ...totals, files: entries.length }));
}

module.exports = { inspect };
