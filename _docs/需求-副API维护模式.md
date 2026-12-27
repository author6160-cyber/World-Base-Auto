# 需求 · 副 API 接管设定维护（设定维护模式 v5.2.0）

> 状态：**已在 `dev` 实现（v5.2.0），待酒馆真机复验；`main` 未合入（禁推中）**。
> 相关：`_docs/需求-自动整理.md`（旧版只改关系/触发词的低频整理，仍保留在主 API 模式）、`经验库/设定Schema与固定关系设计.md`「副 API 接管」一节。

## 1. 背景（2026-12-27 22:14 用户提出）

- 用户希望再次尝试「副 API 管理整个世界基底」：之前（归档 v4/v5）因「正文效果差」放弃，现在认为当时是世界书 / 预设开错，注入内容本身一致，值得再试。
- 用户分析：副 API 的缺点是不理解主 API 的想法；主 API 的缺点是需要兼顾正文，对世界基底一般都是最小的改动而不是专门改动。
- 结论：做成**双模式**，直接切换（不做影子模式），主 AI 写正文与设定维护彻底解耦；管理员只需按「最小改动」把正文里明确出现的事实记进设定库。

## 2. 用户拍板（2026-12-27 22:25）

| # | 问题 | 拍板 |
|---|---|---|
| 1 | 运行节奏 | **A. 每轮 AI 回复后自动跑**（绑定该楼层，删楼回退最干净） |
| 2 | 管理员权限 | **A. 全部**：新建 / 修改 / 删除 / 关系 / 触发词 / 玩家金钱物品 / 设定方向（删除进回收站） |
| 3 | 上线方式 | **B. 直接做两种模式，不做影子模式；单独加一个配置页，不和设置放一块** |
| 4 | 上下文 | **A. 整库正文 + 条目目录 + 最近 N 轮对话** |

## 3. 设计

### 3.1 模式与配置

- 全局配置 `accountStorage` 键 `sjda_mgrcfg` = `{ mode: 'main' | 'sub', rounds: 6 }`（rounds 1–20，默认 6）。不随设定导出。
- 模型 / 模型名 / 破限片段沿用既有 `sjda_orgcfg`（`profile / model / preset / picks`），配置页统一展示。
- 面板新增独立页签「**配置**」（`TAB_IDS = ['player','cur','dirs','fb','inj','cfg']`）；设置抽屉不再放副 API 配置。
- 切换模式：`mgrSetMode` 保存 → 同步 `__sjdaMode` 到宿主/页面全局 → `orgSealOps` 并**以当前设定为新基线、清空 patches**（避免两套维护者混重放）→ 调 `__sjdaExtApplyMode()` 刷新规则文本 → `inject()`。

### 3.2 副 API 模式下的主 AI（只写正文）

- 世界书 5 条常驻规则位置/深度/顺序不变；`index.js` 在模式为 `sub` 时把 01/02/03 的 `content` 替换为 `books/sub/同名 .md`（由 `ext/build-ext.mjs` 打进 `ext/rules.js` 的 `SUB_RULES`）：
  - 01 遵守法则：改「设定交由后台记录，正文只管演绎」（不要输出 `<world_edit>`）；
  - 02 最高铁律：同义改写；
  - 03 写入格式：换成短提示「设定维护方式（副 API 模式）」；
  - 04/05 特殊系统规则不变。
- `injectCore` 在副模式不追加 `<world_edit_rule>`；`beforeBlock` 不注入 `<setting_goal>`（方向交给管理员读）。
- 设定正文 `coreText`（【玩家】块 + 全部设定）+ 玩家块注入不变。
- `consumeWorldEdit` 在副模式直接 return：主 AI 万一仍写 `<world_edit>` 也不解析（单一维护者）；隐藏层照旧隐藏。
- 规则切换运行时就地改已注入的 `data.globalLore` 条目 `content/comment`；回退（ST < 1.14 真实世界书）模式调 `syncManagedWorldbook`。

### 3.3 管理员调用

- 触发：`MESSAGE_RECEIVED`（副模式）→ `mgrAfterMessage()` 500ms 防抖 → `mgrRunFloor(null,{manual:false})`；`MESSAGE_SWIPED` / `MESSAGE_EDITED`（最后一条是 AI 时）也排队重跑。
- 消息：`orgCallModel(mgrSystemPrompt(), mgrUserPrompt())` → `[system 规则, ...破限片段, user 上下文]`（破限片段复用现有预设勾选；默认只发 2 条）。
- **管理员规则**（`mgrSystemPrompt`）：
  - 最高原则「**最小改动**」：只记本轮正文（最后一条 AI 回复）明确写到的事实 / 变化 / 新名字 / 新揭示；已存在且无新信息的不重写、不复述、不预测、不补脑、不编造；没写的不写。
  - 占位保护、锁定/禁整/停用、玩家不能删/名称性别禁改。
  - 写入格式：`+ ~ - = $ ! ?` 与 `- =` 解除关系；字段模板由 `CAT_DEFS` 生成（防漂移）；固定关系八种说明；玩家 `$ 金钱 / $ 负债 / $ 物品` 语法；示例。
  - 只输出一个 `<world_edit>…</world_edit>`；无变化输出空块。
- **上下文**（`mgrUserPrompt`）：
  1. 【设定库现状 · 全部设定正文（含玩家块）】=`coreText(base, base)`；
  2. 【条目目录】+【现有关系】=`orgCatalog(base).text`（触发词 / 常驻 / 禁整 / 锁定 / 停用 / 关系编号）；
  3. 【设定方向 · 跟踪中】（活着的 goals）；
  4. 【最近对话（最近 N 轮）】：取 chat 末尾 `rounds*2` 条消息，剥离 `<world_edit>` 块，标注【用户】/【AI 正文】；
  5. 【任务】：只处理最后一条 AI 正文。
