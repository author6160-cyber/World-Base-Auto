# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-004（v6.10.0）**——输入框 `【剧情：…】` 混写协议 + `自然因果` 小开关 + 仿原生 QR 快捷按钮 + 12 项 P0 高危缺陷全量修复
- **当前状态**：**CHANGES_REQUESTED（T-004 Round 1 验收发现 7 项缺陷，进入 Round 2 修复）**；明细见 `_agents/handoff/review.md`
- **最近更新**：2026-12-30

## 已完成（近期 commit）
- `f4507ea`：T-004（v6.10.0）方案规划完成
- `a93cddc`：T-004 Round 1 开发与自测完成（567 通过 / 0 失败）
- 本轮：Planner Round 1 验收发现 7 项缺陷（含 `normSticky` 未定义崩溃、`weRelDelV2` 漏锁、助手示例键名错误、`mgrRunFloor(force)` 未传 `forcedBase`、停用地理 `place` 边仍丢、3 处漏改及测试缺口）

## 下一步最小动作（Next Action）
1. 切至轻模型 Worker 会话发送「按 review 修复」，逐项修复 `_agents/handoff/review.md` 全部 7 项问题，重建产物并补全回归测试。
2. 推送后切回 Planner 复验（合入 `main` 仍需用户明确解禁，严禁碰 `main`）。

## 已拍板决策与避坑（勿推翻）
- `【剧情：…】` 必落地防打断（可写自己行动、允许扩写他人/环境、第一/第三人称通用）；`自然因果` 默认关小开关且标记内免疫阻力、禁凭空刁难；扩展自带仿原生 QR 快捷按钮（不寄生 `#qr--bar`）；历史用户楼层标记浅克隆剥离；副 API 以 AI 正文落地为准。
- 严禁修改 `books/frag/*.md` / `books/sub/*.md`；`09-panel.css` 禁反引号与反斜杠；全仓纯 LF；严禁对 `dev` force-push；`main` 禁推。
