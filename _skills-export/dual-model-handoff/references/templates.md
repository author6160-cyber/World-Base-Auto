# Dual-Model Handoff 文件模板

首次初始化或创建 `<handoff-dir>/`（本地共享工作区为 `.ai-handoff/`；云端独立沙盒为工作分支受跟踪目录 `_agents/handoff/`）中的文件时，按以下结构填写。保持内容精简、可执行、高信噪比。

---

## 1. `<handoff-dir>/state.json`

```json
{
  "schemaVersion": 1,
  "project": "<project-name>",
  "storage": "local",
  "roles": {
    "planner": {
      "conversationId": "<planner-conversation-id>",
      "modelHint": "heavy (e.g. Neon)"
    },
    "worker": {
      "conversationId": "",
      "modelHint": "light (e.g. Helium)"
    }
  },
  "currentTask": {
    "id": "T-001",
    "title": "<short-task-title>",
    "docPath": "",
    "mode": "planned",
    "phase": "READY_FOR_DEV",
    "round": 1,
    "updatedAt": "2026-12-30T08:00:00+08:00",
    "updatedBy": "planner"
  }
}
```

- 合法 `storage` 值：`local`（本地共享工作区 `.ai-handoff/`）| `remote_git`（云端独立沙盒 `_agents/handoff/`，随工作分支推送）。
- `docPath` 可选：仓库若同时在 `_docs/` 归档正式方案，可填相对路径（如 `_docs/方案-v6.8.0.md`）。
- 合法 `mode` 值：`planned` | `fast_track`。
- 合法 `phase` 值：`IDLE` | `FAST_TRACK` | `NEEDS_PLAN` | `PLANNING` | `READY_FOR_DEV` | `IN_DEV` | `READY_FOR_REVIEW` | `CHANGES_REQUESTED` | `BLOCKED` | `DONE`。

---

## 2. `<handoff-dir>/plan.md`（仅 Planner 写入）

```markdown
# Task <T-XXX>: <任务标题>

## 1. Goal（目标）
一句话说明要完成什么以及为什么要做。

## 2. Architecture & Key Decisions（关键决策）
- 决策 1：...
- 不做什么（Out of Scope）：...

## 3. Ordered Steps（执行步骤）
1. **`path/to/fileA`**（符号 `funcName`）
   - 具体改动说明与接口/边界约定。
2. **`path/to/fileB`**
   - 具体改动说明。

## 4. Verification Commands（验证命令与预期输出）
- `<command 1>` — 预期：<通过标准 / 关键输出>
- `<command 2>` — 预期：<通过标准 / 关键输出>

## 5. Acceptance Criteria（验收标准）
- [ ] 标准 1
- [ ] 标准 2

## 6. Escalation / Stop Conditions（熔断条件）
- 遇到以下情况立即置为 `BLOCKED` 并写入 `escalation.md`：
  - 同一根因报错连续修复 2 次失败；
  - 需要修改计划外模块或新增第三方依赖；
  - 发现需求/接口契约矛盾。
```

---

## 3. `<handoff-dir>/report.md`（仅 Worker 写入，严格 ≤ 60 行）

```markdown
# Execution Report: <T-XXX> (Round <N>)

- **Mode**: planned | fast_track
- **Status**: DONE | BLOCKED

## Changed Files
| File | Summary |
| :--- | :--- |
| `path/to/fileA` | 一句话说明改动内容 |
| `path/to/fileB` | 一句话说明改动内容 |

## Verification Results
| Command | Result | Note |
| :--- | :--- | :--- |
| `<command 1>` | PASS / FAIL | 简短摘要（勿贴完整日志） |

## Deviations / Notes
- 无（或简述与计划的微小偏差及原因；若 `BLOCKED`，注明已写入 `<handoff-dir>/escalation.md`）
```

---

## 4. `<handoff-dir>/review.md`（仅 Planner 写入）

```markdown
# Review: <T-XXX> (Round <N>)

- **Verdict**: APPROVED | CHANGES_REQUESTED

## Checked Criteria
- [x] 标准 1（证据/位置）
- [ ] 标准 2（未通过原因）

## Issues & Required Fixes（仅 CHANGES_REQUESTED 时填写）
1. **`path/to/fileA:42`** — 问题描述 → 修复要求。
2. **`path/to/fileB:18`** — 问题描述 → 修复要求。

## Summary
1-3 句总结本轮验收结论与下一步动作。
```

---

## 5. `<handoff-dir>/escalation.md`（仅 Worker 写入，严格 ≤ 60 行）

```markdown
# Escalation Brief: <T-XXX> (<任务简述>)

- **Type**: NEEDS_PLAN（入口超复杂度） | BLOCKED（执行中熔断）

## 触发升级原因
- [ ] 预估改动 > 3 个文件
- [ ] 涉及架构 / 数据结构 / 公共 API / 核心流程或权限并发变更
- [ ] 需求存在明显歧义或多方案权衡
- [ ] 同一根因报错连续修复 2 次失败

## 原始需求 / Bug 现象
用 2–4 句精炼说明用户要做什么、当前现象或期望结果。

## 已探明代码上下文
- `path/to/fileA`（符号 `funcName`）：当前实现与关键逻辑简述。
- `path/to/fileB`：与该需求/Bug 的关联点。
（帮助重模型跳过重复全仓探索；若已有局部改动请在此列明）

## 最小报错与已尝试方案（仅执行中触发时填写，报错 ≤ 15 行）
```text
<最多 15 行关键错误输出>
```
1. 尝试 1：...
2. 尝试 2：...

## 待重模型决策的问题
1. ...
2. ...
```

---

## 6. Git Exclude 配置（仅本地共享工作区 `.ai-handoff/` 模式；云端 `_agents/handoff/` 不配置排除）

仅在仓库根目录存在 `.git/info/exclude` 时执行，且先判断是否已包含 `.ai-handoff/`（幂等）：

### PowerShell (Windows)

```powershell
$excludePath = Join-Path (Get-Location) ".git\info\exclude"
if (Test-Path $excludePath) {
  $content = Get-Content $excludePath -Raw -ErrorAction SilentlyContinue
  if ($content -notmatch '(?m)^\.ai-handoff/?\s*$') {
    Add-Content -Path $excludePath -Value "`n.ai-handoff/"
  }
}
```

### POSIX Shell (macOS / Linux)

```sh
exclude_file=".git/info/exclude"
if [ -f "$exclude_file" ] && ! grep -qxE '\.ai-handoff/?' "$exclude_file"; then
  printf '\n.ai-handoff/\n' >> "$exclude_file"
fi
```
