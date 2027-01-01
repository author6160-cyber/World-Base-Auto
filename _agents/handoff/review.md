# Review — T-013（v6.19.0 第二期 Token 预算分级压缩、动态规则瘦身与高频体验打磨 · Round 1）

- **verdict**: `CHANGES_REQUESTED`
- **round**: `1` → `2`
- **reviewedCommit**: `f33505a`
- **总体评价**：主体完成度极高！1A 静默 LOD 软预算与常驻大户体检、1B `recordBlock()` 瘦身实测 **730 → 397 字（实降 45.6%）**、4C 筛选胶囊与脱敏报告全部按契约落地，禁改文件 `git diff` 为零，`test-v2` 623/0、`test-ops-tools` 41/0。逐行复核发现 **3 处小而明确的实机 Bug**（总计约 10 行修复），修正后即可进入 Round 2 终验通过。

---

## 必改项（精确到 `file:line`）

### 1. [中等] `script/src/11-sheets-export.js:1613-1616`：`diagSanitizedReport()` 日志摘要读错了字段名（`e.len` 不存在，导致注入/警告日志全显示 `len=0`）
- **位置**：`script/src/11-sheets-export.js:1609-1618`
- **问题原因**：
  - `diagPushInject` 存储结构为 `{ k: 'i', t, c: chars, n, g }`（字符数是 `e.c`、条数是 `e.n`，见同文件 `diagEntryLines` 第 1527 行），`diagPushWarn` 存储结构为 `{ k: 'w', t, m }`；
  - 当前 `diagSanitizedReport()` 对非 `r` 类型统一输出 `'len=' + (e.len || 0)`，导致所有 `[i]` 注入日志与 `[w]` 警告日志永远打印 `len=0`。
- **修复要求**：
  1. 将 `brief` 按 `k` 准确分支：
     - `k === 'r'`：`'f=' + (e.f || 0) + ' n=' + (e.n || 0) + ' ok=' + (e.ok || 0) + ' sk=' + (e.sk || 0)`；
     - `k === 'i'`：`'n=' + (e.n || 0) + ' chars=' + (e.c || 0) + (e.g ? ' goal=1' : '')`；
     - `k === 'w'`：`'warn=' + diagSanitizeErrText(e.m || '')`；
     - 其他兜底：`''`。
  2. 在 `_test/test-v2.mjs §43.4` 中补充注入日志 `diagPush({ k: 'i', t: Date.now(), c: 1234, n: 5, g: 1 })` 与警告日志 `diagPush({ k: 'w', t: Date.now(), m: '条目「隐藏名ZZZ」异常' })`，断言报告包含 `chars=1234`、`n=5`、不再有 `len=0`，且**严禁泄漏** `隐藏名ZZZ`。

### 2. [中等] `script/src/10-subapi.js:53`：`rerender()` 遗漏同步 `quickFilter` 到 `.sjda-searching` 类
- **位置**：`script/src/10-subapi.js:52-53`
- **问题原因**：
  - `rerender()` 仍写 `if (root.classList) root.classList.toggle('sjda-searching', !!searchQuery);`；当用户仅点击快捷筛选胶囊（`searchQuery === ''`、`quickFilter !== ''`）后触发任意整块 `rerender()` 时，`.sjda-searching` 类会被错误清掉。
- **修复要求**：
  - 改为 `if (root.classList) root.classList.toggle('sjda-searching', !!(searchQuery || (typeof quickFilter !== 'undefined' && quickFilter)));`。

### 3. [轻微] `script/src/08-maint.js:829`：`auditBaseLocal()` 第 10 项用了原始形参 `base` 而非已兜底局部变量 `b`
- **位置**：`script/src/08-maint.js:829`
- **问题原因**：
  - 第 685 行已定义 `const b = base || readBase();`（1–9 项全部遍历 `b`），唯独第 829 行遍历 `((base && base.cats) || [])`；无参调用 `auditBaseLocal()` 时常驻大户巡检会被静默跳过。
- **修复要求**：
  - 第 829 行改为 `for (const c of ((b && b.cats) || []))`，并在 `_test/test-ops-tools.mjs` 补 1 条无参 `api.auditBaseLocal()` 仍能命中 `perm_heavy` 的断言。

---

## 修复完成后验收动作
1. 重新运行 `node ext/build-ext.mjs`、`node ext/build-ext.mjs --check`、`node books/build.mjs --check`。
2. 跑齐 `test-drift` / `test-worldbook` / `test-cats` / `test-ops-tools` / `test-v2` / `audit-injection`。
3. 严禁触碰禁改清单文件与 `main`；更新 `report.md`（≤60 行）、`state.json`（`READY_FOR_REVIEW`）、`HANDOFF.md` 并推送 `checkpoint`。
