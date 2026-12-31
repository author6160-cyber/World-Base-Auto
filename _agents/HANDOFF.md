# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-008（v6.14.0）**——第二期运维工具包：#2 角色卡/世界书/原文开局拆解审单 + #3 零 LLM 本地体检与双条目无损合并 + #4 副 API 漏层检测与按需区间补录
- **当前状态**：**READY_FOR_DEV · T-008（Round 1，待轻模型 Worker 接单开发）**；上期 T-007（v6.13.0）Round 2 复验通过（`APPROVED / DONE`）
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `2ee3a50`：T-007（v6.13.0）Round 2 修复全部 6 项缺陷并通过全量验收（`test-drift` 57/0、`test-worldbook` 44/0、`test-skill-secret-wake` 33/0、`test-v2` 579/0）
- 本轮：Planner 复验 T-007 `APPROVED`，并完成第二期 **T-008（v6.14.0）** 详细方案（`_docs/方案-v6.14.0-冷启动拆解本地体检合并与漏层补录.md`）与任务单（`_agents/handoff/plan.md`）

## 下一步最小动作（Next Action）
1. 轻模型 Worker 切入后执行 `node _agents/scripts/relay.mjs start dev` 拉齐 `dev`，完整阅读 `_agents/handoff/plan.md` 与 `_docs/方案-v6.14.0-冷启动拆解本地体检合并与漏层补录.md`。
2. 按 Step 1–5 开发 v6.14.0，新增纯 Node 专项测试 `_test/test-ops-tools.mjs`，跑通构建校验、漂移测试与全量测试后写 `report.md` 并推 `checkpoint` 交 Planner 验收。

## 已拍板决策与避坑（勿推翻）
- 三期路线图：T-007（v6.13.0 已完成）→ **T-008（v6.14.0 当前）** → T-009（v6.15.0 #5 图谱/编年史导出/标准世界书导出 + #6 续集继承/模板回写）。
- T-008 红线：开局拆解强制复用 `10b-assist.js` `create` 审单流（不自动写库，跳过插件自身规则书）；双条目合并禁合并玩家、禁人物动物互合、全量迁移关系/地理树/秘密 `knowIds`/玩家负债器物/在场；漏层补录严禁在聊天楼层挂微胶囊。
- 禁改清单：`books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01-schema.js`、`03-render-player.js`、`12-we-engine.js`、`13-templates-boot.js`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；`main` 禁推。
