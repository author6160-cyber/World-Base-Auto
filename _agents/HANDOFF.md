# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（`main` 已发布 `v6.1.1` 并保持禁推；新需求从 `dev` 继续）
- **当前目标**：**v6.2.0 剧情驱动引擎已实现，待用户酒馆验收**（需求：`_docs/需求-剧情驱动引擎.md`；吸收分析：`_docs/参考-剧情引擎插件吸收.md`）
- **当前状态**：**空闲 · v6.2.0 开发完成（未推送 main；等用户验收 + 解禁）**
- **最近更新**：2026-12-28

## v6.2.0 已完成（dev）
- `sjda_plot` 事件台账 + 顶栏「引擎」页：事件 CRUD、事件主角（人物/势力/玩家/环境）、推进权 player/world/co、阶段、Desc/Next、台前切口、后台真相（仅副 API/作者可见）、线索板、揭晓门槛、锁线/暂搁/收束/淡出/删除/撤销改动
- 副 API 每轮轻同步（同一次 `<world_edit>` 追加 @ 剧情进展/@ 线索/@ 主角小步/@ 台前切口/@ 验证/@ 剧情收束；门槛/冷却/锁线/player 拦截进反馈；解析失败不影响设定）；每轮有效回复 rounds+1；按楼层快照回退
- 主 AI `【剧情驱动 · 本轮简报】`（1 主 + 可选 1 微痕，无 secret；收束揭晓阶段才带真相；在下一步剧情之后）；注入页「剧情驱动简报」块
- 手动总编剧「AI 策划」（`<plot_plan>` 预览 → 应用）；验证失败可退回成形、重新调查再验证；默认无自动总编剧
- 版本 `manifest.json` / 编辑器 `VERSION` = **6.2.0**；全量 **26 支 1416 项 0 失败**（test-v2 452 / test-ui-v2 316 / test-desktop 199 / test-worldbook 44 / test-cats 23 / test-drift 31）

## 下一步（等用户）
1. 酒馆（分支 dev）验收 v6.2.0：引擎页新建事件 / 设事件主角与推进权 / 副 API 轻同步 / 简报与真相隔离 / 悬念门槛与验证失败重查 / AI 策划
2. 验收通过 + 用户明确解禁后：`git checkout main && git merge --ff-only dev` → 打附注 tag `v6.2.0` → 推 `main` 与 tag（`main` 之后仍保持禁推）

## 每阶段闸门
`node ext/build-ext.mjs --check` + 全量 `_test/test-*.mjs` + `test-drift` 0 失败 → `relay.mjs checkpoint` → 按 `_docs/GitHub推送方案.md` 推 `dev`。
