# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（进行中：v5.1.0 自动整理 + 破限/预设片段，待真机复验）
- **当前目标**：v5.1.0 整理（副 API，**手动优先**）：标题栏「整理」按钮 → 「整理结果」浮层（变化 + 理由 + 「撤销这次整理」）；自动整理为可选项（默认关）；**破限 / 预设片段**手动勾选（从聊天补全预设逐条列出，取消文风/格式只留破限）
- **当前状态**：`待实测`（**`main` 禁推中**：用户 2026-12-27 21:00 要求先禁止推送 main；`main` 停在 `6c68a4d`（v5.0.0），未经用户明确解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-27

## 本轮完成（v5.1.0，已提交 dev）
- 引擎：`sjda_ops.org`（活跃批次）/ `orgLog`（封存只读）/ `orgState`；重放 = 基线→楼层补丁→整理批次；`WE_ORG_WRITING` 跳过 `weMarkBasis`（不破删楼回退）；`weMarkBasis`/`weAdoptExternal` 封存 `org`，并修 `weAdoptExternal` 改基线未 `writeOps` 落盘的旧缺陷
- 范围（用户拍板）：所有 R1–R8 关系增删改 + 所有条目触发词增删改（**玩家触发词不动、玩家关系可整理**）；条目新字段 `orgLock`（禁止整理，独立于 `lock`）
- 模型：设置「整理模型」= 跟随主 API（当前连接）/ Connection Manager profile + **「模型名」输入框（可空；同 API 配置只换模型，如 flash）**；主 API 路径 `ChatCompletionService.processRequest(payload, {})`（options 为空=不传预设/指令、不触发 `CHAT_COMPLETION_*` 事件），profile 路径 `sendRequest(..., {includePreset:false,includeInstruct:false}, {model}?)`；默认只发 system+user（不套整份主预设/角色卡/聊天历史）；显式模型失败直接报错不回退；`generateRaw` 仅兜底
- **破限 / 预设片段（v5.1.0 增补，用户 21:47）**：设置抽屉「破限 / 预设片段」= 选聊天补全预设（`getPresetManager('openai')` → `getPresetList()` / `getCompletionPresetByName` / `getSelectedPresetName`）+ 逐条列出非 marker 有内容的条目（按 `prompt_order[character_id=100001]` 排序，默认勾选预设启用项，名/role 徽标/内容预览）。用户取消文风/格式只留破限；`sjda_orgcfg.preset / picks` 落盘；发送 = `整理规则(system) → 勾选片段(role 照条目，`substituteParams` 宏替换) → 目录(user)`（profile / generateRaw 兜底同样带，兜底并入 systemPrompt）；批次 model 标「预设片段 N 段（预设名）」；预设找不到退回 2 条消息并标「找不到（未带片段）」
- **触发词最短不重叠（v5.1.0 修，用户 22:14 反馈）**：已有「麦格」又被加了「麦格教授」→ `orgWordContains`：`add` 新词包含已有触发词/本次已收词 → 丢弃（记被跳过）；新词更短被已有长词包含 → 替换长词；`set` 组内互相包含收敛为最短；`orgSystemPrompt` 规则 4 明确「已有麦格不要再加麦格教授；不同称呼 麦格/米勒娃 才各留一个」
- UI：**标题栏「整理」按钮（手动主入口）+「撤销」**；跑完弹「整理结果」浮层（变化+理由+被跳过+可立即撤销）；设置抽屉「自动整理（可选，默认关）」+「破限 / 预设片段」（下拉+片段勾选+「按预设启用状态重选」）；条目表单「禁止整理」+ 卡片「禁整」徽标；便携 `禁整` / 桌面同步 / `check-world` 支持；控制台 `__sjdaOrgNow()` / `__sjdaOrgUndo()`
- 版本号：`VERSION` / `manifest.json` → **5.1.0**（`ext/editor.js` 已重建）
- 测试：全量 **28 支 1198 项 0 失败**（test-v2 264 / test-ui-v2 182 / test-desktop 194 / test-snapshot 19 / test-drift 34 / test-extension 63 等）
- 文档：`README.md` v5.1.0 节、`_docs/需求-自动整理.md`、`经验库/设定Schema与固定关系设计.md` 自动整理节、`经验库/README.md`、`经验库/废案.md` §14 复审注记

## 下一步最小动作（Next Action）
1. 用户真机复验（TauriTavern 更新 `dev` 并重启）：① 设置抽屉「破限 / 预设片段」选聊天补全预设 → 列表逐条出现（默认勾启用项）→ 取消文风/格式只留破限 → 标题栏「整理」→ 模型标注带「预设片段 N 段（预设名）」且原来拒答的模型能返回 JSON；切回「不使用预设片段」恢复 2 条消息；② 设置抽屉「模型名」填轻量模型（如 `gemini-2.5-flash`）→ 结果浮层显示「主 API 同配置 · 模型名」；③ 标题栏「整理」→「整理结果」浮层（变化+理由+被跳过）→「撤销这次整理」立即回退；④ 条目勾「禁止整理」→ 卡片「禁整」→ 再整理不动它及其关系；⑤ 玩家关系可整理、触发词不动；⑥ 整理后 AI 写 `<world_edit>` + 删楼：楼层回退正常、整理结果保留；面板手改后该批显示「已封存不可撤销」
2. 复验通过后：等用户解禁 `main` → 本文件置空闲 → 常规 `git merge` `dev → main`（禁强推 / rebase）
3. 主 API `generateRaw` 与 Connection Manager `sendRequest` 两条路径在 TauriTavern 2.5.1 实测（若报错把 `[自动整理]` 日志发回）

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发，`main` 只收验收版；**`main` 当前禁推（21:00 起），任何改动须用户确认**
- 隐藏保持四层（interceptor + messageFormatter 钩子 + TauriTavern ChatSurface 内容处理器 + 显示层就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 旧 v4/v5 分支已废弃并删除（仅标签 `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫
- 自动整理与废案 §14 不同：低频只读目录、只改关系/触发词、不改内容、可撤销；整理批次不进楼层 patch
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `test-drift`；提交前 `node ext/build-ext.mjs`
