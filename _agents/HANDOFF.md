# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：`dev`（`main` 停在 `v6.21.0` 且保持禁推）
- **当前目标**：`T-016`（`v6.22.0`）落地交易标价与自动扣款闭环、结构化时间与年龄自动联动、及 MVU 角色卡共存保护
- **当前状态**：`进行中`（Planner 规划完成 → `READY_FOR_DEV`，待 Worker 接单实施）
- **最近更新**：2027-01-02

## 已完成（近期里程碑）
- `3f11f37`：`v6.21.0` 发版归零完成（`main = dev` 基线）。
- 本轮规划：已归档 `_docs/方案-v6.22.0-交易自动扣款与时间年龄联动.md`，并写入 `_agents/handoff/plan.md` 与 `state.json`（`T-016`）。

## 下一步最小动作（Next Action）
- Worker 切入后先跑 `node _agents/scripts/relay.mjs status` 拉齐 `dev`，按 `_agents/handoff/plan.md` 实现 `ext/shared.js`、`script/src/*`、`books/frag/03-写入格式.md`、`_test/check-world.mjs` 与 `_test/test-trade-age.mjs`，跑 `npm run build && npm run check && npm run test:strict` 后推送回交验收。

## 已拍板决策与避坑（勿推翻）
- **`main` 禁推有效**：未经用户明确解禁，严禁向 `main` 推送 / 合并 / 打 tag。
- 副 API 自动年龄上调必须生成标准 `~ 角色｜名｜年龄:新值` 写入 `o.patches[key].lines` 保证删楼/Swipe 精确回滚，且跳过同轮 AI 已显式改年龄的角色。
- MVU 共存红线：绝不碰 `stat_data`；清洗 `<UpdateVariable>`；`sjda_playtrade` 与 `sjda_autoage` 按聊天独立可关，无账户时交易规则自动静默。
- 红线：严禁手改 `ext/editor.js`/`ext/rules.js`；全仓纯 LF；严禁对 `dev` force-push。
