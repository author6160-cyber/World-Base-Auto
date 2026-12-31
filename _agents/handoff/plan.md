# Task T-010: 用户输入 `【设定：…】` 主/副 API 双端闭环 + 原生快速回复栏融合（v6.16.0）

> 完整归档方案见：`_docs/方案-v6.16.0-用户输入设定标签与原生快速回复栏融合.md`（基于 `dev` `v6.15.0` 增量演进，不动世界书规则文件与核心数据层）。

## 1. Goal（目标）
在 `dev` 分支落地 **v6.16.0**，完成两项已确认需求：
1. **新增用户输入设定标签 `【设定：…】`（兼容 `[设定：…]` / `[设定:...]` / `【设定:...】`，原生支持多行与嵌套括号）**：
   - 主 API 端将 `【设定：…】` 视同 `<world_auto>` 最高优先级既定事实（「一直如此」），本轮立即照此演绎、冲突自然重释、不演来历、不强行在正文抖出暗设/秘密；支持空设定冷启动；
   - 副 API 端显式提取用户本楼 `【设定：…】` 并置顶为【本轮作者钦定设定】权威区，唯一破例豁免「正文没写不写」规则，按**方案 A（忠实结构化落库、不擅自脑补，缺必填标「不详」，除非作者明示“其余自补”）**写入 `<world_edit>`；主 API 维护模式 `recordBlock` 同步补齐触发说明；
   - 历史剥离拦截器（`worldBaseAutoInterceptor`）为 `【设定：…】` 加上**防丢保险**：仅当紧随该用户楼层的 AI 回复已有成功落库补丁（`sjda_ops.patches[key]` 存在且 `!p.worldOff`）时才剥离历史 `【设定：…】`，未入库前暂缓剥离。
2. **快捷按钮升级为 `【剧情】` + `【设定】` 双按钮组并融入酒馆原生快速回复栏（`#qr--bar`）**：
   - 当 `#qr--bar` 存在且可见时，直接将紧凑内联组 `#sjda-input-qr-group` 嵌入其可见 `.qr--buttons` 末尾（无 `.qr--buttons` 则直接进 `#qr--bar`），与原生快速回复按钮共享同一行、零额外高度占用；
   - 挂轻量 `MutationObserver` 自愈守护，原生 QR 重绘清空 `#qr--bar` 或切换显隐时自动无缝恢复；`#qr--bar` 不存在或隐藏时优雅降级为独立条 `#sjda-plot-qr-bar`；卸载/关闭开关干净清理、绝不碰原生 QR 按钮。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `桌面编辑器.html`
  - `script/src/01-schema.js`、`script/src/02-store.js`、`script/src/03-render-player.js`、`script/src/08-maint.js`、`script/src/08b-graph-export.js`、`script/src/09-panel.css`（除非确实不需要改动，尽量不动；若动则严禁反引号/反斜杠）、`script/src/10b-assist.js`、`script/src/11-sheets-export.js`、`script/src/12-we-engine.js`、`script/src/13-templates-boot.js`
  - **严禁触碰 `main` 分支**；严禁 `git push --force`。
