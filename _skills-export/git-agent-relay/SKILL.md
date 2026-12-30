---
name: git-agent-relay
description: >-
  Universal single-agent (two-chat / dual-model friendly) Git checkpoint and
  cross-session relay workflow for any Git repository containing
  _agents/PROTOCOL.md, plus one-command initialization (`init`) for new repos.
  Activate at the start of every coding, bug-fixing, refactoring, doc-editing,
  or continuation task (开发、改代码、修 bug、重构、继续上次进度、交接、同步分支、推送、初始化
  git-agent-relay) BEFORE editing files and BEFORE sending the final reply.
  Syncs the working branch, reads/updates _agents/HANDOFF.md, enforces
  push-before-reply checkpoints to prevent progress loss across sessions or
  quota limits, keeps `.ai-handoff/` out of Git, and handles stale-sandbox
  rescue.
---

# 通用单 Agent Git 检查点与接力技能（git-agent-relay）

> 本技能采用自包含「薄壳」设计：内置通用脚本 [scripts/relay.mjs](./scripts/relay.mjs) 与模板，但所有项目级动态规范一律以目标仓库的 `_agents/PROTOCOL.md` 与 `_agents/HANDOFF.md` 为准；修改仓库规范后无需重装本技能。

## 核心硬约束（最先执行，严禁跳过）

1. **适用门禁**：仅当当前 Git 仓库根目录存在 `_agents/PROTOCOL.md` 时自动执行本流程；不存在则**默认静默忽略**，不干扰无关项目（仅在用户明确要求「初始化 git-agent-relay」时执行第 0 步）。
2. **薄壳优先**：仓库内 `_agents/PROTOCOL.md` 的分支命名、测试命令、禁用规则优先级高于本技能默认值。
3. **先同步再动手**：修改任何受跟踪文件前，必须先同步远端并读取 `_agents/PROTOCOL.md` 与 `_agents/HANDOFF.md`。发现未提交残留、落后或分叉时，先停下来汇报给用户，严禁在旧快照上盲改。
4. **保护主分支**：严禁向 `main` / `master`（或项目配置中的受保护分支）直接推送未验收的 `wip` 改动；**严禁对已推送的工作分支强推（`--force`）或 `rebase` 改写历史**。
5. **先推再回（铁律）**：只要本轮修改了受 Git 跟踪的仓库文件，在回复用户前**必须**完成最小校验、更新 `_agents/HANDOFF.md` 并执行 `commit + push`。纯问答、只读排查或仅修改被忽略的 `.ai-handoff/` 文件时，不提交推送。

## 单 Agent 双聊天协作约定（兼容 `dual-model-handoff`）

若你在同一项目中使用两个聊天会话（例如 Planner 重模型规划/验收 + Worker 轻模型执行）：

- **职责分层与拓扑适配**：
  - **本地共享工作区**：`.ai-handoff/` 负责单任务级本地交接（须写入 `.git/info/exclude`，严禁提交进 Git）；Planner 仅更新 `.ai-handoff/` 时不触发 `checkpoint`。
  - **云端独立沙盒（双 VM 磁盘不共享）**：单任务交接文件改放工作分支（如 `dev`）受跟踪目录 `_agents/handoff/`（可同步归档方案至 `_docs/`）；每次交接状态流转后必须更新 `_agents/HANDOFF.md` 并执行 `checkpoint` 推送远端，另一侧操作前先 `status` / `start` 拉齐最新提交；发版合入 `main` 前随 `HANDOFF.md` 归零清理 `_agents/handoff/`。
- **写锁串行**：同一时间只允许一个聊天修改受跟踪文件并推送 `checkpoint`；换另一聊天写代码或规划前，确保上一侧已推送且工作区干净。
- **防误提交护栏**：`relay.mjs checkpoint` 始终拦截未忽略的 `.ai-handoff/`，防止本地临时交接目录误入仓库历史（`_agents/handoff/` 为显式云端交接目录，允许按工作分支提交）。

## 脚本调用优先级

1. **优先**：仓库内 `node _agents/scripts/relay.mjs <cmd>`
2. **其次**：本技能内置脚本 `node <skill目录>/scripts/relay.mjs <cmd>`（可用 `--repo <路径>` 指定目标仓库，`--remote <名称>` 指定远端）
3. **兜底（无 Node.js 环境）**：使用文末的原生 Git 等价命令。

