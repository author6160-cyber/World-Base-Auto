# Task T-008: 开局冷启动拆解 + 零 LLM 本地体检/双条目无损合并 + 副 API 漏层补录（v6.14.0）

> 完整归档方案见：`_docs/方案-v6.14.0-冷启动拆解本地体检合并与漏层补录.md`（三期演进路线图第二期，基于 v6.13.0 最终 Schema）。

## 1. Goal（目标）
在 `dev` 分支落地 **v6.14.0**，补齐三大高频效率与运维工具：
1. **#3 面板内「零 LLM 本地体检」+「双条目无损合并」**：无需调用 API 一键发现重名/疑似重名、过宽触发词、缺必填、悬空关系、`<%` 冲突、孤儿条目与在场未建档；支持将同分类（角色须同二级、禁玩家）双条目无损合并并全量迁移 R1–R8 关系边、地理子节点、秘密 `knowIds`、玩家负债/器物引用与 `scene.present`，旧条目进回收站可还原。
2. **#2 开局冷启动拆解（复用 `10b-assist.js` 审单流）**：一键读取当前 ST 角色卡（含可选内嵌/绑定世界书，自动跳过插件自身规则书）或粘贴任意设定原文，通过 `10b-assist.js` `create` 权限硬闸门产出 8 类结构化待审核变更单（含技能、秘密与关系），逐项勾选落盘且支持一键撤销。
3. **#4 副 API「漏层检测与按需区间补录」**：严守不在聊天楼层挂微胶囊红线，在剧情页副 API 状态条与配置页提供按需点开的漏层检测浮层，按楼层升序顺序补录（带快捷选最近 N 楼、实时进度、随时停止与切聊防串写）。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/frag/*.md`、`books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `桌面编辑器.html`、`index.js`、`style.css`
  - `script/src/01-schema.js`、`script/src/03-render-player.js`、`script/src/12-we-engine.js`、`script/src/13-templates-boot.js`
  - **严禁触碰 `main` 分支**；严禁 `git push --force`。
