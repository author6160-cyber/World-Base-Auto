# 当前开发交接单（HANDOFF）

> 规范见 [_agents/PROTOCOL.md](./PROTOCOL.md)。本文件严格控制在 **40 行以内**，每次 `wip` 提交顺手更新；合回 `main` 前重置为空闲状态。

- **活跃分支**：dev（与 origin/dev 齐平；GCM 已登录 author6160-cyber）
- **当前目标**：设定页大改 v4.0.0（C0–C6）+ v4.0.1–v4.0.15 修订；剩「用户真机 A/B」与合回 `main`
- **当前状态**：`待实测`
- **最近更新**：2026-12-27

## 已完成（对应 commit）
- `072400c` 引擎 v2；`56cf8da` 世界书 03 + 面板 UI v2；`d1fc50e` 方向/模板 v2 + check-world；`142ce94` 桌面编辑器 v1
- v4.0.2–v4.0.13：关系双栏称谓 / 选条目 / 全分类可改 / 跟随关系 / 「不详」补 / 诊断日志 / 旧测试全迁 v4 / 桌面两栏 + 常住地址 / 旧模板导出下载 / 分类顺序 / 角色补充 + 字段分区 / 势力二级 13 项 + R8 位置（多地点 / 标签可空）
- **v4.0.14（dev @ 4b277e7，位置按地理树归并）**：同一势力同一地理链只留最具体一处（纯地理树祖先判定，不看行政级别）：同链同标签或 后代空·祖先有标签（继承）合并；标签不同 / 祖先空·后代有标签 → 两处；无祖先关系（多校区）不动。写时归一（`relUpsert` place、`placeNormalize` 接 `weApply` 末尾 / `saveItemV2` 地理改上级 / `parseImportEx`）+ 读时折叠（`relIndex` → `placeMerged` 面板提示）+ 地理端补位（`势力：青藤中学（海淀区·主校区）`）；桌面同构（`foldPlacesIn / normalizePlacesIn` / `addRelIn` / `relFieldHtml` / `relModalHtml` / `confirmRelAdd` / `saveForm` / `portableOfState`）；动态规则加位置一句（522/540）
- **本轮 v4.0.15（用户定：地理「位置」改可空）**：
  - `CAT_DEFS`（插件 + 桌面）地理环境 `位置` 去掉 `req`（可空）；`介绍` 仍必填；空字段注入整行省略
  - 同步：`_test/check-world.mjs` FIELDS、`books/frag/03` 键表（「必填：介绍。可写 位置:方位、上级:地名」→ 世界书 3386 字 ≤ 3400，已重跑 `books/build.mjs` + `ext/build-ext.mjs`）、`test-worldbook` 断言
  - 测试：`test-v2` §16（5）、`test-ui-v2` 5i（2）、`test-desktop` §6（3）+ §10（3）；全量 **28 支 940 项全绿**
  - 文档：README、需求 v9（G1/G2、§3.2、§4、§8、v4.0.15 条）、优化方案 §2.1 注记 + Schema 片段、经验库「地理环境位置改可空」条 + 索引
- 特殊系统**未改动**（`script/特殊系统.src.js` / `ext/special.js`）

## 下一步最小动作（Next Action）
1. 用户真机复验：酒馆更新 `dev` 后建只填「介绍」的地理子条目（无「位置」），确认可存、不显示必填红字、注入无空 `位置：` 行；并验位置归并（北京→海淀区自动合并 + 回收站、只提北京时地理端补位）
2. 真机复验剩余项：桌面编辑器迁移 / 归并、角色补充 / 常住地址、注入体量 / 记录率 / 记忆表格 `deep ≥ 1`
3. 用户实测稳定后：HANDOFF 重置为空闲 → 常规 merge `dev → main`（严禁强推 / rebase）

## 已拍板决策与避坑（勿推翻）
- v4.0.13：位置 = 固定关系 R8；`labelMode:'a?'`；新增固定关系同步 14 处（见经验库）
- v4.0.14：位置归并只用地理树（不限定行政级别）；不因新建子地点自动搬势力；标签不同视为两处；`weApply` 判「不写回收站」用 `noFx` 不用 `dry`
- v4.0.15：地理「位置」= 方位 / 大区、可空；「介绍」必填；不要再把地理位置恢复必填（原 PDF 口径已被用户改掉）
- 桌面编辑器两栏 + Schema 防漂移；需求冻结（v9）；legacy 全入口只读；诊断日志 `sjda_diaglog`
- 本机 `core.autocrlf=true`：编辑后统一 LF 再跑 test-drift；提交前 `node ext/build-ext.mjs` 重建 ext
