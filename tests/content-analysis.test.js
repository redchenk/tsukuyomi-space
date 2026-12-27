'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { createClassifier, classifyImage, articleText, textSamples } = require('../backend/content-ai/classifier');
const { selection, rememberSelection } = require('../backend/content-ai/selection');
const { createEncoder, imageBytes, prepareImage } = require('../backend/content-ai/vision');
const { createWorker } = require('../backend/workers/content-analysis');
const { createJobs } = require('../backend/content-ai/jobs');
const spec = require('../backend/content-ai/clip.json');

test('an absent update field preserves a decision, blank requests automation, explicit other locks it', () => {
    assert.deepEqual(selection(undefined), {});
    for (const choice of [selection(undefined, true), selection(''), selection(null), selection(' \n')]) {
        assert.deepEqual(choice, { category: '其他', categorySelection: 'auto' });
    }
    assert.deepEqual(selection('其他'), { category: '其他', categorySelection: 'manual' });
    assert.equal(selection('二创').categorySelection, 'manual');
    const seen = [];
    const db = { dialect: 'postgres', query: (...args) => seen.push(args) };
    rememberSelection(db, {});
    rememberSelection(db, { categorySelection: 'untrusted' });
    rememberSelection({ dialect: 'sqlite' }, selection('二创'));
    assert.throws(() => createJobs({ dialect: 'sqlite' }, []), /PostgreSQL/);
    rememberSelection(db, selection(''));
    assert.deepEqual(seen, [["SELECT set_config('tsukuyomi.article_selection',$1,true)", ['auto']]]);
});

test('the semantic model can win without keywords and cannot allocate an announcement or an arbitrary label', async () => {
    const seen = [];
    const classifier = createClassifier({ encodeText: async text => {
        seen.push(text);
        return /搭建|程序|星际传输/.test(text) ? [0, 1] : [1, 0];
    } });
    const doc = { title: '星际传输', text: '几个并不寻常的想法。' };
    const labels = ['传说', '技术', '任务', '其他', '公告'];
    const answer = await classifier.classifyText(doc, labels);
    assert.deepEqual(answer, { category: '技术', weak: false, tags: [], method: 'semantic' });
    assert.ok(seen.every(text => !text.includes('公告')));
    const count = seen.length;
    await classifier.classifyText(doc, labels);
    assert.equal(seen.length, count + 1, 'reuse label vectors, never memoize user text');
    const ambiguous = await classifier.classifyText({ title: '短', text: '？' }, labels);
    assert.ok(ambiguous.weak);
    assert.equal(ambiguous.category, '其他');
    assert.equal((await classifier.classifyText({}, labels)).category, '其他');
    const custom = await classifier.classifyText({ title: '观影会', text: '周六晚上见' }, ['观影会', '公告']);
    assert.equal(custom.category, '观影会');
});

test('topic and section cues distinguish tools from plot and invitations from artwork', async () => {
    // Equal embeddings make the vocabulary and its boundaries observable.
    const classifier = createClassifier({ encodeText: async () => [1, 0] });
    const classify = title => classifier.classifyText({ title }, ['其他', '传说', '二创', '技术', '公告']);
    const timeline = await classify('在浏览器的性能时间线上分析 WebGL 内存占用');
    assert.equal(timeline.category, '技术');
    assert.deepEqual(timeline.tags, ['开发']);
    assert.equal((await classify('视频时间线上的字幕怎么移动')).category, '其他');
    const plot = await classify('故事的时间线');
    assert.equal(plot.category, '传说');
    assert.deepEqual(plot.tags, ['剧情']);
    const convention = await classify('有人一起去同人展吗');
    assert.equal(convention.category, '其他');
    assert.deepEqual(convention.tags, ['活动']);
    assert.equal((await classify('月夜的同人线稿')).category, '二创');
    assert.equal((await classify('Explore our new concert')).category, '其他');
    assert.equal((await classify('Japanese folklore')).category, '传说');
});

test('article samples include both ends and the middle, remove media addresses and keep complete Unicode', () => {
    const plain = articleText({ title: '月光', excerpt: '风起', tags: '["写作"]', content_format: 'markdown',
        content: '## 重逢\n\n又见面了。![image](https://example.invalid/private)\n\n你还好吗？' });
    assert.match(plain.text, /风起 写作/);
    assert.match(plain.text, /重逢/);
    assert.doesNotMatch(plain.text, /example\.invalid/);
    const samples = textSamples('风物', '最初' + '🎑星夜'.repeat(90000) + '途中' + '🎑云海'.repeat(90000) + '最后');
    assert.equal(samples.length, 3);
    assert.ok(samples.every(s => Array.from(s).length <= 430 && s.isWellFormed()));
    assert.match(samples[0], /最初/);
    assert.match(samples[1], /途中/);
    assert.match(samples[2], /最后/);
    assert.deepEqual(textSamples('题目', 'data:image/jpeg;base64,xxxx /api/assets/proxy/abc'), ['题目']);
});

test('pixels decide the image type, metadata gives hints and a close call stays tentative', () => {
    const scores = Object.fromEntries([...Object.keys(spec.subject), ...Object.keys(spec.category)].map(k => [k, .1]));
    const size = { width: 1440, height: 1080 };
    const tree = classifyImage({ title: '一张手绘' }, size, { ...scores, scene: .39, landscape: .33 });
    assert.equal(tree.category, 'scene');
    assert.ok(tree.tags.includes('自然风光'));
    assert.ok(!tree.weak);
    assert.ok(classifyImage({}, size, scores).weak);
    const portrait = classifyImage({ text: '像素画' }, size, { ...scores, people: .36, illustration: .28 });
    assert.equal(portrait.category, 'illustration');
    assert.deepEqual(portrait.tags, ['人物', '像素画']);
    assert.equal(classifyImage({ title: '剧照' }, size, scores).category, 'still');
});

