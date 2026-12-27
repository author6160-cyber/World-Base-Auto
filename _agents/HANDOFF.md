# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）——**C0–C6 功能已落地** + 关系双向称谓修复（v4.0.1 待 bump）；剩「旧测试迁移」与「用户真机 A/B 实测」
- **当前状态**：`待实测`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `072400c` 核心引擎 v2 + 夹具 + `test-v2`（90）；`56cf8da` 世界书 03 重写 + 动态规则 + 面板 UI v2 + `test-ui-v2`；`d1fc50e` 设定方向/模板 v2 + check-world 重写 + 样例；`142ce94` 桌面编辑器 + README/经验库（C6）
- 本轮（见 git log 最新）：**修复「在 A 角色建关系、B 角色只显示名字无称谓」**——面板添加 role/orgrel 补问反向称谓（可留空，写入 `ba`）；面板行本端称谓空时用反向称谓显示「本人是对方的X」，两端皆空显示「未写称谓」；给 role/orgrel 行加「改」按钮（`panelRelEdit` 支持五段 attr `kind|a|b|enc(ab)|enc(ba)` 双向改名，不走回收站）；`test-ui-v2` 新增 5b 节 7 项（47 通过）

## 下一步最小动作（Next Action）
1. **旧测试迁移（最大剩余）**：以下仍是 v1 夹具 / 旧 DOM，在 dev 上失败或抛错，需改用 `_test/_fixtures.mjs`（`v2Seed/mkBase/roleSpec/geoSpec…`）与新 UI 选择器：
   `test-autosave / test-base / test-bugfix-268 / test-hint / test-item-template / test-panel(2414 行，建议按 test-ui-v2 重写) / test-persist / test-persona-template / test-rel-cascade / test-rel-inline / test-rel-multi / test-search / test-snapshot / test-tplbackup / test-trash / test-trigger / test-world-edit(核心协议已被 test-v2 覆盖) / test-extension(1 项：黑石桥) / verify-bug`
   当前已全绿：`test-v2(90) / test-ui-v2(47) / test-desktop(22) / test-worldbook(41) / test-worldbook-sync(45) / test-drift(31) / test-special-drift(35) / test-special-worldbook(33) / test-special-panel(63) / test-menu(28)`
2. 真机 A/B：注入体量 / 记录率 / 世界书 03 扩字（3170/3400）影响；记忆表格 `deep ≥ 1`（待实测）；旧聊天只读提示与桌面编辑器迁移一份旧模板实测
3. 用户实测稳定后：HANDOFF 重置为空闲 → 常规 merge `dev → main`（严禁强推 / rebase）

## 已拍板决策与避坑（勿推翻）
- 需求 v5 冻结；方案 v3（R4 称谓必填 / 世界书 tokenBudget 3600 ≤3400 / 5 条规则位置不动）
- v2 数据：8 类固定 + 隐藏「人物关系」；item `fields`（无 body）；geo `parent`；sub 缺省 势力→其他、角色→人物；旧结构全入口只读；导入只收版本 2（重置基线）
- 关系显示：注入侧 R1/R5 单边挂（单向称谓优先挂到说得通的一端）；R2 角色端、R3/R4/R6 两端、R7 历史端 + 连带注入一跳。**面板侧 R1/R5 两端都列（行带两端称谓）**
- 新建条目页的关系区仍是「保存这一条后再添加」（关系边要引用条目 id）；是否改成「点按钮先校验落盘再选关系」待用户确认
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 test-drift；提交前 `node ext/build-ext.mjs` 重建 ext 与 manifest 版本
