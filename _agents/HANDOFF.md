# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：v6.5.0 已完成并推送 `dev`，待用户酒馆真机验收；验收通过且用户明确解禁后再合 `main` + 打 tag
- **当前状态**：**待实测**（`VERSION` / `manifest.json` = **6.5.0**；`ext/build-ext.mjs --check` 通过；`books/build.mjs --check` 通过；全量 **26 支 1560 项 0 失败 0 SKIP**：`test-v2` 532、`test-ui-v2` 358、`test-desktop` 199、`test-extension` 68、`test-drift` 53、`test-worldbook` 44、`test-cats` 23；`audit-injection` 正常）
- **最近更新**：2026-12-29

## 本轮已完成（v6.5.0）
- **Phase 2（2.1–2.6）**：副 API 传输与共享锁 / 上帝模式闭环与玩家金钱 / 注入与 `we*` 引擎 / 面板·反馈·方向·回收站·导出模板 / `index.js`·`style.css`·桌面编辑器治理；`test-v2 §33`（25 项）覆盖 P1 回归；修 `weUpdV2Player` 改名触发词跟随。
- **Phase 3**：`readBaseInfo` 缓存 + `relIndex` WeakMap 缓存 + `coreText` 共用关系索引 + 注入页正文复用 + `consumeWorldEdit` 不再内部 inject/rerender（钩子统一一次）+ `catsOffList` 复用 `readCatsCfg` + `flushOnLeave` 仅待落盘 + `CHAT_CHANGED`/`clearDiag` 重置 `diagInjSig` + `index.js` 指纹缓存前置与流式观察器只处理末条；清理 115 行死 CSS 与 2 个死 handler；补 9 类缺失样式；`role=button tabindex=0` 键盘委托。
- **守卫 / 文档**：`test-drift` 扩至 53 项；`audit-injection` 增玩法模式与 story/plot 字符账单；更新 README；新增 `_docs/需求-剧情引擎v2与全插件优化.md`；方案 §6 更新为完成进度。

## 下一步最小动作（Next Action）
1. 等用户在酒馆（TauriTavern 2.5.1 / ST 1.19.1）实测 v6.5.0：重点看独立导演（`plotSplit` 开/关）、留白与切口轮转、线索露出徽标、上帝模式主角与金钱标题、整库维护取消/并发锁、面板键盘操作。
2. 用户反馈问题 → 在 `dev` 开新 checkpoint 修；**不要触碰 `main`**。
3. 用户验收通过并明确解禁后：HANDOFF 重置空闲 → 常规 merge `dev` → `main` → 打 `v6.5.0` tag（当前 `main` 停 `v6.1.1` 禁推）。

## 已拍板决策与避坑（勿推翻）
- 上帝模式：`<user>` 是普通角色，严守 `test-v2 §29C`（零 `【玩家】`/`｜玩家`/`【玩家维护】`、保留防删）。
- `plotSplit: true` 默认拆分独立导演；线索仅最小 `exposed`/`exposedFloor`；后台真相永不进主 AI 简报。
- `VERSION`/`CAT_DEFS`/`CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`books/build.mjs --check`、全量 `_test/test-*.mjs`（`ST_JSDOM_URL` 指向可用 jsdom）、`audit-injection.mjs`。
