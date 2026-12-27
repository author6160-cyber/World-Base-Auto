# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：玩家页（v5.0.0，S1–S3 已实现并全量测试通过）——**待用户真机复验**
- **当前状态**：**待实测**（`main` 仍为 `v4.0.15` = `355b8a3`，禁止把 wip 合入 `main`）
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- 需求：`_docs/需求-玩家页.md` v2 冻结（`878d6e2`）+ `_docs/优化方案-玩家页.md` v2「已实现」（`de7c1b3` 起草，本轮补 §12 实现记录）
- **S0**（`de7c1b3`）：无关系分类（世界规则 / 律法制度 / 力量体系）隐藏「跟随关系」勾选 / 提示 / 徽标（`REL_CATS` 由 `REL_DEFS.ends` 派生 + `canRelCat`；插件 + 桌面 + 测试同步）
- **S1 引擎**：玩家条目 `id="player"`（隐藏于「角色·人物」，`playerExt` 存 货币/账户/负债/物品）+ `normPlayerExt` 确定性兜底 id；`【玩家】` 注入块置顶 `coreText`（含 `【玩家维护】` 极简语法）+ 全局开关 `sjda_pinject`；`~` 字段级改（禁 名称/性别，仅 `PLAYER_AI_FIELDS`）+ `$` 行协议（金钱 / 负债 / 物品，余额不足挡下、负债须正文动作、同名同位置累加）；`portableOfBase/parseImportEx` + `tplPortableOf` 带 `玩家`；`check-world` 校验 `玩家` 并作关系端点
- **S2 面板**：`TAB_IDS` 加 `player`（设定页前「玩家」页，默认页，`ensurePlayerForPanel` 首次自动取 `<user>` 名，之后不改）；`playerPageHtml`（身份 / 关系 / 金钱汇总+货币设置+账户+负债 / 物品随身+其他含位置）；设置浮层新增「注入玩家状态」开关（`data-sjda-pswitch`）
- **S3 桌面**：`桌面编辑器.html` 玩家/设定双页签 + 玩家页全套浮层 + `玩家` 导入导出/模板/`parsePortable` 先解析玩家；`_test` 新增 §17（引擎 36 项）/ 5k（24 项）/ 9c（17 项）/ snapshot 8 项
- 全量 **28 支断言测试 1032 项 0 失败**（test-v2 187 / test-ui-v2 136 / test-desktop 173 / test-snapshot 15 / test-drift 31 等）；文档：README 顶部 v5.0.0 + 变更表、需求/方案状态、经验库

## 下一步最小动作（Next Action）
1. **用户真机复验（酒馆）**：更新 `dev` → ① 玩家页首次打开自动建玩家且名称带 `<user>`，改名/改性别后不再自动；② 注入 `【玩家】` 块置顶 + 设置开关可关；③ AI 用 `~ 角色｜玩家名｜字段:值` 与 `$` 行改年龄/衣装/金钱/物品、删楼回退后状态复原、余额不足被挡、名称/性别改不动；④ 模板套用 / 便携导出导入带玩家；⑤ 与记忆表格、Prompt Template 同场不冲突
2. 复验通过后：HANDOFF 置空闲 → 常规 `git merge` 将 `dev` 合入 `main`（禁强推/rebase）→ 回复用户合入回执
3. 待定：`script/编辑器.src.js` 的 `VERSION` 常量 / `manifest.json` 版本仍为 `4.0.0`，是否随 v5.0.0 升号需用户拍板（改动会触及版本联动校验）

## 已拍板决策与避坑（勿推翻）
- 玩家不进第 9 类；单玩家；名称首次取 `<user>`、之后不自动；性格不设；衣装单栏多行；名称/性别 AI 不可改
- 金钱允许负债且与账户分离（多债主分别记）；余额不足直接挡下；负债须正文借贷动作；玩家页随设定模板保存
- `$` 行与 `~` 行走同一 patch 重放（可回退、不进回收站）；`weAddV2` 命中玩家 / `weDelV2` 玩家一律挡下
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `_test/test-drift.mjs`；提交前 `node ext/build-ext.mjs` 重建 ext
