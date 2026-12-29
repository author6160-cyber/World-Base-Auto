# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：推进 **v6.5.0**（Phase 2 已完成 → Phase 3 性能/清理/守卫/发版）
- **当前状态**：**进行中**（Phase 2.1–2.6 全完成；全量 **26 支 1537 项 0 失败 0 SKIP**：`test-v2` 532/0、`test-ui-v2` 357/0、`test-desktop` 199/0、`test-extension` 68/0、`test-drift` 31/0；`build-ext --check` 通过）
- **最近更新**：2026-12-29
- **5v 修复**：`08-maint.js` `onProgress` 文案保留「正在按分类调用副 API 模型（模式，范围）…」前缀再追加逐批进度，避免同步覆盖首帧加载提示；已重建产物。
- **2.6 已完成**：`test-v2.mjs` 新增 §33（25 项）覆盖 orgParseJson / OpenAI choices[0] / 超时·429重试·customModel / 上帝模式金钱物品与 storyResolvePresent·weUpdV2Player·mgrSystemPrompt / 千位逗号 / weExtract 多块未闭合反引号 / weScanKV / 关系禁自环与多目标原子 / reparentPass 先于 relOps / index.js RULES_TOKEN_BUDGET 与双模式 isUnmodifiedManagedWorldbook；顺手修 `weUpdV2Player` 改名跟随触发词。

## 本次已落地（Phase 2 剩余项 2.1–2.5，详见方案 §6）
- **2.1/2.2**：副 API 配置补 maxTokens/timeout 输入、共享 maintBusy 锁；上帝模式闭环（场景在场含主角 / 编辑表单触发词粘性 / weUpdV2Player normFieldKey·触发·粘性·跟随·改名重名校验 / 管理员提示词上帝口径 / 常驻大户排除玩家）；币种基准切换重算汇率、删币先判数量、单位链 `1 上=步 本`；物品重名校验；setPlayMode 未保存确认；panelRelEdit 显式 selfId；切 tab 清 itemId；全部 `window.prompt` 改面板浮层 `openPromptSheet`。
- **2.3**：命中越界裁剪 / 未闭合尾剥离 / 强注刷新 at / 命中按最近楼层倒序+历史 2-hop 防链；weExtract 多块·行内反引号·未闭合尾；weScanKV 未知中文键切分；weParseLine 动态兜底·空段过滤·安全切分；weUpdV2 上级/类别移动重名·人物↔动物清关系边·旧标题给 goalMarkModifyDone；wePlayerOp 移动合并·+保留 note/relic·拒绝未知子键；关系禁自环·3 级 place 折叠标签·单边标签删边·多目标原子预校验；weApply reparent 先于 relOps·默认触发词；MESSAGE_EDITED 非末楼重扫 rescanFloorEdit；weKey 纳入 send_date；opsSlot.isEmpty 保留管理记录；geoAncestors 跳停用父级；relHangLines 去重键带标签；recordBlock 遵守 isCatOff；injPageHtml 视角块同源。
- **2.4**：地理卡片启停按钮；moveItem 同 sub 跳玩家；反馈（@行重试·allowAdd·清旧提示·限当前楼 mkey·隐藏已解决按钮·忽略占位标题）；方向（target 60·变更 inject·done 隐藏开·goalCatCount 跳玩家·「楼后」文案）；回收站（单条无级联不加 group·组恢复归一化·countItems 排除人物关系·危险色变量）；eventDel/summaryClear/mgrUndoFloor 确认框；sopen top+去 autofocus；导出/导入/模板（地理路径·按类型+路径查找·当前状态兼容·仅玩家·可选附带分类配置/叙事视角/剧情事件·tplBackupApply schema:2·itplSaveFromSheet 保留 cats）。
- **2.5**：index.js（RULES_TOKEN_BUDGET·文案·streaming interceptor·尾部正则·探针收窄·DOM 清理·cleanDisplayHtml extActive·teardown 重置·双模式 isUnmodifiedManagedWorldbook·APP_READY 重试·buildProtocolText 停用分类隐独占示例/关系行）；style.css 隐藏 world-edit 标签；桌面编辑器（tabs CSS·玩家草稿·validate 保留玩家·helper 传 st·moveItem·onRelAddClick·币种文案·千位逗号·SUB_ALIAS/FIELD_ALIAS/触发词归一）。
- **测试改动**：test-v2 P0 重放夹具 `出处`→`特殊功能`（未知字段现在被挡）；test-ui-v2 势力成员「改」改为操作面板输入浮层。

## 下一步最小动作（Next Action）
1. Phase 3：按方案 §4 Phase 3 依次做性能缓存（inject/buildPanelHtml/injPageHtml 共享 base+relIndex、hooks 去重 inject、catsOffList 复用、flushOnLeave 仅待落盘、diagInjSig 重置、index.js 指纹缓存与流式节流）、清理与 a11y（死 CSS/handler、补缺失样式、键盘委托）、`test-drift` + `audit-injection` 守卫增强 → `VERSION='6.5.0'` + `build-ext` + README + `_docs/需求-剧情引擎v2与全插件优化.md` → 全量门禁 → checkpoint（严禁动 main）。

## 已拍板决策与避坑（勿推翻）
- 上帝模式：`<user>` 是普通角色，严守 `test-v2 §29C`（零 `【玩家】`/`｜玩家`/`【玩家维护】`、保留防删）。
- `plotSplit: true` 默认拆分独立导演；线索仅最小 `exposed`/`exposedFloor`。
- `VERSION`/`CAT_DEFS`/`CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`test-drift.mjs`、全量 `_test/test-*.mjs`。
