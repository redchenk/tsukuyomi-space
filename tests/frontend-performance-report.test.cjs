const { test } = require('node:test');
const assert = require('node:assert/strict');
const { median, percentile95, browser, backend, contrast } = require('../scripts/performance/summarize.cjs');
const { routes, sizes } = require('../scripts/performance/preview.cjs');

function visit(run, lcp) {
    return {
        run, route: '/hub', device: 'mobile',
        ttfb: 6, ready: 110, fcp: 45, lcp, cls: run === 1 ? 0 : .15, blocking: 0, longTasks: 0,
        html: 1, js: 2, css: 3, encoded: 10, requests: 3, observed: 8500, overflow: 0,
        resources: [{ name: '/assets/yachiyo-lake-spring23.webp', start: 23, end: 45, bytes: 4 },
            { name: '/api/live/private-token' }]
    };
}

test('the report keeps valid zeroes, skips missing LCP and retains the maximum CLS', () => {
    assert.equal(median([16, 14, null, undefined, 0, 8]), 11);
    assert.equal(median([null]), null);
    const input = { sizes, runs: 2, routes: { '/hub': routes['/hub'] }, samples: [visit(1, 47), visit(2, null)] };
    const { summary, evidence } = browser(input, '4g');
    const hub = summary.mobile['/hub'];
    assert.equal(hub.lcp, 47);
    assert.equal(hub.lcpCount, 1);
    assert.equal(hub.clsMax, .15);
    assert.equal(hub.withShift, 1);
    assert.equal(hub.artEnd, 45);
    assert.equal(evidence.rows[1].lcp, null);
    assert.doesNotMatch(JSON.stringify(evidence), /private-token|resources/);
    assert.throws(() => browser({ ...input, samples: [visit(1, null)] }, '4g'), /Incomplete/);
    assert.throws(() => browser({ ...input, samples: [visit(1, null), visit(1, 47)] }, '4g'), /Duplicate/);
});

test('stage keeps the earliest opening logo separate from the first cover and from LCP', () => {
    const stage = { '/stage': routes['/stage'] };
    const sample = { ...visit(1, 400), route: '/stage', lcpMedia: 'splash', resources: [
        { name: '/assets/sakura-moon-logo-logo2.webp', end: 1040 },
        { name: '/assets/sakura-moon-logo-logo2.webp', end: 330 },
        { name: '/assets/uploads/jingyue-1.webp', start: 1000, end: 1500, bytes: 11000 },
        { name: '/assets/uploads/jingyue-0.webp', start: 1190, end: 1600, bytes: 114000 }
    ] };
    const { summary } = browser({ sizes, runs: 1, routes: stage, samples: [sample] }, '4g');
    const stats = summary.mobile['/stage'];
    assert.equal(stats.bootLogoEnd, 330);
    assert.equal(stats.artStart, 1190);
    assert.equal(stats.artEnd, 1600);
    assert.equal(stats.artBytes, 114000);
    assert.equal(stats.lcp, 400);
    assert.deepEqual(stats.lcpMedia, { splash: 1 });
    const unsafe = { ...sample, lcpMedia: '/assets/user-input' };
    const { evidence } = browser({ sizes, runs: 1, routes: stage, samples: [unsafe] }, '4g');
    assert.doesNotMatch(JSON.stringify(evidence), /user-input/);
});

test('local HTTP aggregates all observations and computes P95 by nearest rank', () => {
    const times = Array.from({ length: 20 }, (_, i) => i + 1);
    const round = values => ({ repetitions: values.length, routes: { '/': { values, bytes: 500 } } });
    const data = backend([round(times.slice(0, 10)), round(times.slice(10))]);
    assert.deepEqual(data.summary['/'], { n: 20, p50: 10.5, p95: 19, bytes: 500 });
    assert.equal(percentile95(times.reverse()), 19);
});

test('HTTP samples keep response-cache modes separate and validate each round', () => {
    const sample = (values, responseCache) => ({
        node: 'v24', sqlite: '3', repetitions: 2, responseCache,
        routes: { '/hub': { values, bytes: 77 } }
    });
    const normal = sample([1, 2], 'preserved'), clear = sample([3, 4], 'cleared');
    assert.equal(backend([normal]).evidence.responseCache, 'preserved');
    assert.equal(backend([clear], 'cleared').summary['/hub'].p50, 3.5);
    assert.throws(() => backend([normal, clear]), /cache mode/);
    assert.throws(() => backend([sample([4, 2])], 'cleared'), /cache mode/);
    assert.throws(() => backend([sample([1]), sample([2, 3, 4])]), /Incomplete HTTP round/);
    assert.throws(() => backend([normal, { ...normal, sqlite: '4' }]));
    assert.throws(() => backend([sample([1, -3])]));
});

test('article query comparisons require paired measurements of every workload', () => {
    const { names, repetitions, warmups, size } = require('../scripts/performance/article-pages.cjs');
    const { articlePages } = require('../scripts/performance/summarize.cjs');
    const timings = Object.fromEntries(names.map(name => [name, {
        before: Array(repetitions).fill(2), after: Array(repetitions).fill(1), extra: 'private'
    }]));
    const data = { timings, repetitions, warmups, size };
    const result = articlePages(data);
    assert.deepEqual(result.summary.results.deep, { before: 2, after: 1 });
    assert.doesNotMatch(JSON.stringify(result.evidence), /private/);
    assert.throws(() => articlePages({ ...data, size: 1 }));
    timings.sparse.after.pop();
    assert.throws(() => articlePages(data), /Incomplete article comparison/);
    timings.sparse.after.push(NaN);
    assert.throws(() => articlePages(data));
    delete timings.sparse;
    assert.throws(() => articlePages(data));
});

