# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）——C0/C1/C2/C4 已落地（核心引擎 + 面板 UI v2 + 世界书 03 重写）；C3 剩余项（tests）、C5（方向 / 模板 / check-world / 旧测试迁移）、C6（桌面编辑器 / README / 经验库）待做
- **当前状态**：`进行中`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `072400c`：核心引擎 v2（SCHEMA / v2 模型 / legacy 门 / 渲染 / 写入协议 / 固定关系 / 导出导入）+ `_test/_fixtures.mjs` + `_test/test-v2.mjs`（90 项）
- 本轮（见 git log 最新）：C3 世界书 `03-写入格式.md` 重写（8 类键表 / 示例 / 关系七种 / 历史口径 / 地理归位；总字数 3170 ≤ 3400；tokenBudget 3600；5 条规则 position/depth/order 不动）+ `recordBlock` 动态规则（中性名示例 / 历史例外 / 关系短示例 / 地理归位）；C4 面板：固定 8 类导航、地理缩进树、二级分组、Schema 表单（label 在输入框上方、placeholder 不含字段名、必填 *）、关系块（prompt 添加/改/删）、legacy 只读壳、搜索路径、体量统计 v2、删除旧关系浮层与关系类型库；`_test/test-ui-v2.mjs`（40 项全绿）

## 下一步最小动作（Next Action）
1. C5：`dirFormHtml` 分类改 8 类下拉 + `normGoals` 保留 sub、`goalCatCount` 按 (cat,sub)、`goalLines` 示例改字段写法（`~ 分类｜标题｜字段:…`）；`goalMarkModifyDone` 已适配
2. C5：模板 `schema:2` / 旧模板只读 / `tplNormLib` 保留 raw / `tplBackupParse` 按版本分派 / `mergeBase` 已 id 重映射
3. C5：`check-world.mjs` 改 v2（8 类 + 字段 + 关系）；旧测试迁移（v1 夹具→`_fixtures.mjs`，旧 DOM 断言→新 UI；`test-panel` 2414 行可大改或拆）
4. C6：`桌面编辑器.html` + `test-desktop.mjs`（旧导出 → 手动改 v2 骨架 → 校验 → 导出） + README / 经验库回写 + 全量回归

## 已拍板决策与避坑（勿推翻）
- 需求 v5 冻结；方案 v3（R4 称谓必填 / 世界书 tokenBudget 3600 ≤3400 / 5 条规则位置不动）
- v2 数据：8 类固定 + 隐藏「人物关系」；item `fields`（无 body）；geo `parent`；sub 缺省 势力→其他、角色→人物
- id：重放新建由 `layerKey + opIdx + cat + sub + title` 派生；重放/实写同构（weRebuild 出口 normBase）
- 关系显示：R1/R5 单边挂（单向称谓优先挂到说得通的一端）；R2 角色端、R3/R4/R6 两端、R7 历史端 + 连带注入一跳
- legacy（v1）全入口只读：不注入 / 不解析 / 不写 / 不恢复旧回收站；导入 v2 替换是唯一迁移出口（先 pushSnapshot raw）
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 test-drift；提交前 `node ext/build-ext.mjs` 重建 ext 与 manifest 版本
