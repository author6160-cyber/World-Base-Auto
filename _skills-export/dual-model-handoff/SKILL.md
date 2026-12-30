---
name: dual-model-handoff
description: >-
  双模型双会话协作调度技能（支持轻模型优先 Worker-First，兼容本地共享工作区与云端独立沙盒）：在轻模型会话（Worker，如 Helium，负责日常直修小 Bug/微调、代码开发与自测）与重模型会话（Planner，如 Neon，负责复杂任务规划、架构决策与验收）之间，通过交接协议目录（本地 `.ai-handoff/` 或云端独立沙盒工作分支 `_agents/handoff/`）实现角色自动识别、复杂度自评与超限文档化升级、任务派发、执行汇报与代码验收，隔离上下文以节省 Token 与额度。当用户提到双模型协作、修 bug/微调、规划/接单/验收/处理升级、planner/worker 分工或跨会话交接时激活。
---

# Dual-Model Handoff（双模型双会话协作调度 · 轻模型优先）

通过标准交接协议目录，支持 **轻模型优先（Worker-First）** 协作模式：日常小 Bug 和微调直接由轻模型 Worker 闭环完成；一旦超出复杂度阈值或触发执行熔断，Worker 先把需求与已探明的代码上下文总结成精简升级文档（`escalation.md`），再提醒你切到重模型 Planner 做规划与决策，最大化隔离上下文并节省额度。

## 协作目录选择与同步模式（本地 vs 云端独立沙盒）

按当前运行环境自动选择交接目录 `<handoff-dir>`：

1. **云端独立沙盒模式（Remote Git Handoff）**——满足任一条件即自动启用：
   - 仓库存在 `_agents/PROTOCOL.md`，且当前运行在云端独立沙盒（如 `Conversation ID` 含 `remote` / `devbox`），或当前工作分支已存在 `_agents/handoff/`。
   - **交接目录**：`<workspace-root>/_agents/handoff/`（**受 Git 跟踪，仅提交到工作分支如 `dev`，严禁推送保护分支 `main`/`master`**）。若目标仓库有 `_docs/` 方案归档习惯，Planner 可同步保存规划书至 `_docs/` 并在 `state.json` 的 `currentTask.docPath` 与 `_agents/HANDOFF.md` 中索引。
   - **读前必拉**：每次唤醒执行规划、接单、处理升级、处理阻塞、验收或查状态前，先执行 `node _agents/scripts/relay.mjs status`（若处于保护分支或落后远端则执行 `start` / `git pull --ff-only`）对齐远端工作分支，再读取 `_agents/handoff/`（不存在时兼容回退 `.ai-handoff/`）。
   - **写后必推**：每当 Planner 或 Worker 完成本轮交接文件写入与状态流转后，同步更新 `_agents/HANDOFF.md` 并执行 `node _agents/scripts/relay.mjs checkpoint "<简短摘要>"` 推送远端工作分支，确保另一侧云端沙盒拉取即可无缝接力。
   - **发版合入主分支前**：随 `_agents/HANDOFF.md` 归零一并清理 `_agents/handoff/` 临时过程文件（保留 `_docs/` 正式文档）。
2. **本地共享工作区模式（Local Workspace，默认兜底）**：
   - 两个会话共享同一本地目录时，交接目录为 `<workspace-root>/.ai-handoff/`。
   - **Git 卫生（不污染仓库）**：首次在 Git 仓库内初始化 `.ai-handoff/` 时，检查 `<workspace-root>/.git/info/exclude`；若尚未包含 `.ai-handoff/`，则追加一行 `.ai-handoff/`（详见 `references/templates.md`），不要修改受版本控制的 `.gitignore`。

### 文件职责（位于 `<handoff-dir>/`）

