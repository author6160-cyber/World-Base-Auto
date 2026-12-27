# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：玩家页（v5.0.0）+ 隐藏层修复（有设定方向时不美化）——保前端卡片不重绘 + TauriTavern ChatSurface 内容处理器，待用户真机复验
- **当前状态**：**待实测**（`main` 仍为 `v4.0.15` = `355b8a3`，禁止把 wip 合入 `main`）
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- 需求：`_docs/需求-玩家页.md` v2.1；`_docs/优化方案-玩家页.md` v2「已实现」（§12 记录）
- **S0**（`de7c1b3`）：无关系分类隐藏「跟随关系」；**S1–S3**（`4911540`）：玩家条目 `id="player"` + `playerExt` + `【玩家】` 注入块 + `~`/`$` 行协议 + 玩家页签 + 模板/便携/桌面/`check-world`
- **名称宏**（`79c1d61`）：两端默认名存 `<user>` 宏（旧默认「玩家」迁移）；注入前 `macroResolve`（优先 `substituteParams`）换成角色名；`titleHitsItem` 认 真名 / `<user>` / `{{user}}` / 「玩家」
- **`<user>` 路径冲突 + 金钱配置**（`782cb05`）：`<user>` 含 `>` 不再被当地理路径（插件 `weRelResolve` / `parseImportEx.findOne`、桌面 `parsePortable.findByName`、`check-world.findOne`）；币种区两端常显、无币种点「＋ 账户/负债」先弹添加币种并续接、添加币种带快捷预设、`$` 行错误指路
- **本轮 改条目名回归**（回答「3.2 改名关系名称不变」）：确认 v4/v5 关系边只存 id → 改名后两端显示 / 注入 / 导出自动新名（`relIndex` 现算）；补齐文本残留：① 触发词与旧标题完全相等的词改名时跟着换（`followTriggerRename` / `followTriggerRenameD`，插件 `saveItemV2`·`weUpdV2` + 桌面 `saveForm`）；② `$ 负债` 新建/累加对唯一同名 角色/势力 条目自动挂 `ref`（`findCreditorRef`），匹配改用 `creditor || creditorName`（条目改名后新名/旧名都能对上），负债浮层债主预填现名、选关联条目时以条目现名覆盖 creditor（两端同构）
- **归档分支清理（2026-12-27）**：旧 `v4`/`v5` 分支 `archive/v4`、`archive/v5` 先加 `DEPRECATED.md` + README 置顶废弃横幅（`c356933` / `9ff4835`），经用户确认后**已删除远端与本地分支**；现仅保留 `main`、`dev`、`legacy/v3.2` 分支 + 历史标签 `v4.4.6` / `v5.0.2` 等。`README.md` 顶部（并修复此前重复块/截断行）、`经验库/README.md`、`废案.md`、需求文档同步「已废弃、分支已删、仅 tag 保留」；`test-drift` §5（3 项）守卫声明不被删；**`main` 任何改动必须先经用户确认**（暂不动 main）
- **AI 写入保护（用户实盘样本：明确年龄被写成「不详」+ 整条 `+` 写回）**：03 键表头/更新行与动态规则收紧（正文写明的照原文写、仅正文没提的必填才写「不详」、已有明确值不许改成「不详」；改已有条目只用 `~`、`+` 只用于新建；03 **3397** 字 / 动态 **536** 字，不再宣传 `+` 同名合并）；引擎三处（`weUpdV2` / `weAddV2` 同名合并 / `weUpdV2Player`）禁止「不详/未知/不明/未知晓」覆盖已有明确值（挡下进反馈）；`test-v2` §19（8 项）+ `test-worldbook` 43
- **已撤回**（同日）：`dd87ff6`「Global 隐藏正则自动置顶」在真机 **TauriTavern 2.5.1（兼容基线 ST 1.19.1）** 出现**老楼层美化闪烁 / 不停加载** → 已全部恢复为 `d80d992` 的状态（不创建 Global 正则）；另加一次性 `cleanupLegacyHideRegex()`（activate 时把上一版残留的 `sjda-world-edit-hide` 从 `extensionSettings.regex` 删掉，只认我们 id/名称、不碰用户正则），test-extension 新增 1 项（现 50）。**已定论**：核对 `st-memory-enhancement` v2.2.20 源码——它**完全不碰 ST 正则**（无 `extensionSettings.regex`/`markdownOnly`/`getRegexedString`/`messageFormatter`，只读 `chat[i].mes` 用 `/<tableEdit>(.*?)<\/tableEdit>/gs` 解析；显示隐藏交给预设正则或独立 API 模式）→ **不再自动往 ST 正则表插脚本**；要抢先后就把删块正则放**预设侧**
- **隐藏层「就地清理」**（`d21fea0`）：含块楼不再整条重绘；DOM 干净只记指纹；有泄漏先 `cleanLeakedWorldEditInDom` 删块（含 `</world_edit>` 字面，新增 `WE_ANY_RE`），保住美化 iframe
- **隐藏层修2（保前端卡片 + ChatSurface 内容处理器，2026-12-27）**：源码核实 TauriTavern 2.5.1 的 ChatSurface（内容准备 → 酒馆助手 `prepareContent` 在 detached 内容包 `.TH-render`/claim → 异步挂 iframe；事后重绘会拆卡片且可能 fault 整个 epoch）。改：① 楼层含 `iframe/.TH-render/.xiaobaix-iframe-wrapper` → **绝不整条重绘**（残留也只保卡片 + log）；混排文本节点只剪探针子串；② 钩子一律 `streaming:true` 删块（漏闭标签也删）+ 可重试注册（APP_READY/CHAT_CHANGED/首帧）；③ `manifest.hooks.chatSurface=registerChatSurface` → `api.registerContentProcessor('world-base-auto/world-edit-hide')`（`cleanDisplayHtml` 在 HTML 字符串阶段剪块，含卷进 `<pre><code>` 的块；不抛错；`activate` 迟到补注册 catch）；④ 设置抽屉加「隐藏诊断」行（钩子/命中/TauriTavern托管/最近楼层）
- 全量 **28 支断言测试 1108 项 0 失败**（test-v2 220 / test-ui-v2 145 / test-desktop 187 / test-snapshot 17 / test-worldbook 43 / test-worldbook-sync 45 / test-extension 63 / test-drift 34 等）；文档 README / 需求 / 方案 §12 / 经验库

