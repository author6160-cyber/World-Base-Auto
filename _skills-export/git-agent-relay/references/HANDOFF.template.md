# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `checkpoint` 提交顺手更新；合回 `{{MAIN_BRANCH}}` 前重置为空闲状态。

- **活跃分支**：`{{WORK_BRANCH}}`（空闲，与 `{{MAIN_BRANCH}}` 同步）
- **当前目标**：无进行中任务
- **当前状态**：`空闲`
- **最近更新**：{{DATE}}

## 已完成（对应 commit）
- 无

## 下一步最小动作（Next Action）
- 等待用户下发下一项开发任务；开工前先运行 `node _agents/scripts/relay.mjs status` 与 `start`。

## 已拍板决策与避坑（勿推翻）
- `{{MAIN_BRANCH}}` 保持保护禁推，日常改动只推 `{{WORK_BRANCH}}`。