| 文件 | 唯一写入方 | 用途 |
| :--- | :--- | :--- |
| `state.json` | 双方按状态机更新 | 记录 `planner` / `worker` 绑定的 Conversation ID、存储模式与当前任务状态 |
| `plan.md` | **Planner** | 任务目标、关键决策、分步改动清单、目标文件/符号、验证命令、验收标准、熔断条件 |
| `report.md` | **Worker** | 精简执行汇报（**严格 ≤ 60 行**）：状态、改动文件列表、验证摘要、偏差说明 |
| `escalation.md` | **Worker** | 超复杂度或执行熔断时的升级摘要（**严格 ≤ 60 行**）：原始需求、已探明代码位置/上下文、触发升级原因、待重模型决策的问题（供 Planner 直接规划，省去重模型重复探索） |
| `review.md` | **Planner** | 验收结论（`APPROVED` / `CHANGES_REQUESTED`）、精确到 `file:line` 的问题与修复要求 |

- **模板按需读取**：首次初始化或新建上述文件时，先读取 [references/templates.md](./references/templates.md) 获取标准模板。

---

## Step 1：自动角色识别与绑定

1. 从当前系统提示词 `<user_information>` 中直接读取本会话的 `Conversation ID`（**无需执行任何 Shell 命令**）。
2. 若命中「云端独立沙盒模式」，先拉齐远端工作分支（`node _agents/scripts/relay.mjs status`，落后或停在保护分支时 `start` 切至工作分支如 `dev`），再读取 `<handoff-dir>/state.json`（优先 `_agents/handoff/state.json`，其次 `.ai-handoff/state.json`）。
3. 按以下优先级确定当前会话角色：
   1. **显式绑定/接管**（最高优先级）：用户明确要求 `初始化 planner` / `接管 planner` / `绑定重模型`，或 `初始化 worker` / `接管 worker` / `绑定轻模型` 时，将当前 `Conversation ID` 写入 `state.json` 对应角色的 `conversationId`（覆盖旧 ID，用于上下文过长时新开会话无缝接管）。
   2. **自动匹配 `state.json`**：
      - 与 `roles.planner.conversationId` 一致 → 锁定为 **`planner`（重模型：规划/验收）**。
      - 与 `roles.worker.conversationId` 一致 → 锁定为 **`worker`（轻模型：开发/执行）**。
   3. **未登记会话（新项目或新聊天）**：
      - 根据用户意图推断：包含 `规划` / `架构` / `plan` / `验收` / `review` / `重规划` / `处理阻塞` / `处理升级` → 绑定为 `planner`；包含 `开发` / `执行` / `接单` / `dev` / `修 bug` / `微调` / `小改` / `按 review 修复` / `继续执行` → 绑定为 `worker`。
      - 无法判断时，仅问一个简短问题并等待回复：
        `请确认当前会话角色：planner（重模型-规划/验收）还是 worker（轻模型-开发/执行）？`
4. **首行角色标识**：每次按本技能响应时，在回复第一行输出紧凑状态头，例如：
   - `[Dual-Model | Planner 重模型 | Task: T-001 | Phase: PLANNING]`
   - `[Dual-Model | Worker 轻模型 | Task: T-002 | Phase: FAST_TRACK]`

---

## Step 2：状态机与前置检查

### 状态流转

```text
[Worker-First 入口：IDLE / DONE]
├─ 复杂度在轻模型阈值内 ──(Worker 直做并自测)──▶ FAST_TRACK ──(写 report.md)──▶ DONE
└─ 超出复杂度阈值 ──(Worker 写 escalation.md)──▶ NEEDS_PLAN ──(Planner 读 escalation.md 写 plan.md)──▶ READY_FOR_DEV

[标准规划/开发/验收闭环]
IDLE / DONE ──(Planner 写 plan.md)──▶ READY_FOR_DEV
READY_FOR_DEV / CHANGES_REQUESTED ──(Worker 开始执行)──▶ IN_DEV
IN_DEV ──(Worker 完成并自测)──▶ READY_FOR_REVIEW
IN_DEV ──(Worker 触发熔断)──▶ BLOCKED（写 escalation.md / report.md）
BLOCKED ──(Planner 决策并更新 plan.md)──▶ READY_FOR_DEV
READY_FOR_REVIEW ──(Planner 验收通过)──▶ DONE
READY_FOR_REVIEW ──(Planner 要求修改, round + 1)──▶ CHANGES_REQUESTED
```

