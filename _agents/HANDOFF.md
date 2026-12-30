# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-005（v6.11.0）**——前端 UI 整体优化（现代精致极简，零后台/逻辑/注入改动）+ 可拖拽贴边悬浮球插件入口（`#sjda-fab`）
- **当前状态**：**READY_FOR_REVIEW（T-005 v6.11.0 开发与自测完成，等待重模型 Planner 验收）**；规划书：`_docs/方案-v6.11.0-前端UI整体优化与悬浮球入口.md`；汇报：`_agents/handoff/report.md`
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `8d15a49`：T-005（v6.11.0）前端 UI 整体优化与悬浮球入口规划
- 本轮：Worker 完成 v6.11.0 `09-panel.css` 设计系统重构、展示层 HTML 精修（玩家 KPI 卡/地理引导线/剧情状态条/配置卡/设置卡）、`index.js`+`style.css` 悬浮球 `#sjda-fab`、构建同步及新增回归测试

## 下一步最小动作（Next Action）
1. 重模型 Planner 拉齐 `origin/dev`，阅读 `_agents/handoff/report.md` 与 `git diff --stat` / 关键 diff，执行验收并写回 `_agents/handoff/review.md`。
2. 验收时留意 `report.md` 中如实记录的两处既有 jsdom 测试脚本问题（`test-extension.mjs` 既有【剧情】按钮用例、`test-ui-v2.mjs:2653` 既有 `openP is not defined`），均与本次 v6.11.0 无关。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：**1.A 现代精致极简** + **2.A CSS 深度重构与轻量展示层 HTML 精修** + **3.A 不改 `桌面编辑器.html`** + **新增可拖拽贴边悬浮球 `#sjda-fab`**（保留原魔棒与抽屉入口）。
- 零后台/逻辑/注入红线：严禁改 `01/02/03/04/12/13`、`books/frag/*.md`、`books/sub/*.md`、`桌面编辑器.html` 及 `index.js` 拦截器/隐藏/世界书逻辑；严守玩家页 3 模式纯文本/金钱 KPI 文本正则、剧情页 4 直子 `.sjda-pfcard`、配置页主模式 2 个 `.sjda-mgrpick` 契约。
- `09-panel.css` 禁反引号与反斜杠；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
