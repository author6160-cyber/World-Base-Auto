# Review: T-016 (Round 1)

- **Verdict**: CHANGES_REQUESTED

## Checked Criteria
- [x] `npm run build && npm run check` 与版本号 `6.22.0` 三处一致、`CHANGELOG.md` 已更新、纯 LF。
- [x] `$ 金钱` 2 段简写、泛称别名兜底、`defAcct` 优先、删除账户与专有未知账户拦截契约完整。
- [x] 副 API 自动年龄上调生成标准 `~ 角色｜名｜年龄:新值` 写入 `o.patches[key].lines`，防重复加岁且删楼回滚同构。
- [x] `<UpdateVariable>` 在 `mgrStripEdit` 与 `stripWorldEditForScan` 已剥离，未触碰 `stat_data`。
- [ ] UI 双开关（`data-sjda-playtrade` / `data-sjda-autoage`）事件绑定缺失，页面点击无效。
- [ ] 主/副 API 漏扣款告警在计算 `nSkip` 后才推入 `r.skip`，导致 `skipN` 与 toast 漏计。
- [ ] `parseSceneDate` 纪年前缀过贪婪，`detectUnpaidTrade` 裸字 `块`/`元` 造成高频误报。

## Issues & Required Fixes
1. **`script/src/11b-panel-events.js:206-225`** — `05-ui-core.js:1470` 渲染的 `data-sjda-playtrade` 与 `05-ui-core.js:2006` 渲染的 `data-sjda-autoage` 未绑定 `change` 监听，面板点击复选框完全无响应 → 在 `11b-panel-events.js` 紧邻 `data-sjda-playcausal` / `data-sjda-scenewake` 处补充两者的 `change` 处理（分别调用 `writePlayTrade(!!t.checked)` + `inject()` + `rerender()` 与 `writeAutoAge(!!t.checked)` + `rerender()`），并在 `_test/test-ui-v2.mjs` 补测实际触发 `change` 事件后落盘与注入状态生效。
2. **`script/src/10a-subapi-mgr.js:1002-1017` & `script/src/12-we-engine.js:2008-2023`** — 两处均先计算 `const nSkip = r.skip.length;`，之后才执行 `detectUnpaidTrade` 并 `r.skip.push(...)`，导致 `o.last.skipN`、`o.mgrLast.skipN`、诊断日志 `sk` 与 toast 提示均少算 1 条（仅漏扣告警时显示跳过 0 条） → 将 `detectUnpaidTrade` 移至计算 `nSkip` 之前（或 push 后重算 `nSkip = r.skip.length`），并在 `_test/test-trade-age.mjs` 补测主/副 API 漏扣审计的 `skipN >= 1` 与 `sjda_feedback` 落盘。
3. **`ext/shared.js:295-357`** — `SCENE_YM_RE` 前缀 `([\u4e00-\u9fa5]{1,6}?)` 过贪婪，把 `"时间到了1998年5月12日"` / `"今年2026年3月"` 解析成 `era: '时间到了'` / `'今年'`，导致与纯公历 `"1999年5月12日"`（`era: 'AD'`）因 `era` 不一致而静默跳过年龄上调 → 修正 `parseSceneDate`：4 位公历年（`1000..2999`）除非前缀明确带纪年尾字（如 `历`/`纪`/`元` 且非 `公元/公历/西历/现代`），统一归一为 `'AD'`；同时排除常见时间前置语（如 `时间/到了/今年/明年/去年/次年/当年/如今/现在/转眼/此时/目前`）被误当纪年；并在 `_test/test-trade-age.mjs` 补测上述带前置语的跨年用例。
4. **`ext/shared.js:424`** — `TRADE_KEYWORD_RE` 包含裸字 `元` 与 `块`，导致非交易的 `"捡起一块石头"`、`"朋友送了一块玉佩"`、`"递给你一本元代古籍"` 新增物品时全部误报漏扣款 → 移除裸字 `元`/`块`，改为匹配明确交易动词（买下/购买/购得/买了/买单/结账/付款/付了/付钱/支付/花了/花费/售价/单价/标价/找零/掏钱/刷卡/转账/点餐/点单/车费/门票/缴费/赊账/欠款等）或**带数字的金额表达**（如 `/(?:\d+(?:\.\d+)?|[一二三四五六七八九十百千万两]+)\s*(?:元|块钱|块(?:钱|大洋)|角|毛|分|金币|银币|铜币|铜板|银子|文钱|金加隆|西可|纳特|美元|日元|欧元|信用点)/`，注意禁止匹配 `一块石头`）；并在 `_test/test-trade-age.mjs` 补测上述 3 条反例确保返回 `null`。

## Summary
核心架构与回滚同构实现扎实，但实查 diff 发现 4 处真实缺陷（UI 双开关漏绑事件、主/副 API 漏扣 `skipN` 时序错位、日期前置语污染 `era`、裸字 `块`/`元` 误报漏扣）。请按上述 4 条精确修复、重新 `npm run build && npm run check && npm run test:strict` 后再提交复验。
