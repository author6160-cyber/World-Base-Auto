# 多 Agent 云端接力开发规范（PROTOCOL）

> **唯一规范源（Single Source of Truth）**：本文件是 `World-Base-Auto` 仓库中所有云端 Agent（Antigravity、WorkBuddy 及未来接入的其他 Agent）的统一协作规范。
> 根目录不放置任何 Agent 规则文件，以保持酒馆扩展目录整洁。
>
> **共存说明**：
> - 仅在涉及 `agent/` 子目录下的世界观设定生成作业时，同时遵守 [agent/AGENTS.md](../agent/AGENTS.md)；两份规范职责互不重叠。
> - 使用 `dual-model-handoff`（单 Agent 双聊天：Planner 重模型 + Worker 轻模型）时，`.ai-handoff/` 仅作任务级本地交接（须加入 `.git/info/exclude`，严禁提交进仓库）；`_agents/HANDOFF.md` 负责仓库级里程碑与跨会话/跨设备接续。同一时间仅由改代码一侧提交并推送 `checkpoint`；仅修改 `.ai-handoff/` 的纯规划/验收回合不执行提交推送。

## 核心原则

GitHub 远端是**唯一事实源（Single Source of Truth）**。不同云端 Agent 运行在彼此隔离的沙盒中，任何未 `push` 到远端的本地改动，对其他 Agent 和新对话而言等同于不存在。

---

## 一、分支规范

1. **`main` 是稳定发布分支**：普通用户在酒馆填写仓库 URL（分支留空）默认安装此分支；严禁任何 Agent 直接向 `main` 推送未验证、未验收的 `wip` 改动。**`main` 的任何改动（提交 / 合并 / 推送 / 打 tag / 删除，包括纯文档）都必须先经用户明确确认**；用户未确认前一律不得动 `main`（2026-12-27 用户指示「main 暂时不动，main 的任何改动都需要确认才行」；2026-12-28 用户明确允许 v5.2.0 合入 main 后，同日 07:53 用户要求**恢复「禁止推送 main」** → 当前 `main` 停在 `8976ef5`（v5.2.0），未经用户明确解禁不得向 `main` 推送 / 合并 / 打 tag；日常只在 `dev` 开发）。
2. **`dev` 是唯一固定日常开发与酒馆实测分支**：Antigravity、WorkBuddy 及未来其他 Agent 串行共用 `dev` 推送小步 `wip` 检查点；用户在酒馆安装扩展时 `Branch or tag name` 填 `dev`，之后每次点「更新（Update）」即可直接实测最新进度。**禁止多个 Agent 同时并发写 `dev`**（换手前先停下上一侧）。
3. **稳定发版合入 `main`（不改写历史）**：用户实测确认稳定后，先在 `dev` 上将 `_agents/HANDOFF.md` 重置为空闲模板并推送，再用**常规合并（Merge / Fast-Forward）**将 `dev` 合入 `main`（**严禁对 `dev` 执行 `git push --force` 或 `rebase` 改写已推送历史**，否则酒馆点「更新」执行 `git pull` 会冲突报错）。仅在用户明确要求隔离大型实验性重构时，才另开临时分支 `wip/<任务名>`。

---

## 二、四条硬纪律

1. **开工先同步（Pull-Before-Work）**
   - 修改任何文件前，先运行 `node _agents/scripts/relay.mjs status`（或手动执行 `git fetch origin && git status -sb && git branch -a`）。
   - 读取 `_agents/HANDOFF.md`，确认当前位于 `dev`（`node _agents/scripts/relay.mjs start dev`）且与 `origin/dev` 齐平。
   - 若发现工作区有未提交残留、或本地落后/分叉于远端，**先停下来向用户报告**，禁止在旧快照上盲改。
2. **小步原子推进（Micro-Checkpoints）**
   - 将跨多文件的大任务拆成单轮可验证的原子小步；长任务每完成一个可验证子单元，就先打一次 `checkpoint`，绝不攒一大堆未提交改动。
3. **先推再回（Push-Before-Reply）**
   - **只要本轮修改了仓库文件，在向用户发送最终回复前，必须依次完成**：
     1. 运行与改动相关的最小校验/测试；
     2. 更新 `_agents/HANDOFF.md`；
     3. 运行 `node _agents/scripts/relay.mjs checkpoint "<简短摘要>"`（提交并推送到当前工作分支）。
   - 在回复末尾附一行交接回执：
     `已推送：<分支名> @ <短hash>｜下一步：<一句话>`
