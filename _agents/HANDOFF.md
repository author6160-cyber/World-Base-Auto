# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 `author6160-cyber`，可直接 push）
- **当前目标**：设定页大改——第三步优化方案 v3 完成（`_docs/优化方案-设定页大改.md`，经第四步双评审 + 第 6 步用户首轮意见修订），待用户批准后按 C0–C6 执行；未动功能代码
- **当前状态**：`进行中`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `70bcb99` / `eb7ca18` / `c48fc90` / `948f324` / `c262b08` / `501372c`：经验库插件 + 需求文档 v1–v5；`05b69b6` HANDOFF 已推送标记
- 本轮（见 `git log` 最新）：`_docs/优化方案-设定页大改.md` v2（Schema 单一真源、v2 数据模型与 layerKey id、R1–R7 与 `=` 语法、写入扫描器/合并/级联组恢复/后置重挂、注入渲染与动态规则 ≤260 字、`03` 键表下沉、面板/表单/关系块、导入导出 v2/模板/桌面编辑器、C0–C6、评审修订记录）

## 下一步最小动作（Next Action）
1. 等用户第 6 步批准 v3（已落实：R4 隶属称谓必填、允许世界书扩字 tokenBudget 3600 / ≤3400、5 条规则 position/depth/order 不动；R1 限人物↔人物 / 地理同名口径 / 规范关系词表用户未提异议，按方案执行）
2. 通过后从 C0 开始：`_test/_fixtures.mjs` + 守卫调整（test-drift 校验 CAT_DEFS、check-world v2、退役清单移除桌面编辑器）→ C1 → C2 → C3 → C4 → C5 → C6
3. 每个 checkpoint：相关测试 → 更新 HANDOFF → `node _agents/scripts/relay.mjs checkpoint`（若 relay push 因 TLS 失败，补 `GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=http.sslBackend GIT_CONFIG_VALUE_0=schannel GIT_CONFIG_KEY_1=http.schannelCheckRevoke GIT_CONFIG_VALUE_1=false GCM_INTERACTIVE=never git push origin dev`）

## 已拍板决策与避坑（勿推翻）
- 需求 v5 冻结：8 类锁死、PDF 字段模板（必填/可空按标注）、字段标签在输入框前或上方、R1–R7（称谓自由、废弃关系类型库、器物两端显示、历史关联连带注入）、地理归位不进反馈、版本 4.0.0
- 方案 v2 关键不变量：legacy(v1) 只读不注入 + 全入口门挡；`weApply` dry/实写同构且不写回收站；id 由 layerKey+opIdx 派生（与标题/路径无关）；`normBase` 非破坏；地理删除按组恢复；导入 v2 重置 basis；键表进 03 静态世界书、动态规则 ≤260 字且示例用中性名
- 第 6 步已定：R4「隶属」称谓必填；世界书可扩字（tokenBudget 3600 / 总字数 ≤3400；`03` 承接键表+示例+关系表+历史口径+地理归位句；动态规则 ≤220 字）；5 条内置规则与注入槽 position/depth/order 一律不动（§7.1，真机 A/B 掉遵循再单独做位置实验）；R1 仅人物↔人物、地理同名只由面板/导入产生、关系规范词表（归属/隶属/关联）按方案
- 共存：记忆表格 deep≥1（待实测，README 写）；Prompt Template `<%` 保存提示不静默改
