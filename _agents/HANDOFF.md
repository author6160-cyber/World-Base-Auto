# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：成熟期四期优化工程（`v6.18.0` → `v6.21.0`）全部收官，等待用户真机验收与明确解禁 `main`
- **当前状态**：**DONE · v6.21.0（T-015 Round 1 一次终验通过 APPROVED；四期优化工程 4/4 全部圆满收官；本地与 GitHub Actions CI 双端 31 PASS / 0 SKIP / 0 FAIL、1678 断言全绿）**；`VERSION` / `manifest.json` / `package.json` = **`6.21.0`**
- **最近更新**：2027-01-01

## 已完成（四期优化全量里程碑）
- `5036917` → `1c701e6`：**T-012（v6.18.0）** 第一期长局性能与稳定性治理（`APPROVED / DONE`）
- `d3a1e23` → `a4e9eba`：**T-013（v6.19.0）** 第二期 Token 预算分级压缩、动态规则瘦身（-45.6%，397 字）与高频体验打磨（`APPROVED / DONE`）
- `1e2393e` → `6f52a48`：**T-014 / T-014b（v6.20.0）** 第三期工程防退化基建、单源共享、模块拆薄、桌面端退役与 CI 全量 jsdom 门禁转绿（`APPROVED / DONE`）
- `535c83b` → `be82de7`：**T-015（v6.21.0）** 第四期收官——拆分 `CHANGELOG.md`、精简重构 `README.md`（9504 B ≤ 15 KB）、同步 `经验库/README.md`、升级 `test-drift.mjs §8` 文档守卫、出具真机验收清单与合入 SOP（`Round 1 APPROVED / DONE`）
- **微调（`FAST_TRACK`）**：将「允许行动受阻（自然因果，`sjda_playcausal`）」与「每 30 轮自动大总结（`sjda_story.autoSum`）」默认改为**开启**（手动关闭均持久化 `false` 且不被 `kvSlot` 回退覆盖）；同步更新 `test-v2`（623/0）、`test-ui-v2`（374/0）与 `test-drift`（79/0）。

## 下一步最小动作（Next Action）
1. 用户在酒馆（TauriTavern / 上游 ST）切换扩展至 `dev` 分支（`v6.21.0`），按 `_docs/方案-v6.21.0-文档精简与发版筹备.md` §三 逐项真机验收；若遇小问题可直接找 Worker 微调直修。
2. **真机验收通过并收到用户明确「解禁 main 并合入发布 v6.21.0」指令后**，按 §四 SOP 执行收尾清场（重置 `HANDOFF.md`、清理 `_agents/handoff/`、同步顶栏为 `main = dev = v6.21.0`）→ 常规合并 `dev → main` → 打 tag `v6.21.0` → 恢复 `main` 禁推。

## 已拍板决策与避坑（勿推翻）
- 四期优化路线图：`v6.18.0` → `v6.19.0` → `v6.20.0` → `v6.21.0` 全部完成（4/4）。
- 红线：`桌面编辑器.html` 已正式退役（禁回潮）；全仓纯 LF；严禁提交 `node_modules/` 或 `package-lock.json`；严禁对 `dev` force-push；`main` 禁推（未经明确解禁不得触碰）。
