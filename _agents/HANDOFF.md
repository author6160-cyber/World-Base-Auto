# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）——**功能已落地 + 全部旧测试已迁到 v4**（v4.0.1–v4.0.8：关系对话与选条目 / 全分类关系可改 / `~` 改为「会改」+「不详」补全 / 跟随关系回归 / 诊断日志 / 旧测试迁移）；剩「用户真机 A/B」与合回 `main`
- **当前状态**：`待实测`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `072400c` 核心引擎 v2 + 夹具；`56cf8da` 世界书 03 + 动态规则 + 面板 UI v2；`d1fc50e` 设定方向/模板 v2 + check-world；`142ce94` 桌面编辑器 + README/经验库（C6）
- v4.0.2–v4.0.7：关系双栏称谓对话框（同词按钮）/ 加关系从对应分类选条目（`REL_PICK_SPEC`）/ 所有分类关系行可「改」/ 注入 R1/R5 双称谓两端各挂 / 跟随关系回归（`test-v2` §11）+ 面板提示 /「不详」补全与 `~` 更新句（用户真机确认「会改，没有问题」）/ 诊断日志（设置 → 诊断日志，`sjda_diaglog` 环 60）
- **v4.0.8 测试迁移（本次）**：v1 旧测试全部改成 v4 测试 —— 共享夹具 `_test/_v2h.mjs`（核心）、`_test/_v2ui.mjs`（jsdom UI）；重写/迁移 18 支：`world-edit`(协议边界) `base`(基础层) `rel-multi`(多条关系聚合) `trigger` `persist` `autosave` `extension` `rel-inline` `rel-cascade` `trash` `search` `hint` `snapshot` `bugfix-268` `item-template` `persona-template` `tplbackup` `panel`(综合烟测)；`verify-bug`/`audit-injection` 同步 v4；**顺带修 v4 bug**：`applyTemplateIfEmpty` 判空改用 `countItems`（v4 恒带 8 空分类，旧判 `cats.length` 让「模板绑用户 / 新聊天自动套用」从未生效）

## 下一步最小动作（Next Action）
1. 全量回归（28 支断言测试共 **740 项全绿**）：`for f in _test/test-*.mjs; do node $f; done`（`test-drift` 守 LF + 产物同步，改 `script/` 后先 `node ext/build-ext.mjs`）
2. 真机 A/B：注入体量 / 记录率 / 世界书 03 扩字（3306/3400）影响；**「不详」补全 / `~` 主动修改已于 2026-12-27 真机确认「会改，没有问题」**；记忆表格 `deep ≥ 1`（待实测）；旧聊天只读提示与桌面编辑器迁移一份旧模板实测
3. 用户实测稳定后：HANDOFF 重置为空闲 → 常规 merge `dev → main`（严禁强推 / rebase）

## 已拍板决策与避坑（勿推翻）
- 诊断日志：本聊天 meta `sjda_diaglog` 环 60 条（r 写入结果 / i 注入体量 / w 警告），设置 → 诊断日志 可看/复制/导出/清空；不注入、不随设定导出、不影响重放
- 测试迁移原则：旧 v1 语义（7 类 / 正文整段 / 自由关系 / 想法 / 关系浮层）**直接替换为 v4 语义**，不再保留 v1 断言；`test-panel` 旧 2414 行降为综合烟测（专项在 test-ui-v2 / test-search / test-hint / test-trash / test-rel-* / test-*-template）；新测试统一 `import` `_v2h/_v2ui`
- 需求 v5 冻结；方案 v3（R4 称谓必填 / 世界书 tokenBudget 3600 ≤3400 / 5 条规则位置不动）
- v2 数据：8 类固定 + 隐藏「人物关系」；item `fields`（无 body）；geo `parent`；sub 缺省 势力→其他、角色→人物；旧结构全入口只读；导入只收版本 2（重置基线）
- 关系显示：R1/R5 双称谓两端各挂本端方向的词；单称谓只挂说得通的一端（不拿同词冒充反向）；R2 角色端、R3/R4/R6 两端、R7 历史端 + 连带注入一跳
- 面板加关系走 `openRelAddSheet`（按分类限定候选）、改关系每行 改+删（无称谓类「改」= 换对象）；新增额度 3/5 条/轮、每块 ≤12 行
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 test-drift；提交前 `node ext/build-ext.mjs` 重建 ext 与 manifest 版本
