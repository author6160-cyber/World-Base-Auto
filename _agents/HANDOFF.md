# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）——C0 夹具/守卫 + C1 核心（Schema/v2 模型/legacy/导出导入）+ C2 写入协议与固定关系已完成；面板 UI / 模板 / 方向 / 世界书 / 旧测试迁移 / 桌面编辑器待做
- **当前状态**：`进行中`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- 本轮（见 `git log` 最新）：`script/编辑器.src.js` 核心引擎 v2：SCHEMA（CAT_DEFS 8 类 / REL_DEFS R1–R7 / FIELD_REL）、`emptyBase/normBase` v2、`readBaseInfo/readRawLegacy` + legacy 门（inject/consume/rebuild/writeBase/trash）、渲染引擎（字段行 / 二级分组 / 地理树+祖先链 / 关系两端 / 历史连带）、写入协议 v2（字段扫描器、`+` 合并、必填、`-` 级联+组回收、`=`/`- =`、后置重挂、layerKey 确定性 id）、导出/导入 v2（只收版本 2、全有或全无、关系按名）、`_test/_fixtures.mjs`、`_test/test-v2.mjs`（90 项全绿）、test-drift 改 CAT_DEFS 守卫、check-world 8 类、ext 重建（v4.0.0）

## 下一步最小动作（Next Action）
1. C3：`books/frag/03-写入格式.md` 重写（键表 / 示例 / 关系表 / 历史口径 / 地理归位）+ skeleton tokenBudget 3600 + `recordBlock` 动态规则 ≤220 字（示例中性名）+ test-worldbook 上限 3400
2. C4：面板 UI（8 类导航 / 地理树 / 二级分组 / Schema 表单 label 契约 / 关系块 / legacy 只读壳 / 删关系类型库 / 搜索与统计）
3. C5：设定方向（cat/sub 下拉+计数）、模板（schema:2 / 旧模板只读 / 合并 id 重映射）、check-world v2、旧测试迁移（25 支，v1 夹具→`_fixtures`）
4. C6：`桌面编辑器.html` + test-desktop.mjs + README / 经验库 + 全量回归

## 已拍板决策与避坑（勿推翻）
- 需求 v5 冻结；方案 v3（R4 称谓必填 / 世界书 tokenBudget 3600 ≤3400 / 5 条规则位置不动）
- v2 数据：8 类固定 + 隐藏「人物关系」；item `fields`（无 body）；geo `parent`；sub 缺省 势力→其他、角色→人物
- id：重放新建由 `layerKey + opIdx + cat + sub + title` 派生；重放/实写同构（weRebuild 出口 normBase）
- 关系显示：R1/R5 单边挂（单向称谓优先挂到说得通的一端）；R2 角色端、R3/R4/R6 两端、R7 历史端 + 连带注入一跳
- legacy（v1）全入口只读：不注入 / 不解析 / 不写 / 不恢复旧回收站；导入 v2 替换是唯一迁移出口（先 pushSnapshot raw）
- 本机 `core.autocrlf=true`：编辑后若出现 CRLF，先统一 LF 再跑 test-drift（提交前 `node ext/build-ext.mjs` 重建 ext）
