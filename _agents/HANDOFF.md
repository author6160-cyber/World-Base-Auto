# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（空闲，与 main 同步）
- **当前目标**：无（v4.0.15 已真机验证通过，`dev` 已合入 `main` 成为新的稳定版）
- **当前状态**：`空闲`
- **最近更新**：2026-12-27

## 已完成
- v4.0.0–v4.0.15（固定 8 类 + Schema + 地理树 + 固定关系 R1–R8 + 写入协议 v2 + 桌面编辑器 + 位置按地理树归并 + 地理位置可空）已全部合入 `main`；`dev` 与 `main` 同一提交
- 旧 `main`（v3.2.0 纯安装壳 + 接力规范，`5c9040b`）已归档 tag `v3.2.0-legacy-main`
- 细节见提交历史与 `经验库/`（`设定Schema与固定关系设计.md` 收录到 v4.0.15）

## 下一步最小动作（Next Action）
- 无待办。下一轮需求在 `dev` 开工：先 `node _agents/scripts/relay.mjs status`（必要时 `relay.mjs start dev`）
- 若 `dev` 上完成新需求并真机验收：本文件重置为空闲 → 常规 merge `dev → main`（严禁强推 / rebase）

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发 / 酒馆实测，`main` 只收验收后的稳定版；合回 `main` 前先把本文件重置为空闲
- 旧版本封存用 annotated tag（如 `v3.2.0-legacy-main` / `v4.4.6` / `v5.0.2`）；根目录不放 AGENTS/CLAUDE/HANDOFF（统一放 `_agents/`）
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `_test/test-drift.mjs`；提交前 `node ext/build-ext.mjs` 重建 ext