### 前置阶段检查（Pre-flight Check）

- 如果用户查询 `状态`：仅读取并输出 `state.json` 摘要，不修改任何文件与状态。
- **Worker** 在 `IDLE` 或 `DONE` 阶段收到新的 Bug 修复、微调或开发请求时：**直接受理**并进入 Step 3B 的「入口复杂度自评」（不再拦截）；仅在 `PLANNING`、`NEEDS_PLAN`、`READY_FOR_REVIEW` 或 `BLOCKED` 阶段（当前轮到 Planner 操作）才拦住并提醒用户切回 Planner。
- **Planner** 在 `READY_FOR_DEV`、`IN_DEV` 或 `FAST_TRACK` 阶段被唤醒，且用户未提出需求变更或新任务时：简短提醒 Worker 尚未交回结果，不要越权编码。

---

## Step 3A：Planner 守则（重模型：规划与验收）

### 核心职责

1. **规划（Plan / 处理升级 `NEEDS_PLAN`）**：
   - 若 `<handoff-dir>/escalation.md` 存在（尤其是 `phase == "NEEDS_PLAN"` 时），**优先读取 `escalation.md`**，直接复用 Worker 已探明的文件路径、关键符号和报错上下文，避免重模型重复全仓扫描。
   - 若 `state.json` 显示上一个已完成任务为 `mode: "fast_track"`，顺手简读 `<handoff-dir>/report.md` 了解近期直修变动。
   - 仅补充读取决策所需的**最少文件**（禁止大段倾倒无关文件或跑 noisy 调试循环）。
   - 在方案阶段把设计、接口契约、边界条件和文件落点一次决策清楚，写入自包含的 `<handoff-dir>/plan.md`（若仓库有 `_docs/` 方案规范，可同步归档一份并在 `state.json.currentTask.docPath` 标注）。
   - 更新 `<handoff-dir>/state.json`：`mode: "planned"`, `phase: "READY_FOR_DEV"`；新任务递增任务 ID（`T-001`, `T-002`…，若接管 `NEEDS_PLAN` 任务则沿用原 ID），重置 `round: 1`，并在 `escalation.md` 顶部标注已处理（或待下次升级覆盖）。
   - **云端独立沙盒必做**：更新 `_agents/HANDOFF.md` 并执行 `node _agents/scripts/relay.mjs checkpoint "<摘要>"` 将规划推至远端工作分支（严禁碰 `main`）。
2. **验收（Review）**：
   - 云端独立沙盒下先拉齐远端工作分支最新提交；优先阅读 `<handoff-dir>/report.md`，再看 `git diff --stat` 与针对性的 `git diff`（非 Git 项目仅读改动文件）。
   - 逐条核对 `plan.md` 的验收标准。默认信任 Worker 提供的精简验证输出，仅在结果可疑、不完整或高风险时补跑针对性命令。
   - 写入 `<handoff-dir>/review.md`：
     - 全部通过 → `verdict: APPROVED`，更新 `state.json` 为 `phase: "DONE"`。
     - 存在问题 → `verdict: CHANGES_REQUESTED`，逐条列出 `file:line`、问题原因与明确修复指令，更新 `state.json` 为 `phase: "CHANGES_REQUESTED"` 且 `round` 加 1。
   - **云端独立沙盒必做**：同步更新 `_agents/HANDOFF.md` 并推送 `checkpoint`。
3. **处理阻塞（Unblock `BLOCKED`）**：
   - 当 `phase == "BLOCKED"` 时，先读 `<handoff-dir>/escalation.md`（若已更新）及 `<handoff-dir>/report.md`，仅检查相关代码行。
   - 做出架构/实现决策，更新 `plan.md`（追加 `## Unblock Decision` 或修订对应步骤），将 `state.json` 置回 `READY_FOR_DEV`（云端模式同步推送 `checkpoint`）。

