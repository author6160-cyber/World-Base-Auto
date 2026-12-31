# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**T-010（v6.16.0）** 用户输入新增 `【设定：…】`（多行支持 + 主/副 API 权威直通闭环 + 防丢剥离保险）并将 `【剧情】`/`【设定】` 双按钮融入原生快速回复栏 `#qr--bar`
- **当前状态**：**READY_FOR_REVIEW · T-010（Round 1，待重模型 Planner 验收）**；版本 `6.16.0`
- **最近更新**：2026-12-31

## 已完成（关键里程碑）
- `2ee3a50` → `a8da71f`：三期演进（v6.13.0–v6.15.0，T-007/T-008/T-009）全线验收通过（`APPROVED`）
- `b936ba3`：Planner 完成 T-010 方案归档与执行任务单（`_agents/handoff/plan.md`）
- 本轮：Worker 完成 T-010（v6.16.0）全部代码实现、构建产物同步与回归测试（见 `_agents/handoff/report.md`）

## 下一步最小动作（Next Action）
1. 重模型 Planner 拉齐 `origin/dev`，阅读 `_agents/handoff/report.md` 与 `git diff`，逐条核对 `_agents/handoff/plan.md` 验收标准并写入 `_agents/handoff/review.md`。
2. 备注：`_test/test-ui-v2.mjs:2652` 存在既有未定义 `openP()`（与 T-010 无关，未动）。

## 已拍板决策与避坑（勿推翻）
- 副 API 落库采用**方案 A**（忠实结构化落库、不擅自脑补，缺必填写「不详」，除非作者明示“其余自补”）；`【设定：…】` 与 `【剧情：…】` 均原生支持多行、多块与嵌套括号。
- 历史 `【设定：…】` 剥离须先校验对应 AI 楼层已成功落库（`sjda_ops.patches[key]` 存在且 `!p.worldOff`）；`【剧情】` 与 `【设定】` 双按钮优先嵌入可见 `#qr--bar` 同排并挂轻量自愈 Observer。
- 红线：全仓纯 LF；不动世界书 `books/` 与禁止清单文件；严禁对 `dev` force-push；`main` 禁推。
