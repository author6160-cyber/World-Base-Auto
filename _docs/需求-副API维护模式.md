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
- 设定正文 `coreText`（【玩家】块 + 全部设定）照常注入；**`【玩家】` 块末尾的 `【玩家维护】…` 语法行在副模式不再发给主 AI**（`playerBlockText(full, withHowto)` / `coreText(base, full, withHowto)`；注入 / 预览 / 字号统计传 `!mgrIsSub()`，管理员上下文保持带该行）。
- `consumeWorldEdit` 在副模式直接 return：主 AI 万一仍写 `<world_edit>` 也不解析（单一维护者）；隐藏层照旧隐藏。
- 规则切换运行时就地改已注入的 `data.globalLore` 条目 `content/comment`；回退（ST < 1.14 真实世界书）模式调 `syncManagedWorldbook`。

### 3.3 管理员调用

- 触发：`MESSAGE_RECEIVED`（副模式）→ `mgrAfterMessage()` 500ms 防抖 → `mgrRunFloor(null,{manual:false})`；`MESSAGE_SWIPED` / `MESSAGE_EDITED`（最后一条是 AI 时）也排队重跑。
- 消息：`orgCallModel(mgrSystemPrompt(), mgrUserPrompt())` → `[system 规则, ...破限片段, user 上下文]`（破限片段复用现有预设勾选；默认只发 2 条）。
- **管理员规则**（`mgrSystemPrompt`）：
  - 角色 = **主 API 记录 + 旧版整理合并**（v5.2.0 优化）：同一批里先记录本轮正文新事实，再顺手整理整库（触发词 / 关系），一次完成；旧版整理在副模式禁用/隐藏。
  - 最高原则「**最小改动**」：只记本轮正文（最后一条 AI 回复）明确写到的事实 / 变化 / 新名字 / 新揭示；已存在且无新信息的不重写、不复述、不预测、不补脑、不编造；没写的不写；整理只做低风险三类（触发词补齐/最短不重叠、关系补齐/称谓修正/去重、不改内容字段）且必须有目录/正文依据。
  - 占位保护、锁定/禁整/停用、玩家触发词不动、玩家不能删/名称性别禁改。
  - **【玩家】专段**（v5.2.0 优化 2 + 优化 3）：可改字段 年龄 / 种族 / 外貌 / **衣装** / 爱好 / 补充 / **当前状态**；衣装：正文明确换装 / 衣着变化必须 `~ 角色｜玩家名｜衣装:当前穿戴`（写当前这一身，不写过程）；`$ 金钱｜账户名｜±金额` 仅在正文明确花钱 / 收钱 / 转账 / 付款时写（账户名与金额单位照【玩家】块或【玩家 · 金钱账户与币种】原样写，余额不足挡下）；**账户生命周期**：`$ 金钱｜+ 账户名｜币种｜余额:金额` 新建（币种须已有、可省余额=0；资金来自已有账户时同批再扣来源）、`$ 金钱｜~ 旧账户名｜改名:新账户名`、`$ 金钱｜- 账户名｜转入:同币种另一已有账户`（余额 >0 必须转入，引擎全额转入后删；无转入 / 不存在 / 同账户 / 跨币种挡下，不能虚空删；余额 0 可省 `转入`）；`$ 负债` 只在明确借贷 / 还款时写；`$ 物品` 明确获得 / 消耗 / 移动 / 改变时写；玩家关系照常 `=` / `- =`；不编造账户，没有钱款变化不写。
  - **【当前状态（所有角色 · 玩家都适用）】段**（v5.2.0 优化 5）：`当前状态` = 此刻的处境 / 状态 + 下一步打算（简短二三十字以内，只写当下，不写过去经历、不复述外貌性格、不写旁白）；正文明确写到某人处境 / 意图 / 下一步打算发生变化（出发、受伤、被俘、约定、改变主意、任务变更等）时，用 `~ 分类｜标题｜当前状态:…` **覆盖更新**（不是追加）；同批多人有变化就都写；没有变化不要每轮复述；新建角色时正文写了当前处境 / 打算就带上，没写可空（非必填）；玩家写 `~ 角色｜玩家名｜当前状态:…`。示例区含 `~ 角色｜沈砚｜当前状态:在巷口等接应，准备夜探钟楼`；任务行同步点名。
  - 写入格式：`+ ~ - = $ ! ?` 与 `- =` 解除关系；**控制项**（触发 / 粘性 / 停用 / 跟随 / 标题改名 / 上级）；字段模板由 `CAT_DEFS` 生成（防漂移）；固定关系八种说明；玩家 `$ 金钱 / $ 负债 / $ 物品` 语法；触发词整理规则（最短不重叠、麦格/麦格教授例）；关系整理规则；示例。
  - **单批上限 `MGR_MAX_OPS = 30` 行 / 30 条新增**（主 AI 仍 `WE_MAX_OPS = 12` 行、新增 3/5 条；`weApply` 通过 `opts.maxOps / opts.maxNew` 覆盖，跳过文案「超过单批 30 行上限」）。
  - 只输出一个 `<world_edit>…</world_edit>`；无变化输出空块。
