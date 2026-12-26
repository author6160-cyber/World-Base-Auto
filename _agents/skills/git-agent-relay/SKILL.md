---
name: git-agent-relay
description: >-
  Multi-agent cloud development relay workflow for World-Base-Auto and any Git
  repository containing _agents/PROTOCOL.md. Activate at the start of every
  coding, bug-fixing, refactoring, doc-editing, or continuation task (开发、
  改代码、修 bug、重构、继续上次进度、交接、同步分支、推送) BEFORE editing
  files and BEFORE sending the final reply. Syncs the active GitHub working
  branch, reads/updates _agents/HANDOFF.md, enforces push-before-reply WIP
  checkpoints to prevent progress loss on cloud agent quota limits, and
  handles stale-sandbox rescue.
---

# Git 多 Agent 云端接力技能（git-agent-relay）

> 本技能是轻量化「薄壳」入口：所有动态规范以当前仓库内的 `_agents/PROTOCOL.md` 与 `_agents/HANDOFF.md` 为准，修改仓库规范后无需重装本技能。

## 核心硬约束（最先执行，严禁跳过）

1. **适用门禁**：仅当当前仓库根目录存在 `_agents/PROTOCOL.md` 时执行本流程；不存在则忽略本技能，不干扰其他无关项目。
2. **先同步再动手**：修改任何文件前，必须先同步远端并读取 `_agents/PROTOCOL.md` 与 `_agents/HANDOFF.md`。发现未提交残留、落后或分叉时，先停下来汇报给用户，严禁在旧快照上盲改。
3. **保护 `main` 分支**：严禁向 `main` / `master` 直接推送未验收的 `wip` 改动；日常开发统一在固定工作分支 `dev` 上串行接力（严禁对 `dev` 强推改写历史，保证酒馆客户端一键更新不冲突）。
4. **先推再回（铁律）**：只要本轮修改了仓库文件，在向用户发送最终回复之前，**必须**先更新 `_agents/HANDOFF.md` 并执行 `commit + push` 到活跃工作分支。

## 标准执行步骤

### 1. 范围与规则加载

- 检查仓库根目录是否存在 `_agents/PROTOCOL.md`；若存在，完整读取 `_agents/PROTOCOL.md` 与 `_agents/HANDOFF.md`。
- 若本轮任务涉及 `agent/` 子目录下的世界观设定生成流程，同时读取并遵守 `agent/AGENTS.md`。

### 2. 开工同步检查

- 运行状态与远端同步检查：
  ```bash
  node _agents/scripts/relay.mjs status
  ```
- 根据结果处理：
  - 若当前不在 `dev`（例如还在 `main`）且准备改代码：运行 `node _agents/scripts/relay.mjs start dev` 切换并同步 `origin/dev`（仅当用户明确要求隔离实验时才指定其他分支名）。
  - 若存在未提交脏文件、或 `ahead/behind` 显示落后/分叉：先停下来向用户说明现状，按第 5 步或 `_agents/PROTOCOL.md` 第四节处理后再动手。

### 3. 小步原子开发

- 将多文件改动拆成单轮可验证的原子小步；长任务每完成一个可验证子单元，就主动执行一次第 4 步打 `checkpoint`，避免云端配额触顶导致大段未推送改动丢失。

### 4. 收尾推送门禁（Push-Before-Reply）

本轮只要修改了仓库文件，回复用户前依次完成：

1. 运行与改动相关的最小校验或测试（无测试时至少做语法检查）。
2. 更新 `_agents/HANDOFF.md`（控制在 40 行内，写清活跃分支、当前状态、已完成 commit、下一步最小动作与已拍板决策）。
3. 提交并推送检查点：
   ```bash
   node _agents/scripts/relay.mjs checkpoint "<简短中文摘要>"
   ```
4. 在回复用户的最后一行附上交接回执：
   `已推送：<分支名> @ <短hash>｜下一步：<一句话>`

> 若本轮未改动任何文件（纯问答/只读排查），则无需提交推送。

### 5. 限额断流 / 旧沙盒恢复

- 若本 Agent 此前耗尽配额后恢复上线，**严禁直接续写**。先跑 `node _agents/scripts/relay.mjs status`。
- 若工作区有脏文件需要保留备份，运行：
  ```bash
  node _agents/scripts/relay.mjs rescue
  ```
  备份分支推送到远端后，再按脚本提示对齐远端最新分支（`git fetch origin && git reset --hard origin/dev`）。
- 完整应急流程见 `_agents/PROTOCOL.md` 第四节。
