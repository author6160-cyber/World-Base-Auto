# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；停 `v5.3.5`）
- **当前目标**：**v6.0.0「记忆能力补齐 + 精简」**（需求与决策：`_docs/需求-记忆补齐与精简.md`；统一验收：`_docs/验收-v6.0.0.md`）
- **当前状态**：**空闲 · v6.0.0 已完成（P1–P6 全绿），待用户酒馆统一验收**
- **最近更新**：2026-12-28

## v6.0.0 已完成（dev）
- **P1 删特殊系统**：面板 / 导演指令 / 上帝模式 / 世界书 04·05 / 3 支测试；内置规则 3 条 2773 字
- **P2 下一步计划 → 下一步剧情**：删角色/玩家 `下一步计划`（旧值丢弃）；玩家当前动作并入资料编辑页；`sjda_story.next` + 剧情页顶部栏；回复/swipe 落地清空
- **P3 分类提示词 + 停用**：03 按 8 类分段（全启用逐字=原 03）；`sjda_cats`；停用提示词不注入 + 引擎/关系闸门；管理员字段表跳过 + 作者补充写法；分类浮层 + 徽标；模板携带
- **P4 剧情页**：`sjda_story` 扩 scene / events / summaries / autoSum；管理员 `@ 场景` / `@ 事件`（按字段覆盖、未知在场忽略、≤2 条、重跑先清、mkey 绑楼清理）；注入 `【当前场景】→【剧情纪事】`；大总结 生成/重生成/编辑/清空/看上一版/2 版/≤400 字/stale/自动每 20 轮默认关；剧情页四卡
- **P5 整库维护**：设定页「维护」→ 整理 / 修复 / 简化（全库或分类）/ 重建（按分类，禁全选 8 类）；按分类分批调副 API；只收 `+ ~ - = - =` 并按模式收窄；待删默认不删需勾选；预览 diff + 整理报告 + 跳过；应用 = 新基线（清楼层补丁）+ `sjda_maint_snap` 快照 + `o.maint`；撤销这次维护
- **P6 收尾**：版本 `manifest.json` / `VERSION` = **6.0.0**；README（顶部 + v6.0.0 节 + 注入槽 / 共存 / 构建测试 / 已知限制）；经验库 README 时间线 + 设置 Schema「v6.0.0」节 + 常配生态插件更新；需求文档 §13（P1–P6）；`_docs/验收-v6.0.0.md`

## 验证
- 全量 **26 支 1371 项 0 失败**（`test-v2` 425 / `test-ui-v2` 300 / `test-desktop` 198 / `test-worldbook` 43 / `test-drift` 31 / `test-cats` 23 等）
- `node ext/build-ext.mjs --check` 通过；`node _test/audit-injection.mjs` 正常（加载 v6.0.0）
- 世界书 3 条 2773 字 ≤ 7000（`tokenBudget` 7200）

## 下一步（等用户）
1. 酒馆真机按 `_docs/验收-v6.0.0.md` 统一验收 v6.0.0（分支选 `dev`）
2. 验收通过 + 用户明确解禁后：`git checkout main && git merge --ff-only dev` → 打附注 tag `v6.0.0` → 推 `main` 与 tag（`main` 之后仍保持禁推）

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
