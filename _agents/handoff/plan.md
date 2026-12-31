# Task T-007: 人物「技能」+「秘密（含知晓人）」与「当前场景自动唤醒」（v6.13.0）

> 完整归档方案与三期总路线图（T-007 / T-008 / T-009）见：`_docs/方案-v6.13.0-人物技能秘密与场景在场唤醒.md`。

## 1. Goal（目标）
在 `dev` 分支落地 **v6.13.0**（三期演进的第一期，先夯实 Schema 与注入底座）：
1. **人物 & 玩家「技能」字段**：纯文字事实能力/专长/境界字段（无游戏化数值），仅限 `角色·人物` 与 `玩家`（`角色·动物` 不加且写入拦截），主/副 AI 与作者均可维护。
2. **人物 & 玩家「秘密（含知晓人）」**：结构化秘密数组 `it.secrets`（每条含内容 + 关联知晓人 `knowIds` + 未建档备注 `knowNote`），注入时自动解析实时名字并按需追加 1 行「信息边界」防全知透视护栏；支持 `<world_edit>` `%` 秘密行（新增秘密 / `知晓+:` 追加知晓人，走楼层补丁删楼自动回退，禁 AI 删秘密）；支持便携导入导出与跨聊重绑。
3. **当前场景自动唤醒（#1）**：`activeBase()` 自动唤醒 `sjda_story.scene.present`（在场人物）与 `sjda_story.scene.place`（当前地理条目及祖先链），不占 20 条触发配额，支持在剧情页「当前场景」卡片一键开关（默认开），注入页标 `场景在场` 徽标。

## 2. Architecture & Key Contracts（硬性契约与红线）
- **严禁修改的文件（Out of Scope）**：
  - `books/sub/*.md`、`books/skeleton.json`、`books/entries.json`
  - `index.js`、`style.css`、`script/src/08-maint.js`、`script/src/13-templates-boot.js`
  - **严禁触碰 `main` 分支**；严禁 `git push --force`。
