# Task T-005: 前端 UI 整体优化（现代精致极简）与悬浮球入口（v6.11.0）

> 完整归档方案见：`_docs/方案-v6.11.0-前端UI整体优化与悬浮球入口.md`（与本任务单同步；所有视觉方向与边界契约已锁定，请严格按步骤落地并跑通全量测试）。

## 1. Goal（目标）
在 `dev` 分支落地 **v6.11.0**（纯前端展示升级 + 悬浮球入口，**绝对不触碰后台功能、数据结构、规则文本与注入逻辑**）：
1. **整体前端 UI 优化（现代精致极简 · 1.A + 2.A）**：
   - 深度重构 `script/src/09-panel.css`（统一浅/深双主题 Tokens、清理重复规则冲突、修复桌面端输入框 `16px` 比例失衡、升级 Toggle Switch / Segmented Control / 细滚动条 / `:focus-visible` / 行内 `code` / 轻动效）；
   - 轻量精修 7 个主页面、通用浮层、副 API 助手与整库维护的展示层 HTML（玩家页金钱 3 列 KPI 指标卡、配置页卡片分组、设定页 3×2 窄屏工具网格、剧情页状态条语义分级、地理树层级引导线、设置抽屉卡片行、清理散落内联 `style=`）。
2. **新增可拖拽贴边悬浮球入口（`index.js` + `style.css`）**：
   - 挂载 `#sjda-fab` 圆形悬浮球（默认右下角、可拖拽自由移动、松手自动吸附左右边缘、纵向比例持久化、位移 `< 6px` 才判定点击打开面板）；
   - 酒馆扩展抽屉新增 `floatingBall`（默认开启）开关，卸载/停用彻底清理节点与全局事件监听；保留原魔棒菜单与扩展抽屉入口不变；同步精修 `style.css` 宿主抽屉与快捷条样式。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `script/src/01-schema.js`、`02-store.js`、`03-render-player.js`、`04-story-inject.js`、`12-we-engine.js`、`13-templates-boot.js`
  - `books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `桌面编辑器.html`；**严禁触碰 `main` 分支**。
- **不可破坏的测试锚点（务必逐条核对）**：
  1. 保留全部既有 `data-sjda-*` 属性、既有 `.sjda-*` 类名与交互事件，**不改任何业务逻辑**。
  2. 玩家页：`[data-sjda-player]` 的 `firstElementChild` 必须仍是 `[data-sjda-playmodebar="1"]`；3 颗 `[data-sjda-playmode]` 按钮文本必须精确为 `玩家模式` / `观察模式` / `上帝模式`（禁插图标字符）；`input[data-sjda-playcausal="1"]` 保留且上帝模式隐藏；`[data-sjda-pfield="金钱"]` 的 3 列 KPI 卡片 `.textContent` 必须继续匹配 `/资产合计\s*<金额>/`、`/负债合计\s*<金额>/`、`/净资产\s*<金额>/`。
  3. 剧情页：`[data-sjda-story] > .sjda-pfcard` 必须保持为 **4 个直接子元素**（`next` / `scene` / `sum` / `ev`），不得外包额外 div。
  4. 配置页：主 API 模式下 `[data-sjda-cfgpage]` 内 `.sjda-mgrpick` 数量必须**严格等于 2**（且含 `input[type="radio"]` 与 `span`）。
  5. `09-panel.css`：**严禁反引号（`` ` ``）或反斜杠（`\`）**；必须保留 `.sjda-catcfgrow`、`.sjda-catcfghead`、`.sjda-trashmain`、`.sjda-forcebadge`、`.sjda-tplold`、`.sjda-nextbeat`；所有 `{}` 与 `@media` 严格平衡闭合；移动端（`max-width: 640px`）输入框保持 `16px` 且面板高度保持 `var(--sjda-h, 100%)`。
  6. 全仓纯 LF（严禁 CRLF）。

## 3. Ordered Steps（执行步骤）

1. **版本递增（`script/src/00-header.js`）**
   - 将 `VERSION` 升至 `'6.11.0'`。

2. **设计系统与全站面板样式深度重构（`script/src/09-panel.css`）**
   - 补全现代精致极简双主题 Tokens（`--sjda-elevated`、`--sjda-r-sm/md/lg`、`--sjda-shadow-xs/sm`、`--sjda-ring`、`--sjda-ease`），精调浅/深双主题对比度。
   - 彻底清理重复覆盖冲突：统一 `.sjda-relrow`、`.sjda-pickhint`、`.sjda-itemrelacts`、`.sjda-geofields`。
   - 桌面端 `.sjda-input` / `.sjda-textarea` 改为 `13.5px`（仅 `@media (max-width:640px)` 保留 `16px`）；补齐行内 `code` 胶囊样式、细滚动条、`:focus-visible` 光环、按钮 `:active` 轻按压、浮层淡入微缩放（配合 `prefers-reduced-motion: reduce`）。
   - 控件质感升级：`.sjda-playcausal input[type="checkbox"]` 升级为纯 CSS Toggle Switch 外观；`.sjda-playmode-row` 升级为 Segmented Control 分段容器；`.sjda-mgrpick:has(input:checked)` 高亮选中边框与柔底色。
   - 补齐并精修：顶栏 `.sjda-head` / `.sjda-actions` 按钮高度与圆角统一、7 Tab 导航激活态、金钱 3 列 KPI（`.sjda-kpi-grid` / `.sjda-kpi` / `.sjda-kpi-k` / `.sjda-kpi-v`）、设定页工具栏桌面 6 列 / 手机 3×2 网格、条目卡键值排版与地理树层级引导线（`.sjda-georow` 嵌套线）、剧情页副 API 状态条状态修饰（`.is-running` / `.is-err` / `.is-ok` / `.is-idle`）与时间线节拍卡、注入页渐进体量条与 `tabular-nums`、配置页 `.sjda-cfgcard` 卡片组、副 API 助手气泡/提案卡/diff 色标、整库维护 diff 高亮、设置浮层卡片行。

3. **轻量展示层 HTML 精修（仅改展示包装与语义 class，严禁动任何逻辑/事件）**
   - **`script/src/05-ui-core.js`**：
     - `playModeBarHtml()`：混写提示加语义类 `.sjda-plothint`；保持 `[data-sjda-playmodebar]` 首子位置、3 颗按钮纯文本与 `data-sjda-playcausal`。
     - `playerProfileHtml()`：有 `baseCur` 时将金钱汇总改渲染为 `.sjda-kpi-grid` 3 列指标卡（每格保持 `资产合计` / `负债合计` / `净资产` + 空格 + 格式化金额，负净资产加 `.is-neg`），折算说明放下方 `.sjda-kpi-sub`。
     - `geoTreeHtml()`：给 `depth > 0` 的 `.sjda-georow` 添加 `.sjda-georow-sub`（用于绘制柔和树形引导线）。
     - `storyMgrBarHtml()`：按当前运行态/错误态/成功态/等待态为 `.sjda-mgrbar` 添加 `is-running` / `is-err` / `is-ok` / `is-idle` 语义类。
     - `storyPageHtml()`：清理多余内联 `style=`，**保持 4 个直子 `.sjda-pfcard` 结构与顺序完全不变**。
   - **`script/src/07-ui-pages.js`**：
     - `buildPanelHtml()` / `dirListHtml()` / `fbPageHtml()` / `injPageHtml()` / `curToolbarHtml()`：清理散落内联 `style=`，为关键展示块补齐语义类（不增删任何 `data-sjda-*` 与按钮功能）。
   - **`script/src/10-subapi.js`**：
     - 仅修改 `cfgPageHtml()`（L2534–2575）：用 `.sjda-cfgcard` 分组包装「维护模式与副 API 开关」区和「模型 / 破限」区，清理内联 `style=`；确保主 API 模式下 `.sjda-mgrpick` 严格为 2 个。
   - **`script/src/10b-assist.js`、`script/src/11-sheets-export.js`、`script/src/08-maint.js`**：
     - `openSettingsSheet()`（`11-sheets-export.js`）：将 4 个设置项整理为带内置副说明的卡片行列表（保留原 `data-sjda-tplbkp` / `data-sjda-trash` / `data-sjda-diaglog` / `data-sjda-pswitch`）；
     - `assistBodyHtml()` / `assistProposalCardHtml()`（`10b-assist.js`）与 `openMaint*`（`08-maint.js`）：仅做少量展示 class 对齐与内联 `style=` 清理，绝不触碰任何业务状态与逻辑。

4. **新增悬浮球入口与宿主样式优化（`index.js`、`style.css`）**
   - **`index.js`**（绝不触碰拦截器、隐藏逻辑与世界书同步）：
     - `DEFAULT_SETTINGS` 新增 `floatingBall: true`；扩展设置抽屉新增 `data-sjda-exts-opt="floatingBall"` 开关行；
     - 导出纯函数 `clampFloatingBallPos(x, y, vw, vh, size = 44)`（返回 `{ x, y, side: 'left' | 'right', yRatio }`，左右 10px 贴边、顶 56px / 底 76px 安全钳制，矮视口自动退回安全范围）；
     - 实现 `mountFloatingBall()` / `removeFloatingBall()` / `syncFloatingBall()`：挂载 `#sjda-fab`（原生 `<button>` + 极简内联 SVG 图标），支持鼠标/触屏 Pointer 拖拽、位移 `< 6px` 判定点击调用 `editorHandle.openPanel()`（未启动先兜底启动）、松手贴边吸附并持久化 `{ side, yRatio }` 至 `localStorage['sjda_fab_pos']`、`window.resize` 节流重定位；
     - 在 `syncModules()`、`APP_READY` 调用 `syncFloatingBall()`；在 `teardownExtension()` 调用 `removeFloatingBall()` 彻底卸载 DOM 与全局监听。
   - **`style.css`**：
     - 新增 `#sjda-fab` 完整样式（`z-index: 2147482000`、44px/手机 42px 圆形现代青绿渐变、微投影、`.is-dragging` 态、hover/focus-visible 反馈、`touch-action: none`）；
     - 同步精修 `#sjda-ext-settings` 抽屉卡片/开关行与 `#sjda-plot-qr-bar` 快捷按钮质感（兼容酒馆深/浅宿主主题）。

