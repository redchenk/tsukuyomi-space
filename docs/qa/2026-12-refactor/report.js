'use strict';

const data = window.reportData;
const get = id => document.getElementById(id);
const set = (id, text) => { get(id).textContent = text; };
const node = (tag, text, className) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
};
const format = (n, digits = 0) => n == null ? '缺测' : n.toLocaleString('zh-CN', {
  minimumFractionDigits: digits, maximumFractionDigits: digits
});
const mb = n => format(n / 1e6, 2) + ' MB';
const time = ms => ms >= 1000 ? format(ms / 1000, 2) + ' 秒' : format(ms) + ' ms';
function percent(older, newer) {
  if (older == null || newer == null || older === 0) return '—';
  const change = (newer / older - 1) * 100;
  if (Math.abs(change) < .05) return '持平';
  return (change < 0 ? '−' : '+') + format(Math.abs(change), 1) + '%';
}
function changeCell(before, after, isCLS = false) {
  if (before == null || after == null) return node('td', '—');
  const amount = after - before;
  const score = amount === 0 ? '持平' : (amount > 0 ? '+' : '−') + format(Math.abs(amount), 3);
  const text = isCLS ? score : percent(before, after);
  return node('td', text, ['持平', '—'].includes(text) ? '' : amount < 0 ? 'faster' : 'slower');
}
const pages = {
  '/': '进站', '/hub': '大厅', '/stage': '阅读列表', '/gallery': '图库', '/plaza': '广场', '/wiki': '百科',
  '/articles/3': '文章详情', '/login': '登录', '/register': '注册', '/room/settings': '房间设置',
  '/chatroom': '聊天室', '/payments': '支付中心', '/download': '下载', '/game': '游戏中心', '/room': '房间外壳'
};
function switchTo(group, value, render) {
  for (const button of get(group).querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.value === value));
  }
  if (render) render(value);
}
function setup(group, render) {
  get(group).addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) switchTo(group, button.dataset.value, render);
  });
}

function highlights() {
  const { before, after } = data;
  const hub = version => version.cold.mobile['/hub'].ready;
  const stage = version => version.cold.mobile['/stage'].encoded;
  const service = version => version.api['/api/hub-preview'].p50;
  set('highlight-time', time(hub(after)));
  set('highlight-time-note', '原 ' + time(hub(before)) + '　' + percent(hub(before), hub(after)));
  set('highlight-bytes', mb(stage(after)));
  set('highlight-bytes-note', '原 ' + mb(stage(before)) + '　' + percent(stage(before), stage(after)));
  set('highlight-api', format(service(after), 2) + ' ms');
  set('highlight-api-note', '原 ' + format(service(before), 2) + ' ms　' + percent(service(before), service(after)));
}

