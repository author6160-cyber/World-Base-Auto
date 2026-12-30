# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-001（v6.8.0）优化剧情页「下一步剧情」模块与副 API 设定/剧情写入（方案见 `_docs/方案-v6.8.0-下一步剧情与副API优化.md` 与 `_agents/handoff/plan.md`）
- **当前状态**：**READY_FOR_REVIEW（T-001 Round 2 修复完成，待重模型 Planner 复验）**；版本 `6.8.0`
- **最近更新**：2026-12-30

## 本轮已完成（T-001 Round 2 修复 5 项 review 缺陷）
- **关系与目录**：`mgrTieredBaseContext` 改读 `it.rel.a` / `it.rel.b`（恢复关系保留与 1 跳扩展）；精简目录按 `orgCatalog` 同口径标注停用分类 / `禁整` / `锁定` / `停用`（`x.item.on === false`）。
- **场景回退**：`storyPruneDeadSceneLog` / `storyRollbackSceneForKeys` 仅当 `sceneLog` 尾项失效/命中时沿尾连续段回退 `st.scene`（删/编中间楼层不动当前场景）。
- **重试与手改保护**：纠偏重试输入放宽至 `1200` 字并补 `floor_changed` 校验；`baseEditedWhileWaiting` 去掉 `!opts.force &&` 保护重跑期间手改。
- **UI 草稿与切聊天**：`CHAT_CHANGED` 清空 `UI.nextKeepDraft` / `UI.nextPrev` / `UI.mgrDetail`；新增 `refreshNextDraftUi()` 就地刷新未保存徽标与注入预览（不丢焦点）。
- **验证**：`ext/build-ext.mjs --check`、`books/build.mjs --check`、`audit-injection.mjs` 通过；全量 **26 支 1565 项 0 失败 0 SKIP**（`test-v2` 533 / `test-ui-v2` 359 / `test-drift` 54 等）。

## 下一步最小动作（Next Action）
1. 切回 Planner 窗口执行「验收」（复验 Round 2 修复与 `_agents/handoff/report.md`）。
2. 验收通过且用户酒馆实测确认、明确解禁 `main` 后再合 `main` 打 tag。

## 已拍板决策与避坑（勿推翻）
- 副 API 坚持**模式 A（单次调用 · `<world_edit>` + `<story_edit>` 双分区）**，每轮顺手整理整库默认关闭。
- `长期规划` 严格**作者锁定**；下一步剧情保留单条「整段」与旧数据兼容、`nextLast` 绝不自动注入。
- 剧情页摘要条用 `.sjda-mgrbar`（勿用 `.sjda-pfcard`）；`VERSION` 保持 2 空格缩进；全仓纯 LF；`main` 禁推。
