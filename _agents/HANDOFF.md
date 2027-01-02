# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态并清理 `_agents/handoff/`。

- **活跃分支**：`dev`（`v6.22.0` 已终验通过；`main` 仍停在 `v6.21.0` 且保持禁推）
- **当前目标**：`T-016`（`v6.22.0`）交易标价与自动扣款闭环、结构化时间与年龄自动联动、及 MVU 共存保护
- **当前状态**：**待实测**（`T-016` Round 2 终验 `APPROVED` / `DONE`，待酒馆 `dev` 分支实测后决定是否合入 `main`）
- **最近更新**：2027-01-02

## 已完成（近期里程碑）
- `c3ae61a`：`T-016`（`v6.22.0`）方案归档 `_docs/方案-v6.22.0-交易自动扣款与时间年龄联动.md` 与 `plan.md`。
- `33529c6`：`T-016` Round 1 核心功能与专项测试落地。
- `ec69af0`：`T-016` Round 2 修复 UI 双开关监听、`skipN` 时序、日期 `era` 与漏扣正则（`npm run test:strict` 32/32、1730 断言全绿）。

## 下一步最小动作（Next Action）
- 在酒馆切换/更新 `dev` 分支实测 `v6.22.0`（购买明码标价与扣款、跨年/过生日年龄上调、MVU 双开关）；若确认发版再由用户明确解禁合并 `main`。

## 已拍板决策与避坑（勿推翻）
- **`main` 禁推有效**：未经用户明确解禁，严禁向 `main` 推送 / 合并 / 打 tag。
- 副 API 自动年龄上调通过标准 `~ 角色｜名｜年龄:新值` 写入 `o.patches[key].lines` 保证删楼/Swipe 精确回滚，且跳过同轮 AI 已显式改年龄的角色。
- MVU 共存红线：绝不碰 `stat_data`；清洗 `<UpdateVariable>`；`sjda_playtrade` 与 `sjda_autoage` 按聊天独立可关，无账户时交易规则自动静默。
- 红线：严禁手改 `ext/editor.js`/`ext/rules.js`；全仓纯 LF；严禁对 `dev` force-push。
