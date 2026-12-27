'use strict';

const { articleSections } = require('../services/site-knowledge-corpus');
const { MODEL, request, vector } = require('../services/room-local-client');
const clip = require('./clip.json');
const { unique, textTags, visualTags } = require('./tags');

// A story timeline and a performance trace share a name. Match these
// phrases consistently when choosing a section and when suggesting tags.
const STORY_TIMELINE = /(?<!性能|分析|剪辑|视频|动画|录音|音频)时间线/i;
const ENGINEERING = /内存占用|内存泄漏|内存优化|性能优化|性能分析|性能瓶颈|图像压缩|图片压缩|反向代理|算法|容器化|前端|后端|渲染引擎|延迟优化|响应式|硬件加速|显存|带宽/i;
const TECHNOLOGIES = /\b(?:dom|requestanimationframe|dns|http|https|websocket|ssl|tls|cdn|tcp|srcset|css|webp|webgl|docker|nginx|linux|onnx|sqlite|three\.js|rust|html|gpu|wasm)\b/i;

function contains(text, cue) {
    return typeof cue === 'string' ? text.includes(cue) : cue.test(text);
}

// Exactly one profile per site category. The admin-only announcement section
// is never a classification target. Local labels added later get a neutral prompt.
const PROFILES = new Map([
    ['传说', {
        examples: ['竹取物语和辉夜姬传说中的月宫、神话与日本民间故事。',
            '剧情考察与世界观解读，角色身世、时间线伏笔、结局和原作设定的分析。',
            '有剧透。结合原著和电影台词逐段解读故事细节与结尾的含义。'],
        cues: ['竹取物语', '传说', '神话', '民间故事', '剧情解析', '剧情分析', '世界观', '设定考据', STORY_TIMELINE, '原作考察', '伏笔', 'かぐや姫の物語', /\b(?:folklore|lore)\b/i]
    }],
    ['技术', {
        examples: ['程序开发、建站经验与排错教程。代码、接口、性能和软件配置。',
            '制作工具的技术分享，如何搭建模型、渲染动画和处理音视频。',
            '网站前端优化，改善网页加载速度与内存占用。图片压缩、网络请求与浏览器缓存。'],
        cues: ['开发', '源码', '编译', '教程', '配置', '部署', '脚本', '开源', '程序', '调试', '接口', '代码', '数据库', '服务器',
            ENGINEERING, TECHNOLOGIES, /\b(?:vue|github|python|javascript|postgresql|typescript|tutorial)\b/i, 'プログラミング']
    }],
    ['二创', {
        examples: ['同人小说与二次创作。彩叶与辉夜重逢的番外、续写、短篇故事。',
            '分享我的手绘插画、同人画、剪辑、混剪视频、翻唱、原创音乐、cosplay 作品。'],
        cues: ['二次创作', '二创', '手绘', '画了', '翻唱', '混剪', '插画', '绘画', '续写', '番外', '短篇', '自制', '原创',
            /同人(?!展|活动|社团|场贩|交流会|志展)|线稿|厚涂|水彩|素描/, /\b(?:cosplay|fanfic|fan ?art)\b/i, 'イラスト', '描いた']
    }],
    ['任务', {
        examples: ['为了完成每日任务来签到、打卡、水一帖、领取积分。'],
        cues: ['每日任务', '任务帖', '日常任务', '完成任务', '水一帖', '打个卡', '签到打卡']
    }],
    ['其他', {
        examples: ['今天随便聊聊，分享生活近况、看电影的心情和感想。', '社区交流、提问、推荐、反馈和其他话题。',
            '求助帖。网站或客户端遇到问题，想问问大家有没有解决办法。'],
        cues: ['请问', '求助', '投票', '有人知道', '怎么办', '帮帮', '遇到过', '想问', '调查', '有没有人']
    }]
]);
const TOPICS = [
    ['音乐', /乐曲|音乐|钢琴|吉他|伴奏|弹奏|演唱|翻唱|编曲|作曲|歌声|主题曲|插曲|歌词|ライブ|music|remix|\bost\b/i],
    ['绘画', /插画|手绘|同人图|画了|绘图|绘画|草稿|上色|线稿|水彩|素描|厚涂|イラスト|fan\s?art/i],
    ['像素画', /像素画|像素绘|pixel art|ドット絵/i],
    ['写作', /小说|续写|番外|写诗|首诗|诗歌|短篇|散文|随笔|fanfic/i],
    ['开发', /开发|源码|编程|代码|脚本|软件|github|postgresql/i, ENGINEERING, TECHNOLOGIES],
    ['教程', /教程|指南|攻略|使用方法|tutorial/i],
    ['剧情', /结局|伏笔|剧情|剧透|世界观|设定集|考察|神话|传说|竹取物语/i, STORY_TIMELINE],
    ['观后感', /观后感|影评|观影感想|观影体验/i],
    ['活动', /线下|联动|同人展|漫展|应援|展会|活动|展览/],
    ['反馈', /建议|反馈|求助|报错|修复|故障|错误|\bbug\b/i]
];
const SUBJECTS = { people: '人物', city: '城市', landscape: '自然风光', stage: '舞台', interior: '室内', object: '物件', graphics: '图文' };
const IMAGE_CUES = {
    illustration: /插画|同人画|手绘|绘画|涂鸦|立绘|同人图|画了|イラスト|fan\s?art|illustration/i,
    scene: /空镜|夜景|风景|景色|风光|背景图|場景|场景|scenery|landscape/i,
    still: /剧照|映画の一場面|截[图屏]|电影截帧|原片|正片截图|screencap|screenshot|movie still/i
};

