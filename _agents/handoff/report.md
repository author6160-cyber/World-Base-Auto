# T-007 Execution Report（v6.13.0 · Round 1）

- **Status**: `READY_FOR_REVIEW`
- **Branch**: `dev`（未触碰 `main`）
- **Task**: 人物 & 玩家「技能」字段 + 结构化「秘密（含知晓人）」+ 当前场景在场自动唤醒（`scene.present` + `scene.place`）

## 改动文件清单
- `script/src/00-header.js`：`VERSION` 升至 `6.13.0`。
- `script/src/01-schema.js`：`角色·人物` 在 `衣装` 后新增 `{ k: '技能', t: 'text' }`（动物不加）；`FIELD_ALIAS` 新增 `能力/特长/武功/法术/擅长`；`CAT_DEFAULT_PROMPTS['角色']` 与 `03-写入格式.md` 逐字对齐。
- `script/src/02-store.js`：新增 `normSecrets` / `mergeSecretLists`（非破坏性保留知晓人 ID、排除自身、去重、上限 15），`normItem` 保留 `角色·人物` 秘密，`fieldsSig` 与 `mergeBase` 支持秘密去重合并及 `idMap` 重绑。
- `script/src/03-render-player.js`：`PLAYER_FIELDS`/`PLAYER_AI_FIELDS` 与 `【玩家维护】` 加入 `技能`；`normPlayerItem` 保留玩家秘密；新增 `renderSecretLines` 与 `INFO_BOUNDARY_LINE`，仅在本轮实际注入 ≥1 条秘密时末尾追加 1 行 `【信息边界】`（无秘密零开销）。
- `script/src/04-story-inject.js`：`storySlot` 新增 `sceneWake`（默认 `true`）；新增 `resolveScenePlaceItem` 与 `activeSceneWakeIds`；`activeBase()` 在强注补齐后、跟随唤醒前自动唤醒 `scene.present` 与 `scene.place`（跳过停用/玩家、不占 20 条触发配额、不写 `hits`）。
- `script/src/05-ui-core.js`：新增秘密查看卡/编辑区 UI（`secretsViewHtml`/`secretsEditorHtml`/`readSecretsFromDom`）；人物/玩家表单与资料页接入 `技能` 与秘密；剧情页「当前场景」卡新增 `data-sjda-scenewake="1"` 开关（保持 4 张直接子卡契约）。
- `script/src/07-ui-pages.js`：`injPageHtml()` 展示 `场景在场` 徽标（`.sjda-scenebadge`）。
- `script/src/09-panel.css`：新增 `.sjda-scenebadge`、秘密卡片与知晓人胶囊样式（无反引号/反斜杠）。
- `script/src/10-subapi.js`：`readFormV2`/`saveItemV2` 读写 `secrets`；`mgrSystemPrompt` 补齐 `技能`（含玩家/上帝可改字段）与 `%` 秘密协议说明。
- `script/src/10b-assist.js`：`assistFilterWorldOp` 在 `create`/`edit` 档位放行 `%` 秘密行并执行停用分类/动物/锁定校验。
- `script/src/11-sheets-export.js`：`portableOfBase`/`playerToPortable`/`parseImportEx` 导出导入 `秘密` 并按标题/宏重绑 `knowIds`（未建档保留 `knowNote`）；事件委托绑定 `data-sjda-scenewake`、`data-sjda-secadd`/`data-sjda-secdel` 与 `formDraft.secrets`。
- `script/src/12-we-engine.js`：`weParseLine` 支持 `%`/`％`；新增 `weResolveSecretKnowers` 与 `weSecretOp`（新增、同文合并、`知晓+:` 追加、动物/锁定/停用/删除拦截、确定性 ID 支持删楼回退）并接入 `weApply`。
- `books/frag/03-写入格式.md` & `ext/build-ext.mjs`：同步补充 `%` 秘密行、`技能`/`秘密` 写法与 `extraPrefix['角色']`，重生成全部产物与 `manifest.json`（`6.13.0`）。
- `桌面编辑器.html` & `_test/check-world.mjs`：同步 `技能` 字段、别名与便携 `秘密` 兼容。
- `_test/test-worldbook.mjs` & `_test/test-v2.mjs`：适配 `技能` 加入后的 4 处旧精确字符串断言。
- `_test/test-skill-secret-wake.mjs`：新增纯 Node 专项回归测试（0 `jsdom` 依赖、0 SKIP）。

## 验证结果
- `node ext/build-ext.mjs --check`：通过（`manifest.json` = `6.13.0`，产物 = 源）。
- `node books/build.mjs --check`：通过（3 条，正文 **3043 字** ≤ 7000）。
- `node _test/test-drift.mjs`：**57 通过 / 0 失败**（纯 LF、提示词逐字一致、CSS 括号闭合）。
- `node _test/test-worldbook.mjs`：**44 通过 / 0 失败**。
- `node _test/test-skill-secret-wake.mjs`：**21 通过 / 0 失败（0 SKIP）**。
- `node _test/test-v2.mjs`：**579 通过 / 0 失败**。
- 其余 24 个 `_test/test-*.mjs`：全量跑批均 exit 0 无失败（注：部分 UI 测试在本机无 `jsdom` 环境下按既有设计跳过 DOM 断言）。

## 偏差与禁改核查
- `books/sub/*`、`books/skeleton.json`、`books/entries.json`、`index.js`、`style.css`、`08-maint.js`、`13-templates-boot.js` 均零改动。
- 偏差：无。