- **关键契约（务必逐条遵守）**：
  1. **多行 + 嵌套括号 + 代码保护解析器（`index.js` 与 `04-story-inject.js` 同源纯函数）**：
     - 跳过围栏代码块（```` ```...``` ````）和行内反引号（`` `...` ``）；
     - 开标签匹配 `(?:【|\[)\s*(剧情|设定)\s*[:：]`，按对应括号对（`【`/`】` 或 `[`/`]`）做深度计数匹配，遇到对应深度归 0 闭合；到字符串末尾仍未闭合的标签**忽略不吞噬**；
     - 支持单块多行（含 `\n`）、多块拆分、嵌套同型括号（如 `【设定：林知夏【外号青锋】是城主妹妹】`）。
  2. **API 向后兼容导出（`index.js`）**：
     - 保留 `stripPlotDirectives(text)`（仅剥离 `剧情` 标签，原行为 100% 兼容）与 `insertPlotTagAtSelection(value, selStart, selEnd)`（仍插入 `【剧情：】`）；
     - 新增导出：`extractInputTags(text, kind)`（`kind = 'plot' | 'setting'`，返回去首尾空白的标签内容数组）、`stripInputTags(text, opts)`（`opts = { plot = true, setting = true }`）、`insertInputTagAtSelection(value, selStart, selEnd, label = '剧情')`。
  3. **历史剥离防丢保险（`index.js` `worldBaseAutoInterceptor`）**：
     - 必须在 `stripWorldEdit` 浅克隆修改 `chat[i]` **之前**保存 `const origChat = chat.slice()`；
     - 内部辅助 `floorWeKey(m)` 必须与 `script/src/12-we-engine.js` 的 `weKey(m)` 算法逐字一致（含 `h = ((h * 31) + code) | 0`、`swipe_id`、`s.length` 及可选 `send_date`）；
     - 对每个 `i < lastUserIdx` 的用户楼层：`stripPlot = true`；扫描 `j > i` 直到遇到下一条 `is_user` 或找到紧随的非用户 AI 楼层 `origAi`，仅当 `patches[floorWeKey(origAi)]` 存在且 `!p.worldOff` 时 `stripSetting = true`，否则 `stripSetting = false`；
     - 剥离后若 `cleaned.trim() === ''` 则保持原 `m` 不替换（防空 user 消息导致 API 400）；绝不原地改 `m.mes`。
  4. **副 API 权威直通与 `worldOff` 标记（`10-subapi.js`）**：
     - `mgrFloorDialogueParts(targetIdx, rounds)` 返回 `authorSettings`（从 `prevUserText` 经 `extractInputTags(..., 'setting')` 提取）；
     - `mgrSystemPrompt()` 最高原则 1 明确：普通意图/`【剧情：…】` 以 AI 正文落地为准；唯一例外为 `【本轮作者钦定设定】`，无论正文是否写透均须忠实结构化写入 `<world_edit>`（方案 A：不擅自脑补未提细节，缺必填写「不详」，除非作者明示“其余自补”）；仍守锁定/禁整/停用分类红线；
     - `mgrUserPrompt()` 仅当 `!dirOnly && writeWorld && dParts.authorSettings && dParts.authorSettings.length` 时追加 `【本轮作者钦定设定（来自用户输入【设定：…】· 最高权威 · 必须入库）】` 区块；
     - `mgrRunFloor()` 写 `o.patches[key]` 时，若 `!writeWorld` 附加 `worldOff: true`。
  5. **主 API 规则与冷启动（`04-story-inject.js`、`07-ui-pages.js`）**：
     - `04-story-inject.js` 升级 `PLAY_PLOT_TAG_RULE` 为双标签规则（保留所有既有 `【剧情：…】` 关键词锚点，新增 `【设定：…】` 既定事实/不演来历/不剧透暗设规则与多行说明）；
     - `injectCore` 检测最新用户楼层（`ctx().chat` 从末尾找最后一条 `is_user`）：`hasUserPlotTag` / `hasUserSettingTag`；当 `hasAnyWorldContent || hasUserPlotTag || hasUserSettingTag` 为真时注入 `playPerspectiveBlock()`；主模式下 `recordBlock(hasAnyWorldContent || goalActive() || hasUserSettingTag)`（空设定且无输入标签时仍严格返回 `''`，零破坏既有空设定测试）；
     - `07-ui-pages.js` `recordBlock` 补充 1 句说明：若用户输入含 `【设定：…】`，即使正文未写透也须在 `<world_edit>` 中忠实落库。
  6. **原生 `#qr--bar` 融合与自愈（`index.js`、`style.css`）**：
     - 按钮元素保留 `data-sjda-insert-plot="1"`（兼容旧选择器）并统一使用 `data-sjda-insert-tag="plot"` / `data-sjda-insert-tag="setting"`；
     - 判定 `#qr--bar` 可见性兼容真实浏览器与 JSDOM（检查 `hidden`、`aria-hidden="true"`、`style.display === 'none'`、`style.visibility === 'hidden'`、`.displayNone`/`.hidden` 及 `getComputedStyle`）；
     - 可见时将 `#sjda-input-qr-group` 挂载进 `#qr--bar` 内最后一个可见 `.qr--buttons`（无则直接挂 `#qr--bar`），同时移除可能残留的降级条 `#sjda-plot-qr-bar`；不可见/缺失时移除 `#sjda-input-qr-group` 并降级挂载 `#sjda-plot-qr-bar` 至 `#nonQRFormItems`（或 `#send_form`）之前；
     - `MutationObserver` 挂于 `#form_sheld`（或挂载宿主），回调 O(1) 检查当前状态是否一致、带重入保护与微任务/定时器合并防抖，原生 QR 清空 `#qr--bar` 或切换显隐时自动自愈；`teardownExtension()` 断开 Observer 并彻底清除两个容器，不碰原生按钮。

