# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`v5.3.3`；**`main` 当前禁推**，停 `8976ef5` @ `v5.2.0`）
- **当前目标**：**v5.3.0 状态页 + v5.3.1 器物隐式跟随/配额 + v5.3.2 玩家资料页与编辑模式 + v5.3.3 强制注入 —— 已实现，待用户酒馆真机验收**
- **当前状态**：`待实测`（`main` 未经用户明确解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-28

## 本轮完成（v5.3.3，dev）
- **强制注入按钮**：普通条目卡操作行（「状态」按钮前）+ 地理树条目行加「强制注入」按钮；已强注时变「已强注」（`sjda-tgl-on`，再点取消）+ 卡片头部「强注」徽标（`.sjda-forcebadge`）；停用条目点击 toast 拦下；同轮多条可累积；点击即 `inject()` + `rerender()` + toast
- **引擎（`activeBase()`）**：`FORCE_KEY='sjda_force'` 存本聊天元数据 `{ ids, at: aiDepth() }`；`forceSlot / forceStateAlive / readForceState / activeForceIds / forceSetNow / toggleForce`；主循环 `isForced` 直接入列**不扣 `MAX_INJECT_HIT`**（同时命中触发词也不扣）+ 循环后补入；不写 `sjda_hits`；强制条目写 `keep` → 按在场处理（历史→关联目标、地理→祖先、角色→归属器物跟随）
- **生命周期**：`aiDepth()===at`（未回复）或 `at===now-1 且末条是 AI`（已回复仍属同一轮）→ 生效；**发出下一条用户消息后失效并在读取时删键**；AI 回复后 swipe / 重新生成 / 删回复重发仍有效
- **不改**：提示词 / 条目 Schema / 世界书 / 护栏 7000 / `tokenBudget 7200` / `SIZE_WARN 5000` / 桌面编辑器
- **测试**：全量 **28 支 1366 项 0 失败**（`test-v2` 356：§22 共 14 项；`test-ui-v2` 241：5q 共 12 项）；`ext/build-ext.mjs --check` 通过
- **文档**：`_docs/需求-强制注入.md`、README 顶部 + v5.3.3 节、经验库「强制注入：本轮点名」节 + 时间线、版本 5.3.3

## 下一步最小动作（Next Action）
1. 用户酒馆真机验收 `dev` v5.3.3（连同 v5.3.0–v5.3.2）：历史条目点「强制注入」→ 发消息不写触发词也能注入；回复后 swipe 仍有效；发下一条消息自动撤销；20 条已满仍能进；停用条目点按钮只提示
2. 验收通过 + 用户明确允许 → HANDOFF 置空闲 → 常规 merge `dev → main`（禁强推）→ 打 tag `v5.3.3`；未解禁前只留在 `dev`