const scenes = {
  hub: {
    path: '/hub', text: '缩短引导文字，突出输入框和对话建议。手机首屏可以看见公告，导航与画面分开，正文区的故事、图库和留言可以独立加载与重试。'
  },
  entry: {
    path: '/', text: '主按钮与房间直达链接相邻，阅读、图库、广场和百科仍可直接进入。可以暂停或跳过开场。慢网络允许主动播放，系统设置减少动态效果或节省流量时展示静态画面。'
  },
  stage: {
    path: '/stage', text: '用首篇主图、标题、摘要与阅读时间建立层次。次要文章使用小图，筛选、排序和搜索保留在文章列表上方，翻页后依然能回到原位置。'
  },
  article: {
    path: '/articles/3', text: '先排出正文，再按内容加载公式和代码高亮。用同一篇样文比较标题、正文宽度和常用操作的位置。关闭脚本时，服务端保留可阅读的内容。'
  },
  plaza: {
    path: '/plaza', text: '把最近留言、筛选与写留言的入口放在同一个阅读顺序里。手机端保留常用操作，次要操作集中到更多菜单，加载失败可以重试。'
  },
  wiki: {
    path: '/wiki', text: '手机端把词条速查移到折叠目录前，键入角色、歌曲或术语即可跳转。按可见区域加载角色图，滚动时不必反复测量整页的段落位置。'
  },
  gallery: {
    path: '/gallery', text: '把搜索与随机查看放到同一行，标签与排序分层。列表优先使用缩略图，详情保留原有图像。直接打开作品时延后请求整页网格。'
  },
  login: {
    path: '/login', text: '登录和注册共用页面框架及第三方登录入口。减少表单上方的空白，让错误提示紧邻输入框。320 × 640 实拍里，登录按钮下边缘约上移 83 像素。'
  },
  settings: {
    path: '/room/settings', text: '总览保留一个搜索框，分类表单按需打开。切换时保留正在修改的内容，离开前仍检查未保存更改。加载失败时可在原地重试。'
  }
};
let scene = 'hub';
let captureDevice = 'desktop';
function drawPair() {
  const mobile = captureDevice === 'mobile';
  const [width, height] = !mobile ? [1440, 900] : scene === 'login' ? [320, 640] : [390, 844];
  const shot = scenes[scene];
  get('pair').classList.toggle('phone', mobile);
  const name = get('scene').querySelector('[aria-pressed="true"]').textContent;
  for (const [id, version, label] of [['old', 'before', '原版'], ['new', 'after', '新版']]) {
    const file = 'images/' + scene + (mobile ? '-phone-' : '-') + version + '.jpg';
    const link = get(id + '-shot');
    const img = link.querySelector('img');
    img.width = width;
    img.height = height;
    img.alt = label + name + '，打开原图';
    link.href = file;
    img.src = file;
    set(id + '-caption', width + ' × ' + height);
  }
  set('observation', shot.text);
  get('scene-link').href = 'http://127.0.0.1:4191' + shot.path;
}
setup('scene', value => {
  scene = value;
  drawPair();
});
setup('capture-device', value => {
  captureDevice = value;
  drawPair();
});

