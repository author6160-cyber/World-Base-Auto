# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：dev（`main` 禁推；严禁触碰 `main`）
- **当前目标**：Task **T-006（v6.12.0）**——剧情分卷大总结（不可变 L1 分卷 + 可选 L2 合卷森林 + 无痛局部降级）与事件流水优化
- **当前状态**：**READY_FOR_REVIEW · T-006 Round 1（Worker 开发与自测完成，待重模型 Planner 验收）**；`VERSION` = `6.12.0`
- **最近更新**：2026-12-31

## 已完成（近期 commit）
- `1983307`：Planner 完成 T-006（v6.12.0）规划并归档 `_docs/方案-v6.12.0-剧情分卷大总结与事件流水优化.md`
- 本轮：Worker 完成全部代码实现、构建同步（`ext/build-ext.mjs`）、既有测试适配及新增 `_test/test-story-volumes.mjs`；详见 `_agents/handoff/report.md`

## 下一步最小动作（Next Action）
1. 重模型 Planner 拉齐 `origin/dev`，阅读 `_agents/handoff/report.md` 与 `git diff` 进行验收。
2. 备注：`test-ui-v2.mjs` 在临时 `jsdom` 下验证 `5u` 与 `5aa` 均 0 失败；既有第 2652 行 `openP()` 未定义未越权修改。

## 已拍板决策与避坑（勿推翻）
- 用户拍板：**1.A 开启可选二级合卷 L2**（默认满 4+2 卷合并最旧 4 卷，原 L1 全保留）+ **2 默认 30 轮 / 20 条兜底 / 留尾 3 条**（可调，`events=0` 仅按轮数）+ **3 自动总结默认关**。
- 红线：不改 `books/*`、`桌面编辑器.html`、`index.js`、`style.css`、`01/02/08/10b/12`；`09-panel.css` 禁反引号/反斜杠；全仓纯 LF；严禁触碰 `main`。