## 3. Ordered Steps（执行步骤）

1. **版本升级（`script/src/00-header.js`）**
   - `VERSION` 升至 `'6.16.0'`（纯 LF）。

2. **扩展层标签引擎、防丢拦截器与 `#qr--bar` 融合（`index.js`、`style.css`）**
   - 实现 `scanInputTags`、`extractInputTags`、`stripInputTags`、`insertInputTagAtSelection`，保留兼容导出 `stripPlotDirectives` 与 `insertPlotTagAtSelection`。
   - 升级 `worldBaseAutoInterceptor`：先保存 `origChat = chat.slice()`，实现 `floorWeKey(m)` 与历史 `【设定：…】` 已入库才剥离的防丢保险。
   - 重构 `mountPlotQuickBar` / `removePlotQuickBar` / `syncPlotQuickBar`：
     - 支持 `#sjda-input-qr-group`（内嵌可见 `#qr--bar` 同排）与 `#sjda-plot-qr-bar`（降级独立条）双态自动切换；
     - 内含紧邻两颗按钮：`【剧情】`（`data-sjda-insert-tag="plot" data-sjda-insert-plot="1"`）与 `【设定】`（`data-sjda-insert-tag="setting"`）；
     - 增加轻量自愈 `MutationObserver`（`ensureQrObserver` / `stopQrObserver`），并在 `CHAT_CHANGED` / `APP_READY` 复检，`teardownExtension()` 断开并清理；
   - 更新设置抽屉 `plotQuickBtn` 与 `stripOldPlotTags` 文案（保持原设置键名不变）。
   - `style.css`：新增 `#sjda-input-qr-group` 行内弹性布局样式，并将 `.sjda-plot-qr-btn` 样式同时覆盖 `#sjda-input-qr-group` 与 `#sjda-plot-qr-bar`。

3. **主 API 规则、空设定冷启动与提示文案（`script/src/04-story-inject.js`、`script/src/05-ui-core.js`、`script/src/07-ui-pages.js`）**
   - `04-story-inject.js`：
     - 新增同源纯函数 `scanInputTags` / `extractInputTags`；
     - 升级 `PLAY_PLOT_TAG_RULE` 为双标签规则（`【剧情：…】` + `【设定：…】` + 支持多行/多块）；
     - `injectCore` 支持最新用户消息含 `【剧情：`/`【设定：` 时空设定冷启动注入。
   - `05-ui-core.js`：`playModeBarHtml()` 底部 `[data-sjda-plottag-hint="1"]` 同步更新为双标签 + 多行提示。
   - `07-ui-pages.js`：`recordBlock()` 在主 API 写入触发条件中补上「用户输入含 `【设定：…】` 时须忠实落库」。

4. **副 API 权威直通区与 `worldOff` 标记（`script/src/10-subapi.js`）**
   - `mgrSystemPrompt()` 更新最高原则 1（开出 `【本轮作者钦定设定】` 唯一例外，明确方案 A 忠实结构化落库不擅自脑补）。
   - `mgrFloorDialogueParts()` 提取 `authorSettings` 并更新 `userHdr` 文案。
   - `mgrUserPrompt()` 在 `!dirOnly && writeWorld && dParts.authorSettings.length` 时注入置顶高权重区 `【本轮作者钦定设定（来自用户输入【设定：…】· 最高权威 · 必须入库）】`。
   - `mgrRunFloor()` 写 `o.patches[key]` 时，当 `!writeWorld` 附加 `worldOff: true`。