const metrics = {
  ready: ['ms', '目标元素已布局、启动遮罩已消失。大厅要求主图尺寸已知，完整下载时间另列。房间以交互章节的可输入时间为准。'],
  encoded: ['kB', 'HTML 和已完成同源资源的编码正文总和，1 kB 按 1,000 字节计算。'],
  js: ['kB', '只统计路径以 .js 结尾的同源响应正文。'],
  css: ['kB', '只统计路径以 .css 结尾的同源响应正文。'],
  requests: ['次', '包含首个 HTML 和同源 Resource Timing 条目。拆分后按需加载的请求数可能增加。'],
  ttfb: ['ms', '从导航开始至 HTML 响应首字节抵达，包含本地浏览器与测试代理耗时。'],
  fcp: ['ms', '首次绘制文字或图像的时间，可能是开场标识。'],
  lcp: ['ms', '观察窗内最后一次最大内容绘制。新旧候选元素可能不同。缺测时显示有效样本数，分母为访问次数。'],
  clsMax: ['分值', '每次访问取最大偏移会话窗口，再取同页面最差一次。变化列显示分值之差，越低越好。'],
  blocking: ['ms', '每个超过 50 毫秒的主线程长任务，累计其超过 50 毫秒的部分。观察窗与 Lighthouse TBT 的起止不同。']
};
let profile = 'mobile';
const meter = (value, max) => {
  const bar = node('meter');
  bar.max = max;
  bar.value = value || 0;
  return bar;
};
function rowLabel(text, detail) {
  const label = node('th', text);
  label.scope = 'row';
  if (detail) label.append(node('small', detail));
  return label;
}
function drawPaint(before, after) {
  const labels = {
    splash: '开场画面', logo: '站点标识', cover: '文章首图',
    hero: '大厅主图', image: '其他图片', text: '文字'
  };
  const counts = item => Object.entries(item.lcpMedia || {})
    .map(([id, n]) => labels[id] + ' ' + n + ' 次').join('、') || '未记录';
  const clock = value => value == null ? '缺测' : format(value) + ' ms';
  const fields = [
    ['FCP', 'fcp'], ['LCP', 'lcp'], ['标识响应结束', 'bootLogoEnd'],
    ['首图开始请求', 'artStart'], ['首图响应结束', 'artEnd'],
    ['首图大小', 'artBytes', value => value == null ? '缺测' : format(value / 1000, 1) + ' kB']
  ];
  get('paint-rows').replaceChildren(...fields.map(([title, key, display = clock]) => {
    const row = node('tr');
    row.append(rowLabel(title), node('td', display(before[key])), node('td', display(after[key])));
    return row;
  }));
  set('paint-note', '浏览器最后选中的最大绘制元素，旧版为' + counts(before) + '，新版为' + counts(after)
    + '。两个版本的 LCP 可能对应不同内容。判断阅读等待时间时，还要看首图的请求和响应。');
}
function drawPages() {
  const constrained = profile === 'mobile4g';
  const available = constrained && data.before.encodedMobile && data.after.encodedMobile;
  get('encoding-control').hidden = !available;
  const matched = available && get('equal-encoding').checked;
  set('encoding-note', matched
    ? '两版的脚本和样式均按相同规则压缩后通过本机 HTTP 下载。图片、视频、HTML 和接口仍由各自版本提供。'
    : '当前使用各自的静态服务。原版发送未压缩的构建文件，新版可返回压缩文件。如果 CDN 已经启用压缩，可以勾选上方选项再比较。');
  const stats = version => {
    if (!constrained) return version.cold[profile];
    return matched ? version.encodedMobile.mobile : version.mobile4g.mobile;
  };
  const old = stats(data.before);
  const current = stats(data.after);
  if (matched) {
    const gap = Math.abs(current['/'].ready - old['/'].ready);
    if (gap < 10) get('encoding-note').append(' 进站页的就绪中位数相差约 ' + format(gap) + ' ms，基本持平。');
  }
  const metric = get('metric').value;
  const [unit, description] = metrics[metric];
  const keys = Object.keys(current);
  const maximum = Math.max(...keys.flatMap(k => [old[k][metric], current[k][metric]]), .0001);
  const renderCell = group => {
    const value = group[metric];
    let text = format(value);
    if (unit === 'kB') text = format(value / 1000, 1);
    if (metric === 'clsMax') text = format(value, 3);
    if (metric === 'ttfb') text = format(value, 1);
    const cell = node('td', text);
    if (metric === 'lcp' && group.lcpCount !== group.n) cell.append(node('small', group.lcpCount + '/' + group.n + ' 次'));
    return cell;
  };
  get('page-rows').replaceChildren(...keys.map(route => {
    const before = old[route];
    const after = current[route];
    const x = before[metric], y = after[metric];
    const row = node('tr'), bars = node('td', undefined, 'graphic');
    bars.setAttribute('aria-hidden', 'true');
    bars.append(meter(x, maximum), meter(y, maximum));
    row.append(rowLabel(pages[route], route), bars, renderCell(before), renderCell(after), changeCell(x, y, metric === 'clsMax'));
    return row;
  }));
  const viewport = profile === 'desktop' ? '1440 × 900' : '390 × 844';
  const settings = constrained ? '80 ms 延迟 · 下行 8 / 上行 2 Mbps · CPU 4 倍降速 · 8.5 秒' : '本机不限速 · 2.5 秒';
  set('profile-note', viewport + '　' + settings);
  set('metric-note', (metric === 'clsMax' ? '最大值' : '中位数') + '（' + unit + '）。' + description);
  const count = group => keys.reduce((n, k) => n + group[k].withShift, 0);
  const worst = group => format(Math.max(...keys.map(k => group[k].clsMax)), 3);
  const overflow = Math.max(...keys.map(k => current[k].overflowMax));
  const total = keys.reduce((n, k) => n + current[k].n, 0);
  const art = group => format(group['/hub'].artEnd);
  drawPaint(old['/stage'], current['/stage']);
  set('cold-notes', '每版 ' + total + ' 次访问中，记录到布局偏移的次数从 ' + count(old) + ' 变为 ' + count(current)
    + '，最高 CLS 从 ' + worst(old) + ' 变为 ' + worst(current) + '。新版最大页面横向溢出为 ' + overflow
    + ' 像素。大厅同一张春季主图的下载完成时间从 ' + art(old) + ' 变为 ' + art(current) + ' 毫秒。');
}
setup('profile', value => { profile = value; drawPages(); });
get('metric').addEventListener('change', drawPages);
get('equal-encoding').addEventListener('change', drawPages);

