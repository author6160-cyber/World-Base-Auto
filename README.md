# 世界基底（自动）· World-Base-Auto

> **当前版本（2027-01-02）：`main = dev = v6.21.0`** —— 成熟期四期优化收官版（含「允许行动受阻」「每 30 轮自动大总结」默认开启微调；`npm run test:strict` **31/31 全绿、1678 断言、0 SKIP**）。上一稳定版 `main` 已打 tag `v6.15.0`（`a8da71f`）；发布完成后 `main` 恢复禁推。完整演进历史见 **[CHANGELOG.md](./CHANGELOG.md)**。
>
> ⚠️ **已废弃分支（DEPRECATED — 勿使用 / 勿参照 / 勿复用）**：`archive/v4`（tag `v4.4.6`）与 `archive/v5`（tag `v5.0.2`）**已废弃**，它们是封存的旧架构两代，**与当前主线的 `v4.0.x` / `v5.0.0` 不是同一套架构**。当前主线是在 `v3.2.0`（世界书管规则 + 原生扩展持状态与面板）基线上封存旧线并**重新编号**重建的：`v4.0.x` = 设定页大改、`v5.0.0` = 玩家页。两个归档分支已删除，仅保留历史 tag 作快照；**版本号口径**：文中「v2 / v1 结构」指聊天设定 `sjda_base` 的 schema 版本（`v:2` 为现行结构，`v:1` 为只读 legacy），不是主线版本号。

---

## 三分钟快速安装

本仓库本身就是 **SillyTavern 原生第三方扩展**，零外部依赖：

- **安装地址**：打开酒馆「扩展 → 安装扩展」，粘贴：
  ```text
  https://github.com/author6160-cyber/World-Base-Auto.git
  ```
  - 体验最新进度：`Branch or tag name` 填 **`dev`**（`v6.21.0`）
  - 稳定版：留空（默认 `main`）
- **四大零依赖特性**：
  - **原生扩展免酒馆助手**：无需手动导入世界书、脚本或全局正则，扩展抽屉支持热启停。
  - **3 条常驻规则（3113 字 ≤ 7000）**：ST `>= 1.14.0` 通过 `WORLDINFO_ENTRIES_LOADED` 纯内存注入 `data.globalLore`（旧版自动回退同步全局世界书 `【世界基底（自动）】`）。
  - **`<world_edit>` 四层隐藏（零全局正则）**：`generate_interceptor` → `messageFormatter`（BEFORE_REGEX）→ TauriTavern `ChatSurface` → 显示层就地增量清理（含 `iframe` / `.TH-render` 前端卡片绝不整条重绘）。
  - **单面板多入口**：可拖拽吸附的悬浮球 `#sjda-fab`（带异常红点提示）+ 魔棒菜单「编辑世界基底（自动）」+ 输入框【剧情】/【设定】双按钮组（自动融入 `#qr--bar`）。
- **已验证环境**：TauriTavern 移动端与上游 SillyTavern 桌面端；扩展设置抽屉附「隐藏诊断」状态。
- **生态共存**：可与 `ST-Prompt-Template` 同场运行（设定文本含 `<%` 时保存会提醒，不静默改原文）。插件已内建记忆与总结能力，不建议与 `st-memory-enhancement` / LSR 记忆表格同开，以免重复注入。详见 [经验库/常配生态插件.md](./经验库/常配生态插件.md)。

---

## 核心能力全景（截至 `v6.21.0`）

| 模块 | 核心能力 |
|---|---|
| **固定 8 类设定库与关系网** | 固定 8 类（世界规则 / 地理环境 / 律法制度 / 势力组织 / 角色·人物与动物 / 器物 / 历史 / 力量体系）；人物与玩家支持 `技能`、`秘密`（`%` 知晓人权限分层）、`习惯`、`性癖`、`长期规划`（作者锁定，副 API 只记 `规划进展`）；**机构 vs 地理防误建四重防线** + 一键无损迁移纠偏；**分视角关系图谱**；4 颗快捷筛选胶囊（在场 / 锁定 / 有秘密 / 停用）。 |
| **叙事视角与玩家/剧情体系** | **玩家 / 观察 / 上帝**三模式切换（玩家模式含「自然因果」小开关）；**当前场景**与在场自动唤醒、**事件流水**、**分卷大总结**（L1/L2 森林）、**下一步剧情有序节拍**（增删调序、单轮生效自动清空）；独立**设定方向**（`<setting_goal>`）与**反馈页**（AI `?` 提问与被挡记录）。 |
| **主模式与副 API 双模式** | **主模式**：主 AI 在回复内写 `<world_edit>` 块并实时隐藏；**副 API 模式**：后台 FIFO 楼层队列 + 指数退避重试 + 悬浮球极简异常红点、**开场白保护**、**漏层补录**、**副 API 共创助手**（预览 → 应用 → 一键撤销）、**整库维护**（整理/修复/简化/重建）与**开局冷启动拆解**。 |
| **输入框交互与数据安全** | `【剧情：…】` / `【设定：…】` 双标签解析与主/副双端闭环，双按钮组无缝融入可见 `#qr--bar`（隐藏自动降级）并带历史【设定】防丢保险；**事件溯源滚动基线压缩（Rolling Compaction）**，删楼 / swipe / 编辑精确回退；**编年史**阅读与导出 Markdown / 标准 SillyTavern 世界书、**续集继承**与模板增量 Diff 回写。 |
| **零配置性能与 Token 预算** | `<world_auto>` **Token 分级静默 LOD 压缩**；动态规则 `recordBlock()` 去重瘦身（**397 字**）；注入页识别「常驻大户」并支持**一键转标题触发**；`activeBase()` 索引化 + `readBaseStableSig` 缓存 + `index.js` 流式 80ms 尾沿节流与增量 DOM 清洗；**诊断页一键复制脱敏排障报告**（自动剔除 Key / 端点 / 私有正文）。 |
| **分类提示词与停用** | 按聊天 `sjda_cats` 自定义或停用任意分类的维护提示词（仅主模式动态拼装 03，全启用无改写与源逐字一致）；停用后 AI 禁止增改删该类及涉及关系，已有条目仍可注入与手改。 |