- **上下文**（`mgrUserPrompt`）：
  1. 【设定库现状 · 全部设定正文（含玩家块）】=`coreText(base, base)`（带 `【玩家维护】` 行）+ **【玩家 · 金钱账户与币种（$ 金钱 行用）】**（列出币种名称与单位、各账户名称与余额，建账户 / 删账户照此抄名；无玩家时不加）；
  2. 【条目目录】+【现有关系】=`orgCatalog(base).text`（触发词 / 常驻 / 禁整 / 锁定 / 停用 / 关系编号；角色与玩家条目自动显示「当前状态」字段；玩家条目额外显示「衣装」字段，标注「可改 年龄/种族/外貌/衣装/爱好/补充/当前状态；触发词不动；关系可整理；金钱/物品/负债用 $ 行」）；
  3. 【设定方向 · 跟踪中】（活着的 goals）；
  4. 【最近对话（最近 N 轮）】：取 chat 末尾 `rounds*2` 条消息，剥离 `<world_edit>` 块，标注【用户】/【AI 正文】；
  5. 【任务】：只处理最后一条 AI 正文 + 顺手整理整库（同一批，最多 30 行）；点名玩家换装写 衣装、角色或玩家的处境 / 下一步打算变了写 `~ 分类｜标题｜当前状态:此刻处境+下一步打算`、正文明确花钱 / 收钱写 `$ 金钱｜已有账户名｜±金额`、物品用 `$ 物品`。
- **设定方向 · 立即执行（v5.2.0 优化 4）**：
  - 动机：副模式下方向由每轮管理员执行，用户新增方向后要等下一轮 AI 回复才落地（「晚一轮」）。
  - 入口：「设定方向」页标题栏（副模式且存在跟踪中方向时）出现主按钮「**立即执行**」（`data-sjda-dirrun="1"`，动作 → `mgrRunDirections()`；控制台 `__sjdaDirRun()`）。主模式下不显示按钮（帮助说明写明主 AI 下一轮按 `<setting_goal>` 执行）。页面同时显示「上次立即执行：时间 · 第 N 楼前 · 生效 X 条 / 跳过 Y 条 / 失败原因 · 模型」（`data-sjda-dirlast`）。
  - 调用：`orgCallModel(mgrSystemPrompt('dir'), mgrUserPrompt('dir'))`，复用管理员模型 / 模型名 / 破限片段；`mgrSystemPrompt('dir')` 改成方向专用规则（只执行跟踪中方向，不记录正文其他新信息、不顺手整理、不编造），`mgrUserPrompt('dir')` 任务行改为【任务 · 立即执行设定方向】；方向清单带详情（建设：分类 / 需新增 / 已新增 / 还差；修改：目标条目；自动判断：目标 / 分类；含「达成写 !」提示）。
  - 应用与回退：与每轮管理同一套 `weParseLine → mgrOrgLockBlock → weApply({maxOps:30,maxNew:30})`；成功行作为批次 `{lines,idxs,layerKey:'dir|锚点key|序号',at,src:'sub',cap:30,model}` 追加到 `sjda_ops.dirPatches[锚点key]`（锚点 = 最近一条 AI 楼层）。`readOps` 带出 `dirPatches / dirLast`；`weRebuild` 在本层补丁之后重放 `dirPatches[key]`（无本层补丁也重放）；`rebuildFromChat` 删楼时清掉失效锚点的 `dirPatches`；`weUndoFloor` / `mgrUndoFloor` 同时撤销该楼挂的方向批次；`weMarkBasis` / `weAdoptExternal` / `mgrSetMode` / `orgRun` / 初始化基线的 `patches={}` 处同步清空 `dirPatches`；本层已有补丁时强制「管理本层」先摘旧补丁、回放本层之前 + 该楼方向批次再让管理员在其上重跑，新补丁标 `dirsFirst:true` 重放时先方向批次后本层补丁。无任何 AI 楼层可挂时直接把结果定为新基线。失败 / 无 `<world_edit>` / 等待期间模式·聊天·锚点楼层变化或设定被手改 → 丢弃结果不落盘，`dirLast.err` 记原因。
