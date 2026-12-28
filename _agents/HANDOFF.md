# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`v5.3.0`；**`main` 当前禁推**，停 `8976ef5` @ `v5.2.0`）
- **当前目标**：**状态页（当前动作 / 内心想法 / 下一步计划）v5.3.0 —— 已实现，待用户酒馆真机验收**
- **当前状态**：`待实测`（`main` 未经用户明确解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-28

## 本轮完成（v5.3.0，dev）
- Schema：角色（人物 / 动物）末尾 `补充 → 当前动作 → 内心想法 → 下一步计划`；玩家 `补充 → 当前动作 → 下一步计划`（**无内心想法**）；全非必填；`PLAYER_AI_FIELDS` 去 `当前状态` 加 `当前动作`
- 权限（引擎挡）：`weUpdV2` / `weAddV2` / `weUpdV2Player` 拦「下一步计划」；玩家写「内心想法」挡；`FIELD_ALIAS` 旧键 `当前状态 / 状态 / 当前状况 / 近况 → 当前动作`；`normItem / normPlayerItem` 读归一回退旧键；旧 patch 行重放落 `当前动作`
- UI：玩家页头部「当前状态」按钮 → 玩家状态页浮层（两格）；角色卡片「改」右邻「状态」按钮 → 角色状态页浮层（三格）；`openStateSheet / stateSheetOk` 复用 `openSheet`，保存走 `writeBase → inject → rerender`；玩家身份表单去掉旧格、保存资料保留状态两格
- 提示词：`books/frag/03` 键表 + 两行维护；主模式动态规则 2 处；`mgrSystemPrompt`（规则 5 / 玩家段 / 【当前状态（角色 · 玩家）】段 / 示例 / 字段表标注）；`mgrUserPrompt` 任务行；`orgCatalog`；`【玩家维护】` 尾行
- 护栏：`tokenBudget` 5200 → **7200**，世界书 3679 字（≤ 7000）；`桌面编辑器.html` 6 处同步；版本 `manifest.json` / 编辑器 `VERSION` = 5.3.0
- 测试：全量 **28 支 1312 项 0 失败**；`node ext/build-ext.mjs --check` 通过
- 文档：`_docs/需求-状态页.md`（§12 实现记录）、README 顶部 + v5.3.0 节、`经验库/设定Schema与固定关系设计.md`「状态页」节、`经验库/README.md` 时间线、旧需求文档加 v5.3.0 变更注记

## 下一步最小动作（Next Action）
1. 用户酒馆真机验收 `dev` v5.3.0：角色卡片「状态」/ 玩家页「当前状态」浮层；填「下一步计划」后主 AI 或管理员尝试写入应被挡；旧聊天 `当前状态` 内容应出现在「当前动作」
2. 验收通过 + 用户明确允许 → HANDOFF 置空闲 → 常规 merge `dev → main`（禁强推）→ 打 tag `v5.3.0`；未解禁前只留在 `dev`

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发、`main` 只收验收版；**`main` 当前禁推**（用户 2026-12-28 07:53 恢复）——未经明确解禁不得推送 / 合并 / 打 tag
- 状态页：`下一步计划` **仅作者手填**（AI 写整行挡下）；玩家无「内心想法」；`当前动作 / 内心想法` 可被 AI 覆盖作者手写；旧「当前状态」只作别名兼容
- 隐藏保持四层（interceptor + messageFormatter 钩子 + TauriTavern ChatSurface 内容处理器 + 显示层就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 整理默认关 / 手动优先（主模式保留）；副模式职责并入管理员同一批；触发词最短不重叠（`weNormTriggers`）
- 破限片段从 ST 聊天补全预设勾选（不套整份预设、不触发 CHAT_COMPLETION_* 事件）
- 旧 v4/v5 归档分支已删除（仅 tag `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫；v5.0.0 已存档 tag `v5.0.0`
- 世界书常驻护栏 7000（`tokenBudget` 7200；现 3679 字）；动态规则 617 字（仅主模式注入）
- 本机 `core.autocrlf=false`（文件保持 LF）：编辑后跑 `test-drift`；提交前 `node ext/build-ext.mjs`
- 推送方案见 `_docs/GitHub推送方案.md`：`relay.mjs checkpoint` 自动 push 会报 schannel `CRYPT_E_NO_REVOCATION_CHECK`（本地提交已成功），补推用 `git -c http.version=HTTP/1.1 -c http.sslBackend=schannel -c http.schannelCheckRevoke=false push origin HEAD:dev`（两项 schannel 参数必须成对；代理/直连诊断见文档）
