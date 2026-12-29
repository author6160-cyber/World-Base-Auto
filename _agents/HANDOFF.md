# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：v6.6.0「移除剧情引擎 → 人物长期规划」；Stage A（删引擎）已完成，待做 Stage B（长期规划字段 / 只在场的软注入 / 副 API 记录进展 / 测试 / 文档 / 发版）
- **当前状态**：**进行中**（Stage A 完成：`script/src/06-plot-engine.js` 已删；`ext/build-ext.mjs --check` 通过；全量 26 支 **1474 项 0 失败 0 SKIP**：`test-v2` 481、`test-ui-v2` 322、`test-desktop` 199、`test-extension` 68、`test-drift` 54、`test-worldbook` 44）
- **最近更新**：2026-12-30

## Stage A 已完成（删剧情引擎，待 checkpoint）
- 删除 `script/src/06-plot-engine.js`（事件 / 阶段 / 倒计时 / 导演 / 线索 / 快速关联）与构建清单条目；清理 04/05/07/10/11/12/13 钩子、引擎页签、配置页导演选项、导出「剧情事件」、调试入口、引擎相关 CSS。
- 测试：删掉 `test-v2` §27/28/30/32/34 与 §31E、§29 剧情简报断言；删 `test-ui-v2` 5w/5ab；`audit-injection` F 改为仅 story；`test-drift` 加引擎移除守卫（54 项）。
- 保留：剧情页（`sjda_story` 当前场景 / 事件流水 / 大总结 / 下一步剧情）、设定方向页（`sjda_setgoals`）。

## 下一步最小动作（Next Action）
1. Stage B：`01-schema.js` 人物 + `PLAYER_FIELDS` 加 `长期规划`（作者锁定）/ `规划进展`（AI 记已发生）；同步 `桌面编辑器.html` CAT_DEFS 与 `test-desktop`。
2. 注入：`itemRenderLines` / 玩家块不输出这两个字段；`04-story-inject.js` 新增 `planContextText(base)` 只取 `readStory().scene.present` 中的在场人物，按「背景意愿、可忽略」软措辞 + 时间线护栏，接进 `injectCore` 与注入页。
3. 副 API：`10-subapi.js` 管理员 prompt 加「只记录正文已发生的规划进展、不改长期规划、不写下一步/不造戏」；`we*` 引擎挡下 AI 改写 `长期规划`；`规划进展` 允许写。
4. 测试：`test-v2 §35` / `test-ui-v2`（字段表单、仅在场注入、不在场不注入、副 API 只记已发生、长期规划不可被 AI 改写、引擎页已移除）；全量 26 支 0 失败 0 SKIP。
5. 发版：`VERSION='6.6.0'` + `build-ext` + README / `_docs/需求-人物长期规划.md` + `经验库` 记录「事件引擎每轮推进的教训」；HANDOFF 置待实测 → checkpoint（严禁动 main）。

## 已拍板决策与避坑（勿推翻）
- 用户 2026-12-30 拍板：保留剧情页；人物条目加可选「长期规划」（玩家也可选，动物不加）；复用现有副 API 管理员调用（不做独立系统）；**只注入在场角色**；时间线不能因规划跳时间 / 角色不能刻意出现。
- `VERSION`/`CAT_DEFS`/`CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`books/build.mjs --check`、全量 `_test/test-*.mjs`（`ST_JSDOM_URL` 指向可用 jsdom）、`audit-injection.mjs`。