test('only real raster files inside uploads can become 224×224 RGB frames', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tsu-local-photo-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const folder = path.join(root, 'assets/uploads');
    await fs.mkdir(folder, { recursive: true });
    const png = await sharp({ create: { width: 30, height: 40, channels: 4, background: '#ff0000' } }).png().toBuffer();
    await fs.writeFile(path.join(folder, 'real.png'), png);
    await fs.writeFile(path.join(root, 'outside.png'), png);
    await fs.symlink(path.join(root, 'outside.png'), path.join(folder, 'link.png'));
    const item = { storage_key: 'assets/uploads/real.png', metadata: { visibility: 'public', storage: 'local' } };
    const { frame, width, height } = await prepareImage(await imageBytes(item, root));
    assert.equal(frame.length, 224 * 224 * 3);
    assert.deepEqual([...frame.subarray(0, 3)], [255, 0, 0]);
    assert.deepEqual([width, height], [30, 40]);
    for (const storage_key of ['assets/uploads/link.png', 'assets/uploads/../../outside.png',
        'assets/uploads/f/../real.png', 'assets/uploads/./real.png', 'https://example.invalid', '/etc/hosts']) {
        await assert.rejects(imageBytes({ ...item, storage_key }, root), { code: 'IMAGE_UNAVAILABLE' });
    }
    for (const metadata of [{ galleryListing: 'hidden' }, { visibility: 'private' }, { visibility: 'friends' }, { storage: 'url' }]) {
        await assert.rejects(imageBytes({ ...item, metadata }, root), { code: 'IMAGE_UNAVAILABLE' });
    }
    await assert.rejects(prepareImage(Buffer.from('<svg width="1" height="1"></svg>')), { code: 'IMAGE_UNAVAILABLE' });
    const encoder = createEncoder({ python: 'relative-command', models: 'relative-dir' });
    await assert.rejects(encoder.encode(frame), { code: 'VISION_UNAVAILABLE' });
    await assert.rejects(encoder.encode(Buffer.alloc(2)), { code: 'VISION_UNAVAILABLE' });
    encoder.stop();
});

test('a revoked document never reaches inference, an outage stores a bounded reason without its text', async t => {
    const writes = [], warnings = [];
    t.mock.method(console, 'warn', message => warnings.push(message));
    const job = { kind: 'article', source_id: 'never-log-an-id' };
    let source = null;
    const worker = createWorker({
        jobs: {
            claim: () => job, categories: () => ['其他'], source: () => source,
            discard: row => writes.push(['discard', row]),
            retry: (row, reason) => writes.push(['retry', row, reason])
        },
        classifier: { classifyText: async () => { throw new Error('never-log-content'); } }
    });
    await worker.step();
    source = { text: 'never-log-content' };
    await worker.step();
    assert.deepEqual(writes, [['discard', job], ['retry', job, 'SEMANTIC_UNAVAILABLE']]);
    assert.equal(warnings.length, 1);
    assert.doesNotMatch(warnings[0], /never-log/);
});

test('topic labels use a controlled vocabulary, independent visual evidence and a per-source cap', () => {
    const { unique, textTags, visualTags } = require('../backend/content-ai/tags');
    const topics = textTags('彩叶 Iroha 和八千代、辉夜在校园看湖畔的日落、月亮和星空，烟花祭典。hidden-user@example.invalid');
    assert.ok(topics.includes('彩叶') && topics.includes('水景') && topics.includes('月亮'));
    assert.equal(topics.filter(tag => tag === '彩叶').length, 1);
    assert.ok(topics.every(tag => !tag.includes('hidden')));
    const image = { frame: Buffer.from([10, 30, 140]), width: 200, height: 100 };
    const tags = visualTags(image, { moon: .31, sea: .29, sky: .27, snow: .14 });
    assert.deepEqual(tags, ['月亮','水景','天空','冷色调','暗调','横构图']);
    assert.equal(unique([...topics, ...tags]).length, 10);
    assert.deepEqual(visualTags(image, { night: .2 }), ['冷色调','暗调','横构图']);
});

test('refresh uses live text labels and guards the tag-only update against edits', async () => {
    const { labels, save } = require('../backend/workers/refresh-content-tags');
    const job = { kind: 'message', source_id: '23', generation: '9007199254740993', tags: ['剧情'] };
    const doc = { text: '彩叶与辉夜看烟花' };
    const live = await createClassifier({ encodeText: async () => [1, 0] }).classifyText(doc, ['其他']);
    const tags = await labels(job, doc);
    assert.deepEqual(tags, live.tags);
    assert.ok(tags.includes('烟花'));
    const db = { query(sql, params) {
        assert.match(sql, /SET tags=\$4::jsonb\s+WHERE .*generation=\$3 AND state='ready' AND tags=\$5::jsonb/);
        assert.deepEqual(params, [job.kind, job.source_id, job.generation, JSON.stringify(tags), JSON.stringify(job.tags)]);
        return { changes: 0 };
    } };
    assert.equal(save(db, job, tags), 0);
});