function drawRevisits() {
  const old = data.before.revisit;
  const current = data.after.revisit;
  if (!old || !current) return;
  get('revisit').hidden = false;
  get('repeat-rows').replaceChildren(...Object.keys(current).map(route => {
    const row = node('tr');
    const bytes = [old[route].first, current[route].first, old[route].repeat, current[route].repeat];
    row.append(rowLabel(pages[route]), ...bytes.map(entry => node('td', format(entry.bytes / 1000, 1))));
    return row;
  }));
  const room = current['/room'];
  set('repeat-note', '另在不限速手机视口，按每页 ' + room.n + ' 对访问取中位数，每次观察 2.5 秒。'
    + '新版房间首次打开传输 ' + mb(room.first.bytes) + '，再次打开传输 ' + format(room.repeat.bytes / 1000, 1)
    + ' kB。重复访问仍需加载动态内容和校验部分资源。');
}

function drawActions(device) {
  const a = data.before.actions[device], b = data.after.actions[device];
  const c = data.before.dwell[device], d = data.after.dwell[device];
  const tasks = { search: '打开搜索', read: '进入阅读', settings: '展开模型设置' };
  get('action-rows').replaceChildren(...Object.keys(tasks).map(task => {
    const row = node('tr');
    const values = [a[task].visible, b[task].visible, c[task].visible, d[task].visible,
      a[task].fromNavigation, b[task].fromNavigation];
    row.append(rowLabel(tasks[task]), ...values.map(value => node('td', format(value))));
    return row;
  }));
  const delta = b.settings.visible - a.settings.visible;
  const elapsed = b.settings.fromNavigation - a.settings.fromNavigation;
  const change = ms => Math.abs(ms) < .5 ? '持平' : (ms < 0 ? '缩短 ' : '增加 ') + format(Math.abs(ms)) + ' 毫秒';
  set('action-note', '以模型设置为例，立即点击后的等待' + change(delta)
    + '，从打开设置页到表单出现的总耗时' + change(elapsed) + '。首次进入分类时需要按需加载该表单。');
  set('room-old', time(a.room.input));
  set('room-new', time(b.room.input));
  set('room-direct', time(b.direct.input));
  set('renderer-note', '渲染就绪时间从 ' + time(a.room.renderer) + ' 变为 ' + time(b.room.renderer)
    + '。可在房间设置的外观选项中开启「跳过房间开场」。');
}
setup('interaction-device', drawActions);

const endpoints = {
  '/api/health': '健康检查', '/api/stats': '公开统计', '/api/hub-preview': '大厅完整预览',
  '/api/hub-preview?view=home': '大厅首页所需字段',
  '/api/articles?sort=latest&limit=6': '最新文章', '/api/messages?view=plaza&limit=8': '广场留言',
  '/': '进站 HTML', '/hub': '大厅 HTML', '/stage': '阅读列表 HTML'
};
setup('latency', value => { get('api-table').dataset.latency = value; });

function drawApi(mode) {
  const { before, after } = data;
  const ms = value => node('td', format(value, 3));
  set('cache-note', mode === 'cleared'
    ? '每次请求前清空应用的公共响应缓存，清空操作本身不计时。SQLite、进程与连接保持运行。'
    : '正常保留应用的公共响应缓存，含预热后多次读取同一页面的收益。未缓存的接口仍会执行实时查询。');
  get('api-rows').replaceChildren(...Object.keys(endpoints).map(endpoint => {
    const a = before[mode][endpoint], b = after[mode][endpoint];
    const row = node('tr');
    row.append(rowLabel(endpoints[endpoint], endpoint), ms(a.p50), ms(b.p50), ms(a.p95), ms(b.p95),
      changeCell(a.p50, b.p50), changeCell(a.p95, b.p95));
    return row;
  }));
}
function drawQueries(study) {
  if (!study) return;
  const labels = {
    latest: '最新文章前 6 篇', featured: '推荐列表前 6 篇', deep: '跳过 5,940 篇，再读 6 篇',
    sparse: '开头连续 600 篇为任务帖', recent: '大厅近期 8 篇'
  };
  get('query-study').hidden = false;
  get('query-rows').replaceChildren(...Object.entries(study.results).map(([key, { before, after }]) => {
    const row = node('tr');
    row.append(rowLabel(labels[key]), node('td', format(before, 2)), node('td', format(after, 2)), changeCell(before, after));
    return row;
  }));
}