test('artwork contrast counts individual labels and rejects duplicate language scans', () => {
    const sample = language => ({ samples: [{ language, route: '/hub', theme: 'dark', width: 390, height: 844, season: 'spring',
        labels: [{ selector: 'h1', threshold: 3, count: 2, below: 0, min: 3.3 },
            { selector: '.info', threshold: 4.5, count: 24, below: 3, min: 4.4 }] }] });
    const { summary } = contrast([sample('en'), sample('zh')]);
    assert.equal(summary.flagged, 2);
    assert.equal(summary.labels, 4);
    assert.equal(summary.minNormal, 4.4);
    assert.equal(summary.minLarge, 3.3);
    assert.throws(() => contrast([sample('ja'), sample('ja')]), /Duplicate/);
});

test('video evidence rejects skipped, duplicated or invalid SSIM frames', () => {
    const { scores } = require('../scripts/performance/media.cjs');
    const line = 'n:1 Y:0.9811 U:0.9872 V:0.9801 All:0.982000 (17.44)\n';
    assert.deepEqual(scores(line + 'n:2 All:1.000000 (inf)', 2),
        { ssimMean: 0.991, ssimMin: 0.982, frames: [0.982, 1] });
    assert.throws(() => scores(line + line, 2), /order/);
    assert.throws(() => scores(line, 2), /count/);
    assert.throws(() => scores('n:1 All:1.2', 1), /Invalid/);
});

test('cache lab validates full visit pairs and never exports resource details', () => {
    const { revisit } = require('../scripts/performance/summarize.cjs');
    const first = { ready: 100, bytes: 500, cached: 0, resources: 20, url: '/private' };
    const repeat = { ready: 90, bytes: 200, cached: 17, resources: 20 };
    const visit = { run: 1, route: '/hub', first, repeat };
    const input = { viewport: sizes.mobile, runs: 2, pages: ['/hub'], samples: [visit,
        { ...visit, run: 2, repeat: { ...repeat, bytes: 300 } }] };
    const { summary, evidence } = revisit(input);
    assert.equal(summary['/hub'].repeat.bytes, 250);
    assert.ok(!JSON.stringify(evidence).includes('private'));
    assert.throws(() => revisit({ ...input, samples: [visit] }), /Incomplete/);
    assert.throws(() => revisit({ ...input, samples: [visit, visit] }), /Duplicate/);
    assert.throws(() => revisit({ ...input, samples: [visit, { ...visit, repeat: first }] }), /cache/);
});

test('a compressed control must match the mobile profile and discard unneeded fields', () => {
    const { encodedMobile } = require('../scripts/performance/summarize.cjs');
    const fixture = { sizes, runs: 1, profile: { windowMs: 8500 }, routes: { '/hub': routes['/hub'] }, samples: [visit(1, 80)] };
    const baseline = browser(fixture, '4g');
    const encoding = { br: 32, gz: 36, initialBr: 28, initialGz: 31, transfers: 4, other: 'private' };
    const input = { ...fixture, encoding };
    const { summary, evidence } = encodedMobile(input, baseline);
    assert.equal(summary.mobile['/hub'].lcp, 80);
    assert.equal(evidence.encoding.transfers, 4);
    assert.doesNotMatch(JSON.stringify(evidence), /private/);
    assert.throws(() => encodedMobile({ ...input, profile: { windowMs: 10 } }, baseline), /mismatch/);
    assert.throws(() => encodedMobile({ ...input, encoding: {} }, baseline), /encoding control/);
    assert.throws(() => encodedMobile({ ...input, encoding: { ...encoding, initialBr: 40 } }, baseline));
});

test('a controlled mobile visit verifies the encoded and decoded sizes of the actual downloads', async t => {
    const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
    const { prepare, checkTransfers } = require('../scripts/performance/encoded-mobile.cjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsukuyomi-encoding-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'assets'));
    const name = '/assets/main-abcd1234.js', tiny = '/assets/extra-12345678.css';
    fs.writeFileSync(path.join(dir, 'index.html'), '<script src="' + name + '"></script>');
    fs.writeFileSync(path.join(dir, name), 'const value = "repeat";'.repeat(200));
    fs.writeFileSync(path.join(dir, tiny), 'body {}');
    const { files, totals } = await prepare(dir);
    const script = files.get(name);
    assert.equal(script.compressed, true);
    assert.equal(files.get(tiny).compressed, false);
    assert.equal(totals.initialBr, script.data.length);
    assert.equal(totals.br, totals.initialBr + 7);
    const observed = { name, bytes: script.data.length, decoded: script.size };
    assert.equal(checkTransfers([{ resources: [observed] }], files), 1);
    assert.throws(() => checkTransfers([{ resources: [{ ...observed, bytes: script.size }] }], files), /encoded size/);
    assert.throws(() => checkTransfers([{ resources: [{ ...observed, decoded: 0 }] }], files), /decoded size/);
    assert.throws(() => checkTransfers([{ resources: [] }], files), /Missing compressed/);
});
