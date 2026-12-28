# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`v5.3.4`；**`main` 当前禁推**，停 `8976ef5` @ `v5.2.0`）
- **当前目标**：**v5.3.0 状态页 + v5.3.1 器物隐式跟随/配额 + v5.3.2 玩家资料页与编辑模式 + v5.3.3 强制注入 + v5.3.4 删楼后反馈残留修复 —— 已实现，待用户酒馆真机验收**
- **当前状态**：`待实测`（`main` 未经用户明确解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-28

## 本轮完成（v5.3.4，dev）
- **反馈绑定楼层**：`fbNewItem` 增 `mkey`（`weKey(msg)`）；`mgrRecordSkips(r, msg, idx)`、`consumeWorldEdit` skip、`weApply` 的 `?` 提问（`opts.floor` / `opts.fbMkey`）、`fbRescanLast` 均写入 `floor`（第 N 楼）与 `mkey`；旧数据无 `mkey` 不清
- **清理时机**：`fbPruneDeadFloors()` 在 `rebuildFromChat()` 最前调用（删楼 / 编辑 / swipe → 该楼层反馈清掉、删空删槽）；`mgrRunFloor` 重跑同层前 `fbDropFloorKeys([key])`（在 `weApply` 前，避免误删新写提问）
- **最近变更**：`o.last` 增 `key`；`rebuildFromChat` 校验 `o.last.key`（或旧 `fp`）失效 → `o.last = null` 并写回（`weRecentHtml` 不再显示已回退楼层）
- **副 API 模式反馈页**：隐藏「重扫上一条」（主 AI 正文无 `<world_edit>`），保留单条「重试 / 新建条目」
- **不改**：设定重放 / 基线 / 补丁 / 撤销本楼 / 撤销本层管理 / 反馈历史
- **测试**：全量 **28 支 1380 项 0 失败**（`test-v2` 365：§21 H 7 项 + §22 F 2 项；`test-ui-v2` 246：5r 5 项）；`ext/build-ext.mjs --check` 通过
- **文档**：`_docs/修复-删楼后反馈残留.md`、README 顶部 + v5.3.4 节、经验库「反馈随楼层清理」节 + 时间线、版本 5.3.4

## 下一步最小动作（Next Action）
1. 用户酒馆真机验收 `dev` v5.3.4（连同 v5.3.0–v5.3.3）：副 API 模式下管理员挡下记录 → 反馈页「第 N 楼」；删除该 AI 楼层（保留输入）→ 该层反馈消失、待裁决归零、设定回退；swipe / 管理本层重跑不残留旧记录
2. 验收通过 + 用户明确允许 → HANDOFF 置空闲 → 常规 merge `dev → main`（禁强推）→ 打 tag `v5.3.4`；未解禁前只留在 `dev`
