# 单 Agent Git 检查点与交接规范（PROTOCOL）

> **唯一规范源（Single Source of Truth）**：本文件是 `{{PROJECT_NAME}}` 仓库的动态开发、同步与推送规范源。日后修改本文件或项目专属规则，无需重新安装全局 Skill。

## 核心原则

Git 远端是**跨会话、跨设备、防配额/上下文中断的唯一事实源**。不同聊天会话或云端沙盒彼此隔离，任何未 `push` 到远端的本地改动，对新会话或其他设备而言等同于不存在。

---

## 一、分支规范

1. **`{{MAIN_BRANCH}}` 是受保护稳定分支**：严禁直接向 `{{MAIN_BRANCH}}`（及 `main` / `master`）推送未验收的 `wip` 改动。任何向保护分支合并、发版、推送或打 tag 的操作，均须先经用户明确确认。
2. **`{{WORK_BRANCH}}` 是日常开发工作分支**：日常小步提交 `checkpoint` 统一推进到 `{{WORK_BRANCH}}`。**严禁对已推送的工作分支执行 `git push --force` 或 `rebase` 改写历史**，避免多设备或新会话拉取冲突。仅在用户明确要求隔离大型实验性重构时，才另开临时分支 `wip/<任务名>`。
3. **稳定发版合入 `{{MAIN_BRANCH}}`（不改写历史）**：用户验收确认稳定后，先在 `{{WORK_BRANCH}}` 上将 `_agents/HANDOFF.md` 重置为空闲状态并推送，再用**常规合并（Merge / Fast-Forward）**将 `{{WORK_BRANCH}}` 合入 `{{MAIN_BRANCH}}`。

---

## 二、单 Agent 双聊天协作约定（可选，兼容 `dual-model-handoff`）

若同时使用同一 Agent 的两个聊天（如 Planner 重模型规划/验收 + Worker 轻模型执行）：

1. **职责分层（避免两套交接单混写）**：
   - `.ai-handoff/`：单任务级本地交接协议（`state.json` / `plan.md` / `report.md` / `review.md` / `escalation.md`）。**须写入 `.git/info/exclude` 本地忽略，严禁提交进仓库**（不污染 `.gitignore` 与提交历史）。
   - `_agents/HANDOFF.md`：Git 跟踪的仓库级里程碑与跨会话/跨设备续写索引。
2. **写锁串行**：同一时间只允许一个聊天修改受 Git 跟踪的文件并推送 `checkpoint`；切换写代码聊天前，先确认上一侧已完成推送且工作区干净。
3. **避免空推送**：纯问答、只读排查，或仅修改被忽略的 `.ai-handoff/` 文件（例如 Planner 写计划/验收单）时，不执行 `git commit / push`。若两个聊天运行在不同沙盒，验收前先运行 `node _agents/scripts/relay.mjs status` 对齐远端最新进度。

---

## 三、四条硬纪律

1. **开工先同步（Pull-Before-Work）**
   - 修改任何文件前，先运行 `node _agents/scripts/relay.mjs status`（或手动执行 `git fetch origin && git status -sb && git branch -a`）。
   - 读取 `_agents/HANDOFF.md`，确认当前位于 `{{WORK_BRANCH}}`（`node _agents/scripts/relay.mjs start`）且与远端齐平。
   - 若发现工作区有未提交残留、或本地落后/分叉于远端，**先停下来向用户报告**，严禁在旧快照上盲改。
2. **小步原子推进（Micro-Checkpoints）**
   - 将跨多文件的大任务拆成单轮可验证的原子小步；长任务每完成一个可验证子单元，就先打一次 `checkpoint`，绝不攒一大堆未推送改动。
3. **先推再回（Push-Before-Reply）**
   - **只要本轮修改了受 Git 跟踪的仓库文件，在向用户发送最终回复前，必须依次完成**：
     1. 运行与改动相关的最小校验或测试（无测试时至少做语法检查）；
     2. 更新 `_agents/HANDOFF.md`（≤ 40 行）；
     3. 运行 `node _agents/scripts/relay.mjs checkpoint "<简短摘要>"`（提交并推送到当前工作分支）；
     4. 在回复末尾附一行交接回执：
        `已推送：<分支名> @ <短hash>｜下一步：<一句话>`
   - 若仅本地提交成功但 `push` 失败，必须如实告知本地短 hash 与失败原因，不得谎称已推送。
4. **收尾归零**
   - 合入 `{{MAIN_BRANCH}}` 前，先在 `{{WORK_BRANCH}}` 上将 `_agents/HANDOFF.md` 重置回「空闲」状态并推送，避免下一任务误读旧进度。

---

## 四、项目专属校验与推送补充（按项目自行填写）

- **构建检查**：（例如 `npm run build` 或无）
- **最小测试 / Lint**：（例如 `npm test`、`node --check <file>` 或 `pytest`）
- **特殊网络 / 代理推送说明**：（如有 TLS 吊销检查或代理配置要求，在此填写）
- **更新日期**：{{DATE}}

---

## 五、`_agents/HANDOFF.md` 写作约束

严格控制在 **40 行以内**（只放续写必须的索引，禁止粘贴大段日志或源码），固定包含：

- **活跃分支**：默认 `{{WORK_BRANCH}}`（空闲时写 `{{WORK_BRANCH}}（空闲，与 {{MAIN_BRANCH}} 同步）`）
- **当前目标**：一句话需求与验收标准
- **当前状态**：`进行中` / `待实测` / `待合并 {{MAIN_BRANCH}}` / `空闲`
- **已完成（对应 commit）**：短 hash + 一句话摘要
- **下一步最小动作（Next Action）**：具体到文件名、函数名、验证命令
- **已拍板决策与避坑（勿推翻）**：已否决方案与兼容性约束

---

## 六、断流 / 切会话 / 旧沙盒应急 SOP

### 场景 A：旧会话上下文过长或配额耗尽，新开会话/切换设备继续

1. 确认远端 `{{WORK_BRANCH}}` 分支的最新 commit 与 `_agents/HANDOFF.md`。
2. 在新会话/新设备运行 `node _agents/scripts/relay.mjs status`（必要时 `node _agents/scripts/relay.mjs start`）同步远端。
3. 从最近一次已推送的 checkpoint 继续推进，最多只需重做被打断的那半步。

### 场景 B：旧会话恢复上线

1. **严禁直接续写**（沙盒里可能是旧快照，甚至带有半成品）。
2. 先运行 `node _agents/scripts/relay.mjs status` 检查是否落后于远端、是否有脏文件。
3. 若存在脏文件且想留底备份：运行 `node _agents/scripts/relay.mjs rescue`（会将本地改动提交并推送到 `rescue/YYYYMMDD-HHMMSS` 备份分支，并切回原分支）。
4. 确认旧残留已作废或已备份后，再对齐远端最新进度：
   ```bash
   git fetch origin && git reset --hard origin/{{WORK_BRANCH}}
   ```
