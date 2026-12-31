# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-010（v6.16.0）用户输入 `【设定：…】` 主/副 API 双端闭环与原生快速回复栏 `#qr--bar` 融合
- **当前状态**：**DONE · v6.16.0（T-010 Round 2 复验通过 APPROVED，待用户酒馆 `dev` 分支真机实测）**；`VERSION` / `manifest.json` = **6.16.0**
- **最近更新**：2026-12-31

## 已完成（近期里程碑）
- `2ee3a50` → `a8da71f`：三期演进（v6.13.0–v6.15.0，T-007/T-008/T-009）全线收官（`APPROVED`）
- `b936ba3` → `62aa2e6` → `c883103` → `3f52a1d`：**T-010（v6.16.0）** 新增用户输入 `【设定：…】`（多行/多块/嵌套括号解析 + 主 API 即时生效与空设定冷启动 + 副 API 方案 A 权威直通区 + 历史剥离防丢/封存基线保险）并将 `【剧情】`/`【设定】` 双按钮组融入原生 `#qr--bar`（含 `MutationObserver` 自愈与降级；`test-extension` 113/0、`test-v2` 587/0、`test-drift` 58/0）
- 本轮：Planner Round 2 复验通过（`APPROVED / DONE`）

## 下一步最小动作（Next Action）
1. 用户可在酒馆 `dev` 分支点「更新（Update）」真机实测 v6.16.0：原生快速回复栏内 `【剧情】`/`【设定】` 同排融合与切换聊天自愈、多行混写 `【设定：…】` 在主 AI 演绎与副 API 忠实落库效果。
2. 如实测发现小 Bug 或样式/文案微调，可直接找轻模型 Worker 快速直修；如确认稳定需合入 `main`（当前 `main` 禁推），请明确指示解禁后再归零交接单并常规合入。

## 已拍板决策与避坑（勿推翻）
- 红线：全仓纯 LF；`chatMetadata.sjda_ops` 为 JSON 字符串（扩展层必兼容 `string`/`object`）；`09-panel.css` 禁反引号/反斜杠；严禁对 `dev` force-push；`main` 禁推。
