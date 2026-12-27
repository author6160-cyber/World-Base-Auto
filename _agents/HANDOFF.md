# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（v5.2.0 优化 5 完成，待酒馆真机复验）
- **当前目标**：v5.2.0 = 主 API 写入 / 副 API 接管 双模式（独立「配置」页）+ 管理员上限 30 + 记录/整理合并 + 方向立即执行 + 账户生命周期 + 当前状态字段
- **当前状态**：`待实测`（**`main` 禁推中**：用户 2026-12-27 21:00 要求；`main` 停 `6c68a4d`，未经解禁不得推送 / 合并 / 打 tag）
- **最近更新**：2026-12-28

## 最近一轮完成（dev 待推送；此前优化 1–4 已在 dev @ faeafec）
- 当前状态（v5.2.0 优化 5，用户 2026-12-28）：`CAT_DEFS` 人物 / 动物末尾 + `PLAYER_FIELDS` 末尾加 `{k:'当前状态', t:'text'}`（补充下面、自建非必填）；`PLAYER_AI_FIELDS` 加、`WE_ALL_FIELD_KEYS` 自动带；`FIELD_ALIAS` 加 `状态 / 当前状况 / 近况 → 当前状态`（仅角色生效）
- 注入与展示：`playerBlockText` pushF 加当前状态；`itemRenderLines` / 表单 / 玩家页 `fld('当前状态')` / 目录 / 便携自动按「补充 → 当前状态 → 关系行」；`playerToPortable / playerFromPortable` 改由 `PLAYER_FIELDS` 循环（防硬编码漂移）；桌面编辑器 CAT_DEFS + 玩家字段（保存 / 文本域 / 渲染 / 导出 / 导入）同步；`check-world` FIELDS + allowF 同步
- 主 AI 提示：`books/frag/03-写入格式.md` 键表加「另有 …、当前状态」+ 维护行「当前状态：此刻处境+下一步打算；变了 ~ 角色｜名｜当前状态:…」（压缩旧冗余保持总字数 **3399 ≤ 3400**）；`recordBlock` 动态规则加「角色处境或下一步打算变了用 ~ 角色｜名｜当前状态:… 覆盖」（536→582）；重建 `books/世界基底-自动-世界书.json` + `ext/rules.js` + `ext/editor.js`
- 副 API 管理员：`mgrSystemPrompt` 加【当前状态（所有角色 · 玩家都适用）】段（定义 / 变化才覆盖 / 不每轮复述 / 新建可空 / 玩家写法）+ 示例 + 任务行；【玩家】可改字段、`【玩家维护】` 尾行、`orgCatalog` 玩家标注同步加 当前状态
- 测试：全量 **28 支 1287 项 0 失败**（test-v2 322 / test-ui-v2 201 / test-desktop 195 / test-worldbook 44 / test-extension 70 / test-drift 37）；新增 §13 当前状态（含别名归一 / 覆盖 / 动态规则）、F7 管理员当前状态（同批写玩家 + 姚曦、删楼回退 lines 4）、UI 人物 / 动物 / 玩家页、桌面 / 便携 / 世界书断言
- 护栏上调（2026-12-28 用户：「只用副 API，主 API 解放了」）：`books/skeleton.json` tokenBudget / budget 3600→**5200**；`test-worldbook` 上限 3400→**5000**；`03` 恢复此前压缩的完整措辞（保留当前状态键表/维护行），现 03 1414 字、5 条共 **3444 字 ≤ 5000**；`books/sub` 与动态规则不变；重建世界书 + `ext/rules.js`
- 文档：README 顶部 + 「v5.2.0 优化」表第 10 行；`_docs/需求-副API维护模式.md`、`_docs/需求-玩家页.md` v2.3、`_docs/优化方案-玩家页.md`、经验库 schema 新节 + README 时间线、HANDOFF

## 下一步最小动作（Next Action）
1. 用户真机复验（TauriTavern 更新 `dev` 并重启）：① 角色 / 玩家编辑表单「补充」下面出现「当前状态」（无必填 *、可空）；② 手动改角色或玩家「当前状态」→ 下一轮注入与正文演绎生效；③ 主模式 / 副模式下 AI 在处境或下一步打算变化时自动 `~ …｜当前状态:…` 覆盖（副模式看反馈页「最近 AI 设定变更」）；④ 顶栏按钮、配置页、账户生命周期、方向立即执行照旧
2. v5.1.0 + v5.2.0 全部真机验收通过后：HANDOFF 置空闲 → 常规 `git merge` `dev → main`（禁强推/rebase）
3. 待定：精简破限预设是否内置（需用户确认内容再分发授权）

## 已拍板决策与避坑（勿推翻）
- `dev` 日常开发，`main` 只收验收版；**`main` 当前禁推（21:00 起），任何改动须用户确认**
- 隐藏保持四层（interceptor + messageFormatter 钩子 + TauriTavern ChatSurface 内容处理器 + 显示层就地清理 / 含前端卡片绝不重绘），不自动写 `extensionSettings.regex`
- 旧 v4/v5 归档分支已删除（仅 tag `v4.4.6` / `v5.0.2`）；`test-drift` §5 守卫
- 整理默认关/手动优先（主模式保留）；副模式职责并入管理员同一批；触发词最短不重叠（`weNormTriggers`）
- 破限片段从 ST 聊天补全预设勾选（不套整份预设、不触发 CHAT_COMPLETION_* 事件）
- 当前状态：补充之后、可空；变化才覆盖、不每轮复述；别名归一仅角色生效
- 世界书常驻护栏 **5000**（`tokenBudget` 5200；现 3444 字）；动态规则 582 字（仅主模式注入）
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `test-drift`；提交前 `node ext/build-ext.mjs`
