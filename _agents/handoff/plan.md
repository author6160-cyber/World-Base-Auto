# Task T-016: v6.22.0 交易标价自动扣款闭环、时间年龄自动联动与 MVU 共存保护

## 1. Goal（目标）
在 `World-Base-Auto` 现有架构上落地 `v6.22.0`：
1. 闭环「买东西明码标价 → 自动扣款 / 默认账户兜底 → 漏扣提醒」，解决交易不报价格、不扣款问题；
2. 落地「结构化历法时间解析 + 可选 `生日` 字段 + JS 自动上调角色/玩家年龄」，并完美兼容删楼/Swipe/重跑回滚；
3. 强化与自带 MVU（MagVarUpdate）角色卡的共存保护（剥离 `<UpdateVariable>` + 按聊天独立开关 + 无账户自动静默）。

详细设计见：`_docs/方案-v6.22.0-交易自动扣款与时间年龄联动.md`。

## 2. Architecture & Key Decisions（关键决策）
- **真源原则**：严禁手改生成产物 `ext/editor.js` / `ext/rules.js` / `books/世界基底-自动-世界书.json`；只改 `ext/shared.js`、`script/src/*`、`books/frag/03-写入格式.md`、`_test/*`、`manifest.json`、`package.json`、`CHANGELOG.md`，改完必须运行 `npm run build && npm run check`。
- **回滚同构**：副 API `@ 场景` 时间推进触发的自动年龄上调，必须生成标准 `~ 角色｜<title>｜年龄:<nextAge>` 行，经 `weApply` 落盘并合入 `r.done`（进入 `o.patches[key].lines`），从而删楼/Swipe/撤销/`weRebuild` 100% 精确回滚；且必须跳过同批 `r.done` 已显式改过年龄的角色，杜绝重复加岁。
- **不破坏既有契约**：
  - `$ 金钱｜- 已有账户名` 仍为删除账户；只有 2 段简写且含数字且不匹配已有账户名时才按扣款简写走默认账户；
  - 3 段 `$ 金钱｜未知专有账户名｜±金额`（如 `瑞士银行`）仍报错；仅对泛称别名（`默认`/`默认账户`/`钱包`/`账户`/`余额`/`现金`/`支付`/`付款`/`消费`/`主账户`/`随身现金`）走默认账户兜底；
  - `PLAY_TRADE_RULE` 仅当 `readPlayTrade() && playerInjectOn() && hasPlayerAccount(base)` 时才注入，避免空账户测试和注入字数预算受干扰；
  - 同步更新 `CAT_DEFS` / `CAT_DEFAULT_PROMPTS` / `books/frag/03-写入格式.md` / `_test/check-world.mjs`，守住 `test-drift.mjs`。
- **Out of Scope（不做）**：不做外部 MVU 桥接、不做自定义属性/好感度数值状态栏、不改动 `main` 分支。

## 3. Ordered Steps（执行步骤）

1. **`ext/shared.js`**（纯函数导出，零 import，供自动内联与单测直接 import）
   - 新增并导出：
     - `parseCnInt(str)`：阿拉伯数字 + 中文数字（含 `元`=1、`一`~`九十九`、`二〇二六`/`一九九八`、`百`/`千`）。
     - `parseSceneDate(timeStr)`：提取 `{ era, year, month, day }` 或 `null`（兼容公历 `1998年5月12日`/`1998-05-12`/`1998/5/12`/`1998.5.12`/`1998年春` 与中式/架空纪年 `庆历三年五月十二日`/`天元12年3月`/`第3年5月`；纯时钟/无年份天数返回 `null`）。
     - `parseBirthday(bdayStr)`：提取 `{ month, day }` 或 `null`（兼容 `5月12日`/`05-12`/`5/12`/`五月十二`/`1990年5月12日`）。
     - `calcAgeDelta(oldDate, newDate, birthday)`：同 `era` 且前向推进（`0 < yearDiff <= 100`）；有 `birthday` 且新旧均有月/日时统计 `(oldDate, newDate]` 跨生日次数，否则返回 `yearDiff`；倒退/跨纪年/超 100 年返回 `0`。
     - `advanceAgeText(rawAge, delta)`：仅上调纯整数或带 `岁`/`周岁`/`虚岁`/`年` 后缀的年龄并保留原格式；模糊值（`不详`/`三十多岁`/`约20岁`/`17-18岁`）返回 `null`。
     - `detectUnpaidTrade(cleanAiText, appliedLines, defAcctName)`：有 `$ 物品｜+`、无 `$ 金钱`/`$ 负债` 且正文命中消费/购买/标价关键词时返回告警对象，否则 `null`。
     - `stripMvuBlocks(str)`：剥离 `<UpdateVariable\b[^>]*>[\s\S]*?<\/UpdateVariable>`（大小写不敏感）。