- **应用**：
  - 先按 `mgrOrgLockBlock` 过滤：`+ / ~ / -` 定位到 `orgLock` 条目 → 拦下；`=` 任一端点 `orgLock` → 拦下；原因记入跳过。注意副模式下 `orgLock` 语义比主模式的旧版整理更严：管理员对该条不改 / 不删，也不动其关系与触发词（UI / 桌面编辑器文案已同步）。
  - `weParseLine` 解析 → `weApply(ops, { allowAdd:true, manual:true, base: work, dry:true, layerKey:key, maxOps:30, maxNew:30 })` → 成功行存 `patches[key] = { fp, lines, idxs, src:'sub', cap:30, model }` → `weCommit({base:work})` → 跳过项写反馈页「未生效的记录」+ 诊断日志。
  - 行协议触发词统一走 `weNormTriggers`（`+` / `~` 写入都只留彼此不重叠的最短叫法；主 AI 与管理员共享）。
  - `idx` 修复：`weApply` 的 done 记录每行原始 `opIdx`（`idx`），patch 存 `idxs`；`weRebuild` 重放时还原 `op.idx`。原因：新条目/新关系 id 由 `newId(['item'|'rel', layerKey, opIdx, …])` 确定性生成，而 `=` 关系行在 done 里被后置，若不还原 opIdx 重放会生成不同 id → 被 `weAdoptExternal` 误判为外部改写并清空 patches。**重放上限**：`weRebuild` 遇到 `p.src === 'sub'` 补丁时传 `maxOps=30, maxNew=30`，否则超过 12 行的部分在删后楼层重放时被截掉。
- **页面分工（v5.2.0 优化）**：
  - 「最近 AI 设定变更」明细卡（近 5 层有生效改动的楼层 / 查看 / 锁定 / 撤销本楼）移到**反馈页**底部；注入页不再显示它。
  - 注入页诊断卡按模式分支：副模式显示「最近一次设定维护 · 副 API 管理员」+ 单批上限 30 行 / 30 条新增，不再提示 `<world_edit_rule>` / 新增额度。
  - 配置页副模式区块标题作「副 API 管理员 · 模型 / 破限」（不再写「旧版整理」）；破限片段 / 模型名提示词按模式称呼管理员请求。
  - 顶栏（v5.2.0 优化 2）：管理本层 / 整理、撤销、⚙ 设置、☾ 主题、关闭统一收进 `.sjda-actions` 并放大触控（桌面 34px / 手机 36px 高，主操作 `.sjda-gear-pri` 强调色）；配置页维护模式单选改整块卡片 `.sjda-mgrpick`（圆点左、说明右）。
- **回退 / 重跑**：
  - `weRebuild` 本来就只遍历现存楼层 → 删楼 / 编辑 / swipe 自动去掉本层 patch 并重放；
  - 手动「管理本层」（标题栏 / 配置页 / `__sjdaMgrNow()`）强制重跑：先删本层旧 patch、重放到本层之前并写回 base，再调模型 → 不叠旧结果；
  - 「撤销本层管理」（标题栏 / 配置页 / `__sjdaMgrUndo()`）：删本层 patch → 重放回滚。
- **失败**：模型输出无 `<world_edit>` 块（且不是纯行协议）/ 请求抛错 / 楼层在等待期间变化 → 不改设定、不写 patch，`mgrLast` 记错误（配置页显示）；手动 toast，自动只记日志。

## 4. 代码位置

- `script/编辑器.src.js`：`mgrCfg / mgrCfgSave / mgrIsSub / mgrSyncModeGlobal / mgrSetMode / mgrSchemaText / mgrSystemPrompt / mgrStripEdit / mgrRecentDialogue / mgrUserPrompt / mgrExtractBody / mgrLastAiIdx / mgrRecordSkips / mgrOrgLockBlock / mgrRunFloor / mgrAfterMessage / mgrUndoFloor / cfgPageHtml`；`MGR_MAX_OPS = 30`；`injectCore / beforeBlock / consumeWorldEdit` 副模式分支；`playerBlockText / coreText` 的 `withHowto`；`weNormTriggers`；`weRecentHtml` 挂在 `fbPageHtml`；`weDiagCardHtml` 副模式分支；`weApply` 支持 `opts.maxOps / opts.maxNew`、`op.idx` 并在 `done` 回流 `idx`；`weRebuild` 还原 `idx` 且 `p.src==='sub'` 按 30 行重放；`patches` 存 `idxs / cap`；面板页签 `cfg`、标题栏「管理本层 / 撤销」、`SHEET_ACTIONS` 增加 `data-sjda-mgrnow / data-sjda-mgrundo`、change 监听 `data-sjda-mgrmode / data-sjda-mgrrounds`；`orgSheetHtml` 副模式隐藏旧版自动整理控件。
- `index.js`：`readMaintainMode / ruleContentForMode / applyMaintainModeRuntime`；`buildRulesWorldbookObject` 按模式取内容；`handleWorldInfoEntriesLoaded` 记录 `memInjectedEntries` 并就地刷新；activate 暴露 `__sjdaExtApplyMode`。
- `books/sub/01-遵守法则.md`、`02-最高铁律.md`、`03-写入格式.md`；`ext/build-ext.mjs` 生成 `SUB_RULES`；`VERSION / manifest.json` → **5.2.0**。

