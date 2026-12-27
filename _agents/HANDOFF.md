# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）——**C0–C6 功能已落地** + v4.0.1–v4.0.7 修订（关系双栏称谓对话框 + 同词 / 关系目标选条目 / 全分类关系可改 / 注入双称谓两端各挂 / 新建页直接加关系 / 跟随关系回归与提示 / 「不详」补全与 ~ 更新触发 / 新增额度 3·5 / 每块 ≤12 行）；剩「旧测试迁移」与「用户真机 A/B 实测」
- **当前状态**：`待实测`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `072400c` 核心引擎 v2 + 夹具 + `test-v2`（90）；`56cf8da` 世界书 03 重写 + 动态规则 + 面板 UI v2 + `test-ui-v2`；`d1fc50e` 设定方向/模板 v2 + check-world 重写 + 样例；`142ce94` 桌面编辑器 + README/经验库（C6）
- 本轮（见 git log 最新）：v4.0.2–v4.0.7 —— ① 角色/势力关系改为**双栏称谓对话框**（两栏必填 + 第二栏「同词」按钮）；② 加任何关系**一律从对应分类里选条目**（`REL_PICK_SPEC` 按类型限定候选，地理带路径标签；不再 prompt 打名字；`affil`：a=角色 b=势力）；③ **所有分类**的关系行都有「改」：称谓类改称谓（affil prompt / role·orgrel 对话框），无称谓类「改」= 换对象（同一选条目框预选当前，删旧建新，先过 `relEndsOk`）；④ 面板行只显示本方向称谓（缺失「未写称谓」）；⑤ 注入 R1/R5 双称谓两端各挂本端方向的词、单称谓只挂说得通的一端；⑥ 世界书 03 教「乙称:Y」+ 双向示例（3234 字 ≤ 3400）；⑦ 跟随关系回归补全（`test-v2` §11）+ 面板高级区写清作用/限制 + 有关系区分类加「跟着关系里的对方出现」提示；⑧ **「只增不改」修法**：03 + 动态规则把「把「不详」补成正文写明的值 / 已有条目新信息」列为触发器并写明改已有条目用 `~`（只写新写明的字段），`test-v2` §3b 新增 4 项；真机确认「会改，没有问题」（2026-12-27）；⑨ **诊断日志**（设置 → 诊断日志）：本聊天 ring 60 条记每轮写入结果/跳过原因、注入体量、警告，可复制/导出/清空（`test-v2` §12、`test-ui-v2` §8）；`test-v2` 114、`test-ui-v2` 83 全绿

## 下一步最小动作（Next Action）
1. **旧测试迁移（最大剩余）**：以下仍是 v1 夹具 / 旧 DOM，在 dev 上失败或抛错，需改用 `_test/_fixtures.mjs`（`v2Seed/mkBase/roleSpec/geoSpec…`）与新 UI 选择器：
   `test-autosave / test-base / test-bugfix-268 / test-hint / test-item-template / test-panel(2414 行，建议按 test-ui-v2 重写) / test-persist / test-persona-template / test-rel-cascade / test-rel-inline / test-rel-multi / test-search / test-snapshot / test-tplbackup / test-trash / test-trigger / test-world-edit(核心协议已被 test-v2 覆盖) / test-extension(1 项：黑石桥) / verify-bug`
   当前已全绿：`test-v2(114) / test-ui-v2(83) / test-desktop(22) / test-worldbook(41) / test-worldbook-sync(45) / test-drift(31) / test-special-drift(35) / test-special-worldbook(33) / test-special-panel(63) / test-menu(28)`
2. 真机 A/B：注入体量 / 记录率 / 世界书 03 扩字（3306/3400）影响；**「不详」补全 / `~` 主动修改已于 2026-12-27 真机确认「会改，没有问题」**；记忆表格 `deep ≥ 1`（待实测）；旧聊天只读提示与桌面编辑器迁移一份旧模板实测
3. 用户实测稳定后：HANDOFF 重置为空闲 → 常规 merge `dev → main`（严禁强推 / rebase）

## 已拍板决策与避坑（勿推翻）
- 诊断日志（v4.0.7）：本聊天 meta `sjda_diaglog` 环 60 条（r 写入结果 / i 注入体量 / w 警告），设置 → 诊断日志 可看/复制/导出/清空；不注入、不随设定导出、不影响重放
- 需求 v5 冻结；方案 v3（R4 称谓必填 / 世界书 tokenBudget 3600 ≤3400 / 5 条规则位置不动）
- v2 数据：8 类固定 + 隐藏「人物关系」；item `fields`（无 body）；geo `parent`；sub 缺省 势力→其他、角色→人物；旧结构全入口只读；导入只收版本 2（重置基线）
- 关系显示：R1/R5 双称谓两端各挂本端方向的词；单称谓（AI 只写甲称）只挂说得通的一端，**不拿同词冒充反向**（关系不一定是同词）；R2 角色端、R3/R4/R6 两端、R7 历史端 + 连带注入一跳
- 面板加关系：一律走 `openRelAddSheet`（选条目下拉只列对应分类 + 按需称谓栏；`REL_PICK_SPEC` 的 `first:self|target` 决定谁是 a）；新建页先按「添加」校验落盘拿 id 再弹框
- 面板改关系：**每一行都有 改+删**；称谓类改称谓（affil prompt / role·orgrel 双栏框），无称谓类「改」= 换对象（同一选条目框预选当前，删旧建新）；单槽位（owner/master）有值后不再有「更换」按钮
- 新增额度：无设定方向 3 条/轮，有方向 5 条/轮；每块最多 `WE_MAX_OPS=12` 行
- 跟随关系（v4.0.5 保留）：勾跟随+填触发词，本轮有任何关系（R1–R7）的条目在场就跟着注入；一跳、每轮最多 3 条、占 `MAX_INJECT_HIT`；**不教 AI 写 `跟随:是`**（防乱勾撑爆注入），只在面板高级区手动勾 / 模板 / 导入带
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 test-drift；提交前 `node ext/build-ext.mjs` 重建 ext 与 manifest 版本
