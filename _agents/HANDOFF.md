# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；停 `v5.3.5`）
- **当前目标**：**v6.0.0「记忆能力补齐 + 精简」**（需求与决策：`_docs/需求-记忆补齐与精简.md`）
- **当前状态**：`P1、P2、P3 已完成；下一阶段 P4 剧情页（场景 + 事件流水 + 大总结）`
- **最近更新**：2026-12-28

## 已完成
- **P1 删特殊系统**：删面板/导演指令/上帝模式/世界书 04·05/3 支测试；世界书 3 条
- **P2 下一步计划 → 下一步剧情**：删角色/玩家 `下一步计划`（旧值丢弃）；玩家当前动作并入资料编辑页；角色状态页两格；`sjda_story`（scene/next/events/summaries）+ 剧情页签 + 顶部下一步剧情栏；注入 `【下一步剧情 · 本轮引导】`，回复/swipe 落地清空
- **P3 分类提示词 + 停用**：
  - `ext/rules.js` 导出 `PROTOCOL_TEMPLATE`（03 文本 + 8 类键行/写法行）、`PROTOCOL_FILE`、`CAT_DEFAULT_PROMPTS`
  - `index.js`：`normCatsMap` / `buildProtocolText`（全启用无改写=原 03 逐字；停用删键行+写法行；自定义提示词替换整段）；`ruleContentForMode` 主模式按 chatMetadata `sjda_cats` 动态拼 03（副模式仍 books/sub）
  - 编辑器：`CAT_DEFAULT_PROMPTS`（与 rules.js 双源一致，test-drift 守）；`readCatsCfg/writeCatsCfg/isCatOff/catPromptOverride/applyCatsRuntime`（调 `__sjdaExtApplyMode` 刷新）；设定页工具栏「分类」浮层（8 行：开关 / 提示词 / 恢复默认 / 字数）；分类头「已停用」徽标；聊天切换/模板套用刷新
  - 引擎闸门：`weApply` 对停用分类 `+ ~ -` 挡下；`=` / `- =` 关系任一端停用也挡；作者面板手动不受限
  - 管理员：`mgrSchemaText` 跳过停用类、追加自定义写法；规则写明「已停用分类」；`orgCatalog` 标注「分类已停用」；管理员写停用类进未生效记录
  - 模板：`sjda_cats` 随设定模板保存 / 套用 / 归一（`tplUpsert` / `tplNormLib` / `tplUse` / `applyTemplateIfEmpty` / 替换模板）
  - 测试：新增 `test-cats`（23 项：协议拼装 / 引擎 / 管理员）；test-drift 加双源一致；ui-v2 5t（10 项）；persona-template §5；全量 **26 支 1284 项 0 失败**

## 待实现（按序）
- **P4 剧情页（B+C）**：场景卡（时间/地点/在场角色/备注）+ 管理员 `@ 场景` / `@ 事件` 行 + 事件绑 mkey（删楼清）+ 大总结（手动 + 自动每 20 轮默认关）+ 注入 `【当前场景】`/`【剧情纪事】`
- **P5 整库维护**：整理/修复/简化/重建（仅按分类）、预览 diff、新基线 + 维护前快照「撤销这次维护」
- **P6 收尾**：版本 `6.0.0`、README/经验库、全量回归、酒馆验收清单

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
