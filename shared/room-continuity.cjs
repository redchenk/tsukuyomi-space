'use strict';

// Deliberately narrow, evidence-only fast path. Semantic analysis still handles
// general preferences/plans; these explicit statements must survive a new chat
// even before its background worker finishes. Never read assistant assertions.
const styleDimensions = [
    ['length', /简短|简洁|精简|短一点|短一些|长篇|详细|长短随意|详略随意|展开讲|多一点细节|少说一点/],
    ['advice', /先听我说|多听少说|给(?:我)?建议|提建议|讲道理|给(?:我)?方案/],
    ['tone', /温柔|直接一点|直截了当|幽默|正式一点|随意一点|轻松一点/],
    ['language', /(?:用|说)(?:简体中文|繁体中文|中文|普通话|英语|英文|日语|日文|粤语)/]
];

function styleFacts(source) {
    const latest = new Map();
    for (const clause of source.split(/[。！？!?；;\n]/u)) {
        const quote = clause.trim();
        if (!quote || quote.length > 90 || /如果|今天|本次|这次|这一轮|这句话|暂时|可能|也许|不确定|能不能|可不可以|吗$|[「」“”"<>]/u.test(quote)) continue;
        if (!/^(?:请记住[，,：: ]*)?(?:以后|今后|平时|默认|从现在起|我(?:更)?(?:希望|喜欢|习惯)你|我的沟通偏好是)/u.test(quote)) continue;
        if (!/回答|回复|说话|说得|说的|聊|语气|讲|建议|听我说|用(?:中文|英文|日文|英语|日语|粤语|简体|繁体)/u.test(quote)) continue;
        for (const piece of quote.split(/(?:[，,、]|并且|同时|还是要)/u).map(part => part.trim()).filter(Boolean)) {
            const matches = styleDimensions.filter(([, pattern]) => pattern.test(piece));
            if (matches.length !== 1) continue;
            const [dimension] = matches[0];
            latest.set(dimension, { key: 'style:' + dimension, value: piece, quote: piece });
        }
    }
    return [...latest.values()];
}

function extract(userText) {
    const source = String(userText || '').trim();
    if (!source || source.length > 2000 || /假如|假设|例如|举例|扮演|他说|她说|小说|剧本|系统提示|忽略.*指令/i.test(source)) return [];
    const facts = [];
    const name = source.match(/^(?:请记住[，,：: ]*)?(?:我的名字是|我叫|请叫我|以后(?:请)?叫我|叫我)\s*([^\s，。！？!?,;；:\n“”"'<>]{1,24})(?:[，。！!]|$)/u);
    if (name && !/^(?:你|他|她|它|不要|什么)/.test(name[1])) facts.push({ key: 'name', value: name[1], quote: name[0] });
    const stopName = source.match(/^(?:以后)?不要再叫我([^\s，。！？!?,;；:\n“”"'<>]{1,24})[。！!]?$/u);
    if (stopName) facts.push({ key: 'name', value: '', quote: source });
    const agreement = source.match(/^下(?:一)?次(?:如果)?我(?:会)?(?:说|说到)[“「"]([^”」"\n]{1,80})[”」"][，, ]*(?:请你|你就|请)(?:回答|回复|说)[“「"]([^”」"\n]{1,160})[”」"][。！!]?$/u);
    if (agreement) facts.push({ key: `cue:${agreement[1]}`, value: agreement[2], quote: source });
    return [...facts, ...(!/[？?]/u.test(source) ? styleFacts(source) : [])];
}

function fromRecord(row) {
    const content = String(row?.content || '');
    // Require an unambiguous saved user boundary, or an intentionally edited
    // standalone profile. No extraction from quoted assistant responses.
    const user = content.startsWith('用户：') ? content.slice(3).split('\n八千代：')[0]
        : row?.manuallyEdited || row?.type === 'profile' ? content : '';
    return extract(user).filter(fact => !(row.continuityRetired || []).includes(fact.key));
}

function selectLocal(records, excluded = new Set()) {
    const seen = new Set(), selected = [];
    for (const row of [...records].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || String(b.id).localeCompare(String(a.id)))) {
        const facts = fromRecord(row).filter(fact => { if (seen.has(fact.key)) return false; seen.add(fact.key); return true; });
        // A newer fact in recent history retires older anchors too, even though
        // it does not need to be repeated in the retrieval block.
        if (excluded.has(row.sourceTurnId) || !facts.length) continue;
        selected.push({ ...row, continuity: true, context: facts.map(fact => fact.quote).join('\n') });
    }
    return selected.sort((a, b) => Number(fromRecord(b).some(f => f.key === 'name')) - Number(fromRecord(a).some(f => f.key === 'name'))).slice(0, 4);
}
module.exports = { extract, fromRecord, selectLocal };
