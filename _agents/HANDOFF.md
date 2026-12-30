# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-004（v6.10.0）**——输入框 `【剧情：…】` 混写协议 + `自然因果` 小开关 + 仿原生 QR 快捷按钮 + 12 项 P0 高危缺陷全量修复
- **当前状态**：**READY_FOR_REVIEW（T-004 Round 1 开发与自测完成，待 Planner 验收）**；汇报见 `_agents/handoff/report.md`，方案见 `_docs/方案-v6.10.0-剧情标记自然因果与P0缺陷修复.md`
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `0230a73`：T-002（v6.9.0）开场白保护与副 API 设定共创助手复验通过
- `2dfe7af`：正向回退 T-003 长篇蓝图，恢复至 v6.9.0 基线
- `f4507ea`：T-004（v6.10.0）规划方案定稿
- 本轮：完成 T-004（v6.10.0）全部实现、构建同步与 `test-v2.mjs`（567/0）+ `test-drift.mjs`（55/0）验证

## 下一步最小动作（Next Action）
1. 切回重模型 Planner 会话发送「验收」，核查 `_agents/handoff/report.md` 与 `git diff`（注意本 VM 未装 `jsdom`，有 `jsdom` 的环境可补跑 `test-extension.mjs` 与 `test-ui-v2.mjs`）。
2. 验收通过后由用户决定何时合入 `main`（严禁未经解禁碰 `main`）。

## 已拍板决策与避坑（勿推翻）
- `【剧情：…】` 为必落地防打断导演标记（可写自己行动、允许扩写他人/环境、第一/第三人称通用）；`自然因果` 做成玩家页默认关闭小开关且标记内免疫阻力、禁凭空刁难；扩展自带仿原生 QR 快捷按钮（不寄生 `#qr--bar`）；历史用户楼层标记在拦截器浅克隆剥离；副 API 以 AI 正文落地为准。
- 严禁修改 `books/frag/*.md` / `books/sub/*.md`；`09-panel.css` 禁反引号与反斜杠；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
