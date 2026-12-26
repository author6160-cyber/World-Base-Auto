# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（空闲，与 main 同步）
- **当前目标**：暂无进行中任务
- **当前状态**：`空闲`
- **最近更新**：2026-12-26（Antigravity）

## 已完成（对应 commit）
- （暂无）

## 下一步最小动作（Next Action）
1. 接到新任务时先运行 `node _agents/scripts/relay.mjs start dev` 切换并同步 `dev` 分支
2. 更新本文件顶部「当前目标 / 当前状态」后再动代码

## 已拍板决策与避坑（勿推翻）
- 根目录不放置 `AGENTS.md` / `HANDOFF.md` / `CLAUDE.md`，统一收敛在 `_agents/`
- `agent/AGENTS.md` 仅管 `agent/` 世界观生成流程，与 `_agents/PROTOCOL.md` 互不冲突
- 固定使用 `dev` 作为日常开发与酒馆实测分支；确认稳定后以常规 Merge 合入 `main`，严禁对 `dev` 强推改写历史
