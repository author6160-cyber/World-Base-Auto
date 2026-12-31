# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-007（v6.13.0）**——人物 & 玩家「技能」字段 + 结构化「秘密（含知晓人 + 防透视信息边界 + `%` 协议回退）」+「当前场景在场自动唤醒（`scene.present` + `scene.place`）」
- **当前状态**：**READY_FOR_DEV · T-007（Round 1，待轻模型 Worker 接单开发）**；三期路线图（T-007/T-008/T-009）与详细方案已归档至 `_docs/方案-v6.13.0-人物技能秘密与场景在场唤醒.md`
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `8531616`：T-006（v6.12.0）剧情分卷大总结（L1/L2 森林）与事件流水优化复验通过（`APPROVED / DONE`）
- 本轮：Planner 完成三期路线图（#1–#6 + 技能/秘密）拆期，并立项输出 T-007（v6.13.0）任务单 `_agents/handoff/plan.md`

## 下一步最小动作（Next Action）
1. 轻模型 Worker 切入后执行 `node _agents/scripts/relay.mjs status` 拉齐 `dev`，完整阅读 `_agents/handoff/plan.md` 与 `_docs/方案-v6.13.0-人物技能秘密与场景在场唤醒.md`。
2. 按 Step 1–6 顺序开发并运行 `node ext/build-ext.mjs --check`、`node books/build.mjs --check`、`node _test/test-drift.mjs`、新增 `_test/test-skill-secret-wake.mjs` 及全量 `_test/test-*.mjs`，完成后写 `report.md` 并推 `checkpoint` 交 Planner 验收。

## 已拍板决策与避坑（勿推翻）
- 三期拆期：T-007（v6.13.0 技能/秘密 + #1 场景自动唤醒）→ T-008（v6.14.0 #2 开局拆解 + #3 本地体检/合并 + #4 漏层补录）→ T-009（v6.15.0 #5 图谱/编年史导出/标准世界书导出 + #6 续集继承/模板回写）。
- 技能/秘密红线：仅限 `角色·人物` 与 `玩家`（动物无此两项）；`技能` 排在 `衣装` 后、`爱好` 前（纯文字无数值）；`秘密` 仅作认知隔离防全知透视，绝不加阶段/倒计时/揭晓门槛，且无秘密时零护栏开销。
- 禁改清单：`books/sub/*`、`books/skeleton.json`、`books/entries.json`、`index.js`、`style.css`、`08-maint.js`、`13-templates-boot.js`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