2. **Schema 与规则源同步（可选 `生日` 字段）**
   - `script/src/01-schema.js`：`角色·人物` 字段在 `年龄` 后新增 `{ k: '生日', t: 'line' }`；`FIELD_ALIAS` 新增 `'出生日期': '生日', '诞辰': '生日'`；同步 `CAT_DEFAULT_PROMPTS['角色']`（在“另有 …”里加入 `生日、`）。
   - `books/frag/03-写入格式.md`：第 17 行同步在 `角色·人物` 可选字段中加入 `生日、`（使构建出的 `ext/rules.js` `CAT_DEFAULT_PROMPTS` 与 `01-schema.js` 逐字一致）。
   - `_test/check-world.mjs`：同步 `角色·人物` 模板加入 `{ k: '生日', t: 'line' }`（守住 `test-drift.mjs` 校验）。

3. **`script/src/03-render-player.js`**（玩家扩展、默认账户、开关）
   - `PLAYER_FIELDS` 在 `年龄` 后加 `{ k: '生日', t: 'line' }`；`PLAYER_AI_FIELDS` 加 `'生日'`；`playerBlockText` 在 `pushF('性格')` 前增加 `pushF('生日')`（头行 `性别·年龄·种族` 不变）。
   - `normPlayerExt`：`money` 保留并校验可选 `defAcct`（指向不存在账户时清空）；`emptyPlayerExt` 保持兼容。
   - 新增 `hasPlayerAccount(base)`、`resolveDefaultAccount(mny, cur)`。
   - 新增按聊天开关：`PLAY_TRADE_KEY = 'sjda_playtrade'`、`readPlayTrade()`、`writePlayTrade(on)`、`isTradeRuleActive(base)`（默认开，关时存 `JSON.stringify(false)`）。
   - `script/src/11-sheets-export.js`：便携玩家 JSON 导出/导入支持可选 `金钱.默认账户`（按名称互转 `defAcct`，缺省完全兼容）。

4. **`script/src/04-story-inject.js`**（交易规则注入、时间年龄开关与推算、MVU 扫描清洗）
   - `stripWorldEditForScan` 调用 `stripMvuBlocks` 一并剥离 `<UpdateVariable>`。
   - 新增 `PLAY_TRADE_RULE`，在 `playPerspectiveText()` 中当 `isTradeRuleActive(readBase())` 为真时追加（覆盖 player/observer/god 三模式）。
   - 新增按聊天开关：`AUTO_AGE_KEY = 'sjda_autoage'`、`readAutoAge()`、`writeAutoAge(on)`（默认开）。
   - 新增 `buildAutoAgeOps(base, oldTimeStr, newTimeStr, skipSet)`：遍历 `角色` 分类所有 `!it.rel && isItemOn(it) && !it.lock`（含玩家、人物、动物），跳过 `skipSet`（支持匹配 `id` 或 `title`），按 `calcAgeDelta` + `advanceAgeText` 生成标准 `~ 角色｜<title>｜年龄:<nextAge>` 行数组并返回 `{ ops, changes }`。

