# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（v5.2.0 优化完成，待酒馆真机复验）
- **当前目标**：v5.2.0 = 主 API 写入 / 副 API 接管 双模式（独立「配置」页）+ 管理员上限 30 + 记录/整理合并
- **当前状态**：`待实测`（**`main` 禁推中**：用户 2026-12-27 21:00 要求；`main` 停 `6c68a4d`，未经解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-27

## 本轮完成（v5.2.0 优化，已提交 dev）
- 页面：`weRecentHtml()` 从 `injPageHtml` 移到 `fbPageHtml` 底部；`weDiagCardHtml` 副模式显示「副 API 管理员」+ 30 行上限，不再提示 `<world_edit_rule>` / 新增额度
- 上限：`MGR_MAX_OPS=30`；`weApply` 支持 `opts.maxOps / opts.maxNew` 覆盖（主 AI 仍 12 行、新增 3/5；手动重试 12/12）；管理员单批 30 行/30 条新增；跳过文案「超过单批 30 行上限」
- 重放同构：patch 记 `src:'sub', cap:30`；`weRebuild` 对 `src==='sub'` 传 `maxOps=30, maxNew=30`（否则删后楼层时 30 行补丁被截回 12 行）
- 合并整理：`mgrSystemPrompt` 补控制项（触发/粘性/停用/跟随/标题/上级）+ 【触发词整理】（最短不重叠、麦格例、克制常驻↔触发、玩家触发词不动）+ 【关系整理】（补齐/修正/去重）；任务行「记录本轮 + 顺手整理整库（同一批，最多 30 行）」；副模式旧整理仍禁用/隐藏
- 触发词：行协议 `weAddV2 / weUpdV2` 统一走 `weNormTriggers`（只留彼此不重叠的最短叫法；主 AI 与管理员共用）
- 主 AI 提示清场：`playerBlockText / coreText` 加 `withHowto`；副模式主 AI 注入不再带 `【玩家维护】` 行（管理员上下文保留）；连同 `<world_edit_rule>` / `<setting_goal>` / `consumeWorldEdit` 忽略 / `orgAfterMessage` 跳过，维护相关提示全不下发
- 文案：禁整（`orgLock`）统一为「副 API 管理员不改/不删该条，也不动关系与触发词（主模式只约束旧版整理）」—— 插件表单/徽标、桌面编辑器、`orgCatalog` 标记
- 配置页：副模式区块标题「副 API 管理员 · 模型 / 破限」，破限片段/模型名提示按模式称呼管理员请求
- 顶栏（优化 2，用户截图反馈按钮太小）：管理本层 / 整理、撤销、⚙ 设置、☾ 主题、关闭统一收进 `.sjda-actions` 并放大（桌面 34px / 手机 36px 高，13–13.5px 字；主操作 `.sjda-gear-pri` 强调色；手机端管理按钮在左、关闭 `margin-left:auto` 靠右）；配置页维护模式单选改整块卡片 `.sjda-mgrpick`（圆点左 / 说明右）
- 玩家维护（优化 2，用户反馈管理员没写过衣装）：管理员规则新增【玩家】专段（可改字段含衣装；换装必须 `~ 角色｜玩家名｜衣装:当前穿戴`；`$ 金钱` 仅正文明确钱款变化时写、账户名/单位照【玩家】块原样抄、只能动已有账户、不能新建/改名/删除；`$ 负债`/`$ 物品`/玩家关系规则）；任务行点名衣装与 `$ 金钱`；`orgCatalog` 玩家条目补「衣装」字段 + 新标注
- 测试：全量 **28 支 1258 项 0 失败**（test-v2 299 / test-ui-v2 197 / test-desktop 194 / test-extension 70 / test-drift 37 等）
- 文档：README「v5.2.0 优化」表（7 行）、`_docs/需求-副API维护模式.md`、`_docs/需求-自动整理.md` 注、经验库设定Schema 新节 + README 时间线、HANDOFF

## 下一步最小动作（Next Action）
1. 用户真机复验（TauriTavern 更新 `dev` 并重启）：① 顶栏按钮变大好点（管理本层 / 撤销 / ⚙ / ☾ / 关闭同排）、配置页单选卡片不再错位；② 副模式下主 AI 注入无 `<world_edit_rule>` / 设定方向 / `【玩家维护】`；③ 管理员一次 30 行、同时记录 + 整理整库；④ 玩家换装后管理员写入 `衣装`、正文明确钱款变化时更新 `$ 金钱｜已有账户`（没发生交易不写）；⑤ 删后楼层 30 行补丁完整回退；切回主模式规则/整理按钮恢复
2. 真机验收 v5.1.0 + v5.2.0 全部通过后：HANDOFF 置空闲 → 常规 `git merge` `dev → main`（禁强推/rebase）
3. 待定：精简破限预设是否要内置（需用户确认内容再分发授权）

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发，`main` 只收验收版；**`main` 当前禁推（21:00 起），任何改动须用户确认**
- 隐藏保持四层（interceptor + messageFormatter 钩子 + TauriTavern ChatSurface 内容处理器 + 显示层就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 旧 v4/v5 归档分支已删除（仅 tag `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫
- 整理默认关/手动优先（主模式保留）；副模式职责并入管理员同一批；触发词最短不重叠（`weNormTriggers` + 旧整理 `orgWordContains`）
- 破限片段从 ST 聊天补全预设勾选（不套整份预设、不触发 CHAT_COMPLETION_* 事件）
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `test-drift`；提交前 `node ext/build-ext.mjs`