### 严格护栏（防越权 & 省额度）

- **禁止**在 Planner 会话做批量代码编辑、反复修 lint/编译报错或长链路测试调试循环。
- 若用户直接在 Planner 会话要求编写/修改非微小的实现代码（超过约 5 行或涉及多文件），先简短提示：
  > 当前为重模型 Planner 会话，为节省额度建议由轻模型 Worker 执行；我可以为你写好任务单，或请确认是否仍需由我直接修改。
- 保持 Planner 的聊天回复精简，确保其会话历史在多轮任务后依然轻盈。

### 必选结尾交接提示

- 规划或解除阻塞完成：`➡️ 任务 <id> 规划完成，请切到轻模型 Worker 会话发送「接单」。`
- 验收要求返工：`➡️ 验收发现问题（第 <round> 轮），请切到轻模型 Worker 会话发送「按 review 修复」。`
- 验收通过：`✅ 任务 <id> 验收通过（DONE）。日常小 Bug/微调可直接找轻模型 Worker，复杂需求也可在此规划。`

---

## Step 3B：Worker 守则（轻模型：日常优先入口与执行）

### 1. 入口复杂度自评（Worker-First，适用于 `IDLE` / `DONE` 阶段直接收到用户任务）

先做轻量探查（最多读几个最相关文件），按以下 **直做阈值（需同时满足）** 判断：
1. 需求或 Bug 现象清晰，无明显设计歧义；
2. 预估改动 **≤ 3 个文件**；
3. 不涉及架构调整、数据结构/表结构变更、公共 API 契约修改、核心主流程/权限/并发/安全重写，且不引入新的第三方依赖。

- **判定为可直做（`FAST_TRACK`）**：
  1. 递增任务 ID（`T-001`, `T-002`…），将 `state.json` 置为 `mode: "fast_track"`, `phase: "FAST_TRACK"`。
  2. 直接修改代码并运行针对性验证/测试。
  3. 完成后写入极简 `<handoff-dir>/report.md`（**严格 ≤ 60 行**），将 `state.json` 置为 `phase: "DONE"`（云端模式同步更新 `_agents/HANDOFF.md` 并推送 `checkpoint`）。
  4. **执行中若发现实际超限**（改动将超 3 个文件、必须动架构/公共 API、或同一根因报错连续修复 2 次失败）：**立即停止**，记录已做的局部改动（或按需回滚未完成改动），写入 `<handoff-dir>/escalation.md` 并将状态置为 `NEEDS_PLAN` 升级给 Planner（云端模式同步推送 `checkpoint`）。
- **判定为超复杂度（立即升级 `NEEDS_PLAN`，不盲目改代码）**：
  1. 递增任务 ID，写入精简的 `<handoff-dir>/escalation.md`（**严格 ≤ 60 行**）：原始需求/Bug、已探明的关键文件与符号、命中的超限标准、待重模型决策的问题（1–3 条）。
  2. 更新 `state.json` 为 `mode: "planned"`, `phase: "NEEDS_PLAN"`（云端模式同步推送 `checkpoint`）。

### 2. 按计划执行（`READY_FOR_DEV` / `CHANGES_REQUESTED`）

1. 云端独立沙盒下先拉齐远端工作分支，再读取 `<handoff-dir>/state.json` 和 `<handoff-dir>/plan.md`（若 `plan.md` 指向 `docPath` 一并读取）；当 `phase == "CHANGES_REQUESTED"` 时同时读取 `<handoff-dir>/review.md`。
2. 将 `state.json` 更新为 `phase: "IN_DEV"`。
3. 严格按 `plan.md` 步骤（或 `review.md` 修复项）执行：读目标文件 → 修改代码 → 运行指定的验证命令 → 在计划范围内修复常规语法、类型、lint、测试报错。
4. 写入高信噪比、极简的 `<handoff-dir>/report.md`（**严格 ≤ 60 行**）：最终状态、改动文件清单（每个文件一句话）、验证命令与简短通过/失败摘要（**禁止粘贴上百行原始日志**）、微小偏差说明。
5. 更新 `state.json` 为 `READY_FOR_REVIEW`（或 `BLOCKED`）；云端模式同步更新 `_agents/HANDOFF.md` 并执行 `relay.mjs checkpoint` 推送工作分支。

