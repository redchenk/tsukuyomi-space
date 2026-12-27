'use strict';

const limit = 10;
const unique = values => [...new Set(values.filter(Boolean))].slice(0, limit);

// Only fixed labels are published. Never use arbitrary names, links, prompts
// or fragments of the author's message as filter keys.
const concepts = [
    ['八千代', /八千代|ヤチヨ|やちよ|\byachiyo\b/i],
    ['辉夜', /辉夜|輝夜|かぐや|カグヤ|\bkaguya\b/i],
    ['彩叶', /彩叶|彩葉|いろは|イロハ|\biroha\b/i],
    ['帝', /帝アキラ|アキラ|\bakira\b/i],
    ['月读空间', /月读空间|月讀空間|月読空間|ツクヨミ|tsukuyomi/i],
    ['同人创作', /同人(?!展|活动|社团|志展|场贩|交流会)|二创|二次创作|fan ?art|fanfic/i],
    ['角色', /角色|人设|角色设计|立绘|キャラ|character design/i],
    ['手绘', /手绘|水彩|素描|线稿|手描き|sketch/i],
    ['动画', /动画|动画片|动漫|アニメ|anime\b|animation/i],
    ['电影', /电影|影片|观影|影院|映画|movie|cinema/i],
    ['剧透', /剧透|ネタバレ|spoiler/i],
    ['原作设定', /原著|原作|设定集|世界观|設定資料|worldbuilding/i],
    ['日常', /日常|生活|吃饭|上学|下班|周末|今天|放学|晚饭|明天|daily life/i],
    ['问候', /你好|大家好|早[安上]|晚上好|晚安|午安|おはよう|こんばんは|\bhello\b|good night/i],
    ['提问', /求助|请问|有没有|怎么|为什么|有人知道|能不能|如何|[?？]|質問/i],
    ['签到', /签到|打卡|每日任务|任务帖|check.in/i],
    ['纪念', /周年|纪念|生日|誕生日|anniversary|birthday/i],
    ['祝福', /恭喜|快乐|祝福|新年好|おめでとう|congratulations/i],
    ['感想', /感想|感动|喜欢|好看|好听|好美|好可爱|泪目|太棒|神作|好厉害|好萌|可愛い/i],
    ['交流', /交友|一起玩|同好|讨论|交流|找朋友|聊天|组队/i],
    ['游戏', /游戏|打本|五子棋|跑酷|音游|游戏厅|ゲー[ムマ]|\bgames?\b/i],
    ['剪辑', /剪辑|混剪|视频制作|pr教程|動画編集|\bamv\b/i],
    ['摄影', /摄影|拍摄|拍照|实拍|写真|photography/i],
    ['壁纸', /壁纸|桌布|壁紙|wallpaper/i],
    ['舞台', /舞台|ライブ|演唱会|concert stage/i],
    ['歌唱', /歌声|翻唱|演唱|唱歌|歌唱|歌ってみた|singing/i],
    ['乐器', /钢琴|吉他|小提琴|贝斯|架子鼓|楽器|piano|guitar/i],
    ['官方', /官方消息|官方公告|官方发布|官宣|公式発表/i],
    ['工具', /工具|插件|客户端|应用程序|编辑器|软件|脚本|开源|plugin/i],
    ['人工智能', /人工智能|大模型|语音合成|机器学习|\bAI\b|deepseek|chatgpt|llm|live2d/i],
    ['夜景', /夜景|夜空|月夜|星夜|夜晚|深夜|夜色|night sky|nightscape/i],
    ['月亮', /月亮|月球|满月|新月|月光|明月|月色|月夜|月面|\bmoon\b/i],
    ['星空', /星空|星光|银河|星辰|星河|星海|星夜|starry/i],
    ['落日', /夕阳|落日|晚霞|黄昏|日落|夕暮|sunset/i],
    ['天空', /天空|云海|白云|蓝天|青空|clouds/i],
    ['水景', /海岸|湖畔|海边|大海|水面|海面|河流|湖面|水镜|ocean|beach/i],
    ['花卉', /花海|樱花|花瓣|花见|桜|blossoms|flowers/i],
    ['烟花', /烟花|花火|焰火|fireworks/i],
    ['和服', /和服|浴衣|着物|kimono/i],
    ['校园', /校园|学校|教室|校服|学园|学園|school/i],
    ['祭典', /祭典|夏祭|庙会|灯会|祭り|matsuri/i],
    ['雪景', /下雪|雪景|初雪|白雪|雪花|snow/i]
];

function textTags(text) {
    return concepts.filter(([, pattern]) => pattern.test(text)).map(([tag]) => tag);
}

const details = {
    moon: ['月亮', .267], sky: ['天空', .256], stars: ['星空', .26], sea: ['水景', .25],
    sunset: ['落日', .26], night: ['夜景', .255], flowers: ['花卉', .287], snow: ['雪景', .27],
    festival: ['祭典', .285], fireworks: ['烟花', .272], forest: ['森林', .26],
    instruments: ['乐器', .27], singing: ['歌唱', .26], school: ['校园', .265],
    costume: ['和服', .27], face: ['特写', .251], group: ['群像', .258],
    sketch: ['线稿', .265], text: ['图文', .275]
};

function visualTags({ frame, width, height }, scores) {
    if (!frame?.length) return [];
    const tags = Object.keys(details).filter(k => scores[k] >= details[k][1])
        .sort((a, b) => scores[b] - scores[a]).slice(0, 3).map(k => details[k][0]);
    // The same RGB crop used by CLIP, sampled on a grid. Separate palette
    // and format from subject, so e.g. a dark room isn't labelled a night sky.
    let warm = 0, cool = 0, neutral = 0, n = 0, light = 0;
    for (let i = 0; i < frame.length; i += 15) {
        const r = frame[i], g = frame[i+1], b = frame[i+2];
        light += .2126*r + .7152*g + .0722*b;
        if (Math.max(r,g,b) - Math.min(r,g,b) < 20) neutral++;
        else if (r-b > 22) warm++;
        else if (b-r > 22) cool++;
        n++;
    }
    if (neutral/n > .91) tags.push('黑白');
    else if (warm/n > .32 && warm > 1.8*cool) tags.push('暖色调');
    else if (cool/n > .32 && cool > 1.8*warm) tags.push('冷色调');
    if (light/n > 183) tags.push('明亮');
    else if (light/n < 83) tags.push('暗调');
    tags.push(width/height > 1.06 ? '横构图' : height/width > 1.06 ? '竖构图' : '方形构图');
    return tags;
}

module.exports = { limit, unique, textTags, visualTags };
