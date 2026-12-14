// Fictional stories and public replies for the Chinese design preview only.
// The ordered image indices refer to the original artwork in jingyue-preview.
const writers = [
  ['lakeside', '岸上灯'],
  ['mikan', '青橘'],
  ['nagi', '风停的时候'],
  ['orbit', '月球邮差']
];
// Keys match the original artwork IDs, independent of the journal sort.
const subjects = [
  ['壁纸', '角色', '八千代', '湖畔'],
  ['壁纸', '樱花', '车站'],
  ['壁纸', '星空', '冬日'],
  ['夜景', '神社', '截图'],
  ['角色', '夏夜', '烟花'],
  ['壁纸', '夜景', '星空'],
  ['截图', '像素画', '夜景'],
  ['角色', '八千代', '冬日']
];
const stories = [
  [0, 0, '二创', '我在湖边画了四次傍晚',
    '第一次只顾着调天空的颜色，抬起头，湖对面的灯已经亮了。第四次出门，我只带了三支笔。',
    '把一片橙色留到最后',
    '沿湖走到老码头，有一段木栏杆，刚好够摊开一本速写簿。第一天，我在这里花了二十分钟调紫色。云走得太快，等颜色终于满意，湖水已经变成了一面黑镜子。',
    '第四次只带了灰蓝、深靛和橙黄。我先用灰蓝画水，把最深的靛色留给屋顶，然后合起本子等了一会儿。',
    '对岸第一盏灯亮起来的时候，笔尖只在纸上停了一秒钟。忽然之间，画里的天就黑了。'],
  [6, 1, '技术', '用 16 × 16 格，画一间亮灯的小屋',
    '先画屋里的光，再补上屋顶和树影。用四种颜色，试试一盏灯能照到多远。',
    '从最亮的四格开始',
    '在像素画工坊新建一张小画布。选一块深蓝色当作夜空，留出底部四行画草地。第八行偏右的地方，填一个两格见方的暖黄色窗口。',
    '现在给窗子画墙。屋檐要比墙多伸出一格，屋脊每向上一级，就向中间收一格。最暗的颜色给屋顶和远处的树，剩下的一种颜色用在屋前的小路上。',
    '缩小画布看看。试着擦掉小路边最远的那一格亮色，房子是不是离我们更远了一点？'],
  [7, 2, '其他', '下雪那天，车站多了一把椅子',
    '早班车晚点了二十分钟。站长从值班室搬出一把旧木椅，靠在了暖气旁边。',
    '六点四十分',
    '站台上没有人坐。第一位乘客把一袋刚出炉的面包放在了椅子上，空出两只手给孩子系围巾。后来，椅子上又先后搁过一副手套、一把收起来的伞。',
    '车来了。站长把椅子搬回去，才发现椅背上挂着一个纸袋。',
    '那是刚才的面包。隔着起雾的车窗，我看见站长朝这边挥了挥手。'],
  [4, 3, '二创', '夏夜录音带，第一轨是风',
    '录音笔放在河堤上，收进了脚踏车的铃声、三次笑声，还有一场没赶上的烟花。',
    '请从第七秒开始听',
    '那一声轻响是我把录音笔放到石头上。接着是风，芦苇倒向一边。桥上有人按响车铃，水面像是跟着抖了一下。',
    '原本是去录烟花的。走错一条岔路，赶到河边时只剩下几缕烟。有人说，下次记得早点出发。大家都笑起来。',
    '回到家，我把这段录音听了很多遍。每次都在同一个地方，忍不住跟着笑。'],
  [1, 2, '其他', '樱花开到终点站',
    '挑一班最慢的列车，坐到最后一站。下车时，一片花瓣被夹在了车票背面。',
    '只有一条长椅的站台',
    '这趟车每站都停。前半程我还在看表，后来路过一座桥，桥下有孩子在捡石子，我开始猜下一扇窗外会出现什么。',
    '终点站的长椅上躺着一只猫。它往旁边挪了挪，我坐下来吃完了带上车的橘子。',
    '回程的票我一直夹在书里。那片花瓣早就干了，翻到那一页，还是会闻到一点橘子味。'],
  [5, 3, '二创', '把月色写进一封很长的信',
    '给一年后的自己写封信。从窗边那盆总也不开花的薄荷写起。',
    '见字如面',
    '你搬走了吗？窗边的薄荷还在吗？今天浇水的时候我发现，最下面两片叶子之间又冒出了两片更小的叶子。',
    '月亮正好落在对面楼房的两根天线之间。我画了一张小地图，标出今晚站的位置。',
    '等你拆开信，如果也是晴天，就照着地图去找找看。'],
  [3, 0, '传说', '月下散步，遇见一盏会等人的灯',
    '山脚那排石灯里，最后一盏总是亮得最晚。听说它在等最后一个下山的人。',
    '从第一级台阶数起',
    '小时候我试过最后一个下山。石阶一共一百二十七级，走到一半，身后又传来一阵脚步声。我放慢脚步，对方也跟着慢下来。',
    '回头一看，是个抱着扫帚的老人。他说你先走，我得等你过去，才能把最后一盏灯点亮。',
    '后来每次回去，我都会抬头看看山脚。只要那盏灯还暗着，就知道山上还有人。'],
  [2, 1, '其他', '冬日来信，慢一点也没关系',
    '雪停之后，我绕远路去寄一张明信片。邮筒边有两排小小的脚印。',
    '沿着新雪走',
    '从家到邮筒原本只要五分钟。那天我穿过公园，沿着两排鸟爪印往前走。它们在一棵矮松下面打了个转，又忽然不见了。',
    '明信片背面还空着一角。我蹲下来，把最后的三枚脚印画了上去。',
    '隔了几天，朋友传来一张照片。她在脚印尽头，补上了一只正要飞起来的鸟。']
];