function clean(value) {
    return String(value || '').normalize('NFKC')
        .replace(/(?:data:[^\s,]+,|https?:\/\/|\/api\/assets\/)\S+/gi, ' ')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
        .replace(/[\s#*`_>{}]+/g, ' ').trim();
}

// Use the existing Markdown, block and HTML reader. Keep all article text out
// of the job table and logs. Sample large works at the beginning, middle and end.
function articleText(row) {
    const sections = articleSections(row);
    const body = sections.map(s => [s.title, s.text].join(' ')).join('\n');
    let tags;
    try { tags = JSON.parse(row.tags); } catch {}
    return { title: row.title, text: [row.excerpt, Array.isArray(tags) ? tags.join(' ') : '', body].join(' ') };
}
function textSamples(title, text) {
    const heading = Array.from(clean(String(title || '').slice(0, 512))).slice(0, 90).join('');
    const raw = String(text || '');
    // Never expand a multi-megabyte post into millions of one-character
    // strings. Find three windows before normalising and splitting Unicode.
    const width = 1024;
    const chunks = raw.length <= width * 3 ? [raw] : [
        raw.slice(0, width),
        raw.slice((raw.length - width) >> 1, (raw.length + width) >> 1),
        raw.slice(-width)
    ];
    const body = Array.from(clean(chunks.map(s => s.toWellFormed()).join(' ')));
    const starts = body.length <= 340 ? [0] : body.length <= 680 ? [0, body.length - 340] :
        [0, Math.floor((body.length - 340) / 2), body.length - 340];
    return [...new Set(starts.map(i => (heading + ' ' + body.slice(i, i + 340).join('')).trim()).filter(Boolean))];
}

async function embed(text) {
    const data = await request('/embed', { text }, 6000);
    if (data.model !== MODEL) throw new Error('Unexpected local embedding model');
    return vector(data.vector);
}

function cosine(a, b) {
    let dot = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        aa += a[i] ** 2;
        bb += b[i] ** 2;
    }
    return dot / (Math.sqrt(aa * bb) || 1);
}
function order(values) { return values.sort((a, b) => b.score - a.score); }
function knownTags(text) {
    return TOPICS.filter(([, ...patterns]) => patterns.some(re => re.test(text))).map(([tag]) => tag);
}

function topicTags(input) {
    return unique([...knownTags(input), ...textTags(input)]);
}

function createClassifier({ encodeText = embed } = {}) {
    const cache = new Map();
    async function profile(name) {
        if (!cache.has(name)) {
            const source = PROFILES.get(name) || { examples: ['有关' + name + '的内容和作品。'], cues: [name] };
            const samples = [];
            for (const example of source.examples) samples.push(await encodeText(example));
            if (cache.size >= 128) cache.delete(cache.keys().next().value);
            const cues = source.cues.map(cue => typeof cue === 'string' ? cue.toLowerCase() : cue);
            cache.set(name, { cues, samples });
        }
        return cache.get(name);
    }
    async function classifyText(doc, categories) {
        const samples = textSamples(doc.title, doc.text);
        const encoded = [];
        for (const text of samples) encoded.push(await encodeText(text));
        const input = samples.join(' ').toLowerCase();
        const heading = clean(doc.title).toLowerCase();
        const scores = [];
        const allowed = [...new Set(categories)].filter(name => name && name !== '公告').slice(0, 96);
        for (const name of allowed) {
            const label = await profile(name);
            const matches = label.cues.filter(cue => contains(input, cue));
            if (name === '任务' && !matches.length) continue;
            const sims = encoded.map(v => Math.max(...label.samples.map(sample => cosine(v, sample))));
            const semantic = sims.reduce((s, n) => s + n, 0) / (sims.length || 1);
            const inTitle = matches.some(cue => contains(heading, cue));
            const boost = Math.min(.18, matches.length * .06 + (inTitle ? .07 : 0));
            scores.push({ name, score: semantic + boost, matches: matches.length });
        }
        const [best, next] = order(scores);
        const weak = !best || !encoded.length || (!best.matches && (best.score < .48 ||
            best.score - (next?.score || 0) < .026 || input.length < 6));
        const category = weak && allowed.includes('其他') ? '其他' : best?.name || '';
        return { category, weak, tags: topicTags(input), method: 'semantic' };
    }
    return { classifyText };
}

function classifyImage({ title, text }, image, scores) {
    const { width, height } = image;
    const input = clean([title, text].join(' '));
    const [subject, runner] = order(Object.keys(SUBJECTS).map(name => ({ name, score: scores[name] })));
    const person = subject.name === 'people' && subject.score - runner.score > .012;
    const [top, next] = order(Object.keys(clip.category).map(name => {
        let score = scores[name];
        if (IMAGE_CUES[name].test(input)) score += .032;
        if (name === 'illustration' && person) score += .016;
        if (name === 'scene' && ['landscape', 'city', 'interior'].includes(subject.name)) score += .012;
        // Widescreen proportions provide a small tie break, never a verdict.
        if (name === 'still' && Math.abs(width / height - 16 / 9) < .006) score += .005;
        return { name, score };
    }));
    const tags = knownTags(input);
    if (subject.score - runner.score >= .01 && subject.score >= .19) tags.unshift(SUBJECTS[subject.name]);
    return { category: top.name, weak: top.score - next.score < .01, tags: unique([...tags, ...textTags(input), ...visualTags(image, scores)]), method: 'vision' };
}

module.exports = { createClassifier, classifyImage, articleText, textSamples, knownTags, topicTags };
