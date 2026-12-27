# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：玩家页（玩家状态：身份 / 关系 / 金钱 / 物品）——**需求 v2 已冻结**（`_docs/需求-玩家页.md`），下一步写优化方案
- **当前状态**：进行中
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `355b8a3`：v4.0.15 真机验收通过 → `dev` 快进合入 `main`（当前 `main` = `dev` = `355b8a3`）；旧 `main` 归档 tag `v3.2.0-legacy-main`（`5c9040b`）；HANDOFF 曾置空闲
- `e5e4fc5`：新增 `_docs/需求-玩家页.md` v1 草案（Q1–Q12 并入 + 代定 D1–D8）；`878d6e2`：需求 v2 冻结（种族 AI 可改 / 余额不足挡下 / 不做重置入口）
- **本轮 S0（bugfix + 优化方案）**：① 修「跟随关系」对无关系分类（世界规则 / 律法制度 / 力量体系）无效仍显示 —— `REL_CATS` 由 `REL_DEFS.ends` 派生，隐藏勾选/提示/徽标（地理保留；高级区地理触发提示仅地理显示），插件 + 桌面 + 测试同步（ui 112 / desktop 156）；② 新增 `_docs/优化方案-玩家页.md` v1（数据模型 `id=player` + `playerExt` / 注入 / `$` 协议 / 面板 / 桌面 / 测试分期）

## 下一步最小动作（Next Action）
1. **S1 引擎**：玩家帮助函数 + `normItem/countItems/renderText/countRenderItems/sizeReport` 分支 + `【玩家】` 注入块与开关 + `~`/`+`/`-` 玩家权限 + `$` 行（`wePlayerOp` / `weFormatOpLabel` / `weApply`）+ `portableOfBase/parseImportEx` 玩家字段 + `check-world` + `test-v2` §17
2. **S2 面板**：`TAB_IDS` 加 `player`（默认页/自动建玩家）+ `playerPageHtml`（身份 / 关系 / 金钱 / 物品 + sheet）+ 设置「注入玩家状态」开关 + `test-ui-v2`
3. **S3 桌面**：`桌面编辑器.html` 玩家页签 + `玩家` 导入导出/校验 + `test-desktop`；**S4** 全量测试 + 文档同步 + 真机验证清单 → 验收后 HANDOFF 置空闲 → 常规 merge `dev → main`

## 已拍板决策与避坑（勿推翻）
- 玩家不进第 9 类；单玩家；名称首次取 `<user>`、之后不自动；性格不设；衣装单栏多行
- 金钱允许负债且与账户分离（多债主分别记）；余额不足直接挡下；负债须正文借贷动作；玩家页随设定模板保存；模板 / 便携 / 桌面都带玩家
- 玩家条目 `id="player"`；AI 可改 年龄 / 种族 / 外貌 / 衣装 / 爱好 / 补充 / 关系 / 金钱 / 物品；**AI 禁改仅 名称 / 性别**
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `_test/test-drift.mjs`；提交前 `node ext/build-ext.mjs` 重建 ext（本轮无代码改动）
