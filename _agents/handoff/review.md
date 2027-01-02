# Review: T-016 (Round 2)

- **Verdict**: APPROVED

## Checked Criteria
- [x] `npm run check`（`build-ext.mjs --check` + `books/build.mjs --check`）与 `test-drift.mjs`（79/0）全部通过，版本号 `6.22.0` 三处一致、纯 LF、`CHANGELOG.md` 已同步。
- [x] Round 1 缺陷 1 修复验证：`script/src/11b-panel-events.js:225-237` 已补齐 `data-sjda-playtrade` 与 `data-sjda-autoage` 的 `change` 事件监听，并在 `_test/test-ui-v2.mjs` 通过 jsdom 实际派发 `change` 事件验证持久化（380/0）。
- [x] Round 1 缺陷 2 修复验证：`script/src/10a-subapi-mgr.js:1004-1017` 与 `script/src/12-we-engine.js:2009-2022` 均已将 `detectUnpaidTrade` 移至 `const nSkip = r.skip.length` 之前，主/副 API `skipN >= 1` 与 `sjda_feedback` 落盘均在 `_test/test-trade-age.mjs` 覆盖通过（45/0）。
- [x] Round 1 缺陷 3 修复验证：`ext/shared.js:298-310` 新增 `ERA_PROSE_PREFIX_RE` 与 `ERA_SUFFIX_RE`，4 位公历年默认归一为 `'AD'` 并剥离叙事前置语，带前置语跨年用例已通过。
- [x] Round 1 缺陷 4 修复验证：`ext/shared.js:435` 已移除裸字 `元`/`块`，改为明确交易动词或「数词 + 币种单位」组合，非交易反例（捡石头 / 送玉佩 / 元代古籍）均不再误报。
- [x] 全量回归（Worker `npm run test:strict`：32/32 套件、1730/1730 断言、0 SKIP）+ Planner 抽检复跑全部通过；仅推送至 `dev`，未触碰 `main`。

## Summary
Round 1 的 4 项缺陷已全部精准修复并通过双侧验证，`T-016`（`v6.22.0`）正式验收通过（`APPROVED` / `DONE`）。用户可在酒馆 `dev` 分支直接拉取实测，确认无误后再决定是否解禁合并至 `main`。
