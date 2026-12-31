# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**T-011（v6.17.0）** 机构 vs 地理防误建四重防线、关系报错标明分类与反馈卡/体检一键无损迁移
- **当前状态**：**READY_FOR_REVIEW · T-011（Round 1，待重模型 Planner 验收）**；版本 `6.17.0`
- **最近更新**：2026-12-31

## 已完成（近期里程碑）
- `b936ba3` → `904e674`：T-010（v6.16.0）全线验收通过（`APPROVED / DONE`）
- `181034d`：Planner 完成 T-011 方案归档与执行任务单（`_agents/handoff/plan.md`）
- 本轮：Worker 完成 T-011（v6.17.0）四重防线全部代码实现、世界书与扩展构建同步及回归测试（`test-v2` 596/0、`test-ops-tools` 38/0、`test-worldbook` 44/0、`test-cats` 24/0、`test-drift` 58/0、`test-extension` 113/0）

## 下一步最小动作（Next Action）
1. 重模型 Planner 拉齐 `origin/dev`，阅读 `_agents/handoff/report.md` 与 `git diff`，逐条核对 `_agents/handoff/plan.md` 验收标准并写入 `_agents/handoff/review.md`。

## 已拍板决策与避坑（勿推翻）
- 绝不放宽 `REL_DEFS.affil`；`books/frag/03-写入格式.md` 严禁 ASCII 双引号且与 `01-schema.js` `CAT_DEFAULT_PROMPTS` 严格同源。
- 迁移留快照可撤销、地理子节点上提、原上级转 `位置` 边、不兼容旧边进回收站；红线：全仓纯 LF、严禁对 `dev` force-push、`main` 禁推。