- **关键契约（务必逐条遵守）**：
  1. **「技能」字段落位与拦截**：
     - 放在 `衣装` 之后、`爱好` 之前（确保 `爱好 → 习惯 → 性癖` 顺序连续不被破坏），类型 `{ k: '技能', t: 'text' }`，非必填；
     - `FIELD_ALIAS` 新增 `'能力': '技能', '特长': '技能', '武功': '技能', '法术': '技能', '擅长': '技能'`；
     - `PLAYER_FIELDS` 与 `PLAYER_AI_FIELDS` 同步加入 `'技能'`；`角色·动物` **无** `技能` 字段（写入按「字段不在模板里」挡下）。
  2. **「秘密」数据结构与防透视边界**：
     - 仅限 `角色·人物` 与 `玩家` 顶层属性 `it.secrets = [{ id, text, knowIds, knowNote }]`（上限 15 条/人，内容 ≤200 字，备注 ≤60 字；空数组不写该键）；
     - `normSecrets(raw, selfId)` 非破坏性归一（去重、排自身 `selfId`，**绝不因知晓人暂不在当前 base 而读时丢弃 ID**）；
     - 注入渲染：无有效存活知晓人且无 `knowNote` → `秘密：<内容>（知晓人：仅本人；其余角色不知情）`；有知晓人 → `秘密：<内容>（知晓人：本人、A、B；未列角色不知情）`；
     - **按需总护栏**：仅当本轮 `coreText` 实际注入了 ≥ 1 条秘密时，在 `<world_auto>` 末尾追加 1 行 `【信息边界】标有「知晓人」的秘密仅所列对象知情；未列在场角色严禁凭空识破、借机试探或脱口而出，除非正文自然发生揭露。`（无秘密时零字符开销）；
     - **严禁**任何阶段 / 倒计时 / 揭晓门槛 / 催促暴露的提示词。
  3. **`%` 秘密行协议（`12-we-engine.js`）**：
     - 语法：`% 角色名｜秘密内容｜知晓:人1,人2`（新建或合并同文本知晓人；`知晓:` 省略或写 `仅本人`/`无` = 仅本人）；`% 角色名｜秘密关键词或原文｜知晓+:新知晓人1,新知晓人2`（匹配已有秘密追加知晓人）；
     - 动物写入 / `it.lock === true` / 分类「角色」停用 → 全部挡下进反馈；禁止 AI 删除秘密；未建档知晓人名字自动落入 `knowNote` 去重；进入楼层补丁，删楼 / 编辑 / swipe 自动回退。
  4. **当前场景自动唤醒（`04-story-inject.js`）**：
     - `sjda_story` 新增 `sceneWake`（默认 `true`，仅 `false` 时落盘）；剧情页「当前场景」卡片保持 `[data-sjda-story] > .sjda-pfcard` **4 个直接子元素**契约不变，在卡内新增 `input[type="checkbox"][data-sjda-scenewake="1"]`；
     - `activeBase()` 在强注补齐之后、跟随关系唤醒之前执行场景唤醒（跳过停用条目、跳过玩家、不占 20 条触发配额、不写 `hits`）；`resolveScenePlaceItem(base, placeText)` 精确路径优先 → 唯一标题次之 → 路径末段唯一匹配，并自然享受后续地理祖先链补齐。
  5. **世界书 & 防漂移守卫**：
     - 同步修改 `books/frag/03-写入格式.md`、`ext/build-ext.mjs`（`extraPrefix['角色']` 追加 `'- 技能：'` 与 `'- 秘密：'`）、`script/src/01-schema.js`（`CAT_DEFAULT_PROMPTS['角色']` 逐字对齐 `ext/rules.js`）；
     - 世界书 3 条总字数保持 ≤ 7000（建议控制在 ~3100 字以内）；
     - `script/src/09-panel.css` **严禁反引号（`` ` ``）或反斜杠（`\`）**，所有 `{}` 与 `@media` 闭合；全仓纯 LF。

## 3. Ordered Steps（执行步骤）

1. **版本递增与 Schema / 规则真源更新（`00-header.js`、`01-schema.js`、`books/frag/03-写入格式.md`、`ext/build-ext.mjs`）**
   - `00-header.js`：`VERSION` 升至 `'6.13.0'`。
   - `01-schema.js`：`CAT_DEFS` 角色·人物在 `衣装` 后加 `{ k: '技能', t: 'text' }`（动物不加）；`FIELD_ALIAS` 加技能别名；同步更新 `CAT_DEFAULT_PROMPTS['角色']`。
   - `books/frag/03-写入格式.md`：头部格式列表加 `% 角色名｜秘密内容｜知晓:人1,人2（追加知晓人用 知晓+:人名）`；角色键行人物加 `技能`、注明动物没有技能和性癖；新增 `- 技能：` 与 `- 秘密：` 写法行（保持简短，控字数）。
   - `ext/build-ext.mjs`：`extraPrefix['角色']` 同步加入 `'- 技能：'`、 `'- 秘密：'`。

2. **存储归一、渲染与信息边界注入（`02-store.js`、`03-render-player.js`）**
   - `02-store.js`：实现 `normSecretItem` / `normSecrets(raw, selfId)`（支持 `id/text/knowIds/knowNote`、去重排自身、上限 15）；`normItem` 对 `角色·人物` 保留非空 `secrets`；`mergeBase` 对合并的人物/玩家去重合并 `secrets`（含 `knowIds` / `knowNote`）。
   - `03-render-player.js`：`PLAYER_FIELDS`（`衣装` 后）与 `PLAYER_AI_FIELDS` 加入 `技能`；`normPlayerItem` 保留非空 `secrets`；新增 `renderSecretLines(it, full)`；`itemRenderLines` 与 `playerBlockText`（`pushF('技能')` 在 `衣装` 后）调用 `renderSecretLines` 渲染秘密；`【玩家维护】` 行加入 `技能`；`coreText` 检测本轮是否有任何条目/玩家渲染了秘密，仅在为真时末尾追加 1 行 `【信息边界】…`。

3. **当前场景自动唤醒（`04-story-inject.js`、`07-ui-pages.js`）**
   - `04-story-inject.js`：`storySlot` 支持 `sceneWake`（默认 `true`）；实现 `resolveScenePlaceItem(base, placeText)` 与 `activeSceneWakeIds(base)`；在 `activeBase()` 强注补齐后、跟随唤醒前并入在场人物与当前地理条目（不占 20 条触发配额、不写 `hits`）。
   - `07-ui-pages.js`：`injPageHtml()` 结合 `activeSceneWakeIds(base)` 为场景唤醒条目渲染 `场景在场` 徽标（`.sjda-scenebadge`）。

4. **`<world_edit>` `%` 秘密行引擎、副 API 与共创助手兼容（`12-we-engine.js`、`10-subapi.js`、`10b-assist.js`）**
   - `12-we-engine.js`：`weParseLine` 新增 `op: 'secret'`（识别 `% ` 前缀）；`weApply` 新增秘密处理分支（定位人物/玩家、拦停用分类/动物/锁定、解析 `知晓:` 与 `知晓+:`、匹配存活人物或玩家 ID、未建档名归入 `knowNote`、幂等合并或追加知晓人、禁止删除）；确认 `weScanKV` / `weUpdV2Player` 自动支持 `技能`。
   - `10-subapi.js`：`mgrSystemPrompt` 补齐 `技能`（含玩家可改字段、动物无技能）与 `%` 秘密行说明（严禁编造、只在正文明确揭示秘密或有人明确得知秘密时写 `%`）；`mgrTieredBaseContext` / 活跃人物上下文附带已有秘密简表（供副 API 准确使用 `知晓+:` 追加而不重复建条）。
   - `10b-assist.js`：`assistFilterWorldOp` 在 `create`/`edit` 档位放行 `%` 秘密行并执行同等 `lock`/停用分类/动物校验（`read` 档拦截）。

5. **面板 UI、事件委托、便携导出导入与样式（`05-ui-core.js`、`11-sheets-export.js`、`09-panel.css`）**
   - `05-ui-core.js`：
     - 人物编辑表单与玩家编辑页：展示 `技能` 文本框；新增「秘密（含知晓人）」列表编辑区（内容输入 + 已有 `角色·人物`/玩家多选知晓人 + 未建档知晓方备注 + 删 + `＋ 添加一条秘密`；切换二级到「动物」隐藏；纳入 `formDraft`）；
     - 人物只读卡片与玩家资料页：展示 `技能` 与紧凑秘密卡片（内容 + 知晓人胶囊，空则省略）；
     - 剧情页「当前场景」卡片：新增 `data-sjda-scenewake="1"` 勾选开关（不改变 `[data-sjda-story] > .sjda-pfcard` 4 卡结构）。
   - `11-sheets-export.js`：
     - `portableOfBase` / `playerToPortable` 导出非空 `秘密`（知晓人转标题/宏）；`parseImportEx` / `playerFromPortable` 导入并按标题重绑 `knowIds`（找不到留 `knowNote`）；
     - 绑定秘密行增/删/知晓人勾选、草稿收集与保存逻辑，绑定 `data-sjda-scenewake` 切换（写 `sceneWake` + `inject()` + `rerender()`）。
   - `09-panel.css`：新增秘密编辑块、知晓人标签选择胶囊、`.sjda-scenebadge` 样式（**严禁反引号与反斜杠**）。

6. **桌面编辑器、体检器、构建与全量回归（`桌面编辑器.html`、`_test/check-world.mjs`、测试）**
   - `桌面编辑器.html`：同步 `CAT_DEFS` 角色·人物 `技能`（衣装后）、玩家表单与便携导入导出 `技能` + 透传保留 `秘密`。
   - `_test/check-world.mjs`：`FIELDS['角色']['人物']` 与玩家 `allowF` 加入 `技能`；兼容便携 `秘密` 字段不误报。
   - 运行 `node ext/build-ext.mjs` 与 `node books/build.mjs` 同步产物与 `manifest.json`（`6.13.0`）。
   - 适配 `_test/test-worldbook.mjs` 与 `_test/test-desktop.mjs` 对字段顺序/角色规则的新断言；新增专项测试 `_test/test-skill-secret-wake.mjs` 覆盖：
     - 人物 & 玩家 `技能` CRUD、别名归一、动物写技能拦截、注入顺序；
     - 人物 & 玩家 `secrets` 归一、防透视渲染（仅本人 vs 多知晓人 + 备注）、无秘密零护栏 / 有秘密追加 1 行 `【信息边界】`、`%` 新增与 `知晓+:` 追加、动物/锁定拦截、删楼回退、便携导出导入重绑、合并去重；
     - 场景在场自动唤醒：`scene.present` 唤醒非触发人物、`scene.place` 唤醒地理条目及祖先链、级联随身器物隐式跟随、不占 20 条触发配额、停用条目不唤醒、`sceneWake=false` 关闭恢复旧行为、注入页 `场景在场` 徽标。

## 4. Verification Commands（验证命令与预期输出）
- `node ext/build-ext.mjs --check` — 产物与源码一致，`manifest.json` = `6.13.0`，退出码 0。
- `node books/build.mjs --check` — 世界书产物一致，退出码 0。
- `node _test/test-drift.mjs` — 0 失败（纯 LF、`CAT_DEFAULT_PROMPTS` 与 `ext/rules.js` 逐字一致、CSS 闭合且无反引号/反斜杠）。
- `node _test/test-worldbook.mjs` — 0 失败，世界书 3 条总字数 ≤ 7000。
- `node _test/test-skill-secret-wake.mjs` — 新增专项回归全部通过，0 失败 0 SKIP。
- `for f in _test/test-*.mjs; do node "$f" || exit 1; done` — 全仓测试 **0 失败 0 SKIP**。

## 5. Acceptance Criteria（验收标准）
- [ ] `角色·人物` 与 `玩家` 支持可选 `技能` 字段（`衣装` 后、`爱好` 前），`角色·动物` 写 `技能` 被拦截；别名 `能力/特长/武功/法术/擅长` 正确归一。
- [ ] `角色·人物` 与 `玩家` 支持多条结构化 `秘密`（内容 + 关联知晓人多选 + 未建档备注）；注入带明确知晓人标注，仅当存在秘密注入时末尾追加 1 行 `【信息边界】` 护栏，无秘密零开销。
- [ ] `<world_edit>` 支持 `%` 秘密行（新增秘密 / `知晓+:` 追加知晓人），遵守锁定/动物/停用分类拦截，且删楼/编辑/swipe 100% 无损回退；共创助手 `create`/`edit` 档位与便携导入导出完整支持。
- [ ] 当前场景 `scene.present` 与 `scene.place`（含地理祖先链）在 `activeBase()` 中自动唤醒（默认开、剧情页可开关、不占 20 条触发配额、停用不唤醒），注入页显示 `场景在场` 徽标。
- [ ] 桌面编辑器与 `check-world.mjs` 同步兼容；严禁修改文件 `git diff` 为零；构建校验、世界书校验、漂移测试与全量测试全部 0 失败通过。

## 6. Escalation / Stop Conditions（熔断条件）
- 同一根因报错连续修复 2 次仍失败；
- 需要修改禁止清单内的文件或引入第三方依赖；
- `test-ui-v2.mjs` 或 `test-v2.mjs` 出现与 `sceneWake` 默认开启冲突的隐性既有断言且无法通过最小适配解决时，暂停上报 Planner 裁决。