- **关键契约（务必逐条遵守）**：
  1. **DOM 稳定锚点**：
     - `[data-sjda-story] > .sjda-pfcard` 必须严格保持 **4 个直接子元素**（补录按钮放进 `.sjda-mgrbar` 内，不新增 `.sjda-pfcard`）；
     - 主 API 模式下 `[data-sjda-cfgpage]` 内的 `.sjda-mgrpick` 仍严格为 2 个；配置页补录按钮仅在副模式区展示且不复用 `.sjda-mgrpick`；
     - **严禁**向聊天区消息 DOM 注入任何微胶囊/按钮。
  2. **双条目合并硬约束（`02-store.js`）**：
     - 禁止合并玩家条目（`isPlayerItem(src) || isPlayerItem(dst)` 一律返回 `{ ok:false }`）；禁止 `srcId === dstId`；必须同分类；`角色` 分类必须同二级（禁止人物与动物互合）；
     - 地理合并防成环（若 `src` 是 `dst` 祖先，先将 `dst.parent = src.parent || ''`，再重挂所有 `parent === srcId` 的子节点到 `dstId`）；
     - 全量迁移：R1–R8 关系边（自环/冲突重复边移入回收站，其余更新端点与 `relTitle`，`place` 边调 `placeNormalize`）、所有人物/玩家 `secrets[].knowIds`（去重排自身）、玩家 `debts[].creditorRef` 与 `items[].relic`、`sjda_story.scene.present`；原 `src` 推入回收站（同 `group`），写盘并 `weMarkBasis()` 建立新基线。
  3. **开局拆解硬约束（`10b-assist.js`）**：
     - 强制 `create` 权限档（只允许 `+` / `=` / `%` / `+ 方向`，绝不绕过勾选审单自动写库）；
     - 读取世界书时必须跳过 `【世界基底（自动）】`；安全裁剪超长原文（角色卡+世界书上限 `14000` 字、粘贴原文上限 `16000` 字）并给出截断提示。
  4. **漏层补录硬约束（`10-subapi.js`）**：
     - 自动排除第 0 楼未开局 / `openingDoneKey` 匹配 / 首条正式 AI 回复已有补丁（说明第 0 楼已被首轮并入）的情况；
     - 严格按楼层下标升序执行 `mgrRunFloor(idx, { manual: true, force: false })`；支持 `stopReq` 中止；`CHAT_CHANGED` 自动中止并清空 `mgrCatchupState` 防跨聊天串写。
  5. `script/src/09-panel.css`：**严禁反引号（`` ` ``）或反斜杠（`\`）**，所有 `{}` 与 `@media` 闭合；全仓纯 LF。

## 3. Ordered Steps（执行步骤）

1. **版本递增与合并核心（`00-header.js`、`02-store.js`、`04-story-inject.js`）**
   - `00-header.js`：`VERSION` 升至 `'6.14.0'`。
   - `02-store.js`：实现 `validateMergePair(base, srcId, dstId)`、`previewMergeItems(base, srcId, dstId, opts)`、`mergeItems(base, srcId, dstId, opts)`（完成字段/触发词/控制项/秘密合并，R1–R8 关系边去重防自环迁移、地理树防环子重挂、全局 `secrets[].knowIds` 替换、玩家 `debts[].creditorRef` & `items[].relic` 替换、回收站同组归档）。
   - `04-story-inject.js`：新增 `storyReplacePresentId(srcId, dstId)`（替换 `sjda_story.scene.present` 中 `srcId` 并去重）；在 `CHAT_CHANGED` 钩子中中止并重置 `mgrCatchupState`。

2. **零 LLM 本地体检与合并浮层（`08-maint.js`）**
   - 实现 `auditBaseLocal(base, story)`：检测 `dup_exact`、`dup_near`（附 `mergePair`）、`req_missing`、`req_placeholder`、`trigger_broad`（单字与高频虚词）、`trigger_redundant`/`trigger_dup`、`rel_dangling`、`ejs_conflict`、`scene_unmapped`、`orphan_rel`。
   - 更新 `curHeadHtml(base)`：在 `全部展开` 旁增加 `体检`（`data-sjda-localaudit="1"`）与 `合并`（`data-sjda-mergeopen="1"`）按钮。
   - 实现 `openLocalAuditSheet()`（按严重级别展示、支持一键 `data-sjda-gotoitem` 定位编辑与 `data-sjda-mergepair` 跳转合并）与 `openMergeSheet(preSrcId, preDstId)`（选分类/源/目标、实时渲染 `previewMergeItems`、确认执行并 `weMarkBasis()` + 刷新）。

3. **开局冷启动拆解（`10b-assist.js`）**
   - 实现 `assistCollectImportSource(opts)`：支持 `mode: 'card'`（读取当前角色卡 `name/description/personality/scenario/first_mes` + 当前 `chat[0]` + 可选内嵌/绑定世界书并跳过 `【世界基底（自动）】`、14000 字上限截断提示）与 `mode: 'text'`（粘贴原文，16000 字上限）。
   - 扩展 `assistSend(text, opts)` 支持 `opts.forceCreate` 与 `opts.displayText`（会话气泡显示精简标题而非万字原文，发给模型的是完整拆解 prompt）。
   - 实现 `assistRunDecompose(opts)` 与 `openDecomposeSheet()`；在共创助手抽屉顶栏与空态增加 `📥 开局拆解`（`data-sjda-assistdecomp="1"`）按钮，生成审单后自动切回助手抽屉滚至待审核变更单。

4. **副 API 漏层检测与按需区间补录（`10-subapi.js`、`05-ui-core.js`）**
   - `10-subapi.js`：新增 `mgrCatchupState`、`mgrScanMissingFloors()`、`mgrRunCatchup(indices)`、`mgrStopCatchup()`、`openCatchupSheet()`、`paintCatchupSheet()`；在 `cfgPageHtml()` 副模式区增 `检查漏同步楼层` 按钮（`data-sjda-mgrcatchup="1"`）。
   - `05-ui-core.js`：在 `storyMgrBarHtml()` 增加紧凑 `补录` 按钮（`data-sjda-mgrcatchup="1"`，漏层数 > 0 时显示 `补录(N)`）。

5. **事件委托、样式、构建与专项测试（`11-sheets-export.js`、`09-panel.css`、测试）**
   - `11-sheets-export.js`：绑定全部新增浮层与操作委托（`data-sjda-localaudit`、`data-sjda-mergeopen`、`data-sjda-mergepair`、`data-sjda-mergeok`、源/目标下拉切换重绘预览、`data-sjda-assistdecomp`、拆解模式切换与提交、`data-sjda-mgrcatchup`、漏层快捷全选/最近N楼/开始/停止补录）。
   - `09-panel.css`：新增体检分级徽标、合并预览对比卡片、拆解来源切换条、补录进度条样式（严禁反引号与反斜杠）。
   - 运行 `node ext/build-ext.mjs` 同步产物与 `manifest.json`（`6.14.0`）。
   - 新增纯 Node 专项测试 `_test/test-ops-tools.mjs`（0 `jsdom` 依赖、0 SKIP）完整覆盖：
     - `auditBaseLocal`（精确重名/疑似重名/单字与高频过宽触发词/缺必填/占位词/悬空关系/`<%` 冲突/在场未建档/孤儿）；
     - `previewMergeItems` + `mergeItems`（字段补入与拼接、触发词合并含旧名、秘密合并、R1–R8 关系去重与防自环、地理祖先合入后代防环与子重挂、全局 `secrets[].knowIds` 替换、玩家 `creditorRef`/`relic` 替换、`scene.present` 替换、回收站归档、玩家禁合并/人物动物禁互合）；
     - `assistCollectImportSource`（角色卡提取 + 内嵌/绑定世界书过滤跳过规则书 + 超长截断 + 原文模式）与 `assistRunDecompose` 走 `create` 审单不自动写库；
     - `mgrScanMissingFloors`（跳过未开局/已并入第 0 楼、识别漏层）与 `mgrRunCatchup`（升序补录、停止中止、切聊中止防串写）。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 产物与源码一致，`manifest.json` = `6.14.0`，退出码 0。
- `node books/build.mjs --check` — 世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 0 失败（纯 LF、CSS 闭合无反引号/反斜杠）。
- `node _test/test-ops-tools.mjs` — 新增专项回归全部通过，0 失败 0 SKIP。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 全仓测试 **0 失败 0 SKIP**。

## 5. Acceptance Criteria（验收标准）
- [ ] 设定页「体检」零 API 消耗即可准确扫出重名/疑似重名、过宽触发词、缺必填、悬空关系、`<%` 冲突与在场未建档，并支持直达编辑/跳转合并。
- [ ] 「双条目无损合并」拦截玩家与跨类/跨人物动物合并，正确迁移 R1–R8 关系边（去重防自环）、地理子节点（防环）、所有 `secrets[].knowIds`、玩家负债/器物引用与 `scene.present`，旧条目进回收站并建立新基线。
- [ ] 「开局拆解」支持当前角色卡（+可选绑定世界书且跳过插件规则书）与粘贴原文，走 `10b-assist.js` `create` 审单流人工勾选落盘且支持一键撤销。
- [ ] 「漏层检测与区间补录」不在聊天楼层挂微胶囊，准确排除未开局/已并入第 0 楼，按楼层升序补录并支持中途停止与切聊中止。
- [ ] 严禁修改文件 `git diff` 为零；构建校验、漂移测试与全量测试全部 0 失败通过。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 需要修改禁止清单内的文件或引入第三方依赖；
- 发现既有测试中存在与新增按钮/浮层冲突的隐性 DOM 断言且需架构裁决。