5. **`script/src/12-we-engine.js`**（`$ 金钱` 兜底 + 主 API 漏扣审计）
   - `wePlayerOp`（`kind === '金钱'`）：
     - 在 `acctOp === '-'` 删除分支前判断 2 段扣款简写（`other.length === 0 && !mny.accounts.some(a => a.name === acctName)` 且 `first` 含数字且能按 `currencyForExpr` + `parseSignedMoney` 解析）；`acctOp === '+'` 且 `other.length === 0` 且含数字时同样按 2 段入账简写处理（不与 `+ 账户名｜币种` 冲突，注意数字账户名极少，可要求 `first` 匹配 `/^[+＋]\s*\d/` 且 `currencyForExpr(mny, first)` 命中）。
     - 3 段普通 `±金额` 精确匹配失败时，若 `acctName` 命中泛称集合 `/^(默认|默认账户|钱包|账户|余额|现金|支付|付款|消费|主账户|随身现金)$/`，通过 `currencyForExpr(mny, expr)` + `resolveDefaultAccount(mny, cur)` 兜底结算并在 `title` 中注明实际扣款账户名。
   - `weSync`（主 API 同步路径）：在应用完本层 `<world_edit>` 后，若 `isTradeRuleActive(st.base)`，对剥离编辑块后的本层 AI 正文运行 `detectUnpaidTrade`，命中则写入反馈 `fbAdd`（`mkey = key`）。

6. **`script/src/10a-subapi-mgr.js`**（副 API 协议、MVU 清洗、自动年龄联动、漏扣审计）
   - `mgrStripEdit(s)` 调用 `stripMvuBlocks` 剥离 `<UpdateVariable>`。
   - `mgrSystemPrompt()` & `mgrUserPrompt()`：补充交易必配扣款规则（支持省略账户名写 `$ 金钱｜-金额` 走默认账户、赊账记 `$ 负债`）、`生日` 填写约定、时间跳跃须把新纪年/日期写入 `@ 场景｜时间:…`。
   - `mgrRunFloor(idx, opts)`：
     - 在处理 `atLines` 前记录 `prevSceneTime = String((readStory().scene || {}).time || '')`；
     - 若 `sceneCh` 为真且新 `nextSceneTime !== prevSceneTime` 且 `readAutoAge()`：
       - 收集 `r.done` 中已改 `年龄` 的角色标题/玩家标记作为 `skipSet`；
       - 调用 `buildAutoAgeOps(work, prevSceneTime, nextSceneTime, skipSet)`；
       - 若生成 `autoAge.ops.length`：调用 `weApply(autoAge.ops, { allowAdd: false, manual: true, base: work, dry: true, layerKey: key, floor: id + 1, fbMkey: key, maxOps: 100, maxNew: 0 })`，将生效项合并进 `r.done`（并置 `r.changed = true`），从而自动写入 `o.patches[key].lines` 并在 `briefs` 记录 `随时间上调 N 位角色年龄`。
     - 在应用完本层后，若 `isTradeRuleActive(work)`，对 `mgrStripEdit(msg.mes)` + `lines` 执行 `detectUnpaidTrade`，命中时推入 `r.skip` 并记录反馈 `fbAdd`（`mkey: key, floor: id + 1`）。

7. **`script/src/05-ui-core.js` & `script/src/11b-panel-events.js`**（UI 开关、默认账户按钮、手动改场景时间触发）
   - `playModeBarHtml()`：增加 `data-sjda-playtrade="1"` 复选框（所有叙事模式均可见）；在玩家金钱账户卡片行中展示「默认」标记或「设为默认」按钮（`data-sjda-mdefacct="<id>"`）。
   - `storySceneCardHtml()`：增加 `data-sjda-autoage="1"` 复选框。
   - `sceneSheetOk()`：保存新场景前捕获 `oldTime`，保存后若 `newTime !== oldTime && readAutoAge()`，调用 `buildAutoAgeOps` 应用到 `base` 并提交（含 `weMarkBasis` 保持与 ops 基线一致）+ `toast` 提示上调人数与角色摘要。
   - `11b-panel-events.js`：绑定 `data-sjda-playtrade`、`data-sjda-autoage`、`data-sjda-mdefacct` 事件并触发 `inject()` + `rerender()`。

