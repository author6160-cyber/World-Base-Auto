# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-008（v6.14.0）**——第二期运维工具包：#2 角色卡/世界书/原文开局拆解审单 + #3 零 LLM 本地体检与双条目无损合并 + #4 副 API 漏层检测与按需区间补录
- **当前状态**：**CHANGES_REQUESTED · T-008（Round 1 验收发现 5 项缺陷，待轻模型 Worker Round 2 修复）**
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `895ed44`：T-007（v6.13.0）复验通过（`APPROVED`）+ T-008（v6.14.0）方案规划完成
- `34a9fcb`：Worker Round 1 完成 T-008 核心实现与 30 项专项测试
- 本轮：Planner Round 1 代码验收发现 5 项缺陷（见 `_agents/handoff/review.md`），退回 Round 2 修复

## 下一步最小动作（Next Action）
1. 轻模型 Worker 切入后先拉齐 `dev`（`node _agents/scripts/relay.mjs start dev`），逐项修复 `_agents/handoff/review.md` 中的 5 项问题（拆解弹窗「返回助手」死按钮、补录底栏停止按钮同步重绘、体检「定位」关浮层、合并关系边优先保留 `dst` 原边与 `perPair` 去重、补齐停止/切聊/优先保留回归测试）。
2. 重新执行 `node ext/build-ext.mjs` 与全量校验测试，更新 `report.md` 并将 `state.json` 置回 `READY_FOR_REVIEW`，推送 `checkpoint` 交 Planner 复验。

## 已拍板决策与避坑（勿推翻）
- 三期路线图：T-007（v6.13.0 已完成）→ **T-008（v6.14.0 当前 Round 2）** → T-009（v6.15.0 #5 图谱/编年史导出/标准世界书导出 + #6 续集继承/模板回写）。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01-schema.js`、`03-render-player.js`、`12-we-engine.js`、`13-templates-boot.js`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
