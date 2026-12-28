# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`v5.3.2`；**`main` 当前禁推**，停 `8976ef5` @ `v5.2.0`）
- **当前目标**：**v5.3.0 状态页 + v5.3.1 器物隐式跟随/配额 + v5.3.2 玩家资料页与编辑模式 —— 已实现，待用户酒馆真机验收**
- **当前状态**：`待实测`（`main` 未经用户明确解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-28

## 本轮完成（v5.3.2，dev）
- **玩家页双模式**：`playerPageHtml` 分派 `playerProfileHtml`（默认只读资料页 `data-sjda-pmode="view"`，无输入框：头部卡 + 状态卡 当前动作/下一步计划 + 外在卡 外貌/衣装/补充 段落随内容 + 爱好 + 关系/金钱/物品保留行内「改/删/＋」即改即存）/ `playerEditHtml`（点「编辑资料」进 `mode="edit"`：表单 + 保存资料/取消；关系/金钱/物品不在编辑页）
- **保存语义**：AI 改玩家资料自动保存（写 base→重绘，资料页实时反映，无需点保存）；自己的编辑手动保存——`playerSaveIdentity` 按 `playerDraft.base` 快照做字段级 diff，只写回改过的字段（未改字段保留 AI 最新值、状态两格始终保留）；没改动点保存 → 只退出不写盘不推基线；取消丢弃；每次打开面板回资料页
- **草稿保护**：`playerDraft = { base, cur }`（不落盘）；root `input` 监听实时记草稿；AI 期间重绘编辑页按草稿渲染 + 顶部 `.sjda-pfainote`「设定已被 AI 更新（年龄：18 → 19；…）；保存时只写回你改过的字段」
- **UI/CSS**：`data-sjda-pedit` / `data-sjda-pcancel`、`UI.playerEdit`、`openPanel` 重置；资料页样式（`.sjda-profile / .sjda-pf*`，卡片随内容、移动端按钮换行）；版本 = **5.3.2**；桌面编辑器（离线工具）保持原表单
- **测试**：全量 **28 支 1340 项 0 失败**（`test-ui-v2` 229：5k 改走资料页↔编辑；新增 5k2 八项草稿保护 / AI 自动保存）；`ext/build-ext.mjs --check` 通过
- **文档**：`_docs/需求-玩家资料页.md`、README v5.3.2 节、经验库「玩家资料页与编辑模式」节 + 时间线、`_docs/需求-玩家页.md` 变更注记（v5.3.0 状态页 / v5.3.1 跟随 已在上一提交）

## 下一步最小动作（Next Action）
1. 用户酒馆真机验收 `dev` v5.3.2：玩家页默认资料页（无输入框、卡片随内容）、点「编辑资料」→ 保存 / 取消、AI 改资料自动反映、编辑期间 AI 更新草稿不丢且只写回改过字段
2. 验收通过 + 用户明确允许 → HANDOFF 置空闲 → 常规 merge `dev → main`（禁强推）→ 打 tag `v5.3.2`（含 v5.3.0 / v5.3.1）；未解禁前只留在 `dev`

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发、`main` 只收验收版；**`main` 当前禁推**（2026-12-28 07:53 恢复）——未经明确解禁不得推送 / 合并 / 打 tag
- 玩家页：AI 自动保存 / 手动编辑手动保存；资料页行内按钮（关系/金钱/物品/当前状态）保留即改即存；草稿保护（AI 更新保留输入、只写回改过字段）；编辑用显式保存/取消，不做输入自动保存
- 状态页（v5.3.0）：`下一步计划` 仅作者手填（AI 写挡下）；玩家无「内心想法」；`当前动作/内心想法` 可被 AI 覆盖手写；旧「当前状态」只作别名兼容
- 跟随（v5.3.1）：只做器物·归属（非玩家）；跟随 7 条独立于触发 20 条；`SIZE_WARN` 5000 只提示不截断；世界书护栏 7000 / `tokenBudget` 7200（现 3679 字）
- 整理默认关 / 手动优先；副模式职责并入管理员同一批；触发词最短不重叠；破限片段从 ST 预设勾选
- 隐藏四层（interceptor + messageFormatter + ChatSurface + 就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 旧 v4/v5 归档分支已删除（仅 tag `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫；v5.0.0 已存档 tag `v5.0.0`
- 本机 `core.autocrlf=false`（LF）；`node ext/build-ext.mjs` 后再提交；推送方案见 `_docs/GitHub推送方案.md`（`relay.mjs checkpoint` 后补推 `GCM_INTERACTIVE=never git -c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false push origin HEAD:dev`，两参数成对）
- 含反引号文本不要写进 bash 双引号命令（曾致 shell 误执行）；用文件编辑工具或独立脚本
