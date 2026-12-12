# 月读空间网站前端

改页面前先读仓库根目录的 [界面规范](../../design.md)，按组件表找到已有示例。能用已装依赖或原生控件正确表达时，直接复用。不要手写等价的组件、键盘导航、焦点循环、拖放监听器、动画调度器或第二套状态存储。

- 使用 Vue 3、Vue Router 和现有 composable。共享状态保持单一来源，组件卸载时清理副作用。
- 标准操作使用 TsButton、TsButtonLink、TsIconButton、TsToggle、TsFilterChip、TsField。组合交互优先采用 Reka UI 的 Tabs、ToggleGroup、Toolbar、Listbox、Dialog、Popover、DropdownMenu、Collapsible、RovingFocusGroup、Splitter、ColorArea、Slider。
- 按 Nova 风格使用现有主题变量，页面 CSS 仅定义布局。图标通过 TsIcon 和 `components/uiIcons.mjs` 的 Lucide 具名导入。专用画布、媒体、导航等真实子控件才使用 `data-ui-part`。
- 文件拖放、选择、滑动和浏览器 API 使用 VueUse。单文件选择通过 useUploadPicker 连接页面输入框与业务校验。复杂时间线使用 Anime.js，基本状态使用原生 CSS。保留减少动态效果、键盘和触控路径。
- 入口只静态导入首屏共用模块。路由与可选特效保持按需加载，提供加载失败、慢网络和减少动态效果的可用路径。
- 新页面声明 `data-ui-layout`。界面文案补全中日英，保留原始表单值和用户内容。不要为通过检查而添加样式例外或导入白名单。
- 在仓库根目录运行 `npm run check:ui`、`npm run test:frontend` 和涉及的 Playwright 用例。使用 `npm run preview:design` 查看本地设计样例和页面。涉及通用控件时检查 320px、触屏、键盘、放大文字和明暗主题。
