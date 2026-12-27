# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：玩家页（v5.0.0）——**已实现 + 默认名改 `<user>` 宏，待用户真机复验**
- **当前状态**：**待实测**（`main` 仍为 `v4.0.15` = `355b8a3`，禁止把 wip 合入 `main`）
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- 需求：`_docs/需求-玩家页.md` v2.1（`878d6e2` v2 冻结 + 本轮名称宏）；`_docs/优化方案-玩家页.md` v2「已实现」（`de7c1b3` 起草 + §12）
- **S0**（`de7c1b3`）：无关系分类（世界规则 / 律法制度 / 力量体系）隐藏「跟随关系」勾选 / 提示 / 徽标
- **S1–S3**（`4911540`）：玩家条目 `id="player"` + `playerExt`（货币/账户/负债/物品）；`【玩家】` 注入块置顶 + `【玩家维护】` 尾行 + `sjda_pinject` 开关；AI `~` 改字段（仅名称/性别不可改）+ `$` 行（余额不足挡下 / 负债须正文动作 / 物品 +/-/~）；玩家页签（设定页前，默认页）+ 身份/关系/金钱/物品；模板/便携/桌面/`check-world` 带 `玩家`
- **本轮修正（名称宏）**：玩家默认名不再取 `curPersona().name` 快照 / 桌面写死「玩家」→ 两端统一存 **`<user>`**；注入前 `macroResolve`（优先 `ctx().substituteParams`，兜底 `<user>`/`{{user}}`→`name1`）替换成当前用户角色名（`inject` / 预览 / `sizeReport` / `injPageHtml`）；引擎 `titleHitsItem` 在标题为宏时认 真名 / `<user>` / `{{user}}` / 「玩家」（`weLocateItem` / `weRelResolve` / `weAddV2`），改自定义名后只认自定义名；旧默认「玩家」在 `normPlayerItem` / `playerFromPortable(D)` 自动迁移
- 全量 **28 支断言测试 1043 项 0 失败**（test-v2 197 / test-ui-v2 137 / test-desktop 173 / test-snapshot 15 / test-drift 31 等）；文档 README / 需求 v2.1 / 方案 §12 / 经验库

## 下一步最小动作（Next Action）
1. **用户真机复验（酒馆更新 `dev`）**：① 玩家页首次打开自动建玩家、名称显示 `<user>`，注入 `【玩家】` 头行与维护指引里的名字应变成当前用户角色名（不再出现 `玩家` 或字面 `<user>`）；② 设置「注入玩家状态」开关；③ AI 用 `~ 角色｜<真名>｜年龄:18` / `$ 金钱｜现金｜-30元` 维护、删楼回退复原、余额不足挡下、名称/性别改不动；④ 模板套用 / 便携导出导入带玩家；⑤ 桌面编辑器玩家页默认名 `<user>`、往返一致
2. 复验通过后：HANDOFF 置空闲 → 常规 `git merge` 将 `dev` 合入 `main`（禁强推/rebase）→ 回复用户合入回执
3. 待定：`script/编辑器.src.js` 的 `VERSION` 常量 / `manifest.json` 版本仍为 `4.0.0`，是否随 v5.0.0 升号需用户拍板

## 已拍板决策与避坑（勿推翻）
- 玩家不进第 9 类；单玩家；默认名 `<user>` 宏、可改固定名；性格不设；衣装单栏多行；名称/性别 AI 不可改
- 金钱允许负债且与账户分离（多债主分别记）；余额不足直接挡下；负债须正文借贷动作；玩家页随设定模板保存
- `$` 行与 `~` 行走同一 patch 重放（可回退、不进回收站）；`weAddV2` 命中玩家 / `weDelV2` 玩家一律挡下
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `_test/test-drift.mjs`；提交前 `node ext/build-ext.mjs` 重建 ext