## 5. 测试与验证

- `test-v2` §21（59 项）：自动调用 / 管理员消息结构 / 最小改动与字段表 / 上下文 / 落地（改、新建、关系、玩家金钱、删除）/ 楼层 patch 与 mgrLast / 副模式注入无 world_edit_rule 与方向槽 / `__sjdaMode` 同步 / 主 AI 写入被忽略 / 空块无改动 / 删楼两层回退 / 失败不落盘 + 手动重试 + 撤销本层 / 强制重跑不叠加 / 最近 N 轮窗口 / 禁整拦截 / 主模式不调用管理员 / **合并整理提示词与控制项 / 30 行上限（31 行挡 1 条）/ 30 行补丁删后楼层重放不截断 / 同批改字段+触发词收敛+补关系 / 副模式注入无【玩家维护】而管理员有 / 行协议触发词统一收敛 / 管理员玩家维护（提示词【玩家】段、目录衣装标注、同批 年龄+衣装+$金钱+$物品、删楼回退）/ 账户生命周期（新建含币种与初始余额、改名、有余额不写转入挡下、跨币种转入挡下、同币种转入后删除、省略余额=0 建后无转入删除）/ 设定方向立即执行（方向专用提示词、立刻生效且修改 done + 建设进度自动达成、无活跃方向不发请求、下一轮管理共存不重置、删新楼层重放保留方向结果、失败不落盘不增 dirPatches）/ 强制重跑同层保留方向结果 + dirsFirst 重放同构 + 删楼一起回退 / 当前状态（角色 · 玩家）：字段键表与维护行、非必填、~ 写入与覆盖、别名归一、注入顺序在补充后、管理员【当前状态】段 + 同批写玩家与姚曦 + 删楼回退**。
- `test-ui-v2` 5n/5o 改到配置页 + 5p（17 项）：配置页与设置抽屉分离 / 模式切换 / 轮数 / 旧控件隐藏切换 / 标题栏按钮切换 / 管理本层落地与状态 / 撤销本层 / **最近变更卡在反馈页而不在注入页 / 注入页诊断卡副模式口径 / 维护模式单选卡片 / 顶栏按钮收进 `.sjda-actions` / 副模式设定方向页「立即执行」按钮 + 说明 / 切回主模式后按钮隐藏**；5k 新增手动删有余额且无同币种接收账户的账户 → 挡下（不能虚空删）；人物 / 动物表单与玩家页新增「当前状态」渲染 + 非必填 + 保存落库。
- `test-extension` §9（7 项）：副模式 01/02/03 文本替换、04/05 不变、条目数不变、回退/导出对象同样替换、切回恢复。
- 全量 **28 支 1287 项 0 失败**（test-v2 322 / test-ui-v2 201 / test-desktop 195 / test-worldbook 44 / test-extension 70 / test-drift 37 等）。

## 6. 边界（未做 / 已知）

- 不做影子模式（用户选 3B）；切模式会以当前设定为新基线（旧楼层不可回退）。
- 管理员单批上限 `MGR_MAX_OPS = 30` 行 / 30 条新增（v5.2.0 优化：12 → 30）；超出部分跳过并进反馈页（「超过单批 30 行上限」）。主 AI 主模式仍 12 行、新增 3/5 条。
- 管理员 = 主 API 记录 + 旧版整理合并；副模式下旧版整理禁用/隐藏，主模式下旧版整理照旧可用。管理员的 `orgLock` 更严：不改/不删该条，也不动关系与触发词（主 AI 模式只约束旧版整理）。
- 管理员请求不套整份主预设（不触发 `CHAT_COMPLETION_*` 事件）；破限靠「破限 / 预设片段」手动勾选。
- 设定方向在副模式不发给主 AI，由管理员在上下文里读取并可用 `!` 行报达成；设定方向的新建/删除仍通过「设定方向」页。
- 切模式瞬间若管理员请求在途：`mgrModeEpoch` 在 `mgrSetMode` 递增，`mgrRunFloor` 等待返回后校验模式与 epoch，变了就丢弃结果（不写 patch）。
