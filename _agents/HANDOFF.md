# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`v5.3.1`；**`main` 当前禁推**，停 `8976ef5` @ `v5.2.0`）
- **当前目标**：**v5.3.0 状态页 + v5.3.1 器物隐式跟随与注入配额 —— 已实现，待用户酒馆真机验收**
- **当前状态**：`待实测`（`main` 未经用户明确解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-28

## 本轮完成（v5.3.1，dev）
- **器物隐式跟随**：器物 + 未停用 + 有触发词 + 有 `归属` 关系边（R3，归属端为**普通人物、非玩家**）→ 该人物本轮注入时自动跟随（不用勾「跟随关系」，AI 不判断）；只一跳、不连锁；主人不在场不注入；动物/宠物不做
- **手动跟随保留**，与隐式跟随**共享 7 条/轮**（`WOKE_MAX` 3 → 7）、按关系条目顺序先到先得；**玩家不算跟随唤醒端点**（归属玩家的器物不自动跟随；挂玩家边上的 follow 不因玩家常驻被唤醒；玩家写物品名走触发词）
- **配额**：`MAX_INJECT_HIT` 12 → **20**；跟随 **7 条独立配额、不占 20**（唤醒不再扣 `left`）；常驻 / 地理祖先 / 历史连带不变
- **UI / 桌面**：`SIZE_WARN` 建议上限 3000 → **5000**；器物卡（有归属 + 有触发词）显示「跟随」徽标（`title` 注明器物归属自动跟随）；表单跟随文案「最多 7 条 + 器物归属自动跟随（归属玩家不自动跟随）」；桌面 `implicitFollowOwnerD` / `badgesHtml` / `followRowD` 同步；提示词不改
- **测试**：全量 **28 支 1328 项 0 失败**（v2 342 / ui 217 / desktop 199 / trigger 30 / worldbook 45 / drift 37）；`ext/build-ext.mjs --check` 通过；版本 `manifest.json` / 编辑器 `VERSION` = **5.3.1**
- **文档**：`_docs/需求-跟随.md`、README v5.3.1 节、经验库「器物隐式跟随与注入配额」节 + 时间线（v5.3.0 状态页：`_docs/需求-状态页.md`）

## 下一步最小动作（Next Action）
1. 用户酒馆真机验收 `dev` v5.3.1：器物加 `归属` 关系 + 触发词（不勾跟随）→ 主人在场时器物是否跟着进；归属玩家的器物不跟随；一次 20 触发 + 7 跟随能否都进；注入页建议上限显示 5000
2. 验收通过 + 用户明确允许 → HANDOFF 置空闲 → 常规 merge `dev → main`（禁强推）→ 打 tag `v5.3.1`（含 v5.3.0 状态页）；未解禁前只留在 `dev`

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发、`main` 只收验收版；**`main` 当前禁推**（用户 2026-12-28 07:53 恢复）——未经明确解禁不得推送 / 合并 / 打 tag
- 状态页：`下一步计划` 仅作者手填（AI 写整行挡下）；玩家无「内心想法」；`当前动作 / 内心想法` 可被 AI 覆盖手写；旧「当前状态」只作别名兼容
- 跟随：只做器物·归属（非玩家）；跟随 7 条独立于触发 20 条；`SIZE_WARN` 5000 只提示不截断；世界书护栏 7000 / `tokenBudget` 7200（现 3679 字）不变
- 隐藏保持四层（interceptor + messageFormatter + ChatSurface 内容处理器 + 就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 整理默认关 / 手动优先；副模式职责并入管理员同一批；触发词最短不重叠；破限片段从 ST 预设勾选
- 旧 v4/v5 归档分支已删除（仅 tag `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫；v5.0.0 已存档 tag `v5.0.0`
- 本机 `core.autocrlf=false`（LF）：编辑后跑 `test-drift`；提交前 `node ext/build-ext.mjs`
- 推送方案见 `_docs/GitHub推送方案.md`：`relay.mjs checkpoint` 自动 push 报 schannel 错（本地提交已成功）；补推 `GCM_INTERACTIVE=never git -c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false push origin HEAD:dev`（两参数必须成对）