4. **收尾归零**
   - 合并 `dev` 到 `main` 前，先在 `dev` 上将 `_agents/HANDOFF.md` 重置回「空闲」状态并推送，再常规合入 `main`，避免下一任务误读旧进度。

---

## 三、`_agents/HANDOFF.md` 写作约束

严格控制在 **40 行以内**（只放接力必须的索引，禁止粘贴大段日志或源码），固定包含：

- **活跃分支**：默认 `dev`（空闲时写 `dev（空闲，与 main 同步）`）
- **当前目标**：一句话需求与验收标准
- **当前状态**：`进行中` / `待实测` / `待合并 main` / `空闲`
- **已完成（对应 commit）**：短 hash + 一句话摘要
- **下一步最小动作（Next Action）**：具体到文件名、函数名、验证命令
- **已拍板决策与避坑（勿推翻）**：已否决方案与兼容性约束

---

## 四、限额触顶断流应急 SOP

### 场景 A：Agent A 写到一半耗尽配额，切换 Agent B 接手

1. 先在 GitHub 网页确认 `dev` 分支的最新 commit 与 `_agents/HANDOFF.md`。
2. 让 Agent B 执行 `node _agents/scripts/relay.mjs status`（或 `node _agents/scripts/relay.mjs start dev`）同步远端。
3. 从最近一次已推送的 checkpoint 继续推进，最多只需重做被打断的那半步。

### 场景 B：Agent A 配额恢复后重新上线

1. **严禁直接让 Agent A 续写**（其沙盒里可能是旧快照，甚至带有半成品）。
2. 先执行 `node _agents/scripts/relay.mjs status` 检查是否落后于远端、是否有脏文件。
3. 若存在脏文件且想留底备份：执行 `node _agents/scripts/relay.mjs rescue`（会把本地改动提交并推送到 `rescue/YYYYMMDD-HHMMSS` 备份分支，再切回原分支）。
4. 若确认旧残留已作废或已备份，再对齐远端：
   ```bash
   git fetch origin && git reset --hard origin/dev
   ```

---

## 五、各平台一次性接入指南

本仓库的 Skill 采用开放 Agent Skills 格式的「薄壳」设计：`_agents/skills/git-agent-relay/SKILL.md` 只负责触发流程并指向实时读取 `_agents/PROTOCOL.md` 与 `_agents/HANDOFF.md`。**日后修改本规范文件，无需在任何平台重新导入 Skill。**

### 1. Antigravity

- **仓库内自动发现**：`_agents/skills/git-agent-relay/SKILL.md` 与 `_agents/skills/dual-model-handoff/SKILL.md` 位于 Antigravity 原生支持的项目级目录 `_agents/skills/` 下，拉取仓库后即可发现。
- **用户级一次安装与跨项目导出**：可通过 `save_skill` 注册到个人技能库；通用版导出包与新项目配套模板统一存放在仓库根目录 `_skills-export/`（详见 `_skills-export/README.md`）。

### 2. WorkBuddy

1. 将仓库里的 `_agents/skills/git-agent-relay/` 目录（或将其打包为 zip，确保包含 `SKILL.md`）一次性导入到 WorkBuddy 的自定义技能库。
2. 建议同时在 WorkBuddy「个性化设置 → 自定义指令」中加入这一行（确保哪怕只发一句极短的改代码指令也必然触发）：
   ```text
   开发 World-Base-Auto 或含 _agents/PROTOCOL.md 的仓库时，开场必须先加载 git-agent-relay 技能并严格执行同步与每轮推送。
   ```

### 3. 未来新增其他 Agent（Claude Code / Codex / Cursor 等）

- 若支持开放 Agent Skills 规范（`SKILL.md`）：直接导入/挂载 `_agents/skills/git-agent-relay/` 即可。
- 若暂不支持自动触发 Skill：新对话开场粘贴这一句兜底口令：
  ```text
  先执行 git-agent-relay 技能：读 _agents/PROTOCOL.md 和 _agents/HANDOFF.md，跑同步检查后再动手。
  ```
