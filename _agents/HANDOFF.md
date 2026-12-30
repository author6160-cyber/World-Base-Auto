# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-003（v7.0.0）长篇剧情蓝图、伏笔记忆与编剧共创体系 —— Round 1 验收发现 5 项缺陷，待 Worker 按 `_agents/handoff/review.md` 修复并复验
- **当前状态**：**CHANGES_REQUESTED（Round 2 · 待 Worker 按 review 修复）**（`VERSION` / `manifest.json` = **7.0.0**）
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `2a42555`：Planner 完成 T-003（v7.0.0）方案规划（`_docs/方案-v7.0.0-长篇剧情蓝图与编剧共创.md` + `plan.md`）
- `011ab52`：Worker 完成 T-003 Round 1 全量实现（新建 `06-blueprint.js` + 编剧共创 `10b-assist.js` + 核销/归档/UI/测试）
- 本轮：Planner Round 1 验收指出 5 项缺陷（`_agents/handoff/review.md`，`CHANGES_REQUESTED`）

## 下一步最小动作（Next Action）
1. 切轻模型 Worker 会话发送「按 review 修复」，拉齐 `origin/dev` 后逐项修复 `_agents/handoff/review.md` 全部 5 项缺陷：
   - `06-blueprint.js` / `10b-assist.js`：`who` → `actor`（修角色主体静默丢失）；
   - `06-blueprint.js` / `10b-assist.js`：编剧审单卡片补全蓝图草案字段预览与旧→新 Diff 明细；
   - `10-subapi.js`：`mgrRunFloor` 将 `@ 节点`/`@ 伏笔` 核销简述并入 `o.mgrLast.briefs`；
   - `06-blueprint.js` / `10b-assist.js`：支持 `~ 节点` 跨幕迁移 + 切换模式同步更新抽屉标题；
   - `_test/test-v2.mjs` / `_test/test-ui-v2.mjs`：补齐回归并重跑全量 26 支测试与构建检查后推送 `dev`。

## 已拍板决策与避坑（勿推翻）
- 新模块 `06-blueprint.js`（`bp*` / `sjda_blueprint`），严禁 `06-plot-engine.js` 与 9 个旧引擎禁用符号；`secret` 物理隔离；`.sjda-bpbox` 绝不用 `.sjda-pfcard`；`长期规划` 仅编剧审单传 `allowAuthorPlan: true`；`09-panel.css` 禁反引号与反斜杠；`main` 禁推。