module.exports = function seedDesignStories(db) {
  const now = Date.now();
  const earlier = minutes => new Date(now - minutes * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const user = db.prepare('INSERT INTO users(id, username, nickname, email, password_hash) VALUES(?,?,?,?,?)');
  const article = db.prepare(`UPDATE articles SET title=?, slug=?, author_id=?, category=?, excerpt=?, content=?,
    created_at=?, updated_at=?, published_at=?, publish_date=?, read_time=? WHERE id=?`);
  const art = db.prepare('UPDATE article_assets SET owner_id=?, metadata=?, created_at=?, updated_at=? WHERE id=?');
  const message = db.prepare("INSERT INTO messages(author, content, user_id, status, created_at) VALUES (?,?,?,'approved',?)");
  db.transaction(() => {
    db.prepare("UPDATE site_settings SET value=? WHERE key='siteAnnouncement'")
      .run('在像素画工坊画一盏小灯，或来广场聊聊今天的天空。');
    db.prepare('UPDATE articles SET created_at=published_at, updated_at=published_at WHERE id IN (1,2,3)').run();
    db.prepare("UPDATE articles SET slug = '月下的创作手记' WHERE id=3").run();
    for (const [id, name] of writers) user.run(id, id, name, id + '@example.test', 'disabled');
    stories.forEach(([image, writer, category, title, excerpt, heading, ...body], index) => {
      const date = earlier(130 + 1440 * index);
      const [id] = writers[writer];
      const content = ['## ' + heading, ...body].join('\n\n');
      article.run(title, title, id, category, excerpt, content, date, date, date, date.slice(0, 10), 1, 988000 + image);
      const metadata = { collection: 'gallery', visibility: 'public', title, caption: excerpt, tags: [...subjects[image], category, '月读空间'] };
      art.run(id, JSON.stringify(metadata), date, date, 'jingyue-art-' + image);
    });
    const replies = [
      '#今晚的月亮# 今天的月亮白得像一颗薄荷糖。你们那边也能看见吗？',
      '#像素画# 试着画了窗外的小屋，最后只舍得点亮一扇窗。',
      '#回家的路# 末班车绕过河堤的时候，整节车厢都被夕阳照成了橙色。',
      '#声音日记# 把上个夏天的录音翻了出来。戴上耳机，蝉就回来了。'
    ];
    replies.forEach((text, index) => {
      const [id, name] = writers[index];
      message.run(name, text, id, earlier(6 + index * 27));
    });
  })();
};
