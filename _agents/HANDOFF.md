# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：**v6.6.0「移除剧情引擎 → 人物长期规划」已完成并推送 `dev`**，待用户酒馆真机验收；验收通过且用户明确解禁后再合 `main` + 打 tag
- **当前状态**：**待实测**（`VERSION` / `manifest.json` = **6.6.0**；`ext/build-ext.mjs --check`、`books/build.mjs --check` 通过；全量 **26 支 1498 项 0 失败 0 SKIP**：`test-v2` 496、`test-ui-v2` 331、`test-desktop` 199、`test-extension` 68、`test-drift` 54、`test-worldbook` 44、`test-cats` 23；`audit-injection` 正常）
- **最近更新**：2026-12-30

## 本轮已完成（v6.6.0）
- **移除剧情引擎**：删 `script/src/06-plot-engine.js`（事件 / 主角 / 阶段 / 倒计时 / 导演 / 线索 / 快速关联 / 引擎页 / `sjda_plot` 读取）与 04·05·07·10·11·12·13 全部钩子、配置项（`plotSplit`/导演连接/模型）、导出「剧情事件」、调试入口与死 CSS；保留剧情页 `sjda_story` 与设定方向页 `sjda_setgoals`；旧 `sjda_plot` 保留不读。
- **人物长期规划**：`CAT_DEFS` 角色·人物 + 玩家 `PLAYER_FIELDS` 新增可选 `长期规划`（作者锁定，AI 不可改）/ `规划进展`（副 API 只记已发生）；动物不加；桌面编辑器 / 玩家页 / 便携导出导入 / 模板同步。
- **只注入在场 · 软背景 + 时间线护栏**：`04-story-inject.js` `planContextText()` 只取 `scene.present` 人物 + 非上帝模式玩家；不进普通条目正文；块内写明「不是本轮任务、可完全忽略；不得凭空出现 / 瞬移 / 切场 / 跳过时间 / 替玩家决定」；无「本轮推进 / 下一步 / 事件主角」；注入页加「人物长期规划」块。
- **副 API 复用**：管理员同一轮调用内只列**在场**人物 / 玩家规划与当前进展；规则限定只写正文已发生事实、不写打算 / 下一步、不改 `长期规划`；写入走楼层补丁，删楼自动回退；`规划进展` 自动更新只在「副 API 接管」模式生效。
- **测试 / 文档 / 发版**：`test-v2 §35`（15 项）+ `test-ui-v2 5ac`（9 项）；`test-drift` 引擎移除守卫；`audit-injection` F 仅 story + 新增 G 长期规划字符账单；README / `_docs/需求-人物长期规划.md` / 旧引擎文档存档声明 / `经验库/人物长期规划与事件引擎教训.md`（索引 12 篇）。

## 下一步最小动作（Next Action）
1. 用户在酒馆（TauriTavern 2.5.1 / ST 1.19.1）实测 v6.6.0：重点看人物 / 玩家写长期规划 → 在场注入是否柔和、不在场不注入；副 API 接管模式正文推进后 `规划进展` 是否只记已发生；是否仍有抢戏 / 跳时间；剧情页 / 设定方向页正常。
2. 有问题在 `dev` 开新 checkpoint 修；**不要触碰 `main`**。
3. 验收通过且用户明确解禁后：HANDOFF 重置空闲 → 常规 merge `dev` → `main` → 打 `v6.6.0` tag（当前 `main` 停 `v6.1.1` 禁推）。

## 已拍板决策与避坑（勿推翻）
- 用户 2026-12-30 拍板：保留剧情页；人物条目加可选长期规划（玩家可选、动物不加）；复用现有副 API 管理员调用；只注入在场；不能因规划跳时间线 / 刻意出现。
- `PLAYER_AI_FIELDS` 含 `规划进展` 不含 `长期规划`；`weAddV2` / `weUpdV2` / `weUpdV2Player` 对 AI 写 `长期规划` 一律挡下。
- 在场判断必须用完整 `readBase()`（不能用 `activeBase()`，否则触发词未命中的在场人物会漏）。
- `VERSION`/`CAT_DEFS`/`CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`books/build.mjs --check`、全量 `_test/test-*.mjs`（`ST_JSDOM_URL` 指向可用 jsdom）、`audit-injection.mjs`。
