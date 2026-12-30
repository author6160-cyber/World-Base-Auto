# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-001（v6.8.0）优化剧情页「下一步剧情」模块与副 API 设定/剧情写入（方案见 `_docs/方案-v6.8.0-下一步剧情与副API优化.md` 与 `_agents/handoff/plan.md`）
- **当前状态**：**READY_FOR_REVIEW（T-001 Round 1 已完成开发与自测，待重模型 Planner 验收）**；版本 `6.8.0`
- **最近更新**：2026-12-30

## 本轮已完成（T-001 / v6.8.0）
- **下一步剧情**：`actor` 角色主体绑定、篇幅锚定与视角冲突消解；`nextLast` 消耗快照与一键恢复（删楼不复活）；`keep` 持续保留；行内 `＋` 插拍、批量拆拍浮层、折叠预览注入与未保存徽标；保留单条「整段」与旧数据兼容。
- **剧情写入加固**：`@ 场景` 支持 `在场+` / `在场-` 与角色名容错；`sceneLog` 随删楼/重跑/撤销回退（尊重用户手改）；`@ 事件` 截断放宽至 70 字与相似度去重；未总结满 12 条或每 20 轮自动触发大总结。
- **副 API 管线**：模式 A 双分区协议（`<world_edit>` + `<story_edit>`，向下兼容旧格式）；前情/本轮硬隔离；默认关闭每轮顺手整理整库并启用分层设定上下文（含停用分类标注）；格式失守 1 次纠偏重试；等待期间手改保护；`weApply` 跳过行不挤占关系配额；剧情页顶部 `.sjda-mgrbar` 摘要条 + 配置页 4 项开关。
- **验证**：`ext/build-ext.mjs --check`、`books/build.mjs --check`、`audit-injection.mjs` 通过；全量 **26 支 1557 项 0 失败 0 SKIP**（`test-v2` 527 / `test-ui-v2` 357 / `test-desktop` 199 / `test-drift` 54 / `test-extension` 69 / `test-worldbook` 44 / `test-cats` 24 等）。

## 下一步最小动作（Next Action）
1. 切回 Planner 窗口执行「验收」（读取 `_agents/handoff/report.md`、`git diff` 与 `state.json`）。
2. 若需返工按 `review.md` 修复；验收通过且用户酒馆实测确认、明确解禁 `main` 后再合 `main` 打 tag。

## 已拍板决策与避坑（勿推翻）
- 副 API 坚持**模式 A（单次调用 · `<world_edit>` + `<story_edit>` 双分区）**，每轮顺手整理整库默认关闭（配置页留开关）。
- `长期规划` 严格**作者锁定**（AI 禁写，只更新 `规划进展`）；下一步剧情保留单条「整段」与旧数据兼容、`nextLast` 绝不自动注入。
- 剧情页摘要条用 `.sjda-mgrbar`（勿用 `.sjda-pfcard`）；`VERSION` 保持 2 空格缩进；全仓纯 LF；`main` 禁推。