---

## 写入协议示例（v2）

```text
<world_edit>
+ 角色｜林知夏｜性别:女｜年龄:17｜性格:沉静｜种族:人类｜外貌:短发｜类别:人物｜触发:林知夏
+ 地理环境｜北京｜位置:华北｜介绍:首府｜触发:北京
+ 地理环境｜海淀区｜位置:北京西北部｜介绍:科教区｜上级:北京
= 沈砚｜林知夏｜甲称:同学
= 林知夏｜北京｜常住地址
~ 角色｜林知夏｜性格:开朗
- = 林知夏｜北京｜常住地址
</world_edit>
```

**核心闸门**：每轮 ≤12 行；新增 3 条/轮（有设定方向跟踪时 5 条）；锁定条目不可改/删；删除进回收站；必填字段与关系合法组合强校验（误建机构进地理会拦截提示）；重放幂等，删楼 / swipe 自动回退。

**注入槽位**：`sjda_base`（`IN_CHAT` depth 1）= `<world_auto>`（【玩家】→【当前场景】→【剧情纪事】→ 分类条目 → 长期规划/视角）+ `【下一步剧情 · 本轮引导】` + `<world_edit_rule>`（仅主模式）；`sjda_before`（`BEFORE_PROMPT` depth 0）= `<setting_goal>`（仅主模式）。

---

## 仓库结构

```text
World-Base-Auto/
├── manifest.json / index.js / style.css   SillyTavern 原生扩展入口
├── ext/                                   shared.js 单源共享 / build-ext.mjs / rules.js / editor.js
├── books/                                 内置 3 条常驻规则源（skeleton / entries / frag/*.md / sub/*.md / build.mjs）
├── script/src/                            编辑器模块化源码 → 构建为 script/编辑器.src.js 与 ext/editor.js
├── package.json                           npm 脚本与 devDependencies（仅 jsdom）
├── _test/                                 run-all.mjs / test-*.mjs / audit-injection.mjs / check-world.mjs
├── .github/workflows/ci.yml               GitHub Actions CI（check + test:strict）
├── CHANGELOG.md                           完整版本变更日志（v4.0.0 → v6.21.0）
├── _docs/                                 设计方案、验收清单与样例文件
├── 经验库/                                ST 实战经验沉淀（随仓库版本化）
└── README.md
```

---

## 开发构建与测试

```bash
npm install --no-audit --no-fund --no-package-lock   # 安装测试依赖（jsdom，勿提交 node_modules 或 lock 文件）
npm run build                                        # 单一真源构建 ext/*.js + manifest/package 版本同步
npm run check                                        # 校验 ext/build-ext.mjs 与 books/build.mjs 产物 0 漂移
npm test                                             # 运行测试套件
npm run test:strict                                  # 严格模式：全量 31 项 / 1678 断言，0 FAIL / 0 SKIP
npm run audit                                        # 注入体量与动态规则字符审计（当前动态规则 397 字）
node _test/check-world.mjs _docs/样例-设定-v4.json --quiet   # 校验 v2 设定文件
```

---

## 已知限制

1. 旧结构（`v1`）聊天设定**只读 + 不注入**；旧离线桌面编辑器已于 `v6.20.0` 正式退役，详见 [经验库/废案.md](./经验库/废案.md)。
2. 世界书常驻规则为 **3 条 3113 字 ≤ 7000**（`tokenBudget` 7200）；分类提示词动态拼装仅作用于主模式，副模式使用 `books/sub` 短规则。
3. 整库维护应用后以新库为新基线，此前逐楼回退失效，仅支持「撤销这次维护」整体回滚（快照仅留 1 份）；「重建」待删项默认不删，须在预览中手动勾选。
4. `<setting_goal>` 的「相关现有条目」注入有 6000 字上限；`check-world.mjs` 仅体检 `v2` 设定文件。
5. 旧聊天中已删历史功能的元数据键（如 `sjda_plot`、`sjda_god`、`tsxt_*` 等）不再读取，残留无害。

---

## 完整变更日志

查阅从 `v4.0.0` 到 `v6.21.0` 的全部版本记录，请见 **[CHANGELOG.md](./CHANGELOG.md)**。
真机验收清单与 `dev → main` 稳定发版 SOP 见 [_docs/方案-v6.21.0-文档精简与发版筹备.md](./_docs/方案-v6.21.0-文档精简与发版筹备.md)。
