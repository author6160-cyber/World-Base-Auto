# Task T-016 Worker 执行汇报（v6.22.0）

- **状态**：`READY_FOR_REVIEW`（第 1 轮开发与自测完成）
- **分支**：`dev`（未触碰 `main`）
- **版本号**：`6.22.0`（`00-header.js` / `manifest.json` / `package.json` 三处一致，`CHANGELOG.md` 已更新）

## 改动文件清单
- `ext/shared.js`：新增导出 `stripMvuBlocks`、`parseCnInt`、`parseSceneDate`、`parseBirthday`、`calcAgeDelta`、`advanceAgeText`、`detectUnpaidTrade`；`stripWorldEditForScan` 内部前置调用 `stripMvuBlocks`；修复 `DATE_NUM_RE` 使 `元` 仅作为独立年份 1 匹配（避免 `天元12年` 误判）。
- `script/src/01-schema.js`：`角色·人物` 增加可选 `{ k: '生日', t: 'line' }`；`FIELD_ALIAS` 增加 `出生日期`/`诞辰` → `生日`；同步 `CAT_DEFAULT_PROMPTS['角色']`。
- `books/frag/03-写入格式.md`、`ext/rules.js`、`books/世界基底-自动-世界书.json`：同步 `角色·人物` 可选字段 `生日、`（构建生成）。
- `script/src/03-render-player.js`：`PLAYER_FIELDS`/`PLAYER_AI_FIELDS`/`playerBlockText` 增加 `生日`；`normPlayerExt` 保留并校验 `money.defAcct`；新增 `PLAY_TRADE_KEY`、`readPlayTrade`、`writePlayTrade`、`hasPlayerAccount`、`resolveDefaultAccount`、`isTradeRuleActive`。
- `script/src/11-sheets-export.js`：便携玩家 JSON 导出/导入支持可选 `金钱.默认账户`（按账户名互转 `defAcct`）。
- `script/src/04-story-inject.js`：新增 `PLAY_TRADE_RULE`（`isTradeRuleActive(readBase())` 为真时追加到 `playPerspectiveText`）；新增 `AUTO_AGE_KEY`、`readAutoAge`、`writeAutoAge`、`buildAutoAgeOps`。
- `script/src/12-we-engine.js`：`wePlayerOp`（`金钱`）支持 2 段扣款/入账简写与泛称别名兜底到 `resolveDefaultAccount`（删账户同时清理 `defAcct`；专有未知账户仍拦截）；主 API 路径应用后运行 `detectUnpaidTrade` 并 `r.skip.push` 记入反馈。
- `script/src/10a-subapi-mgr.js`：`mgrStripEdit` 调用 `stripMvuBlocks`；`mgrSystemPrompt` / `mgrUserPrompt` 补全交易配对、赊账负债、`生日` 与跨年时间约定；`mgrRunFloor` 在 `@ 场景` 时间推进时调 `buildAutoAgeOps`（跳过本轮 AI 已改年龄角色）并合入 `r.done` 写入 `o.patches[key].lines` 保证精确回滚，同时运行 `detectUnpaidTrade`。
- `script/src/05-ui-core.js` & `script/src/11b-panel-events.js`：新增 `data-sjda-playtrade`、`data-sjda-autoage` 复选框及 `data-sjda-mdefacct` 默认账户按钮（`playerAcctSetDefault`）；`sceneSheetOk` 手动改场景时间联动 `buildAutoAgeOps`。
- `script/src/00-header.js`、`manifest.json`、`package.json`、`CHANGELOG.md`：同步升级 `6.22.0` 并补变更日志。
- `ext/editor.js`、`script/编辑器.src.js`：`npm run build` 自动生成。
- `_test/check-world.mjs`、`_test/test-worldbook.mjs`、`_test/test-ui-v2.mjs`：同步 `角色·人物` 可选 `生日` 字段断言。
- `_test/test-trade-age.mjs`：新增专项回归（42 断言覆盖纯函数、规则注入、默认账户与 2 段/别名兜底、漏扣审计、副 API 跨年防重、删楼精确回滚、手动改时间、MVU 剥离与双开关独立）。

## 验证结果摘要
- `npm run build && npm run check`：PASS（全部产物 = 源，版本号 `6.22.0` 三处一致）
- `npm run audit`：PASS（空设定 0 字符，动态规则与视角块字数正常）
- `npm run test:strict`（含 `jsdom`）：31 PASS / 0 SKIP / 1 FAIL（`test-ui-v2.mjs` 字段顺序快照缺 `生日`），修复后单独复跑 `node _test/test-ui-v2.mjs`：**374 通过 / 0 失败**
- `node _test/test-trade-age.mjs`：**42 通过 / 0 失败**
- 全量合计：**32/32 套件通过，1721/1721 断言通过，0 SKIP**

## 偏差说明
- 主/副 API 漏扣款审计未调用不存在的 `fbAdd`，改为复用仓库现有 `r.skip.push({ raw, why })` 机制自动去重落盘 `sjda_feedback`。
- `ext/shared.js` 的 `DATE_NUM_RE` 调整为将 `元` 独立成选项，避免 `天元12年` 被误解析为 `era='天', year=112`。
- 未提交 `npm install` 生成的未跟踪 `package-lock.json`（已删除）。
