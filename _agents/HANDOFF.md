# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（空闲，与 main 同步 @ v5.2.0）
- **当前目标**：（空闲，无进行中任务）
- **当前状态**：`空闲`
- **最近更新**：2026-12-28

## 本轮已发布（v5.2.0，2026-12-28）
- 内容：v5.1.0 整理（副 API 手动优先）→ v5.2.0 副 API 接管设定维护（主 / 副双模式 + 独立「配置」页 + 管理员每轮 30 行 / 记录 + 整理合并 + 方向「立即执行」 + 账户生命周期 + 玩家维护提示）；后续优化：顶栏触控放大 / 配置单选卡片 / 最近变更卡移到反馈页 / 禁整文案；角色·玩家「当前状态」字段；常驻世界书护栏 3400→**5000**（`tokenBudget` 3600→**5200**；5 条现 **3506 字**）；「衣装」扩为所有角色（人物 外貌 后 / 动物 种族 后）
- 测试：全量 **28 支 1296 项 0 失败**（test-v2 328 / test-ui-v2 202 / test-desktop 196 / test-worldbook 45 / test-extension 70 / test-drift 37）；`node ext/build-ext.mjs --check` 产物 = 源；世界书 3506 ≤ 5000
- 发布动作（2026-12-28，用户明确允许推送 main）：旧 `main`（`6c68a4d`，v5.0.0 时代）打附注 tag **`v5.0.0`**；`dev` 快进合入 `main`（不改写历史）；新 `main` 打附注 tag **`v5.2.0`**；`dev` 与 `main` 同步；`VERSION` / `manifest.json` = 5.2.0

## 下一步最小动作（Next Action）
1. 无进行中任务。后续新需求从 `dev` 开始（先 `node _agents/scripts/relay.mjs status` 同步；当前 `dev` 与 `main` 均在 v5.2.0）

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发、`main` 只收验收版；**`main` 任何改动仍需用户明确确认**（2026-12-28 已获准发布 v5.2.0）
- 隐藏保持四层（interceptor + messageFormatter 钩子 + TauriTavern ChatSurface 内容处理器 + 显示层就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 旧 v4/v5 归档分支已删除（仅 tag `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫；v5.0.0 已存档 tag `v5.0.0`
- 整理默认关 / 手动优先（主模式保留）；副模式职责并入管理员同一批；触发词最短不重叠（`weNormTriggers`）
- 破限片段从 ST 聊天补全预设勾选（不套整份预设、不触发 CHAT_COMPLETION_* 事件）
- 当前状态 / 衣装：角色（人物 / 动物）+ 玩家可空字段；当前状态在 补充 后；衣装在人物 外貌 后 / 动物 种族 后；别名归一仅角色生效
- 世界书常驻护栏 5000（`tokenBudget` 5200；现 3506 字）；动态规则 582 字（仅主模式注入）
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `test-drift`；提交前 `node ext/build-ext.mjs`
