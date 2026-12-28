# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；停 `v5.3.5`）
- **当前目标**：**v6.0.0「记忆能力补齐 + 精简」**（需求与决策：`_docs/需求-记忆补齐与精简.md`）
- **当前状态**：`P1、P2、P3、P4 已完成；下一阶段 P5 整库维护（整理/修复/简化/按分类重建）`
- **最近更新**：2026-12-28

## 已完成
- **P1 删特殊系统**：面板 / 导演指令 / 上帝模式 / 世界书 04·05 / 3 支测试；世界书 3 条
- **P2 下一步计划 → 下一步剧情**：删角色/玩家 `下一步计划`（旧值丢弃）；玩家当前动作并入资料编辑页；`sjda_story` + 剧情页签 + 顶部下一步剧情栏；注入 `【下一步剧情 · 本轮引导】`，回复/swipe 落地清空
- **P3 分类提示词 + 停用**：`ext/rules.js` `PROTOCOL_TEMPLATE` / `CAT_DEFAULT_PROMPTS`；`index.js` 按 `sjda_cats` 动态拼 03（全启用逐字=原 03）；引擎/关系闸门、管理员跳过+自定义写法、分类浮层+徽标、模板携带；`test-cats` + drift 双源守卫
- **P4 剧情页（B + C）**：
  - `sjda_story` = `{ scene, next, events[], summaries[], autoSum, autoSumAt }`；事件 `{id,floor,mkey,time,place,text,at}`（mkey=weKey 绑楼，`storyPruneDeadEvents` 删楼/编辑/swipe 清理，重跑先 `storyDropFloorKeys`）
  - 注入：`<world_auto>` 内 【玩家】→【当前场景】→【剧情纪事】→ 分类条目（`coreText` 第 4 参 `withStory`；管理员传 false 用独立小节）
  - 管理员 `@ 场景｜时间:…｜地点:…｜在场:…｜备注:…`（按字段覆盖、未知/玩家名忽略进 skip、全不认识不清空原名单）、`@ 事件｜时间｜地点｜事件内容`（≤2 条/轮、时间地点留空取场景、重复忽略）；`mgrExtractBody` 行首加 `@＠`
  - 大总结：手动生成 / 重生成（以更早一版为底）/ 编辑 / 清空 / 看上一版；≤400 字、保留 2 版、引用已删事件显示 stale 提示；自动开关默认关、每 20 轮管理员完成后触发（`autoSumAt` 防重复）；`__sjdaStorySum()` 调试入口
  - 剧情页：下一步剧情 → 当前场景卡（改浮层：在场仅角色·人物多选）→ 大总结卡（追加要求/自动开关）→ 事件流水（最新在上、第 N 楼、已总结折叠、＋记一条）
  - 测试：`test-v2 §24`（29 项）+ `test-ui-v2 5u`（23 项）；全量 **26 支 1333 项 0 失败**

## 待实现（按序）
- **P5 整库维护**：设定页「维护」浮层：整理 / 修复 / 简化（全库或分类）/ 重建（仅按分类）；语义行复用 `weApply` 校验；预览 diff → 确认应用 → 新基线 + `sjda_maint_snap` 快照「撤销这次维护」+ `o.maint` 记录
- **P6 收尾**：版本 `6.0.0`、README / 经验库、需求文档注记、全量回归 + `audit-injection`、酒馆验收清单

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