function renderServer() {
  const { before, after, english, media } = data;
  drawApi('api');
  drawQueries(data.queries);
  if (before.cleared && after.cleared) {
    get('cache-mode').hidden = false;
    setup('cache-mode', drawApi);
  }
  const old = before.assets, current = after.assets;
  set('bundles', '国内版所有 JS 与 CSS 的原始总量从 ' + mb(old.total) + ' 变为 ' + mb(current.total)
    + '（' + percent(old.total, current.total) + '）。入口依赖从 ' + format(old.initial / 1000, 1)
    + ' 降至 ' + format(current.initial / 1000, 1) + ' kB。使用 Brotli 时，入口共 ' + format(current.initialBr / 1000, 1) + ' kB。');
  set('variants', '国内版共校验 ' + current.variants + ' 份预压缩文件，海外版 ' + english.variants
    + ' 份，均能逐字节还原。总量含可选模块，只在用户到达相关页面时加载。');
  if (before.encodedMobile && after.encodedMobile) {
    const first = before.encodedMobile.encoding, second = after.encodedMobile.encoding;
    get('encoding-summary').hidden = false;
    set('encoding-summary', '两版使用相同的 Brotli 压缩后，入口脚本和样式从 ' + format(first.initialBr / 1000, 1)
      + ' 降到 ' + format(second.initialBr / 1000, 1) + ' kB（' + percent(first.initialBr, second.initialBr)
      + '）。在「手机 · 限速」下可切换这组对照。');
  }
  if (!media) {
    set('films', '本轮数据没有附带视频对比。');
    return;
  }
  const total = field => media.reduce((n, clip) => n + clip[field], 0);
  const means = media.map(clip => clip.ssimMean);
  const min = Math.min(...media.map(clip => clip.ssimMin));
  set('films', '进站视频从 ' + mb(total('before')) + ' 减至 ' + mb(total('after')) + '（'
    + percent(total('before'), total('after')) + '）。实际访问会按屏幕方向和播放阶段选择视频。');
  set('quality', '对照原片检查 ' + format(total('frames')) + ' 帧。四段平均 SSIM 分别在 '
    + format(Math.min(...means), 4) + ' 到 ' + format(Math.max(...means), 4) + ' 之间，最低单帧 ' + format(min, 4) + '。');
}
function renderChecks() {
  const { before, after, contrast } = data;
  const a = before.axe, b = after.axe;
  set('axe-result', '使用 axe-core ' + b.axe + ' 扫描两种主题、两种视口。旧版 ' + a.n + ' 次检查标记 ' + a.issues
    + ' 条违规，新版 ' + b.n + ' 次标记 ' + b.issues + ' 条。新版有 ' + b.incomplete
    + ' 项需人工判断（' + b.manual.join('、') + '）。自动检查不能证明全站符合 WCAG。');
  set('contrast-result', '入口及大厅静态首屏，覆盖中英日三语、' + contrast.widths.length + ' 个宽度、明暗主题及大厅四季，共 '
    + format(contrast.n) + ' 个场景。按文字矩形扫描 ' + format(contrast.labels) + ' 个区域，其中 ' + contrast.flagged
    + ' 个低于对应参考值。普通字最低 ' + format(contrast.minNormal, 3) + '，大字最低 ' + format(contrast.minLarge, 3)
    + '。此项只抽查选定文字，不涵盖动态视频每帧、用户内容或所有控件状态。');
}
highlights();
if (window.matchMedia('(max-width: 680px)').matches) {
  captureDevice = 'mobile';
  switchTo('capture-device', captureDevice);
}
drawPair();
drawPages();
drawActions('mobile');
drawRevisits();
renderServer();
renderChecks();
