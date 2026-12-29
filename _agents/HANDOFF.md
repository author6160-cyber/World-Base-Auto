# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：v6.7.0「下一步剧情 · 有序节拍列表」已完成并推送 `dev`，待用户酒馆真机验收；验收通过且用户明确解禁后再合 `main` + 打 tag
- **当前状态**：**待实测**（`VERSION` / `manifest.json` = **6.7.0**；`ext/build-ext.mjs --check`、`books/build.mjs --check` 通过；全量 **26 支 1524 项 0 失败 0 SKIP**：`test-v2` 509、`test-ui-v2` 344、`test-desktop` 199、`test-extension` 68、`test-drift` 54、`test-worldbook` 44、`test-cats` 23；`audit-injection` 正常）
- **最近更新**：2026-12-30

## 本轮已完成（v6.7.0 下一步剧情 · 有序节拍）
- **数据 / 注入**：`sjda_story.next = { text, beats:[{type,text}], at }`（`beats` 为规范源，`text` 按序拼接供旧版 / 页签 / 回退）；`storyNextBeatsNorm` 归一（未知类型→动作、空行丢弃、最多 12 拍、每拍 200 字）；`nextStoryBlock()` 多拍输出 `按 1 → N 的顺序…` + `1. 【类型】…` 编号 + 顺序指令；单条非整段单拍措辞；单条「整段」与旧 `text` 保持原单块措辞不编号；一次性清空同时清 `beats` + `text`；删除无调用的 `setStoryNext`。
- **UI**：剧情页「下一步剧情」从单栏 textarea 改为节拍列表（序号 / 类型下拉 6 种 / 内容 / ↑ ↓ / 删 / ＋添加 / 保存 / 清空）；满 12 拍隐藏添加并提示；草稿 `UI.nextDraft` 为行数组（`syncNextDraftFromDom` 同步，切页 / AI 重绘不丢，保存才落盘）；旧数据只有 `text` 显示为单条「整段」。
- **测试 / 文档**：`test-v2 §36`（13 项：顺序编号 / 顺序指令 / 过期 text 忽略 / 归一截断 / 整段与旧 text 兼容 / AI 回复清空 / 删楼不复活 / swipe / 副 API 模式）；`test-ui-v2 5s` 改写 + 新增 `5ad`（13 项：渲染 / ↑↓ / 增删空行 / 落库注入 / 草稿保留 / 旧数据整段 / 12 拍上限）；README 新增 v6.7.0 节；新增 `_docs/需求-下一步剧情节拍.md`；`经验库/AI提示词与世界书设计.md` 增 §4.6。

## 下一步最小动作（Next Action）
1. 用户在酒馆（TauriTavern 2.5.1 / ST 1.19.1）实测 v6.7.0：剧情页节拍编辑（添加 / 改类型 / ↑ ↓ / 删 / 保存 / 清空）、旧聊天只有 text 的显示为整段；主 AI 是否按 1 → N 顺序写且不照抄标签。
2. 有问题在 `dev` 开新 checkpoint 修；**不要触碰 `main`**。
3. 验收通过且用户明确解禁后：HANDOFF 重置空闲 → 常规 merge `dev` → `main` → 打 `v6.7.0` tag（当前 `main` 停 `v6.1.1` 禁推）。

## 已拍板决策与避坑（勿推翻）
- 用户 2026-12-30 拍板：不采用并列固定字段（会丢交错顺序）；采用**有序节拍列表**（行顺序即正文顺序）；6 种类型（动作 / 神态 / 台词 / 内心想法 / 环境 / 整段）；最多 12 拍、每拍 200 字；单条整段与旧数据保持原单块措辞。
- 草稿必须先把 DOM 同步回草稿（`syncNextDraftFromDom`）再增删移 / 保存；切页 / AI 重绘不丢；保存才落盘。
- `VERSION` / `CAT_DEFS` / `CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`books/build.mjs --check`、全量 `_test/test-*.mjs`（`ST_JSDOM_URL` 指向可用 jsdom）、`audit-injection.mjs`。