8. **版本号、产物构建与单元测试**
   - 将 `script/src/00-header.js` (`VERSION`)、`manifest.json`、`package.json` 同步更新为 `6.22.0`，在 `CHANGELOG.md` 顶部补充 `v6.22.0` 变更说明。
   - 运行 `npm run build` 生成 `ext/editor.js`、`ext/rules.js`、`script/编辑器.src.js`、`books/世界基底-自动-世界书.json`。
   - 新增 `_test/test-trade-age.mjs` 全面覆盖：
     1. 交易写实规则按开关 + 有无账户自适应注入（无账户静默、关闭静默、开启且有账户注入）；
     2. `$ 金钱` 2 段简写扣款/入账、泛称别名兜底、用户指定 `defAcct` 优先级、专有未知账户仍拦截、`$ 金钱｜- 已有账户名` 删除语义不退化；
     3. `detectUnpaidTrade` 命中与不误报（免费拾取/已扣款/已记负债/关闭开关）；
     4. `parseSceneDate` / `parseBirthday` / `calcAgeDelta` / `advanceAgeText`（公历、中文纪年、跨年、跨生日不重复、倒退不减龄、模糊年龄不动、纯时钟不误判）；
     5. 副 API `mgrRunFloor` 场景跨年自动上调玩家+NPC年龄 + 同轮 AI 已改年龄防重复 + **删楼/Swipe/重放 `weRebuild` 年龄精确回滚**；
     6. 手动编辑场景时间触发自动上调年龄；
     7. MVU 共存：`mgrStripEdit` / `stripWorldEditForScan` 剥离 `<UpdateVariable>`、双开关独立关闭互不干扰。

## 4. Verification Commands（验证命令与预期输出）
- `npm run build && npm run check` — 预期：构建零报错，`--check` 全部产物与版本号逐字一致通过。
- `node _test/test-trade-age.mjs` — 预期：新增专项测试全部通过，0 失败。
- `npm run test:strict` — 预期：全量测试（含 `test-drift.mjs`、`test-v2.mjs`、`test-ui-v2.mjs`、`test-trade-age.mjs` 等）0 FAIL、0 SKIP。
- `npm run audit` — 预期：空设定仍为 0 字符，正常有设定注入字数无异常膨胀。

## 5. Acceptance Criteria（验收标准）
- [ ] `npm run build && npm run check` 与 `npm run test:strict` 全部 PASS（0 FAIL / 0 SKIP）。
- [ ] 交易闭环：有账户且开关开启时注入明码标价规则；`$ 金钱` 支持 2 段简写、泛称别名与 `defAcct` 默认账户；漏扣款进入反馈提醒；无账户或关开关时完全静默。
- [ ] 时间与年龄联动：支持公历与中文/架空纪年；支持可选 `生日` 精确跨日与无生日跨年推算；同批 AI 已改年龄不重复加岁；删楼/Swipe/`weRebuild` 精确回滚；模糊年龄与锁定条目不被误改。
- [ ] MVU 共存：`<UpdateVariable>` 在副 API 与扫描路径被剥离；`sjda_playtrade` 与 `sjda_autoage` 按聊天独立可关；未触碰 `stat_data`。
- [ ] 全仓纯 LF，版本号 `6.22.0` 三处一致，`CHANGELOG.md` 已更新；仅提交至 `dev` 分支（严禁触碰 `main`）。

## 6. Escalation / Stop Conditions（熔断条件）
- 遇到以下情况立即置为 `BLOCKED` 并写入 `_agents/handoff/escalation.md`：
  - 同一根因报错连续修复 2 次失败；
  - 发现 `test-v2.mjs` / `test-ui-v2.mjs` 对 `角色` 字段或 `$ 金钱` 报错文案有强耦合冲突且无法在计划范围内兼容；
  - 需要修改计划外模块或新增第三方依赖。
