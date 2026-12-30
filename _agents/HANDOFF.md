# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-002（v6.9.0）开场白（第 0 楼）自动整理门禁+首轮自动并入，以及副 API 设定共创助手（三档权限硬锁 + 沙盒 Diff 逐项勾选审单 + 一键撤销）
- **当前状态**：**READY_FOR_REVIEW（T-002 Round 2）** — Worker 已按 Round 1 `review.md` 修完 5 项缺陷并补齐回归测试（`test-v2` 555/0、`test-ui-v2` 372/0、`test-drift` 55/0），待 Planner 复验
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `0423b5f`：T-002（v6.9.0）Round 1 实现（26 支 1596 项 0 失败 0 SKIP）
- `1c8b2e1`：T-002 Round 1 Planner 验收（`CHANGES_REQUESTED`，5 项缺陷）
- 本轮：Worker 修复全部 5 项缺陷并补齐 `§38.10~38.12` 与 UI `stale` 断言，见 `_agents/handoff/report.md`

## 下一步最小动作（Next Action）
1. Planner 切回重模型会话，执行 `node _agents/scripts/relay.mjs status` 拉齐 `origin/dev`。
2. 阅读 `_agents/handoff/report.md` 与 `git diff 1c8b2e1..HEAD`，复验 5 项修复并写入 Round 2 `review.md`。

## 已拍板决策与避坑（勿推翻）
- `relItems(base)` 返回 `{ cat, item }`，读取关系用 `e.item.rel`；`REL_CAT_NAME = '人物关系'`。
- `assistFilterWorldOp` 在 `sym === '+'` 拦截 `create` 档同名覆盖及 `edit` 档锁定/玩家控制项；应用按钮必带 `data-sig`。
- `readOps()` 必须保留 `openingDoneKey`；`09-panel.css` 禁反引号与反斜杠；全仓纯 LF；`main` 禁推。
