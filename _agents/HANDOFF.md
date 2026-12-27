# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）+ v4.0.1–v4.0.10 修订（v4.0.9 桌面编辑器两栏 + 插件补「常住地址」；v4.0.10 旧模板「导出」直接下载 .json + 浮层 保存为文件 / 复制全文 + 导出文件名带语义）；剩「用户真机 A/B」与合回 `main`
- **当前状态**：`待实测`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `072400c` 引擎 v2；`56cf8da` 世界书 03 + 面板 UI v2；`d1fc50e` 方向/模板 v2 + check-world；`142ce94` 桌面编辑器 v1；v4.0.2–v4.0.7 关系/跟随/不详/诊断日志；v4.0.8 全部旧测试迁 v4（夹具 `_v2h/_v2ui`）+ 修 `applyTemplateIfEmpty` 判空
- **本轮（见 git log 最新）v4.0.9**：
  - `桌面编辑器.html` 重写：① **旧数据只读**（旧样式；含 v2 备份里的旧模板备份）；② **新模板新样式编辑**（与插件同构 Schema：`CAT_DEFS/REL_DEFS/FIELD_REL/REL_PICK_SPEC`；8 类总览 / Schema 表单 / 角色二级切换 / 地理树＋子＋上级下拉 / R1–R7 选条目＋双栏称谓＋同词＋改换对象＋删 / 新建时先校验落盘再加关系 / 开关·排序 / 级联删除 / 导入新格式 / 导出模板备份＋便携设定 / `<%` 提示）
  - 插件面板补 R2：`REL_PICK_SPEC.addr` + `relFieldHtml` addr 分支 + 角色·人物「常住地址」字段块（`extraRel +=`）
  - `_test/test-desktop.mjs` 重写 **126 项**（含插件 Schema 防漂移、UI 全流程）；`_test/test-ui-v2.mjs` 补 5f（**89 项**）
- 特殊系统**未改动**（`script/特殊系统.src.js` / `ext/special.js`；3 支 special 测试 63/33/35 全绿）
- **本轮 v4.0.10**：`tplOldExport` 点「导出」直接 `saveTextFile` 下载 `世界基底-自动-旧模板-<名>-v1-<时间>.json`，浮层保留「保存为文件 / 复制全文」（全文不截断，应对大模板）；`doExport` 旧结构 v1 / 设定 v2、模板备份导出设置语义化文件名（`sheetSaveName`）；`test-item-template.mjs` 补旧模板导出 5 项（13 项全绿）；全量 28 支 856 项全绿
- 全量 28 支断言测试 **850 项全绿**；`test-drift` 31 守 LF + 产物同步

## 下一步最小动作（Next Action）
1. 用户真机复验：桌面编辑器左栏导入旧 JSON → 右栏新建条目 / 建地理树 / 加关系 → 导出新模板 → 插件「设置 → 模板备份」导入；插件面板角色·人物「常住地址」入口
2. 真机 A/B 其余项：注入体量 / 记录率 / 世界书 03 扩字（3306/3400）/ 记忆表格 `deep ≥ 1`（待实测）
3. 用户实测稳定后：HANDOFF 重置为空闲 → 常规 merge `dev → main`（严禁强推 / rebase）

## 已拍板决策与避坑（勿推翻）
- 桌面编辑器两栏：左只读旧数据、右新样式可视化编辑（不是 JSON textarea）；Schema 必须与插件同构并有防漂移断言；导出模板备份用 `{格式, 版本:2, 基础模板:[{名称, 设定:{分类, 关系}}], 条目模板:[]}`
- 插件 `itemFormHtml` 追加关系块用 `extraRel +=`（`=` 会覆盖前一块，表现为「字段在但按钮没了」）
- 需求 v5 / 方案 v3；v2 数据 8 类 + 隐藏「人物关系」；legacy 全入口只读；R1–R7 两端显示规则；新增额度 3·5·每块 12 行；诊断日志 `sjda_diaglog`
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 test-drift；提交前 `node ext/build-ext.mjs` 重建 ext
