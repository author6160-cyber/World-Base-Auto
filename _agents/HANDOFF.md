# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（进行中：v5.2.0 副 API 接管设定维护，待真机复验）
- **当前目标**：v5.2.0 = 主 API 写入 / 副 API 接管 双模式（独立「配置」页）+ v5.1.0 整理/破限片段/触发词最短不重叠
- **当前状态**：`待实测`（**`main` 禁推中**：用户 2026-12-27 21:00 要求；`main` 停 `6c68a4d`，未经解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-27

## 本轮完成（v5.2.0，已提交 dev）
- 决策（用户 22:25）：1A 每轮 AI 回复后自动；2A 全部权限（新建/修改/删除/关系/触发词/玩家/方向，删进回收站）；3B 直接双模式 + 独立配置页（不做影子）；4A 整库正文+目录+最近 N 轮（默认 6）
- 规则切换：`books/sub/01|02|03.md` → `ext/rules.js` `SUB_RULES`；`index.js` `readMaintainMode / ruleContentForMode / applyMaintainModeRuntime`；副模式主 AI 不注入 `<world_edit_rule>` / `<setting_goal>`，`consumeWorldEdit` 直接 return
- 管理员：`mgrSystemPrompt`（最小改动 + CAT_DEFS 生成字段表 + 关系八种 + `$` 玩家语法）+ `mgrUserPrompt`（`coreText` 整库 + `orgCatalog` + 方向 + 最近 N 轮对话）→ `orgCallModel`（复用整理模型/模型名/破限片段）→ `weParseLine + weApply`（全开；`mgrOrgLockBlock` 拦禁整）→ 楼层 `patches[key] = {lines, idxs, src:'sub'}`
- 回退：删楼/编辑/swipe 由 `weRebuild` 重放自动回退；「管理本层」先摘旧补丁回到本层之前再跑；「撤销本层管理」；失败不改设定记 `mgrLast`；`mgrModeEpoch` 丢弃切模式在途结果
- ⚠️ 重放同构修：`weApply` `done` 加 `idx`（原始 opIdx），patch 存 `idxs`，`weRebuild` 还原 `op.idx`（否则 `=` 后置导致新关系/新条目 id 漂移 → 误判外部改写清空 patches）
- 配置页：`cfg` 页签（模式单选 / 轮数 / 副 API 模型·破限·旧版整理 / 最近管理状态 / 管理本层·撤销）；设置抽屉不再放副 API 配置；副模式标题栏「管理本层 + 撤销」
- 版本号：`VERSION` / `manifest.json` → **5.2.0**（`ext/editor.js` 已重建）
- 测试：全量 **28 支 1239 项 0 失败**（test-v2 284 / test-ui-v2 193 / test-ext 70 / desktop 194 / snapshot 19 / drift 37 等）
- 文档：`_docs/需求-副API维护模式.md`（新）、README v5.2.0 节、`_docs/需求-自动整理.md`、经验库设定Schema 新节 + README 时间线 + 废案 §14 二次复审
- 破限预设分析：`D:/Downloads/v0.86_-_2.json`（107 条 prompt，84 条 order）真正破限只有 `🪐破甲`（特图身份，system）+ 可选的 `🎟️角色扮演前导`（清理 getvar）；`确认任务`（assistant 预填）与 `🌐底部不要关`（强制 `<draft>呀~欢迎欢迎！`）绑死正文格式、不适合 JSON/行协议任务。历史上下文在预设的 `<background> … <memory_archive> [chatHistory marker] </memory_archive> … </background>`（position 46–58）；精简破限预设已生成在 `.workbuddy/out/破限预设-特图精简.json`（未入库）

## 下一步最小动作（Next Action）
1. 用户真机复验（TauriTavern 更新 `dev` 并重启）：① 面板出现「配置」页签；切「副 API 接管（每轮自动）」→ 主 AI 一轮回复后自动管理，配置页显示「最近一次管理：第 N 楼 · 生效 X 条」，注入里不再有 `<world_edit_rule>`/设定方向；② 主 AI 正文只写故事、不再被要求写 `<world_edit>`；③ 删该层 → 设定回退；「管理本层」重跑不叠加；「撤销本层管理」回滚；④ 切回「主 API 写入」→ 规则/注入/按钮恢复现状；⑤ 破限片段 / 模型名在管理员调用里生效
2. 用户真机验收 v5.1.0 + v5.2.0 全部通过后：HANDOFF 置空闲 → 常规 `git merge` `dev → main`（禁强推/rebase）
3. 待定：精简破限预设是否要内置（需用户确认内容再分发授权）

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发，`main` 只收验收版；**`main` 当前禁推（21:00 起），任何改动须用户确认**
- 隐藏保持四层（interceptor + messageFormatter 钩子 + TauriTavern ChatSurface 内容处理器 + 显示层就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 旧 v4/v5 归档分支已删除（仅 tag `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫
- 整理默认关/手动优先；触发词最短不重叠；破限片段从 ST 聊天补全预设勾选（不套整份预设、不触发 CHAT_COMPLETION_* 事件）
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `test-drift`；提交前 `node ext/build-ext.mjs`