## 标准执行步骤

### 0. 新项目初始化（仅用户明确要求时执行）

在目标仓库根目录（须先 `git init`）运行内置脚本的 `init` 子命令：

```bash
node <skill目录>/scripts/relay.mjs init
```

- 可选参数：`--branch <工作分支>`（默认 `dev`）、`--main <主分支>`（默认自动检测 `main`/`master`）、`--force`（覆盖已有文件）。
- 该命令会依据 [references/PROTOCOL.template.md](./references/PROTOCOL.template.md) 与 [references/HANDOFF.template.md](./references/HANDOFF.template.md) 自动生成 `_agents/PROTOCOL.md`、`_agents/HANDOFF.md` 和 `_agents/scripts/relay.mjs`（若使用自定义分支名，还会生成 `_agents/relay.config.json`）。
- 若未装有本技能的全局目录，也可直接将项目模板 `_agents/` 复制到新仓库根目录。

### 1. 范围与规则加载

- 检查仓库根目录是否存在 `_agents/PROTOCOL.md`；不存在且用户未要求初始化时，跳过本技能。
- 存在则完整读取 `_agents/PROTOCOL.md` 与 `_agents/HANDOFF.md`（若规范中指定了其他子目录规则文件，一并读取）。

### 2. 开工同步检查

- 运行状态与远端同步检查：
  ```bash
  node _agents/scripts/relay.mjs status
  ```
- 根据结果处理：
  - 若当前处于保护分支（如 `main` / `master`）且准备改代码：运行 `node _agents/scripts/relay.mjs start` 切换并同步默认工作分支（默认 `dev`，也可指定任务分支名）。
  - 若存在未提交脏文件、未忽略的 `.ai-handoff/`，或 `ahead/behind` 显示落后/分叉：先停下来向用户说明现状，按第 5 步或项目 `_agents/PROTOCOL.md` 处理后再动手。

### 3. 小步原子开发

- 将多文件改动拆成单轮可验证的原子小步；长任务每完成一个可验证子单元，就主动执行第 4 步打 `checkpoint`，避免配额触顶或上下文截断导致大段未推送改动丢失。

### 4. 收尾推送门禁（Push-Before-Reply）

本轮只要修改了受 Git 跟踪的仓库文件，回复用户前依次完成：

1. 运行与改动相关的最小校验或测试（无测试时至少做语法检查）。
2. 更新 `_agents/HANDOFF.md`（严格控制在 40 行内，写清活跃分支、当前状态、已完成 commit、下一步最小动作与已拍板决策）。
3. 提交并推送检查点：
   ```bash
   node _agents/scripts/relay.mjs checkpoint "<简短中文摘要>"
   ```
4. 依据结果附加交接回执：
   - 推送成功时，在回复最后一行附上：
     `已推送：<分支名> @ <短hash>｜下一步：<一句话>`
   - 若仅本地提交成功但远端未配置或 `push` 失败，**严禁谎称已推送**，必须如实告知本地短 hash 与失败原因。

### 5. 限额断流 / 切会话 / 旧沙盒恢复

- 旧会话恢复上线或切换设备后，**严禁直接续写**。先跑 `node _agents/scripts/relay.mjs status`。
- 若工作区有脏文件需要保留备份，运行：
  ```bash
  node _agents/scripts/relay.mjs rescue
  ```
  脚本会将改动提交并尝试推送到 `rescue/YYYYMMDD-HHMMSS` 备份分支，无论推送成败都会自动切回原分支。
- 确认备份完成或旧残留作废后，按提示对齐远端最新分支（如 `git fetch origin && git reset --hard origin/dev`）。

## 无 Node.js 环境原生 Git 兜底速查

- **status**：`git fetch origin --prune && git status -sb && git branch -a && git log -n 5 --oneline`
- **start**：`git checkout dev || git checkout -b dev origin/dev`（若已跟踪远端则 `git pull --ff-only origin dev`）
- **checkpoint**：先确认 `git status --short` 不含 `.ai-handoff/` → `git add -A && git commit -m "wip: <摘要>" && git push -u origin HEAD`
- **rescue**：`prev=$(git rev-parse --abbrev-ref HEAD); ts=$(date +%Y%m%d-%H%M%S); git checkout -b "rescue/$ts" && git add -A && git commit -m "wip: emergency rescue" && git push -u origin "rescue/$ts"; git checkout "$prev"`
