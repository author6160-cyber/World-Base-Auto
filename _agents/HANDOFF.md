# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-007（v6.13.0）**——人物 & 玩家「技能」字段 + 结构化「秘密（含知晓人 + 防透视信息边界 + `%` 协议回退）」+「当前场景在场自动唤醒（`scene.present` + `scene.place`）」
- **当前状态**：**READY_FOR_REVIEW · T-007（Round 1，待重模型 Planner 验收）**；方案见 `_docs/方案-v6.13.0-人物技能秘密与场景在场唤醒.md`，汇报见 `_agents/handoff/report.md`
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `8531616`：T-006（v6.12.0）剧情分卷大总结（L1/L2 森林）与事件流水优化复验通过（`APPROVED / DONE`）
- `9965f5e`：Planner 立项输出 T-007（v6.13.0）任务单 `_agents/handoff/plan.md` 与三期路线图
- 本轮：Worker 完成 Step 1–6 开发、重建与回归（`build --check`、世界书 3043 字、`test-drift` 57/0、`test-worldbook` 44/0、`test-skill-secret-wake` 21/0、`test-v2` 579/0），提交待验收

## 下一步最小动作（Next Action）
1. 重模型 Planner 切入后执行 `node _agents/scripts/relay.mjs status` 拉齐 `dev`，审阅 `_agents/handoff/report.md` 与 `git diff`，输出 `review.md` 并决定 `APPROVED / DONE` 或 `CHANGES_REQUESTED`。
2. 验收通过后可继续下一期 T-008（v6.14.0：#2 开局拆解 + #3 本地体检/合并 + #4 漏层补录）。

## 已拍板决策与避坑（勿推翻）
- 三期拆期：T-007（v6.13.0）→ T-008（v6.14.0）→ T-009（v6.15.0）。
- 技能/秘密红线：仅限 `角色·人物` 与 `玩家`（动物无此两项）；`技能` 排在 `衣装` 后、`爱好` 前（纯文字无数值）；`秘密` 仅作认知隔离防全知透视，无秘密时零护栏开销。
- 禁改清单：`books/sub/*`、`books/skeleton.json`、`books/entries.json`、`index.js`、`style.css`、`08-maint.js`、`13-templates-boot.js`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
