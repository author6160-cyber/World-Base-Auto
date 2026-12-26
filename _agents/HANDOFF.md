# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）——C0/C1/C2/C3/C4 与 C5（方向 / 模板 / check-world）已落地；剩 C6（桌面编辑器 / README / 经验库）与**旧测试迁移**
- **当前状态**：`进行中`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `072400c`：核心引擎 v2 + 夹具 + `test-v2.mjs`（90）
- `56cf8da`：世界书 `03` 重写（3170 字 / tokenBudget 3600）+ 动态规则 + 面板 UI v2 + `test-ui-v2.mjs`（40）
- 本轮（见 git log 最新）：设定方向适配 v2（分类 8 类下拉 + 二级下拉 + goalCatCount(cat,sub) + goalLines 字段写法 + goalMarkModifyDone）；模板适配（`schema:2` 标记、旧模板只读保留（导出/删除，不可套用/绑定/改名/设默认）、备份 `版本:2` 含「旧模板备份」、`tplPortableOf` v2、`itplApply` 走 mergeBase）；`check-world.mjs` 重写为 v2（8 类/字段/地理树/关系校验，样例 `_docs/样例-设定-v4.json` 0 错）

## 下一步最小动作（Next Action）
1. C6：`桌面编辑器.html`（单文件：读旧导出 v1 / 旧模板备份 → 只读展示全部条目+关系 → v2 骨架 textarea → 校验（内嵌精简 schema）→ 导出 `{版本:2, 基础模板:[{名称, 设定:{分类, 关系}}]}`）+ `_test/test-desktop.mjs`（jsdom：导出 JSON 可被 parseImportEx 接受）
2. C6：README（4.0.0 / v2 协议 / 旧结构只读 / 桌面编辑器迁移步骤 / 记忆表格 deep≥1 待实测）+ 经验库回写 + `_agents/HANDOFF` 最终态
3. 旧测试迁移（**重要，当前多数旧 test-*.mjs 仍是 v1 夹具 / 旧 DOM，会失败/报错**）：`test-base / test-world-edit / test-panel / test-trash / test-search / test-rel-* / test-snapshot / test-tplbackup / test-item-template / test-persona-template / test-autosave / test-persist / test-hint / test-trigger / test-bugfix-268 / test-menu / verify-bug` → 改用 `_fixtures.mjs` v2 夹具与新 UI 选择器；`test-panel`（2414 行）可拆/重写为 `test-ui-v2` 风格
4. 真机 A/B 待用户实测（注入 / 记录率 / 世界书 03 扩字影响）

## 已拍板决策与避坑（勿推翻）
- 需求 v5 冻结；方案 v3（R4 称谓必填 / 世界书 tokenBudget 3600 ≤3400 / 5 条规则位置不动）
- v2 数据：8 类固定 + 隐藏「人物关系」；item `fields`（无 body）；geo `parent`；sub 缺省 势力→其他、角色→人物
- 关系显示：R1/R5 单边挂（单向称谓优先挂到说得通的一端）；R2 角色端、R3/R4/R6 两端、R7 历史端 + 连带注入一跳
- legacy（v1）全入口只读：不注入 / 不解析 / 不写 / 不恢复旧回收站；导入 v2 替换是唯一迁移出口（先 pushSnapshot raw）
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 test-drift；提交前 `node ext/build-ext.mjs` 重建 ext 与 manifest 版本
