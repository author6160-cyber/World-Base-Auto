# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-007（v6.13.0）**——人物 & 玩家「技能」字段 + 结构化「秘密（含知晓人 + 防透视信息边界 + `%` 协议回退）」+「当前场景在场自动唤醒（`scene.present` + `scene.place`）」
- **当前状态**：**READY_FOR_REVIEW · T-007（Round 2，已按 review 全部 6 项修复完成待复验）**；汇报见 `_agents/handoff/report.md`
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `8531616`：T-006（v6.12.0）复验通过（`APPROVED / DONE`）
- `d2ed24d`：T-007（v6.13.0）Round 1 开发提交
- `348974f`：T-007（v6.13.0）Round 1 验收（`CHANGES_REQUESTED`，6 项）
- 本轮：Worker 完成 Round 2 全部 6 项修复、产物重建与全量回归（`test-skill-secret-wake` **33/0**、`test-drift` 57/0、`test-worldbook` 44/0、全量 `test-*.mjs` 0 失败）

## 下一步最小动作（Next Action）
1. 重模型 Planner 切入后执行 `node _agents/scripts/relay.mjs status` 拉齐 `dev`，复验 `_agents/handoff/report.md` 与 `git diff`，决定 `APPROVED / DONE`。
2. 验收通过后可进入下一期 T-008（v6.14.0：#2 开局拆解 + #3 本地体检/合并 + #4 漏层补录）。

## 已拍板决策与避坑（勿推翻）
- 技能/秘密红线：仅限 `角色·人物` 与 `玩家`（动物无此两项）；`技能` 排在 `衣装` 后、`爱好` 前；`秘密` 仅作认知隔离防透视，无秘密时零护栏开销。
- 禁改清单：`books/sub/*`、`books/skeleton.json`、`books/entries.json`、`index.js`、`style.css`、`08-maint.js`、`13-templates-boot.js`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
