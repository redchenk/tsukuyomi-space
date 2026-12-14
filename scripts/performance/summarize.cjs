// Turn local measurements into an offline report with a reproducible evidence
// set. Only publish the numeric fields and test dimensions, never cookies,
// performance entries for individual URLs or server logs.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { routes, sizes } = require('./preview.cjs');

const mapValues = (map, fn) => Object.fromEntries(Object.entries(map).map(([key, value]) => [key, fn(value, key)]));
const sum = numbers => numbers.reduce((n, value) => n + value, 0);
function median(values) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    const half = Math.floor(sorted.length / 2);
    if (sorted.length === 0) return null;
    return (sorted[half] + sorted[Math.ceil(sorted.length / 2) - 1]) / 2;
}
function percentile95(values) {
    return [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
}

const metrics = ['ready', 'ttfb', 'fcp', 'lcp', 'cls', 'blocking', 'longTasks', 'html', 'js', 'css',
    'encoded', 'requests', 'observed', 'overflow'];

function browser(input, label) {
    const { samples, runs, profile, chromium, node } = input;
    const constrained = label === '4g';
    const devices = constrained ? { mobile: sizes.mobile } : sizes;
    const included = Object.keys(input.routes);
    assert.deepEqual(input.sizes, sizes);
    assert.ok(included.length && runs > 0);
    if (!constrained) assert.deepEqual(included, Object.keys(routes), 'Missing cold route');
    for (const route of included) assert.equal(input.routes[route], routes[route], route);
    assert.equal(samples.length, Object.keys(devices).length * included.length * runs, 'Incomplete page measurements');
    const rows = samples.map(({ run, route, device, ...sample }) => {
        assert.ok(Number.isInteger(run) && run >= 1 && run <= runs, 'Visit outside range');
        const row = { run, route, device };
        for (const key of metrics) {
            const value = sample[key];
            assert.ok(Number.isFinite(value) || (key === 'lcp' && value == null), key + ' on ' + route);
            row[key] = value ?? null;
        }
        const media = ['splash', 'logo', 'cover', 'hero', 'image', 'text'];
        row.lcpMedia = row.lcp !== null && media.includes(sample.lcpMedia) ? sample.lcpMedia : null;
        // Image timing is independent of LCP. /hub uses identical art. /stage
        // displays a width-specific rendition of the same fixture cover.
        if (route === '/hub' || route === '/stage') {
            const image = sample.resources.find(r => route === '/hub'
                ? /^\/assets\/yachiyo-lake-(?!banner-)[\w-]+\.webp$/.test(r.name)
                : r.name === '/assets/uploads/jingyue-0.webp');
            const logos = sample.resources.filter(r => /\/sakura-moon-logo-[\w-]+\.webp$/.test(r.name));
            row.bootLogoEnd = logos.length ? Math.min(...logos.map(r => r.end)) : null;
            row.artStart = image?.start ?? null;
            row.artEnd = image?.end ?? null;
            row.artBytes = image?.bytes ?? null;
        }
        return row;
    });
    const summary = mapValues(devices, (_, device) => mapValues(input.routes, (_, route) => {
        const group = rows.filter(s => s.device === device && s.route === route);
        assert.equal(group.length, runs, 'Incomplete visit group');
        assert.equal(new Set(group.map(s => s.run)).size, runs, 'Duplicate visit');
        const stats = { n: group.length, lcpCount: group.filter(s => s.lcp !== null).length };
        for (const metric of metrics) stats[metric] = median(group.map(s => s[metric]));
        stats.lcpMedia = {};
        for (const { lcpMedia } of group) {
            if (lcpMedia) stats.lcpMedia[lcpMedia] = (stats.lcpMedia[lcpMedia] || 0) + 1;
        }
        if (route === '/hub' || route === '/stage') {
            for (const field of ['bootLogoEnd', 'artStart', 'artEnd', 'artBytes']) stats[field] = median(group.map(s => s[field]));
        }
        stats.clsMax = Math.max(...group.map(s => s.cls));
        stats.overflowMax = Math.max(...group.map(s => s.overflow));
        stats.withShift = group.filter(s => s.cls > 0).length;
        stats.withBlocking = group.filter(s => s.blocking > 0).length;
        return stats;
    }));
    return { summary, evidence: { node, chromium, devices, runs, profile: profile || { windowMs: 2500 }, rows } };
}

function encodedMobile(input, baseline) {
    const result = browser(input, '4g');
    for (const field of ['runs', 'chromium', 'node', 'profile']) {
        assert.deepEqual(result.evidence[field], baseline.evidence[field], 'Encoding control mismatch: ' + field);
    }
    assert.deepEqual(Object.keys(result.summary.mobile), Object.keys(baseline.summary.mobile));
    const encoding = {};
    for (const field of ['br', 'gz', 'initialBr', 'initialGz', 'transfers']) {
        const value = input.encoding?.[field];
        assert.ok(Number.isSafeInteger(value) && value > 0, 'Invalid encoding control: ' + field);
        encoding[field] = value;
    }
    assert.ok(encoding.transfers >= input.samples.length, 'Missing compressed transfers');
    assert.ok(encoding.initialBr <= encoding.br && encoding.initialGz <= encoding.gz);
    result.summary.encoding = result.evidence.encoding = encoding;
    return result;
}

function interactions(input) {
    const { chromium, node, runs, tasks, dwellMs, samples } = input;
    assert.equal(samples.length, Object.keys(sizes).length * Object.keys(tasks).length * runs);
    const summary = mapValues(sizes, (_, device) => mapValues(tasks, (_, task) => {
        const group = samples.filter(s => s.device === device && s.task === task);
        assert.equal(group.length, runs);
        assert.equal(new Set(group.map(s => s.run)).size, runs);
        const keys = ['room', 'direct'].includes(task) ? ['renderer', 'input'] : ['visible', 'fromNavigation'];
        const result = { n: runs };
        for (const key of keys) {
            assert.ok(group.every(s => Number.isFinite(s[key])), 'Missing task measure ' + key);
            result[key] = median(group.map(s => s[key]));
        }
        return result;
    }));
    const rows = samples.map(({ run, device, task, input, renderer, visible, fromNavigation }) =>
        ({ run, device, task, input, renderer, visible, fromNavigation }));
    return { summary, evidence: { node, chromium, runs, dwellMs, samples: rows } };
}

function backend(rounds, responseCache = 'preserved') {
    const { node, sqlite, counts, repetitions, routes } = rounds[0];
    assert.ok(['preserved', 'cleared'].includes(responseCache), 'Invalid response cache mode');
    assert.ok(Number.isSafeInteger(repetitions) && repetitions > 0);
    for (const round of rounds) {
        // Older samples were collected with the server cache untouched.
        assert.equal(round.responseCache ?? 'preserved', responseCache, 'Mismatched response cache mode');
        assert.equal(round.node, node);
        assert.equal(round.sqlite, sqlite);
        assert.deepEqual(round.counts, counts);
        assert.equal(round.repetitions, repetitions);
        assert.deepEqual(Object.keys(round.routes), Object.keys(routes));
    }
    const summary = mapValues(routes, (_, route) => {
        const groups = rounds.map(round => round.routes[route]);
        for (const { values, bytes } of groups) {
            assert.equal(values.length, repetitions, 'Incomplete HTTP round for ' + route);
            assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
            assert.ok(values.every(ms => Number.isFinite(ms) && ms >= 0));
        }
        const values = groups.flatMap(group => group.values);
        return {
            n: values.length, p50: median(values), p95: percentile95(values),
            bytes: median(groups.map(g => g.bytes))
        };
    });
    const data = rounds.map(round => mapValues(round.routes, ({ values, bytes }) => ({ values, bytes })));
    return { summary, evidence: { node, sqlite, counts, repetitions, responseCache, rounds: data } };
}

function accessibility(input) {
    const { axe, chromium, tags, checks } = input;
    assert.equal(checks.length, Object.keys(routes).length * Object.keys(sizes).length * 2);
    const scenarios = checks.map(c => c.route + ' ' + c.device + ' ' + c.theme);
    assert.equal(new Set(scenarios).size, checks.length, 'Duplicate axe check');
    const evidence = { axe, chromium, tags, checks: checks.map(({ device, theme, route, passes, incomplete, issues }) => ({
        device, theme, route, passes, incomplete, issues: issues.map(issue => issue.id)
    })) };
    const summary = {
        axe, n: checks.length, passedRules: sum(checks.map(c => c.passes)),
        incomplete: sum(checks.map(c => c.incomplete.length)), issues: sum(checks.map(c => c.issues.length)),
        manual: [...new Set(checks.flatMap(c => c.incomplete))]
    };
    return { summary, evidence };
}

function contrast(scans) {
    const expected = new Set(scans[0].samples.map(s => [s.route, s.width, s.height, s.theme, s.season].join(' ')));
    assert.ok(expected.size > 0);
    for (const scan of scans) {
        const scenarios = scan.samples.map(s => [s.route, s.width, s.height, s.theme, s.season].join(' '));
        assert.equal(scenarios.length, expected.size, 'Incomplete contrast scan');
        assert.deepEqual(new Set(scenarios), expected);
        assert.equal(scan.chromium, scans[0].chromium);
    }
    assert.equal(new Set(scans.map(scan => scan.samples[0].language)).size, scans.length, 'Duplicate language');
    const perView = scans.flatMap(({ samples }) => samples.map(({ labels, ...view }) => {
        const byThreshold = {};
        for (const threshold of [3, 4.5]) {
            const subset = labels.filter(l => l.threshold === threshold);
            if (!subset.length) continue;
            const worst = subset.reduce((a, b) => a.min < b.min ? a : b);
            byThreshold[threshold] = {
                n: subset.length, min: worst.min, selector: worst.selector,
                pixels: sum(subset.map(l => l.count)), flagged: subset.filter(l => l.below > 0).length
            };
        }
        return { ...view, byThreshold };
    }));
    const groups = key => perView.map(v => v.byThreshold[key]).filter(Boolean);
    const all = perView.flatMap(view => Object.values(view.byThreshold));
    const summary = {
        n: perView.length, labels: sum(all.map(c => c.n)), pixels: sum(all.map(c => c.pixels)),
        flagged: sum(all.map(c => c.flagged)), minLarge: Math.min(...groups(3).map(c => c.min)),
        minNormal: Math.min(...groups(4.5).map(c => c.min)),
        widths: [...new Set(perView.map(v => v.width))]
    };
    return { summary, evidence: { chromium: scans[0].chromium, perView } };
}

function revisit(input) {
    const { chromium, node, pages, runs, windowMs, viewport, samples } = input;
    assert.deepEqual(viewport, sizes.mobile);
    assert.ok(pages.length && pages.every(route => Object.hasOwn(routes, route)));
    assert.equal(new Set(pages).size, pages.length, 'Repeated route');
    assert.ok(Number.isInteger(runs) && runs > 0 && samples.length === runs * pages.length, 'Incomplete visit pairs');
    const fields = ['ready', 'bytes', 'cached', 'resources'];
    const select = result => {
        assert.ok(fields.every(key => Number.isFinite(result[key]) && result[key] >= 0));
        assert.ok(result.cached <= result.resources && result.ready > 0);
        return Object.fromEntries(fields.map(key => [key, result[key]]));
    };
    const pairs = samples.map(({ run, route, first, repeat }) => {
        assert.ok(pages.includes(route) && Number.isInteger(run) && run > 0 && run <= runs);
        assert.ok(repeat.cached > 0, 'No observed cache hits');
        return { run, route, first: select(first), repeat: select(repeat) };
    });
    const summary = Object.fromEntries(pages.map(route => {
        const group = pairs.filter(row => row.route === route);
        assert.equal(group.length, runs);
        assert.equal(new Set(group.map(row => row.run)).size, runs, 'Duplicate visit pair');
        const stats = phase => Object.fromEntries(fields.map(key => [key, median(group.map(row => row[phase][key]))]));
        return [route, { n: runs, first: stats('first'), repeat: stats('repeat') }];
    }));
    return { summary, evidence: { chromium, node, pages, runs, windowMs, viewport, pairs } };
}

function assets(input) {
    const { entries, ...summary } = input;
    assert.equal(sum(entries.map(e => e.size)), summary.total);
    assert.equal(sum(entries.filter(e => e.initial).map(e => e.size)), summary.initial);
    return { summary: { ...summary, count: entries.length }, evidence: entries };
}

function articlePages(input) {
    const config = require('./article-pages.cjs');
    const { node, sqlite, size, repetitions, warmups } = input;
    for (const key of ['size', 'repetitions', 'warmups']) assert.equal(input[key], config[key]);
    assert.deepEqual(Object.keys(input.timings), config.names);
    const timings = mapValues(input.timings, (series, name) => {
        const pair = {};
        for (const key of ['before', 'after']) {
            const values = series[key];
            assert.equal(values.length, repetitions, 'Incomplete article comparison for ' + name);
            assert.ok(values.every(t => Number.isFinite(t) && t >= 0));
            pair[key] = values;
        }
        return pair;
    });
    const results = mapValues(timings, pair => mapValues(pair, median));
    return {
        summary: { size, repetitions, warmups, results },
        evidence: { node, sqlite, size, repetitions, warmups, timings }
    };
}

function media(input) {
    for (const clip of input) {
        assert.equal(clip.frames.length, Number(clip.props.nb_frames));
        assert.ok(Math.abs(Math.min(...clip.frames) - clip.ssimMin) < .00001);
        assert.ok(Math.abs(sum(clip.frames) / clip.frames.length - clip.ssimMean) < .00001);
    }
    const summary = input.map(({ file, before, after, ssimMean, ssimMin, frames }) =>
        ({ file, before, after, ssimMean, ssimMin, frames: frames.length }));
    return { summary, evidence: input };
}

function main() {
    const dir = path.resolve(process.argv[2] || '.codex_tmp');
    const out = path.resolve(process.argv[3] || '.codex_tmp/data');
    const prefix = process.argv[4] ? process.argv[4] + '-' : '';
    const read = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
    const raw = {}, summary = {};
    const rounds = [1, 2, 3, 4];
    const versions = ['before', 'after'];
    const exists = file => fs.existsSync(path.join(dir, file + '.json'));
    const includeCleared = versions.some(v => rounds.some(n => exists(v + '-cleared-' + n)));
    for (const version of versions) {
        const from = name => read(version + '-' + name);
        const labs = {
            cold: browser(from('browser'), 'browser'), mobile4g: browser(from('4g'), '4g'),
            actions: interactions(from('interaction')), dwell: interactions(from('dwell')),
            api: backend(rounds.map(n => from('api-' + n))),
            axe: accessibility(from('axe')), assets: assets(from('assets'))
        };
        if (versions.some(v => exists(v + '-encoded'))) {
            labs.encodedMobile = encodedMobile(from('encoded'), labs.mobile4g);
            if (version === 'after') {
                for (const key of ['br', 'gz', 'initialBr', 'initialGz']) {
                    assert.equal(labs.encodedMobile.summary.encoding[key], labs.assets.summary[key], 'Build mismatch for ' + key);
                }
            }
        }
        if (includeCleared) {
            labs.cleared = backend(rounds.map(n => from('cleared-' + n)), 'cleared');
            assert.deepEqual(Object.keys(labs.api.summary), Object.keys(labs.cleared.summary));
            for (const key of ['node', 'sqlite', 'counts', 'repetitions']) {
                assert.deepEqual(labs.cleared.evidence[key], labs.api.evidence[key], version + ' HTTP ' + key);
            }
        }
        if (versions.some(v => exists(v + '-revisit'))) {
            labs.revisit = revisit(from('revisit'));
        }
        raw[version] = mapValues(labs, result => result.evidence);
        summary[version] = mapValues(labs, result => result.summary);
    }
    for (const lab of Object.keys(raw.before)) {
        const a = raw.before[lab], b = raw.after[lab];
        for (const key of ['node', 'chromium', 'runs', 'dwellMs', 'profile', 'counts', 'repetitions', 'responseCache', 'sqlite', 'axe', 'tags', 'pages', 'windowMs', 'viewport']) {
            assert.deepEqual(a[key], b[key], lab + ' settings ' + key);
        }
    }
    for (const key of ['cold', 'mobile4g', 'api', 'dwell']) {
        assert.deepEqual(Object.keys(summary.before[key]), Object.keys(summary.after[key]), key + ' datasets');
    }
    assert.deepEqual(Object.keys(summary.before.mobile4g.mobile), Object.keys(summary.after.mobile4g.mobile));
    const extras = {
        contrast: contrast(['zh', 'en', 'ja'].map(lang => read(prefix + lang + '-contrast'))),
        english: assets(read('english-assets'))
    };
    if (exists('media-results')) extras.media = media(read('media-results'));
    if (exists('article-pages')) {
        const input = read('article-pages');
        assert.equal(input.node, raw.after.api.node);
        assert.equal(input.sqlite, raw.after.api.sqlite);
        extras.queries = articlePages(input);
    }
    for (const [key, { summary: data, evidence }] of Object.entries(extras)) {
        summary[key] = data;
        raw[key] = evidence;
    }
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'measurements.json'), JSON.stringify(raw) + '\n');
    // An external script works in both a loopback preview and an offline file:// tab.
    fs.writeFileSync(path.join(out, 'metrics.js'), 'window.reportData = ' + JSON.stringify(summary, null, 2) + ';\n');
    console.log('Results written to', out);
}

if (require.main === module) main();
module.exports = { median, percentile95, browser, encodedMobile, interactions, backend, accessibility, contrast, assets, media, revisit, articlePages };
