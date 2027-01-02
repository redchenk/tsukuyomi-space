# 月读空间界面设计规范

月白纸面、深墨正文和深色主按钮构成默认配色。大厅首屏展示百科中全部十二位角色的剧照，可切换到四季插画。角色名进入相应 Wiki 词条。大标题沿用倾斜字形和轻微的彩色边缘，正文、输入和导航优先保证可读性。桌面和手机共用颜色、控件状态和组件。

## 字标与标题

全站设计版以 `src/frontend/styles/jingyue/porcelain.css` 为排版和颜色基准。使用 `TsSectionHeading` 组合斜体主标题、局部彩色切面和小号英文副标。页面只保留一个可读的一级标题。彩色层、分隔符和装饰图标对读屏软件隐藏。中文使用本地 Outfit、TsukiSC 可变字体和系统回退，日文优先选日文字形。按常用字拆分的字库声明在 `jingyue/fonts.css`，字体授权随文件保存。

导航、页脚、开场和进站页复用 `.site-wordmark`，内部保留当前语言的站名。浅底用深墨色，深色和插画背景用暖白色。强制颜色模式保留系统文本。页面、卡片和弹窗使用语义标题元素，局部只设置字号、行距与布局。非标题的正文、按钮、代码沿用各自字体。

旧页面保留的显示字体规则集中在 `src/frontend/styles/headings.css`。中文和日文使用 Noto Sans SC / JP 的 900 字重，拉丁字母使用 Michroma。字形在生成 WOFF2 时向右倾斜 13°，与字标相同。字体从 [Google Fonts 的 Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc)、[Noto Sans JP](https://github.com/google/fonts/tree/main/ofl/notosansjp) 和 [Michroma](https://github.com/google/fonts/tree/main/ofl/michroma) 提取，许可文件随字体及 `docs/licenses/` 保存。站内 WOFF2 先加载常用标题字形，其余按汉字区段加载。未收录的生僻字使用设备字体。

## 过场与交互

| 场景 | 画面 | 操作与降级 |
| --- | --- | --- |
| 进入月读空间 | Three.js 水镜、鸟居与昼夜灯海。入场由用户触发。 | 保留直达链接、暂停与跳过。无 WebGL 时使用同镜位的海报和短片。修改镜头后用 `FFMPEG=/path/to/ffmpeg node scripts/render-arrival.mjs` 重建。 |
| 星海来信 `/drift` | 信纸淡入。投递成功后，纸灯沿湖面漂远，灯群点亮，镜头跟随月光返回个人记录。 | 发送结果由服务器确认。过场可跳过，切至后台或改变视口后及时结束。写信区的祖先不得保留 transform 或 translate，避免软键盘弹出时遮住发送键。 |
| 私人居所 `/room` | 障子门分开，撑伞的八千代身旁亮起提灯，灯光展开后进入房间。 | 同一浏览器按本地日期每天自动播放一次，主动跳过也计入。设置可始终跳过，手动预览不受次数限制。动效和模型加载分别计时，保留慢加载、重试与返回入口。 |

启用减少动态效果时，跳过运动镜头并保留操作。验收时还要检查进站途中断网、来信提交失败、软键盘横竖屏切换、切后台、重复进入、预览关闭后的键盘焦点。

## 为新页面选择组件

网站使用 Vue 3 和 Vue Router。先查下表，再看同用途页面的用法。已有依赖能正确表达的控件、动画、手势和状态直接复用。业务组件只组合控件、绑定数据和执行领域操作。所有页面共享四季与明暗主题。

| 需求 | 统一选型 | 可直接参考的源码 |
| --- | --- | --- |
| 按钮、字段、操作链接 | 采用 [shadcn-vue Nova 的 Button 源码](https://www.shadcn-vue.com/r/styles/reka-nova/button.json)中的 Reka Primitive 组合方式。保留本站的 CSS 变量、变体接口和 Vue 源码 | `components/TsButton.vue`、`components/TsButtonLink.vue`、`components/TsField.vue` |
| 选择、切换、工具栏 | [Reka UI](https://www.reka-ui.com/) 的 Toggle、ToggleGroup、Tabs、Toolbar、Switch、Collapsible 与 RovingFocusGroup。当前路由和选中值各有一个来源 | `pages/LoginPage.vue`、`pages/RoomPage.vue`、`pages/EditorPage.vue`、`pages/ArenaPage.vue` |
| 搜索和浮层 | Listbox、Popover、DropdownMenu、Dialog。原生模态框配合 FocusScope、useModalDialog 与 MobileSheet | `components/SiteSearch.vue`、`components/room/RoomStage.vue`、`components/VisitNotice.vue` |
| 图标 | [Lucide](https://lucide.dev/) 的 `@lucide/vue` 按名导入。使用 TsIcon 或 TsIconButton，图标名统一在一个位置登记 | `components/uiIcons.mjs`。登录服务商标识与场景插画沿用项目素材 |
| 像素画选色 | Reka ColorArea 处理二维拖动和键盘操作，Slider 调整色相。用 Reka 的颜色转换函数对接现有六位 HEX 存档，保留系统取色器 | `components/PixelColorPicker.vue`、`utils/pixelColor.mjs` |
| 布局和可调面板 | 普通排版用 CSS Grid、Flex 和公共布局类。分栏用 [Reka Splitter](https://www.reka-ui.com/docs/components/splitter)，同时支持指针、键盘与窄屏重排 | `pages/EditorPage.vue` |
| 拖放与手势 | [VueUse](https://vueuse.org/core/useDropZone/) 的 useDropZone、useFileDialog、usePointerSwipe。上传前继续走各业务的类型和尺寸校验 | `pages/GalleryPage.vue`、`components/room/RoomChatPanel.vue`、`components/MobileSheet.vue` |
| 动效 | 叙事时间线和数值缓动用 [Anime.js](https://animejs.com/documentation/)。简单交互用 CSS，现有菜单和揭幕复用 Web Animations API | `utils/moonlightEntryMotion.js`、`runtime/menuMotion.js`、`styles/jingyue/motion.css` |
| 状态 | 组件用 ref、computed 和 v-model。共享业务数据放进已有 composable，通过 provide/inject 传给子树。页码、分类和可分享的选择保存在 Vue Router 中 | `App.vue`、`layouts/AppShell.vue`、`pages/StagePage.vue` |

以上路径均相对 `src/frontend/`。网站以本地组件源码维护 Nova 风格，使用现有 CSS 构建链。新增依赖前先列出现有方案缺失的能力，核对传递依赖和首屏成本。一个职责只保留一套实现。导入检查和锁文件去重检查位于 `tests/frontend-ui-contract.test.cjs`。上游许可保存在 [docs/licenses/](docs/licenses/)。

### 控件组合

- 折叠面板中嵌有滑块、色板时，用 Collapsible 控制开合，RovingFocusGroup 只注册标题按钮。这样按方向键可以在标题间移动，内部控件独立响应键盘操作。参见 `components/PixelToolPanel.vue`。
- 单个开关用 `TsToggle v-model:pressed`。服务端确认后才生效的收藏，由父组件传 `:pressed` 并在 `@update:pressed` 中提交。按下状态、焦点与键盘事件由 Reka 管理。
- 多个互斥选项用 `ToggleGroupRoot type="single"` 包含 `TsFilterChip`。如果当前选项必须保留，忽略取消选择的空值。切换内容面板用 `TabsRoot`。需要保留草稿的面板设 `:unmount-on-hide="false"`。
- 编辑器工具栏用 `ToolbarButton as-child` 包住 `TsButton`。传递禁用状态，确保方向键跳过禁用项。带删除操作的列表把选择和删除分成两个同级控件，避免嵌套按钮。
- 原生 `dialog` 由浏览器管理顶层显示，`FocusScope` 处理 Tab 循环。现成的 `DialogRoot`、`DropdownMenuRoot` 或 `PopoverRoot` 已包含焦点管理时，直接使用其接口。
- 页内跳转使用原生锚点和 `data-native-navigation`，目标加 `tabindex="-1"` 接收焦点。弹层按钮只在目标挂载时设置 `aria-controls`。将辅助名称放在语义元素或有合适角色的元素上。
- 按钮打开单文件选择器时复用 `composables/useUploadPicker.js`。它把现有输入框交给 VueUse 的 `useFileDialog`，取出文件后立即释放文件列表，校验失败后也能再次选择同一文件。直接显示的文件输入框保留原生操作。
- 拖入图片用 `useDropZone`。分栏尺寸交给 `SplitterGroup`。桌面面板偏好用 `useStorage` 读取已有键名，手机临时布局不覆写偏好。
- 聊天输入框用 `useTextareaAutosize` 随内容和宽度调整，CSS 限制最大高度。`rows="1"` 的空输入框只展示单行提示。用户输入后保留换行，达到高度上限后可以滚动。

### 可复用的筛选示例

下面的示例可以放进 `src/frontend/pages/` 下的 Vue 页面。分类值交给 Reka 的单选组。再次按下已选项时保留原值，方向键和焦点移动由组件处理。需要保存到地址栏时，按 `StagePage.vue` 的写法从路由读取，并在选择变化时调用 `router.replace`。

```vue
<script setup>
import { ref } from 'vue'
import { ToggleGroupRoot } from 'reka-ui'
import TsFilterChip from '../components/TsFilterChip.vue'

const category = ref('all')
</script>

<template>
  <ToggleGroupRoot type="single" class="ui-actions" aria-label="阅读状态"
    :model-value="category"
    @update:model-value="value => { if (value !== undefined) category = value }">
    <TsFilterChip value="all">全部</TsFilterChip>
    <TsFilterChip value="unread">未读</TsFilterChip>
  </ToggleGroupRoot>
</template>
```

新增文案时同步维护 `src/frontend/i18n/` 中的简体中文、英文和日文。运行 `npm run preview:design` 后，在预览地址打开 `/design-system#controls`、`/design-system#state-title` 和 `/design-system#palette` 可以核对实际控件。

### 首次加载

构建器按 `main.js` 的静态依赖分组，Vue 和 Vue Router 单独缓存。新增页面继续用动态导入。开场时间线与 WebGL 场景只在需要时加载，网络异常时保留静态入口。公告内容为空时不加载 Markdown。文章目录和分享面板通过 `components/lazyOverlays.js` 按需加载，避免预取文章时请求隐藏的分享图片。手机布局使用 `useCompactLayout`，软键盘状态使用 `useMobileKeyboard`，同一页面的导航和正文共享一次视口测量。检查入口资源时分别记录 HTML 直接引用的脚本、样式，以及实际导航后由浏览器请求的媒体和路由资源。

### 图片与阅读

- 大厅首屏只优先请求当前角色的肖像。切换角色、进入图集、查看季节插画时再加载相应资源。导航预取不得自动开始音频、AI 对话或附件下载。
- 首页、精选、画廊和收藏页使用同一套 `TsArtwork` 图片卡。列表按实际列宽声明 `sizes`，由浏览器选择 320、640 或 960 像素的预览。正常网络在距视口 240 像素时准备缩略图，节流模式等到图片进入视口。全屏看图时允许空闲预热下一张预览，切换、退出或进入省流模式时避免额外下载。
- 文内图片使用 `useReaderPhotos`。正文预留位置，正常网络在距视口 360 像素时开始请求，站内图片可以选择 1200 像素版本。原图保留给放大和下载，作者自带链接保持可访问。静态阅读页、编辑器和订阅源保留可直接解析的图片地址。
- 看图器同时展示图片信息、收藏、点赞、评论和回复。窄屏将讨论放在图片下方。切换图片时按图片和账号隔离草稿，焦点返回触发卡片。访客可以读公开内容，提交入口说明登录要求。待审内容只对相应账号和有权限的审核人员显示。

## 预览与维护

运行 `npm run preview:design`，英文发行版加 `-- --overseas`。打开终端地址下的 `/design-system` 可切换季节、夜间模式、示例语言、窄栏与加载状态，也可输入自定义长标签。图库和广场的预览入口使用真实路由。开发预览使用本地测试数据。海外预览为演示用文章、图片和留言提供预写的英文版本，切换原文可以对照。线上翻译服务独立运行。

| 维护位置 | 内容 |
| --- | --- |
| `src/frontend/styles/jingyue/tokens.css` | 春夏秋冬、明暗主题、语义颜色、字体、圆角与旧变量映射 |
| `src/frontend/styles/jingyue/system.css` | 操作、表单、标题区和组合布局 |
| `src/frontend/styles/jingyue/reading.css` | 正文行宽、页首留白、目录和窄屏工具栏 |
| `src/frontend/components/` | TsPageHeader、TsButton、TsButtonLink、TsIconButton、TsToggle、TsFilterChip、TsField |
| `src/frontend/pages/DesignSystemPage.vue` | 引用相同组件的交互样例 |
| `npm run check:ui` | 组件、依赖、图标和样式检查，国内与海外构建均运行 |

## 配色与版式

导航和内容区共用 `--spread`，最大 1320 像素，页边距随屏宽在 18 至 56 像素间变化。卡片图片圆角 16 像素，常规控件圆角 14 像素，弹层圆角 22 像素。筛选组使用 Reka UI，媒体按钮通过统一图标与焦点环表达状态。

| 全站变量 | 浅色 | 深色 |
| --- | --- | --- |
| 页面 `--canvas` | #FAFAFB | #11151F |
| 卡片 `--card` | #FFFFFF | #191F2C |
| 正文 `--print` | #20232B | #F1F3FA |
| 辅助文字 `--print-muted` | #636874 | #A8B2C4 |
| 主要操作 `--key` | #22242B | #EDF1F9 |
| 交互强调 `--lagoon` | #006E74 | #72DDD8 |
| 珊瑚色 `--coral` | #B73D39 | #FF9D97 |

房间、图表和季节相关组件继续使用下列主题变量。

| 用途 | 春季日间 | 春季夜间 |
| --- | --- | --- |
| 页面 `--paper` | #F7F9FC | #151923 |
| 卡片与输入 `--surface` | #FFFFFF | #222836 |
| 正文 `--ink` | #202B46 | #EDF0F7 |
| 辅助文字 `--muted` | #626E84 | #B5BCCB |
| 当季强调 `--accent` | #AC4D6D | #E5A4BC |
| 实底上的文字 `--on-accent` | #FFFFFF | #151923 |

春夏秋冬共用同一套材质。主要按钮以 `--control-ink` 混合当季色与正文墨色，支付中心以 `--accent-ink` 实底突出。次要操作使用月白表面与细边，选中项使用浅染表面、季节色文字和边框。危险操作使用 `--danger`。常规文字的对比度目标为 4.5:1。

## 按钮的轮廓与动效

标准按钮和输入框使用 8px 圆角。素材卡和多行入口使用 16px，面板使用 20px。表单和对话框沿用同一套按钮层级。插画上的操作组可以设置 `data-ui-tone="inverse"`。仅在滑轨、头像、色样等形状本身具有含义的地方保留特殊几何。

| 操作 | 反馈 |
| --- | --- |
| 悬停、聚焦 | 颜色过渡 150ms，键盘显示独立焦点环。粗指针不依赖悬停反馈 |
| 按下 | 普通按钮使用原生激活状态，按下时下移 1px。覆盖整张图片的热区保持固定 |
| 选中 | 由 aria-pressed、aria-selected 或 aria-current 驱动。切换主题时保持选中状态 |
| 加载、禁用 | 保留动作名称，加载时显示点列。loading 与 busy 均阻止重复提交 |
| 减少动态效果 | 保留颜色、形状和焦点，关闭按压位移、点列动画和房间开场时间线 |

搜索索引和账号入口由 `styles/jingyue/shelf.css` 维护，主题切换使用 `ThemeLens.vue`。房间开场按需加载 Anime.js。网络延迟、跳过开场和用户偏好变化都应能取消等待。卡片、封面和正文插画继续复用四季素材。

## 操作与表单

| 用户意图 | 组件和写法 |
| --- | --- |
| 保存、发布、提交 | `TsButton variant="primary"`，同组优先突出一个 |
| 查看详情、取消编辑 | 默认 `secondary`，中性描边 |
| 展开、更多、上下文操作 | `variant="ghost"`，已有 `quiet` 使用同一渲染规则 |
| 删除有价值的内容 | `variant="danger"`，文案列明对象 |
| 打开页面、下载文件 | `TsButtonLink`，站内用 `to`，文件和外站用 `href` |
| 点赞或收藏、筛选、纯图标 | `TsToggle v-model:pressed`、`ToggleGroupRoot` 下的 `TsFilterChip :value`、`TsIconButton :label :icon` |
| 单行输入、提示与错误 | `TsField v-model :label :hint :error`，支持原生表单属性 |

桌面密集工具栏用 `size="sm"`（36px），日常操作用 `md`（44px），大入口用 `lg`（48px）。触屏上的标准控件至少 44 × 44 CSS px。尺寸是下限。操作组先换行，标签可换行，按钮随内容增高。加载时保持动作文字，底部点列和 `aria-busy` 反馈状态，禁用重复提交。

```vue
<TsPageHeader title="房间设置" description="管理房间的对话、语音与显示偏好。" />
<form class="ui-panel ui-stack" @submit.prevent="save">
  <TsField v-model="name" label="房间名称" required />
  <div class="ui-actions">
    <TsButton type="submit" variant="primary" :loading="saving">保存设置</TsButton>
    <TsButtonLink to="/room" variant="ghost">返回房间</TsButtonLink>
  </div>
</form>
```

在 `<script setup>` 中从 `components` 导入组件。新页面根元素声明 `data-ui-layout="content"`、`workspace` 或 `scene`。页宽和间距用 `ui-page`、`ui-stack`。操作组、工具栏、内容卡片、弹窗底部、空状态和行内反馈分别使用 `ui-actions`、`ui-toolbar`、`ui-panel`、`ui-modal-footer`、`ui-empty` 和 `ui-inline-message`。新弹窗优先用 Reka Dialog 系列。需要浏览器顶层或原生分享的场景沿用带有 FocusScope 的 `useModalDialog` 或 `MobileSheet`。棋盘、画布、媒体轨道等专用控件通过 `data-ui-part` 保留原有几何和触控行为。

## 迁移与验收

新业务页面选择组件的用途、尺寸和状态。视觉需求进入公共样式，页面样式负责网格、位置和换行。历史样式登记在 `tests/fixtures/ui-style-exceptions.txt`，记录文件、选择器、属性和值。普通页面中已有的字面颜色、圆角和字号另记在同目录的 `ui-legacy-scales.json`，新值应加入公共语义变量。清理旧覆盖时删除相应登记。新写的普通按钮颜色、字号、圆角、内边距等覆盖会被构建检查指出。已有 CSS 类、数据属性和链接仍可接入同一套样式。

运行 `npm run test:frontend` 和 Playwright 的 `tests/e2e/design-system.spec.js`、`tests/e2e/ui-primitives.spec.js`。分别验证 320px 重排与固定视口 200% 文字放大，再检查长中文、日文、英文、连续字符串、八套主题的对比度、鼠标和键盘、触屏尺寸，以及加载前后文字和尺寸。发布前同时走一次登录、图库操作和支付中心的真实页面路径。

## 弹出菜单

顶部小脸与导航面板共用一层玻璃。桌面收起时为 176 × 44 像素，窄屏保留 118 像素宽的入口，顶部另加安全区。展开与收起沿用 [MmzMing 博客](https://github.com/MmzMing/my-blog) 的弹簧参数，响应周期和阻尼比分别为 0.50 秒与 0.70、0.42 秒与 0.88。宽高都达到目标的 86% 时才淡入内容，文字和图标保持原尺寸。中途关闭时保留当前位置与速度，弹回小脸。鼠标移出 450 毫秒后收起，触屏保留关闭按钮、点空白和滑动操作。

站点搜索和其他菜单从触发控件的位置展开。表面先扩展、背景柔化，内容从约 250ms 起分组显现，在约 700ms 内稳定。关闭按相反顺序用约 450ms 折回原入口。控件文字以原大小绘制。

由 `MobileSheet` 承载原生模态菜单。条件挂载的上下文菜单使用 `MenuTransition`。原生折叠菜单使用 `v-menu-details`。菜单若有多层容器，在主要内容组标注 `data-menu-item`。选定目标后立即导航。减少动态效果时直接显示最终状态。