- **应用**：
  - 先按 `mgrOrgLockBlock` 过滤：`+ / ~ / -` 定位到 `orgLock` 条目 → 拦下；`=` 任一端点 `orgLock` → 拦下；原因记入跳过。
  - `weParseLine` 解析 → `weApply(ops, { allowAdd:true, manual:true, base: work, dry:true, layerKey:key })` → 成功行存 `patches[key] = { fp, lines, idxs, src:'sub', model }` → `weCommit({base:work})` → 跳过项写反馈页「未生效的记录」+ 诊断日志。
  - `idx` 修复：`weApply` 的 done 记录每行原始 `opIdx`（`idx`），patch 存 `idxs`；`weRebuild` 重放时还原 `op.idx`。原因：新条目/新关系 id 由 `newId(['item'|'rel', layerKey, opIdx, …])` 确定性生成，而 `=` 关系行在 done 里被后置，若不还原 opIdx 重放会生成不同 id → 被 `weAdoptExternal` 误判为外部改写并清空 patches。
- **回退 / 重跑**：
  - `weRebuild` 本来就只遍历现存楼层 → 删楼 / 编辑 / swipe 自动去掉本层 patch 并重放；
  - 手动「管理本层」（标题栏 / 配置页 / `__sjdaMgrNow()`）强制重跑：先删本层旧 patch、重放到本层之前并写回 base，再调模型 → 不叠旧结果；
  - 「撤销本层管理」（标题栏 / 配置页 / `__sjdaMgrUndo()`）：删本层 patch → 重放回滚。
- **失败**：模型输出无 `<world_edit>` 块（且不是纯行协议）/ 请求抛错 / 楼层在等待期间变化 → 不改设定、不写 patch，`mgrLast` 记错误（配置页显示）；手动 toast，自动只记日志。

## 4. 代码位置

- `script/编辑器.src.js`：`mgrCfg / mgrCfgSave / mgrIsSub / mgrSyncModeGlobal / mgrSetMode / mgrSchemaText / mgrSystemPrompt / mgrStripEdit / mgrRecentDialogue / mgrUserPrompt / mgrExtractBody / mgrLastAiIdx / mgrRecordSkips / mgrOrgLockBlock / mgrRunFloor / mgrAfterMessage / mgrUndoFloor / cfgPageHtml`；`injectCore / beforeBlock / consumeWorldEdit` 副模式分支；`readOps` 带 `mgrLast`；`weApply` 支持 `op.idx` 并在 `done` 回流 `idx`；`weRebuild` 还原 `idx`；`patches` 存 `idxs`；面板页签 `cfg`、标题栏「管理本层 / 撤销」、`SHEET_ACTIONS` 增加 `data-sjda-mgrnow / data-sjda-mgrundo`、change 监听 `data-sjda-mgrmode / data-sjda-mgrrounds`；`orgSheetHtml` 副模式隐藏旧版自动整理控件。
- `index.js`：`readMaintainMode / ruleContentForMode / applyMaintainModeRuntime`；`buildRulesWorldbookObject` 按模式取内容；`handleWorldInfoEntriesLoaded` 记录 `memInjectedEntries` 并就地刷新；activate 暴露 `__sjdaExtApplyMode`。
- `books/sub/01-遵守法则.md`、`02-最高铁律.md`、`03-写入格式.md`；`ext/build-ext.mjs` 生成 `SUB_RULES`；`VERSION / manifest.json` → **5.2.0**。

## 5. 测试与验证

- `test-v2` §21（21 项）：自动调用 / 管理员消息结构 / 最小改动与字段表 / 上下文 / 落地（改、新建、关系、玩家金钱、删除）/ 楼层 patch 与 mgrLast / 副模式注入无 world_edit_rule 与方向槽 / `__sjdaMode` 同步 / 主 AI 写入被忽略 / 空块无改动 / 删楼两层回退 / 失败不落盘 + 手动重试 + 撤销本层 / 强制重跑不叠加 / 最近 N 轮窗口 / 禁整拦截 / 主模式不调用管理员。
- `test-ui-v2` 5n/5o 改到配置页 + 5p（11 项）：配置页与设置抽屉分离 / 模式切换 / 轮数 / 旧控件隐藏切换 / 标题栏按钮切换 / 管理本层落地与状态 / 撤销本层。
- `test-extension` §9（7 项）：副模式 01/02/03 文本替换、04/05 不变、条目数不变、回退/导出对象同样替换、切回恢复。
- 全量见 HANDOFF 最新数字。

## 6. 边界（未做 / 已知）

- 不做影子模式（用户选 3B）；切模式会以当前设定为新基线（旧楼层不可回退）。
- 管理员单批受 `WE_MAX_OPS = 12` 行上限约束（与主 AI 相同）；多了会跳过并进反馈页。
- 管理员请求不套整份主预设（不触发 `CHAT_COMPLETION_*` 事件）；破限靠「破限 / 预设片段」手动勾选。
- 设定方向在副模式不发给主 AI，由管理员在上下文里读取并可用 `!` 行报达成；设定方向的新建/删除仍通过「设定方向」页。
- 切模式瞬间若管理员请求在途：`mgrModeEpoch` 在 `mgrSetMode` 递增，`mgrRunFloor` 等待返回后校验模式与 epoch，变了就丢弃结果（不写 patch）。
