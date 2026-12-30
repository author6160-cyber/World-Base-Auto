# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：v6.7.1「审计修复 + 玩家/观察模式提示词增强」已完成并推送 `dev`，待用户酒馆真机验收；验收通过且用户明确解禁后再合 `main` + 打 tag
- **当前状态**：**待实测**（`VERSION` / `manifest.json` = **6.7.1**；`ext/build-ext.mjs --check`、`books/build.mjs --check` 通过；全量 **26 支 1534 项 0 失败 0 SKIP**：`test-v2` 514、`test-ui-v2` 347、`test-desktop` 199、`test-extension` 69、`test-drift` 54、`test-worldbook` 44、`test-cats` 24；`audit-injection` 正常）
- **最近更新**：2026-12-30

## 本轮已完成（v6.7.1 审计修复 + 玩家/观察模式增强）
- **叙事视角增强**：玩家模式充分展开用户输入并保持积极参与（不限于 1–2 句，守住实质后果决定与无心理独白边界）；观察模式有独立意志、主动推进日常与对话取舍（仅保留不可逆重大抉择红线）；同步更新面板描述与注释。
- **核心与边界修复**：`teardownExtension` 先 `stopChatObserver()` 再清状态；`buildProtocolText` 动态保留 `关联：` / `解除：` 行（停用单分类不再误删通用语法）；`planContextText` / `mgrPlanContextText` 尊重 `playerInjectOn()` 且按上帝模式微调措辞；`mgrPlanContextText` 扫描本轮 AI 正文补入新出场有规划人物（避免当轮漏记 `规划进展`）；`weFieldListHint` 对 AI 隐藏作者锁定的 `长期规划`（导入校验 `includeAuthorOnly` 保留）；`fieldsText` 增 `skipKeys` 让「常驻大户」排除规划字段；节拍类型下拉切换即时更新 `placeholder`；清理 `剧情简报` / `.sjda-focusbadge` / `剧情事件` 旧残留。
- **测试 / 文档**：`test-extension` 校验 `disconnect()`、`test-cats` 校验停用关系行、`test-v2 §29/§35` 与 `test-ui-v2 5ac/5ad` 新增回归、`test-drift` 改守 `.sjda-nextbeat`；`README.md` 增 v6.7.1 节。
- **技能与导出包（本轮）**：安装 `_agents/skills/dual-model-handoff/`；重构通用单 Agent（兼容双聊天）版 `_agents/skills/git-agent-relay/`（含内置 `relay.mjs` 的 `init` / 配置 / `.ai-handoff/` 护栏）并同步升级 `_agents/scripts/relay.mjs` 与 `_agents/PROTOCOL.md` 共存说明；新增根目录 `_skills-export/`（两技能 + `project-template/_agents/` + `README.md`），并同步至云端个人技能库。

## 下一步最小动作（Next Action）
1. 用户在酒馆（TauriTavern 2.5.1 / ST 1.19.1）实测 v6.7.1：玩家模式参与度、观察模式自主性、长期规划在开关关闭/新角色入场时的表现、停用分类后的协议、有序节拍切「整段」提示。
2. 有问题在 `dev` 开新 checkpoint 修；**不要触碰 `main`**。
3. 验收通过且用户明确解禁后：HANDOFF 重置空闲 → 常规 merge `dev` → `main` → 打 `v6.7.1` tag（当前 `main` 停 `v6.1.1` 禁推）。

## 已拍板决策与避坑（勿推翻）
- `长期规划` 严格**作者锁定**（主 AI / 副 API 禁写，只更新 `规划进展`），防止副 API 覆盖作者手写规划。
- 下一步剧情维持有序节拍列表（行顺序即正文顺序，6 种类型，最多 12 拍 × 200 字，单条整段与旧数据保持原单块措辞）。
- `VERSION` / `CAT_DEFS` / `CAT_DEFAULT_PROMPTS` 保持 2 空格缩进；`books/frag/*.md` 禁 ASCII `"`；全仓纯 LF；`main` 禁推。
- 校验：`node ext/build-ext.mjs --check`、`books/build.mjs --check`、全量 `_test/test-*.mjs`（`ST_JSDOM_URL` 指向可用 jsdom）、`audit-injection.mjs`。
