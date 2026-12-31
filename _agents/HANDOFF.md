# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：T-011（v6.17.0）机构 vs 地理防误建四重防线、关系报错标明分类与一键无损迁移
- **当前状态**：**DONE · v6.17.0（T-011 Round 2 复验通过 APPROVED，待用户酒馆 `dev` 分支真机实测）**；`VERSION` / `manifest.json` = **6.17.0**
- **最近更新**：2026-12-31

## 已完成（近期里程碑）
- `b936ba3` → `904e674`：**T-010（v6.16.0）** 用户输入 `【设定：…】` 双端闭环 + `#qr--bar` 双按钮融合（`APPROVED`）
- `181034d` → `d697137` → `8e64c09` → `593edfd`：**T-011（v6.17.0）** 机构 vs 地理防误建四重防线（主/副 API+助手+拆解提示词 + 报错标明双方分类 + `migrateGeoToOrg` 无损迁移与反馈卡「移至势力组织并重试」+ 本地体检 `geo_looks_like_org`；`test-v2` 598/0、`test-ops-tools` 38/0、`test-worldbook` 44/0、`test-drift` 58/0）
- 本轮：Planner Round 2 复验通过（`APPROVED / DONE`）

## 下一步最小动作（Next Action）
1. 用户可在酒馆 `dev` 分支点「更新（Update）」真机实测 v6.17.0：直接在第 29 楼反馈卡点「移至势力组织并重试」即可无损把「霍金斯中学」迁到「势力组织·学校」并自动补建克拉克老师隶属关系；也可点「体检」扫存量误建。
2. 如实测发现小 Bug 或微调可直接找轻模型 Worker 快速直修；如确认稳定需合入 `main`（当前 `main` 禁推），请明确指示解禁后再归零交接单并常规合入。

## 已拍板决策与避坑（勿推翻）
- 红线：全仓纯 LF；绝不放宽 `REL_DEFS.affil`；`books/frag/03-写入格式.md` 禁 ASCII 双引号且与 `01-schema.js` 同源；`09-panel.css` 禁反引号/反斜杠；严禁对 `dev` force-push；`main` 禁推。
