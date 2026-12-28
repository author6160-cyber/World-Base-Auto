# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；停 `v5.3.5`）
- **当前目标**：**v6.0.0「记忆能力补齐 + 精简」**（需求与决策：`_docs/需求-记忆补齐与精简.md`）
- **当前状态**：`P1–P5 已完成；下一阶段 P6 收尾（版本 6.0.0 / README / 经验库 / 全量回归与验收清单）`
- **最近更新**：2026-12-28

## 已完成
- **P1 删特殊系统**：面板 / 导演指令 / 上帝模式 / 世界书 04·05 / 3 支测试；世界书 3 条
- **P2 下一步计划 → 下一步剧情**：删角色/玩家 `下一步计划`（旧值丢弃）；玩家当前动作并入资料编辑页；`sjda_story` + 剧情页签 + 顶部下一步剧情栏；注入 `【下一步剧情 · 本轮引导】`，回复/swipe 落地清空
- **P3 分类提示词 + 停用**：`ext/rules.js` `PROTOCOL_TEMPLATE` / `CAT_DEFAULT_PROMPTS`；`index.js` 按 `sjda_cats` 动态拼 03；引擎/关系闸门、管理员跳过+自定义写法、分类浮层+徽标、模板携带
- **P4 剧情页（B + C）**：`sjda_story` 扩展（scene / events / summaries / autoSum）；管理员 `@ 场景` / `@ 事件`（按字段覆盖、未知在场忽略、≤2 条、重跑先清、楼层 mkey 清理）；注入 `【当前场景】→【剧情纪事】`；大总结 生成/重生成/编辑/清空/看上一版/保留 2 版/≤400 字/stale/自动每 20 轮（默认关）；剧情页四卡
- **P5 整库维护（D）**：
  - 设定页工具栏「维护」→ 浮层（模式 整理 / 修复 / 简化 / 重建；范围 8 类复选：非重建空选=全库，重建必选且禁全选 8 类；追加要求）；按有内容分类逐批调 `orgCallModel`
  - `maintSystemPrompt(mode)` + `maintUserPrompt`（`orgCatalog` + `maintCatText` + 追加要求）；只收 `+ ~ - = - =` 行；`maintModeBlock` 按模式收窄（整理 ~ 仅控制项/禁增删；简化仅 ~；修复允许错分类迁移；重建全开）；`mgrOrgLockBlock` + 引擎 lock/玩家/停用分类照常拦
  - `-` 行干跑校验后进「待删（默认不删，预览勾选才删；未勾选计入 skipN；无实际改动短路不应用）」
  - 预览 diff：`改（字段/控制项 旧→新）` / `＋新增` / `关系变化` / `整理报告`（重名·触发词包含/冗余·悬空关系·无关系条目）/ `跳过`；`canApply`
  - 应用：`sjda_maint_snap` 快照（1 份）→ 重放 doneLines（+勾选 delOps）→ `writeBase` 触发 `weMarkBasis`（新基线清补丁/seal org）→ `o.maint = {mode,cats,at,n,skipN,model,fromTo:{items,chars}}`（`readOps` 带出 `maint`）→ 结果浮层；`maintUndo` 恢复快照→重 mark 基线→删快照与记录；浮层显示上次维护记录 + 撤销
  - 调试入口：`__sjdaMaintPreview(form)` / `__sjdaMaintApply({del})` / `__sjdaMaintUndo()`
  - 测试：`test-v2 §25`（20 项）+ `test-ui-v2 5v`（18 项）；全量 **26 支 1371 项 0 失败**；`_docs/需求-记忆补齐与精简.md` §13 P5 节

## 待实现
- **P6 收尾**：版本 `manifest.json` / 编辑器 `VERSION` → **6.0.0**；README（顶部 + v6.0.0 节：删特殊系统 / 剧情页 / 分类 / 整库维护）、经验库（README 时间线 + 设定 Schema 设计「整库维护」等新节 + 交付清单）、HANDOFF 置空闲；全量回归 + `audit-injection` + `ext/build-ext.mjs --check`；整理酒馆真机验收清单（P1–P5 合并一份）

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
