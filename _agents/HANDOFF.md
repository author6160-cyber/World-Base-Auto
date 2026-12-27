# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（空闲，与 main 同步）
- **当前目标**：无（v5.0.0 已真机验收通过，`dev` 已合入 `main` 成为新的稳定版）
- **当前状态**：`空闲`（**`main` 禁推中**：用户 2026-12-27 21:00 重新要求「先禁止推送 main」；`main` 停在 `6c68a4d`，未经用户明确解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-27

## 已完成
- v5.0.0（玩家页 + 隐藏层修复 + AI 写入保护 + 改名跟随 + 无关系分类隐藏跟随关系）已合入 `main`；`dev` 与 `main` 同一提交
- 上一稳定版 `v4.0.15`（`355b8a3`）已存档 tag `v4.0.15`；旧 `main`（v3.2.0 纯安装壳 + 接力规范，`5c9040b`）存档 tag `v3.2.0-legacy-main`
- 细节见提交历史、`_docs/优化方案-玩家页.md` §12 与 `经验库/`（玩家页 / 设定 Schema / ST 三方分工含 TauriTavern ChatSurface 四层隐藏）

## 下一步最小动作（Next Action）
- 无待办。下一轮需求在 `dev` 开工：先 `node _agents/scripts/relay.mjs status`（必要时 `relay.mjs start dev`）
- 若 `dev` 上完成新需求并真机验收：本文件重置为空闲 → **先等用户解禁 `main`** → 常规 merge `dev → main`（严禁强推 / rebase）
- 版本号：编辑器 `VERSION` 与 `manifest.json` 已随 v5.0.0 升为 **5.0.0**（`ext/editor.js` 经 `node ext/build-ext.mjs` 重建）

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发 / 酒馆实测，`main` 只收验收后的稳定版；合回 `main` 前先把本文件重置为空闲；**`main` 任何改动须用户明确确认**；**用户 2026-12-27 21:00 重新禁止推送 `main`（当前禁推中，`main` = `6c68a4d`）**
- 隐藏保持四层（interceptor + messageFormatter 钩子 + TauriTavern ChatSurface 内容处理器 + 显示层就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 旧 v4/v5 分支已废弃且已删除（仅标签 `v4.4.6` / `v5.0.2` 保留）；`test-drift` §5 守卫该声明不被删
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `_test/test-drift.mjs`；提交前 `node ext/build-ext.mjs` 重建 ext
