# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：v6.5.1（器物线索联动）已完成并推送 `dev`，待用户酒馆真机验收；验收通过且用户明确解禁后再合 `main` + 打 tag
- **当前状态**：**待实测**（`VERSION` / `manifest.json` = **6.5.1**；`ext/build-ext.mjs --check` 通过；`books/build.mjs --check` 通过；全量 **26 支 1579 项 0 失败 0 SKIP**：`test-v2` 536、`test-ui-v2` 373、`test-desktop` 199、`test-extension` 68、`test-drift` 53、`test-worldbook` 44、`test-cats` 23；`audit-injection` 正常）
- **最近更新**：2026-12-29

## 本轮已完成（v6.5.1 器物线索联动；v6.5.0 已在前序提交）
- **线索内容自动取器物「介绍」**：物品线索关联已有器物后 `text` 可留空；显示 / 副 API 上下文 / AI 策划 / `@ 线索露出` 关键词统一走 `plotClueText(base,c)`（手填优先 → 器物「介绍」→「特殊功能」→ 标题，动态跟随器物修改）；`待建立器物名` 仅选「待建立」时显示；其他类型仍必填。
- **器物条目显示关联事件**：`plotItemLinkedEvents()` 按 `clues[].itemId` 反查；设定页器物卡片与器物编辑页显示「关联事件：事件标题（已结束）」；仅展示不改数据不参与注入。
- **引擎页「＋ 快速关联器物」**：`openClueQuickSheet()` 选事件 + 器物（线索内容可选、留空自动取介绍、关键仅提示）→ `clueQuickOk()` 追加物品线索并 `clueRev+1`；拦截同一事件重复关联同一器物；可撤销。
- **测试 / 版本**：`test-v2 §34`（4 项）+ `test-ui-v2 5ab`（15 项）；全量 **26 支 1579 项 0 失败 0 SKIP**；`VERSION`/`manifest.json` = **6.5.1**；文档 `_docs/修复与增强-器物线索联动.md`；README 已更新。
- **v6.5.0 已完成**：Phase 2.1–2.6 治理 + Phase 3 性能/清理/a11y/守卫/发版；详见 `_docs/需求-剧情引擎v2与全插件优化.md`。

## 下一步最小动作（Next Action）
1. 等用户在酒馆（TauriTavern 2.5.1 / ST 1.19.1）实测 v6.5.1：重点看线索选器物留空内容自动取介绍、器物卡片关联事件、引擎页快速关联器物；同时可复核 v6.5.0 独立导演/留白/上帝模式/维护等。
2. 用户反馈问题 → 在 `dev` 开新 checkpoint 修；**不要触碰 `main`**。
3. 用户验收通过并明确解禁后：HANDOFF 重置空闲 → 常规 merge `dev` → `main` → 打对应版本 tag（当前 `main` 停 `v6.1.1` 禁推）。

## 已拍板决策与避坑（勿推翻）
- 上帝模式：`<user>` 是普通角色，严守 `test-v2 §29C`（零 `【玩家】`/`｜玩家`/`【玩家维护】`、保留防删）。
- `plotSplit: true` 默认拆分独立导演；线索仅最小 `exposed`/`exposedFloor`；后台真相永不进主 AI 简报。
- `VERSION`/`CAT_DEFS`/`CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`books/build.mjs --check`、全量 `_test/test-*.mjs`（`ST_JSDOM_URL` 指向可用 jsdom）、`audit-injection.mjs`。