5. **构建与回归测试**
   - 运行 `node ext/build-ext.mjs` 同步产物与 `manifest.json`（`6.11.0`）。
   - 在 `_test/test-extension.mjs` 补充悬浮球回归测试：`clampFloatingBallPos` 吸附与边界钳制、默认挂载 `#sjda-fab`、点击打开面板、`floatingBall` / `enableWorldBase` 开关联动隐藏/恢复、`teardownExtension()` 清理 DOM。
   - 在 `_test/test-drift.mjs` 补一条新核心样式类守卫（如 `.sjda-kpi-grid` / `.sjda-cfgcard` / `#sjda-fab` 存在性校验）。
   - 运行全量验证命令与 `_test/render-panel.mjs` 静态预览检查（不要把 `_test/_preview/` 临时生成目录提交进 Git）。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 全部产物 = 源，`manifest.json` = `6.11.0`，退出码 0。
- `node books/build.mjs --check` — 世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 0 失败（纯 LF、CSS 括号与 `@media` 闭合、无反引号/反斜杠、无回潮）。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 全部 26 支测试 **0 失败 0 SKIP**。
- `node _test/render-panel.mjs` — 正常生成预览无报错（检查完后清理未跟踪的 `_test/_preview/` 或确认被 `.gitignore` 忽略）。

## 5. Acceptance Criteria（验收标准）
- [ ] 全插件 7 页、浮层、副 API 助手与宿主抽屉完成现代精致极简视觉重构，深浅双主题和谐，桌面/手机（360px/390px/740px）无溢出、无布局突变。
- [ ] `09-panel.css` 无重复覆盖冲突（`.sjda-relrow` / `.sjda-pickhint` / `.sjda-itemrelacts` / `.sjda-geofields` 已统一），桌面输入框字号合理、移动端保持 `16px`，零反引号/反斜杠。
- [ ] 悬浮球 `#sjda-fab` 默认挂载、支持拖拽贴边吸附与位置持久化、单击直达面板（拖拽不误触）、可在扩展抽屉开关隐显、卸载彻底清理；魔棒菜单入口不受影响。
- [ ] 严禁修改的后台/逻辑/注入/规则/桌面编辑器文件 `git diff` 为零改动。
- [ ] 全量构建校验、漂移守卫与 26 支自动化测试（含新增悬浮球回归）全部 0 失败；全仓纯 LF；未触碰 `main`。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 发现改动展示层 HTML 会触发既有测试不可调和的 DOM 冲突且无法通过保持契约解决；
- 需要修改后台逻辑、注入模块或引入计划外第三方依赖。