5. **构建与回归测试（`ext/build-ext.mjs`、`_test/test-extension.mjs`、`_test/test-v2.mjs`）**
   - 运行 `node ext/build-ext.mjs` 同步产物与 `manifest.json`（`6.16.0`）。
   - 更新并扩展 `_test/test-extension.mjs`：
     - 覆盖多行、多块、嵌套括号、代码反引号/围栏保护的 `extractInputTags` / `stripInputTags` / `stripPlotDirectives` / `insertInputTagAtSelection`（含多行选区包裹）；
     - 覆盖 `worldBaseAutoInterceptor` 防丢保险：历史 AI 楼层有补丁（且无 `worldOff`）时剥离历史 `【设定：…】`；无补丁或 `worldOff: true` 或无 AI 回复时暂缓剥离；历史 `【剧情：…】` 照常剥离；最新用户楼层两类标签均完整保留；纯标记消息不清空；
     - 覆盖 `#qr--bar` 融合：可见 `#qr--bar` + `.qr--buttons` 时 `#sjda-input-qr-group` 内嵌同排（含 `【剧情】` + `【设定】` 两颗按钮并排）、点击分别插入/包裹、模拟原生 QR 清空 `#qr--bar` 后 `MutationObserver` 自动自愈恢复、`#qr--bar` 设为 `display:none` 或移除时自动降级为 `#sjda-plot-qr-bar`、开关关闭与卸载后彻底清理且不删原生 QR 按钮。
   - 扩展 `_test/test-v2.mjs`：
     - 覆盖 `playPerspectiveText()` 包含 `【设定：…】` 既定事实/不剧透暗设规则；
     - 覆盖空设定聊天下，普通输入不注入、含 `【设定：…】` 时冷启动注入标签规则（主模式同时注入 `recordBlock`）；
     - 覆盖副 API `mgrSystemPrompt()`、`mgrFloorDialogueParts()` 与 `mgrUserPrompt()`：含多行/多块 `【设定：…】` 时输出【本轮作者钦定设定】权威区并保留方案 A 忠实落库约束；不含 `【设定：…】` 时不凭空出现该区块；`autoWriteWorld: false` 时不输出该区块且补丁标 `worldOff: true`。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 预期：产物与源码一致，`manifest.json` = `6.16.0`，退出码 0。
- `node books/build.mjs --check` — 预期：世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 预期：0 失败（纯 LF、CSS 闭合无反引号/反斜杠）。
- `node _test/test-extension.mjs` — 预期：0 失败 0 SKIP。
- `node _test/test-v2.mjs` — 预期：0 失败 0 SKIP。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 预期：全仓测试 **0 失败 0 SKIP**。

## 5. Acceptance Criteria（验收标准）
- [ ] `【设定：…】`（兼容全/半角括号与冒号）原生支持单行、单块多行、多块拆写与嵌套括号，避开代码块/反引号，未闭合不误吞正文。
- [ ] 主 API 注入规则清晰区分 `【剧情：…】`（必落地走向）与 `【设定：…】`（既定事实/不演来历/不剧透暗设）；空设定开局含标签可冷启动生效；主模式 `recordBlock` 明确落库触发。
- [ ] 副 API 显式提取本轮用户输入 `【设定：…】` 置顶为权威区，按方案 A 忠实结构化入库（破例高于「仅认正文」），且不削弱 `【剧情：…】`/普通输入的「正文落地为准」原则与硬锁红线。
- [ ] `worldBaseAutoInterceptor` 仅在对应 AI 楼层已成功落库（`!p.worldOff`）后才剥离历史 `【设定：…】`，未入库/失败/`worldOff` 时暂缓剥离防丢失，绝不改原聊天记录。
- [ ] 原生 `#qr--bar` 可见时，`【剧情】` 与 `【设定】` 作为紧凑双按钮组直接融入原生快速回复栏同一行，原生 QR 重绘清空后自动自愈；`#qr--bar` 隐藏或缺失时优雅降级；开关与卸载清理干净零残留。
- [ ] 严禁修改文件 `git diff` 为零；构建校验、漂移测试与全量测试全部 0 失败 0 SKIP。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 需要修改禁止清单内的文件（如世界书碎片或核心引擎）或引入第三方依赖；
- 发现 `MutationObserver` 在 JSDOM 或既有 `test-extension.mjs` 夹具中产生无法收口的重入冲突。