## 下一步最小动作（Next Action）
1. **用户真机复验**：① TauriTavern 更新 `dev` 后**重启 app（清 WebView 缓存）** → 有设定方向时重新生成 → 正文美化应正常；若仍异常：看 扩展设置 →「世界基底（自动）」里的「隐藏诊断」一行 + 发一条出问题楼层的原文（是否存在 `<now_plot>` 外的 `<world_edit>` / 块是否漏闭标签）；② 桌面刷新（Ctrl+F5）→ 便携导出校验 0 错误；③ 玩家页币种常显 / `$ 金钱` 生效；④ 注入 `【玩家】` 头行显示角色名；⑤ 改名跟随、模板/便携带玩家
2. **隐藏策略（已定论）**：保持内置三层隐藏（interceptor + messageFormatter 钩子 + DOM 重绘兜底），**不自动写 `extensionSettings.regex`**；用户侧如需和预设美化抢先后，在**预设自带正则**加删块脚本（与预设美化同处）。用户运行环境记为 **TauriTavern**（2.5.1 / 兼容 1.19.1）
3. 复验通过后：HANDOFF 置空闲 → 常规 `git merge` 将 `dev` 合入 `main`（禁强推/rebase）→ 回复用户合入回执
4. 待定：`VERSION` 常量 / `manifest.json` 版本仍为 `4.0.0`，是否随 v5.0.0 升号需用户拍板

## 已拍板决策与避坑（勿推翻）
- 玩家不进第 9 类；单玩家；默认名 `<user>` 宏、可改固定名；名称/性别 AI 不可改；`$` 行只做增减，账户/币种须玩家页手动建
- 金钱允许负债且与账户分离（多债主分别记）；余额不足直接挡下；负债须正文借贷动作；玩家页随设定模板保存
- 关系按 id 存（不存名字副本）；称谓 / 位置 / 未关联条目的债主是文本不跟随；`<user>` 等宏名在所有按名解析处先排除地理路径分支
- 旧 v4/v5 分支**已废弃且已删除**（仅标签 `v4.4.6` / `v5.0.2` 保留）：与当前主线 `v4.0.x`/`v5.0.0` 不是同一套架构，禁止参照 / 复用；`test-drift` §5 守卫该声明不被删
- **`main` 任何改动（提交 / 合并 / 推送 / 打 tag）都必须先经用户明确确认**；用户 2026-12-27 指示「main 暂时不动」，未经确认不得动 main
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 `_test/test-drift.mjs`；提交前 `node ext/build-ext.mjs` 重建 ext