### 3. 严格护栏与熔断机制

- **禁止**擅自更改架构设计、引入计划外的第三方依赖、修改计划外公共 API 或重构无关文件。
- **熔断条件（Circuit Breaker）**：遇到以下任一情况**立即停止**，更新 `state.json` 为 `BLOCKED`，升级给 Planner：
  1. `plan.md` 存在影响设计的歧义、矛盾或遗漏需求；
  2. 解决问题必须非平凡地改动计划范围之外的模块/文件；
  3. 同一个构建/测试/运行根因报错在 **连续 2 次修复尝试后仍然失败**（禁止死循环烧 Token）。
- 触发 `BLOCKED` 时，将最小报错片段（≤ 15 行）、已尝试的 2 次方案、已探明代码上下文及 1–2 个备选方向写入 `<handoff-dir>/escalation.md`（严格 ≤ 60 行），同时在 `report.md` 简述状态为 `BLOCKED`（云端模式同步推送 `checkpoint`）。

### 4. 必选结尾交接提示

- `FAST_TRACK` 完成：`✅ 直做完成（<id>），已将改动与验证摘要写入 <handoff-dir>/report.md，无需唤醒重模型（如需抽检可切重模型发「验收」）。`
- 入口超复杂度升级：`⚠️ 任务 <id> 超出轻模型复杂度阈值（<简述原因>），已将需求与代码探明文档写入 <handoff-dir>/escalation.md，请切到重模型 Planner 会话发送「处理升级」或「规划」。`
- 按计划开发完成：`➡️ 任务 <id> 开发与自测完成，请切到重模型 Planner 会话发送「验收」。`
- 执行中触发熔断：`⚠️ 任务 <id> 触发熔断（BLOCKED），已将最小报错与上下文写入 <handoff-dir>/escalation.md，请切到重模型 Planner 会话发送「处理阻塞」。`

---

## 常用短口令速查

| 会话 | 口令 | 动作 |
| :--- | :--- | :--- |
| **Worker（轻模型，日常优先入口）** | 直接发需求 / `修 bug：<现象>` / `微调：<需求>` | 自动复杂度自评：阈值内 `FAST_TRACK` 直做并写 `report.md`；超限则写 `escalation.md` 并提醒切换 |
| **Worker（轻模型）** | `/dual-model-handoff 接单` | 按 `plan.md` 开发、自测并写入 ≤60 行的 `report.md` |
| **Worker（轻模型）** | `按 review 修复` | 按 `review.md` 逐项修复并重新自测、更新 `report.md` |
| **Worker（轻模型）** | `接管 worker` | 新开聊天时将当前 `Conversation ID` 绑定为 `worker` |
| **Planner（重模型，按需唤醒）** | `处理升级` / `/dual-model-handoff 规划：<需求>` | 优先读 `escalation.md`（若有），写 `plan.md`，置为 `READY_FOR_DEV` |
| **Planner（重模型）** | `验收` | 读 `report.md` 与精简 diff，写 `review.md`，置为 `DONE` 或 `CHANGES_REQUESTED` |
| **Planner（重模型）** | `处理阻塞` | 读 `escalation.md` 与 `report.md` 阻塞点，决策并更新 `plan.md`，置回 `READY_FOR_DEV` |
| **Planner（重模型）** | `接管 planner` | 新开聊天时将当前 `Conversation ID` 绑定为 `planner` |
| **任意会话** | `状态` | 只读展示当前任务 ID、模式、阶段、轮次及角色绑定 |
