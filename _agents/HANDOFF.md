# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-007（v6.13.0）**——人物 & 玩家「技能」字段 + 结构化「秘密（含知晓人 + 防透视信息边界 + `%` 协议回退）」+「当前场景在场自动唤醒（`scene.present` + `scene.place`）」
- **当前状态**：**CHANGES_REQUESTED · T-007（Round 1 验收发现 6 项缺陷，待轻模型 Worker Round 2 修复）**
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `9965f5e`：T-007（v6.13.0）方案规划及三期总路线图归档
- `d2ed24d`：Worker Round 1 完成核心实现与 21 项专项测试
- 本轮：Planner Round 1 代码验收发现 6 项缺陷（见 `_agents/handoff/review.md`），退回 Round 2 修复

## 下一步最小动作（Next Action）
1. 轻模型 Worker 切入后先拉齐 `dev`（`node _agents/scripts/relay.mjs start dev`），逐项修复 `_agents/handoff/review.md` 中的 6 项问题（秘密草稿实时同步、助手 `assistSystemPrompt` 补 `%` 说明、`mergeBase` 玩家秘密计数、`桌面编辑器.html` 透传秘密 + `test-desktop.mjs:264`、`injPageHtml` 去重、补齐专项回归）。
2. 重新执行 `node ext/build-ext.mjs` 与全量校验测试，更新 `report.md` 并将 `state.json` 置回 `READY_FOR_REVIEW`，推送 `checkpoint` 交 Planner 复验。

## 已拍板决策与避坑（勿推翻）
- 三期拆期：T-007（v6.13.0 技能/秘密 + #1 场景自动唤醒）→ T-008（v6.14.0 #2 开局拆解 + #3 本地体检/合并 + #4 漏层补录）→ T-009（v6.15.0 #5 图谱/编年史导出/标准世界书导出 + #6 续集继承/模板回写）。
- 禁改清单：`books/sub/*`、`books/skeleton.json`、`books/entries.json`、`index.js`、`style.css`、`08-maint.js`、`13-templates-boot.js`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
