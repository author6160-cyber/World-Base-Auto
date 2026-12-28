# 设定 Schema 与固定关系设计（v4.0.0 设定页大改实战）

> **口径**：本线的 `v4.0.0` 是封存 `archive/v4`、`archive/v5` 后回到 `v3.2.0`（世界书管规则 + 原生扩展持状态与面板）基线上**重新编号**的设定页大改，与归档分支不是同一套架构；下文「v2 / v1」指聊天设定 `sjda_base` 的 schema 版本，不是主线版本号。
>
> 来源：「世界基底（自动）」v4.0.0（2026-12-27）—— 从「扁平分类 + 自由文本」升级为「固定 8 类 + 字段模板 + 地理树 + 固定关系 R1–R8 + 写入协议 v2 + 旧结构只读」。只记**可复用的设计结论与踩坑**，不抄代码。

## 1. 单一真源 Schema（`CAT_DEFS` / `REL_DEFS` / `FIELD_REL`）

- 一类定义收口全部派生面：**分类名 + 二级枚举 + 字段（键 / 顺序 / 必填 / 类型 line|text|rel）**；关系另收口 `REL_DEFS`（按 `(分类, 二级)` 限定两端、称谓模式、基数）。
- 面板表单、`<world_edit>` 解析、注入渲染、体量统计、导入导出校验、`check-world`、桌面编辑器全部由它派生 —— 以后给「角色」加固定字段（年龄、性格、宠物…）只改 Schema。
- **Schema 在两端 / 三处复制时必须有守卫**：`test-drift` 从编辑器源码正则抽出 `CAT_DEFS` 派生 8 类名，与 `check-world.mjs` 的 `CAT_NAMES` 逐项比对；桌面编辑器内嵌一份**同构** Schema（`CAT_DEFS / REL_DEFS / FIELD_REL / REL_PICK_SPEC`），`_test/test-desktop.mjs` 直接从插件源码正则抽取四张表做 `JSON.stringify` 全等比对——改插件 Schema 忘了同步桌面会立刻红灯。
- 关系型字段不是手填文本：字段声明 `{ t:'rel', rel:'affil' }`，由 `FIELD_REL` 映射到「哪条关系、哪一端、是否汇总」，读时由 `relIndex(base)` 一次遍历产出，写入只走 `=` 行。

## 2. v2 数据模型与 legacy 只读门

- 新结构 `{ v:2, cats:[…8 类固定 + 隐藏「人物关系」] }`；条目 `{ id,title,sub?,parent?,fields,trigger?,sticky?,follow?,lock?,on? }`；**取消自由 body**。
- `readBaseInfo()` 单一判定：`v===2` 走 v2；`v:1` / 解析失败 → **legacy 只读**。legacy 必须**全入口门挡**：注入（空串且不刷新命中）、AI 写入（consume/rebuild）、`writeBase`（默认拒绝，仅导入替换可 `replaceLegacy`）、面板（只读壳，不调 `activeBase/syncRels`）、回收站恢复、模板套用。
- `normBase` 改**非破坏**：只做结构归一（字符串化、二级缺省、字段只留模板键），**不因悬空 parent / 关系端点缺失删存储字段** —— 否则「先恢复子再恢复父」会被读时清空；悬空由渲染 / 索引层忽略。
- 旧原文走 `readRawLegacy()` / `exportTextLegacy()`（导出 v1 给桌面编辑器），绝不归一后覆盖。

## 3. 确定性 id 与重放同构

- 重放新建的 id 由 `layerKey(消息指纹) + opIdx + cat + sub + title` 派生（`newId(seed)` 哈希），**与父路径无关**（移动不改 id）、与后续改名无关；手动重试 / 重扫用同一 `layerKey`（`weKey(最后一条 AI 消息)`）。
- `weRebuild` 出口统一 `normBase(base)`，与 `readBase()` 两侧同构 → `weAdoptExternal` 的 `weStable` 比较不会把正常重放误判成外部改写（误判会重置基线 → 删楼回退失效）。
- 重放 / 试算的副作用开关分三层：`dry`（不落盘）、`noFx`（不写回收站 / 不写反馈箱）、`silent`；`weApply` 里所有写回收站的调用都要透传 —— 否则同一层重放两次回收站会增长。

## 4. 固定关系（R1–R8）的渲染与校验

- 关系是**边**，存隐藏分类「人物关系」的条目 `{ rel:{ kind,a,b,ab?,ba? } }`；`relIndex(base)` 忽略悬空端点与类别不符的边，但不删数据。
- 称谓语义统一：**`甲称:X` = 甲是乙的 X**（`ab`）；`乙称` 为反向。`affil`（隶属）的 `甲称` 必填（身份/职位）；`role/orgrel` 至少一个；其余无称谓。
- 两端各挂各的称谓（R1/R5，v4.0.2 用户拍板）：双称谓（`甲称` + `乙称`）→ 两端各挂本端方向的词（a 端用 `ba`、b 端用 `ab`）；只写单向（AI 常只写 `甲称`）→ 只挂「说得通」的一端，**绝不拿一个词冒充反向**（关系不一定是同词，如 老师 / 学生）。
- 面板关系添加 / 改名（v4.0.2）：角色关系 / 势力关系弹**双栏称谓对话框**，两栏都必填，第二栏旁「同词」按钮一键复用第一栏；面板行只显示本方向称谓，缺失显示「未写称谓」（每行带「改」）。旧版只问一次单向称谓 → 对方条目里只见名字无称谓（用户实测反馈）。
- 加关系一律**选条目、不打名字**（v4.0.3）：每个关系字段一枚 `REL_PICK_SPEC`（目标分类 / 二级 / `first` 谁当 a / 要填几栏称谓），对话框只列对应分类里的现有条目（不含自己；地理显示路径标签）；`affil` 端点方向 a=角色 b=势力（别写反，写反会被 `relEndsOk` 挡）。
- 两端字段（R3/R4/R6）：由 `t:'rel'` 字段直接汇总（人物·器物/宠物/所属势力组织、动物·主人、器物·属于、势力·主要成员）；R2 只挂角色端 `常住地址：X`；R7 历史端三字段 + **历史被注入时连带注入关联目标**（只一跳、不占触发配额、目标为地理再补祖先）。
- `- =` 删除：无向匹配；R1/R5 省略称谓删该对全部；未命中返回「没有这条关系」进反馈。
- 迁移期大坑：同名新函数（`dropRelsFor`）会被更靠后的旧函数声明**覆盖**（function 声明提升后后者覆盖前者）—— 重写时要删掉旧定义；否则 `dry` 参数被忽略，重放开始写回收站。

## 5. 地理树

- `activeBase`：命中任一条目 → 补**全部祖先**（`geoAncestors`，不占 `MAX_INJECT_HIT` 配额）；渲染层 `renderGeoLines` 按父子缩进（每层 2 空格，封顶 6 层）、非根节点标题带 `（所在：父 > 祖）`。
- 定位：路径 `中国/北京/海淀区` 从根逐层唯一匹配；单标题命中多条 → 报歧义要求写路径；`~ 上级:空` 回顶级；成环检查沿 `parent` 上溯。
- 先建下级后建上级：`+` 的 `上级:` 暂缺 → 条目照建为顶级、**不写反馈**；`weApply` 末尾 `reparentPass` 对「唯一命中」的补挂（同轮乱序 / 后续 `~` 都可）。
- 删除：`deleteItemCascade`（BFS 子树）+ 回收站 `group` 批次；`writeTrash` **按组计槽**（一组算 1 个槽，`MAX_TRASH=5` 不会把半棵树挤掉）；恢复时整组按原 idx 升序插回（parent/rel 都按 id，天然重绑）。

## 6. 写入协议 v2 的解析经验

- **字段扫描器**：按 `｜` 切段后，只有「已知字段键 / 别名 / 控制键 + 冒号」才起新段，其余段用 `｜` 拼回上一字段的值（解决值里带 `｜` 被切坏）；未知键名（首段）给「字段不在模板里 + 可用字段清单」的明确 why。
- `+` **先合并后校验**：同键合并写出的字段，再对合并后的整条校验必填（避免「只改一个字段」被当成缺必填；也避免先改再校验失败留下半改状态 —— 用 draft 副本，全部通过才写回）。
- `=` 关系行**后置执行**（同一块里 `+` 新建的条目可能被 `=` 引用）；`+` 里写关系型字段 / `关系:` / `正文:` 都挡下并给 `=` 示例。
- 被挡原因必须有可重试的原文（反馈页「挡」+ 重试），模型写歪率靠「中性名示例 + 短键 + 拿不准写『不详』」压。

## 7. 世界书与动态规则的分工（扩字经验）

- 键表 / 完整示例 / 关系规范表 / 历史口径 / 地理归位句 → 常驻 `03`（可扩字，但要守自设护栏：本项 **3170 字 ≤ 3400**，`tokenBudget` 2800→3600）；**5 条规则 position/depth/order 一律不动**（位置是调出来的，改内容比改位置安全）。
- 动态 `<world_edit_rule>` 只留「轮到这一步 + 本轮额度 + 历史例外 + 关系短示例 + 地理归位」——**示例全部用中性人名 / 地名**，绝不用分类名当占位（模型会照抄成 `= 角色｜角色｜…`）。
- 测试要分别守：字数上限、tokenBudget、协议关键词、**5 条规则 position/depth/order 逐项等于改前**。

## 8. 迁移路线：不自动迁移 + 桌面编辑器

- 旧结构（v1）在插件内**只读 + 不注入**；不写自动重分类 —— 改错的代价远高于人工迁移。
- 离线单文件 `桌面编辑器.html`（v4.0.9 重做为两栏）：**左栏旧数据只读**（旧样式：分类分组 / 标题+正文 / 触发词 / 停用·锁定·粘性·跟随 / 旧关系清单）；**右栏新模板新样式可视化编辑**——不要做成「右边一个巨型 JSON textarea」：用户要的是照着旧数据在右边点「＋」按 Schema 表单逐字段填、地理「＋子」建树、关系从对应分类选条目、自动校验后导出。实现要点：内嵌与插件同构的 `CAT_DEFS / REL_DEFS / FIELD_REL / REL_PICK_SPEC`（并有防漂移断言）；渲染函数（`catsOverviewHtml / catItemsHtml / geoTreeHtml / itemFormHtml / relFieldHtml`）在离线页里用 `sjda-*` 同名类复刻插件样式与交互；表单用 `ui.form.draft` 承接输入（切二级 / 弹关系框重绘不丢未保存的输入）；导出走 `{格式, 版本:2, 基础模板:[{名称, 设定:{分类, 关系}}], 条目模板:[]}`（插件 `tplBackupParse` 版本 2 分派接受无 `版本` 键的内层设定），另给「导出便携设定」`{版本:2, 分类, 关系}`；导入新格式支持便携 / 模板备份回填编辑。
- 插件侧兼容：`tplBackupParse` 外层按 `版本` 分派 —— `2` 走 v2（内层 `设定` 无 `版本` 键在解析前补上）、无版本 / `1` 走旧解析并标「旧格式 · 不可修改」；旧模板只读（导出 / 删除），不可套用 / 绑定 / 改名 / 设默认。
- 旧模板导出必须能直接落文件（v4.0.10，用户反馈「旧模板只能复制？超过字数怎么办？必须要能够直接导出」）：`tplOldExport` 点「导出」即 `saveTextFile` 触发下载（文件名 `世界基底-自动-旧模板-<名>-v1-<时间>.json`），同时打开浮层显示字节数与全文，按钮为「复制全文 / 保存为文件 / 关闭」；`saveTextFile` 在个别 WebView 不可用时返回 false → 提示改点保存或复制。只给复制不给下载对长模板（数千～数万字）不可接受：剪贴板/文本框难核对，且部分环境复制会被拦截。顺带给 `doExport` / 模板备份导出也设了带语义的文件名（`sheetSaveName`：旧结构 v1 / 设定 v2 / 模板备份 / 旧模板），`data-sjda-sheetsave` 统一读取。

## 9. 环境 / 工程坑

- 本机 `core.autocrlf=true`：工作区文件会被 checkout 成 CRLF，而仓库守卫 `test-drift` 要求**纯 LF** —— 编辑（含 Edit 工具整文件改写）后先统一 LF 再跑守卫；`ext/build-ext.mjs` 重建后再提交。
- 大段源码替换用「标记区间 splice」比逐处 Edit 稳，但注意**拼接端点别重复**（`repl` 若已含 endMark 而切片又保留了它 → 出现重复行 / 重复对象键）。
- 新面板 UI 测试（jsdom）里：`UI.catOpen` 是模块级状态、跨开面板保留 → 点「展开分类」前先判 `sjda-catrow-open`；`data-*` 值里带 `|` 时用 JS 过滤而非 `^=` 属性选择器（nwsapi 不稳）。
- 每一行关系都能改（v4.0.4，用户反馈「势力组织页只能删不能改」后全量审计）：称谓类改称谓（affil 身份/职位走 prompt、role/orgrel 走双栏对话框）；无称谓类（own/owner/master/pet/about*）「改」= 换对象——弹同一个选条目框并预选当前对象，确认后先删旧边（noFx）再建新边（先校验 `relEndsOk` 免得删了建不上）；单槽位（owner/master）有值后不再显示「更换」按钮，只留「改/删」。**新增任何关系行必须同时给 改+删 两个按钮**。
- R2 常住地址面板入口（v4.0.9，用户反馈桌面编辑器应能按字段填关系时顺带核对）：插件原先只有解析 / 渲染 / 导入，面板 8 类表单里没有 `addr` 的添加与修改入口（只能在角色/地理里靠 AI `=` 或导入）。补齐：`REL_PICK_SPEC.addr`（`cat:地理环境, first:self, labels:0, title:选择常住地址`）+ `relFieldHtml` 的 `addr` 分支（行内 改/删，单槽位已满隐藏添加键）+ 角色·人物表单 `extraRel` 加「常住地址」字段块（`relFieldHtml` 走 `addrBy`）。注意 `itemFormHtml` 的 `extraRel` 原用 `extraRel = \`…\`` 是**整体赋值**，追加多个关系块必须改成 `+=`（否则后一块把前一块覆盖掉，前端表现为「字段在但按钮没了」）。
- 跟随关系（v4 保留 + 回归 + 面板提示，v4.0.5）：勾「跟随关系」+ 填触发词的条目，在本轮**任何有关系（R1–R8）的条目被注入**时跟着进来（只一跳、每轮最多 3 条、占 `MAX_INJECT_HIT=12` 的触发配额）；常驻条目不唤醒（本来就在）；**没勾不唤醒**。v4 实测：提到角色 → 器物（属于）/势力（所属）/历史（关联）都被唤醒，没勾的器物不进来。价值：器物/宠物随主人、势力随成员、旧事随相关人物（历史在→关联目标另有「历史连带」自动注入，跟随补的是反向）。限制：AI 写入协议不教 `跟随:是`（防乱勾撑爆注入），只在面板高级区手动勾/模板/导入。`test-v2` §11 已覆盖（5×器物/势力/历史唤醒、不勾不唤醒、一跳、最多 3 条）；面板高级区说明 + 关系区提示「想让它跟着关系里的对方出现」。
- 「AI 只增不改」根因与修法（v4.0.6，用户实测：跑几轮只见过 + 新增，没见过 ~ 修改；条目里一堆「不详」）：**技术路径（`~` 字段级更新、`+` 同名合并）本来就能用且已有测试；缺的是给模型的触发句**——旧动态规则只说「出现新名字 / 谁处境变了 / 上一轮记的和正文对不上」且收尾写「**没有变化就不写**」，03 只在「已经有这一条了，就用 ~ 补它」里提到 ~，没有「正文补出已有条目的新信息（把「不详」写明 / 新描写）」这个触发。修法：① `03` 该句改成「正文给了它新信息（把「不详」补成正文写明的值、外貌/性格/年龄有新描写、处境变了）也用 ~：只写正文明确写到的字段，其余不动（例：~ 角色｜沈砚｜性别:男｜年龄:20）」；② 动态 `<world_edit_rule>` 两分支首句把「已有条目有了新信息（把「不详」补成正文写明的值）」列为触发器，并明写「改已有条目用 ~，只写新写明的字段」「**都没有就不写**」。世界书 3306 ≤ 3400；动态块 ~466/540 字。回归见 `test-v2` §3b。**（2026-12-27 真机实测：用户确认 `~` 会改（「会改，没有问题」），「不详」可被正文逐步补全；势力组织 / 器物 / 历史同样会改，未出现矫枉过正。）**
- 诊断日志（v4.0.7，设置 → 诊断日志；用户提「每次都要我描述/截图，你看不到内部原因」→ 判定值得做）：本聊天 meta 键 `sjda_diaglog`，ring buffer 最多 60 条，三类条目：`{k:'r', f 楼层, n 读行, ok 生效, sk 跳过, ch 改动, rb 回退标记(1=重放到本层前, 2=无区块退回上一层), d:[生效简述], s:[{r 原文 ≤90,w 原因 ≤140}]}`、`{k:'i', c 字数, n 条数, g 方向}`（字节相同不重复记）、`{k:'w', m 警告}`（同文 3 秒去重）。接入点：`consumeWorldEdit`（两处：无区块回退 / 有区块结果）、`inject()`（注入统计）、`warn()`。设置浮层新增「诊断日志 · N 条」行 → 浮层列表（倒序）、复制（`copyText` 纯文本格式）、保存 .txt（`saveTextFile`）、清空（confirm）。不注入、不随设定导出、不影响 replay。测试：`test-v2` §12（写入日志/跳过原因/注入日志）+ `test-ui-v2` §8（入口带条数、浮层内容、清空重绘）。
- 旧测试全量迁到 v4（v4.0.8，用户要求「全部变成适用于新版本的测试」）：18 支 v1 测试重写成 v4 测试，抽出共享夹具 `_test/_v2h.mjs`（假 ST + `aiWrite/fire/baseOf/...`）与 `_test/_v2ui.mjs`（jsdom 双 document + 面板动作助手 + `storeMap` 全局存储）；迁移原则：v1 语义（7 类 / 正文整段 / 自由关系 / 想法 / 关系浮层）直接替换为 v4 语义，旧 `test-panel`(2414 行) 降为综合烟测（专项归 test-ui-v2 / search / hint / trash / rel-* / *-template）。**迁移时抓到并修掉一个 v4 真 bug**：`applyTemplateIfEmpty` 判空用 `(cats||[]).length`，而 v4 的 `normBase/emptyBase` 恒带 8 个空分类 → 永远为真 → 「模板绑用户 / 新聊天自动套用」从未生效；改用 `countItems(existing)` 并加 `isLegacyChat()` 守卫。全量 28 支断言测试 740 项全绿。
### 分类顺序调整（v4.0.11，用户提出）

- 固定 8 类展示顺序改为 **世界规则 → 地理环境 → 律法制度 → 势力组织 → 角色 → 器物 → 历史 → 力量体系**（类别名 `势力组织` 不改名；用户口述里的「实力组织」按笔误处理；`角色` 未在口述中列出，按原相对位置保留在势力组织之后、器物之前）。
- 顺序**只有一个真源**：`CAT_DEFS` 数组顺序 → `CAT_NAMES` → 面板总览 / 空设定骨架 / `normBase` 归一重排 / 注入渲染 / 导出顺序 / 桌面编辑器 / `check-world` 全部派生。改顺序只改数组，旧数据读取时由 `normBase` 自动按新序重排，无需迁移。
- 但**手写副本必须同步**，共 5 处（漏一处就被守卫或断言抓到）：`桌面编辑器.html` 内嵌 `CAT_DEFS`（`test-desktop` Schema 防漂移）、`_test/check-world.mjs` 的 `CAT_NAMES`（`test-drift`）、`_test/_fixtures.mjs` 的 `CAT_NAMES`、`books/frag/03-写入格式.md` 的 8 类键表顺序（世界书重跑 `books/build.mjs` + `ext/build-ext.mjs`）、测试里的固定顺序断言（`test-base` 骨架 / `test-ui-v2` 分类行 / `test-desktop` 初始渲染 / `test-drift`）。
- 经验：顺序是「展示口径」不是数据语义；`normBase` 按 schema 重排的设计让顺序改动零迁移成本，但**任何手动抄写的列表都是漂移风险点**——改完先全量跑测试与 `test-drift`。
### 角色「补充」字段与编辑页字段分区（v4.0.12，用户提出）

- 角色（人物 / 动物）末尾加 `补充` 字段（类型 text，可空多行文本）：写标准模板以外的细节；不填不注入。同步点：插件 `CAT_DEFS` + 桌面内嵌 `CAT_DEFS` + `_test/check-world.mjs` 的 `FIELDS` + 世界书 `03` 角色键表（`另有 爱好、补充` / `另有 年龄、性格、补充`，3312 字 ≤ 3400）+ 测试断言。
- **Schema 顺序 ≠ 编辑页顺序**：`fields` 里关系型字段会穿插（人物原序：性别…外貌、所属势力组织(rel)、器物(rel)、爱好、宠物(rel)）。编辑页要「直接填写的在上、关系类选择字段在下」：把 `fields` 按 `t === 'rel'` 拆成 `plainFieldsHtml`（非 rel，按模板顺序）+ `relFieldsHtml`（rel，按模板顺序），再接 `extraRel`（常住地址、关系 / 势力关系）。这样 `补充`（schema 末尾）自然落在直填区末尾、关系区上方；插件与桌面编辑器同构，保存逻辑按字段名取值不受渲染顺序影响。
- 顺带修：带二级的分类（角色 / 势力组织）`~` / `-` 未显式写二级时，`weResolveCat` 会填 `defaultSub`，`weLocateItem` 按默认子过滤 → `~ 角色｜旺财｜补充:…` 找不到动物条目。加 `weCatExplicitSub(raw)`（有 `·`/`/` 分隔或别名带子才算显式），`weUpdV2` / `weDelV2` 定位时未显式就不传 `subHint`（全类按标题找，重名再要求写 `二级:标题`）；`+` 仍用默认子（新建默认人物）。
- 经验：新增角色字段要同时改 5 处（插件 Schema、桌面 Schema、check-world FIELDS、世界书 03、测试字段序断言）；凡 Schema 里 rel 与非 rel 混排，渲染端必须显式分区，不要按数组顺序一把渲染。
### 势力组织二级扩充 + 位置关系 R8（v4.0.13，用户提出）

- **二级枚举扩到 13 项**（保留「其他」兜底）：国家 / 政府机构 / 军队 / 协会 / 宗门帮派 / 教会 / 家族 / 公司 / 学校 / 医院 / 基金会 / 俱乐部 / 其他。同步 `SUB_ALIAS`（大学/学院/中学→学校，诊所→医院，政府/机关/部门/警察局/法院→政府机构，世家/宗族→家族，军团/佣兵团/骑士团→军队，企业/集团→公司，教派/宗教→教会，学会/商会→协会，社团→俱乐部，王国/帝国→国家，基金→基金会 …）。新增二级只需改 `CAT_DEFS.subs`（插件+桌面）、`check-world` 的 `SUBS`、世界书 03 键表与测试断言；旧数据（旧 6 项）全部仍合法，无需迁移。
- **「位置」不做文本字段，做成固定关系 R8**（理由：学校多校区 / 公司多分部 / 领地，单一文本字段表达不了；做成关系才能与地理树打通——地理端可显示「势力：…」、能跟随注入）。定义：`place`（label 位置），ends 势力组织→地理环境，`labelMode: 'a?'`（甲称可空，作地点标签：主校区 / 分校区 / 总部）, `perPair: 1`（同一对只 1 条，改标签原地更新）。
- 模型层：`位置` 是势力模板里的 rel 字段（t:'rel'、rel:'place'、agg:true）→ `FIELD_REL.place = {kind:'place', end:'a', agg:true}`、`relIndex` 建 `placeBy`（势力端）/`placesAt`（地理端）、`relFieldValue('place')` 汇总成 `北京（主校区）、上海（分校区）` 输出到势力端；地理端由 `relHangLines` 追加 `势力：青藤中学（主校区）`（`relFieldValue` 管模板字段，`relHangLines` 管无模板字段的一端——R4 的 `主要成员`/`所属势力组织` 同构）。
- 协议：`= 青藤中学｜北京｜位置｜甲称:主校区`（`甲称` 可留空：`= 市一院｜北京｜位置`）；类型词别名 `所在地 / 驻地 / 校区`；`weRelKindFor` 对 `place` 允许反写自动对调（`= 北京｜市一院｜位置` 也认）。`weRelUpsert` 的 `labelMode` 新增 `'a?'`（甲称可空、丢弃乙称）。
- 面板/桌面「位置」添加框复用选条目框（候选只列地理环境、带路径），新增 `labOptional: true`（标签不加 `*`、不校验必填）；「改」= 打开同一个框并预选当前地点 + 预填旧标签；**place 允许选回同一个对象**（`sameTarget`）只改标签（走 perPair 更新，不删旧边）；其他 kind 仍禁止选回原对象。
- 导出/导入：`{ 类型:"位置", 势力, 地点, 称谓? }`；`check-world` 的 `RELS` 加 `位置/所在地`（`label: 'a?'` 不校验必填）。世界书 03 加一行 `位置：= 青藤中学｜北京｜位置｜甲称:主校区（甲称可留空）`、只允许数改「八种」；总字数 3383 ≤ 3400（贴线，再加内容必须先压措辞）。
- 教训：**新增一种固定关系要同步 14 处**：`REL_DEFS`、`REL_LABEL_TO_KIND`、`FIELD_REL`（若有模板字段）、`relIndex`+`relFieldValue`+`relHangLines`、`relUpsert` 的 labelMode、`relFieldHtml`、`REL_PICK_SPEC`、`openRelAddSheet/relAddOk`（可空标签+同对象改标签）、`weRelKindFor`、`portableOfBase/parseImportEx`、桌面 `REL_DEFS/FIELD_REL/REL_PICK_SPEC/REL_ORDER/REL_ADD_TXT/addRelIn/relFieldHtml/relModalHtml/confirmRelAdd/portableOfState/parsePortable`、`check-world` 的 FIELDS/SUBS/RELS、世界书 03、测试与文档；漏一处就会被桌面 Schema 防漂移断言或测试抓到。

### 位置关系 R8 按地理树归并（v4.0.14，用户提出）

- 问题：R8 是独立边，与地理树 `parent` 互不相知 → 学校先挂「北京」后建「海淀区」再挂一次，势力端输出 `位置：北京、海淀区`、地理端北京与海淀区各挂一行 `势力：青藤中学`；且新建子地点不会（也不应）把挂上级的势力全量搬过去（建区 ≠ 这些势力都在该区）。不能用「只挂市级」规避 —— 同人 / 原创世界观层级不固定。
- 判定规则（纯地理树祖先关系，不看行政级别）：同一势力同一地理链（A 是 B 的祖先）时——标签相同（都空 / 相同）→ 合并保留后代；**后代无标签、祖先有标签** → 后代继承标签并合并；其余（两边都有标签且不同，或 祖先无标签 + 后代有标签）→ 视为两处都保留（如 北京·本部 + 海淀区·分校区）。无祖先关系（北京 + 上海）不受影响（多校区）。折叠写成纯函数 `foldPlaceEdges(base, list) → { keep, dropped }`，插件与桌面各一份同构，读 / 写共用同一规则。
- 写时归一：`relUpsert` 的 place 分支先折叠试算——新边被更具体地点吸收 → 不新建（必要时把标签传给后代，返回 `absorbed`）；新边更具体 → 用归一标签（可继承祖先）新建，再 `placeNormalize(base, { aId })` 删掉被吸收的祖先边（进回收站可恢复）。`weApply` 末尾（覆盖 `~ 上级`、reparentPass 补挂后树变化）、`saveItemV2`（地理 parent 变更）、`parseImportEx`（导入 / 合并，noFx）也调 `placeNormalize`。⚠️ `weApply` 的 `dry` 在正常主路径也为 true（只是不直接 `writeBase`、由 `weCommit` 落盘），判断「不写回收站」必须用 `noFx` 而不是 `dry`。
- 读时兜底：`relIndex` 建 `placeBy/placesAt` 前先折叠（旧数据不重复；`R.placeMerged` 供面板提示「已按地理层级合并：北京 → 海淀区（主校区）」；存储不改，等下次写时归一或手动编辑）。`relHangLines` 地理端补位：折叠后某势力的最具体地点不在本轮注入集合 `pos` 里时，挂到**最近的在场的祖先**下并标注具体地点 —— `势力：青藤中学（海淀区·主校区）`（格式 `子地点·标签`，无标签只写子地点）；地点本身在场则只在它下面挂，不重复。
- 桌面同构：`foldPlacesIn / normalizePlacesIn / geoStrictAncIn`；`addRelIn` place 分支同插件；`relFieldHtml('place')` 折叠显示 + 合并提示；`relModalHtml` 用折叠后标签预填；`confirmRelAdd` 消息带合并去向；`saveForm` 地理 parent 变更调 `normalizePlacesIn`；`portableOfState` 只导出保留边（继承标签）。
- 提示词：`03` 贴线（3383/3400）不加字，改放动态规则：`位置只挂最具体一处（有下级就别再挂上级）；多校区各一条、甲称写校区名。`（动态块 522/540 字符）。
- 测试：`test-v2` §15（16 项：写时归一/继承/反向吸收/多校区/标签不同两处/祖先空后代有标签两处/读时折叠非破坏/补位/地理改上级触发）；`test-ui-v2` 5h（7 项）；`test-desktop` 9b（12 项，含导入旧数据归一与导出只留保留边；换状态后恢复 `exportedTemplateText` 再跑后续段落）。全量 **28 支 927 项全绿**。

### 地理环境「位置」改可空（v4.0.15，用户定）

- 原 PDF 字段模板把地理「位置 / 介绍」都定为必填；语义上「位置」是方位 / 大区（北京 → 华北，海淀区 → 北京西北部），当上级已表达包含关系、方位又不重要时（海淀区 ⊂ 北京）是噪音 → 改为**可空**，「介绍」仍必填；空字段注入整行省略（`itemRenderLines` 本来 `if (!val) continue`）。
- 同步 5 处：`CAT_DEFS`（插件 `script/编辑器.src.js` + 桌面 `桌面编辑器.html`，`test-desktop` Schema 防漂移自动抓）、`_test/check-world.mjs` 的 `FIELDS`、`books/frag/03-写入格式.md` 键表（`必填：介绍。可写 位置:方位、上级:地名` → 3386 字 ≤ 3400；改后跑 `node books/build.mjs` + `node ext/build-ext.mjs`）、`test-worldbook` 断言；面板 / 桌面表单的必填 `*` 由 Schema `req` 自动派生，无需另改。
- 新测：`test-v2` §16（5 项：只写介绍可建 / 注入省略空位置行 / 缺介绍仍挡且只报介绍 / 写位置仍可用 / 有介绍无位置顶级可建）；`test-ui-v2` 5i（2 项：表单无必填 *、只填介绍可保存）；`test-desktop` §6（3 项：表单 * / 保存 / 清理）+ §10（3 项：validate 与 check-world 通过、缺介绍报错）。全量 **28 支 940 项全绿**。
- 经验：地理「位置」是方位描述、不是层级（层级用 `parent`）；字段模板来自 PDF 也不是不可改——语义上冗余的必填应早改，成本集中在 Schema 真源 + 4 处手抄副本。

### 玩家页（v5.0.0，用户提出）

- **不是第 9 分类**：单玩家 = 隐藏「角色·人物」条目 `{id:"player", sub:"人物", player:true, fields:{性别,年龄,种族,外貌,衣装,爱好,补充,当前动作,下一步计划}, playerExt:{…}}`，存在 `base` · `角色` 分类里（随存档/回滚/模板天然走同一条链），但所有面向「条目」的循环必须显式排除：`normItem` 识别后转 `normPlayerItem`；`countItems` / `renderText` / `catItemsHtml` / `catsOverviewHtml` / `searchResultsHtml` / `sizeReport` 跳过或单算；`MAX_ITEMS` / `weAddV2` 上限计数排除；`renderText` 的 subs 与 plain 分支都跳过（避免混进 `【角色 · 人物】` 分组）；便携 `cats` 过滤掉玩家、顶层另出 `portable.玩家`。**漏一处就会被既有测试（test-panel 顺序 / test-rel-inline 条数 / test-hint 注入条数）抓到**，这比事后审计可靠。
- **隐藏但常驻**：玩家始终注入（`playerBlockText`），不受触发词 / LOD 影响；`coreText(base, full) = playerBlockText + renderText(base, renderCtx)`，`injectBody` / `buildPanelHtml` 的 `injText` / 字数报告统一走 `coreText`。全局开关 `sjda_pinject` 存 `globalStore()`（默认开，关闭后整块不注入也不注入 `【玩家维护】` 行）。`countRenderItems` 把玩家算 1 条。
- **注入块 + 极简语法尾行**：`【玩家】` 块在注入体最顶（名称行 `林知夏（女·17·人类）｜玩家`，空字段整行省略，`所属/宠物` 由关系索引派生，`金钱：现金 290.00元` 只列余额 >0 的账户，`负债` 逐债主、`物品` 随身×数量、`其他物品` 带位置）→ 尾行 `【玩家维护】` 把 `~` / `$` 三种写法压进 ≤2 行，不另占世界书额度。注意「领域词」必须在 `WE_ALL_FIELD_KEYS` 里注册 `PLAYER_FIELDS` 的键，否则 `~ 角色｜林知夏｜年龄:18｜衣装:风衣` 会被字段扫描器当值拼进前一个字段（实测踩到）。
- **权限矩阵**（用户拍板）：AI 可改 年龄 / 种族 / 外貌 / 衣装 / 爱好 / 补充 / 当前动作 / 关系（现有 `=`）/ 金钱 / 负债 / 物品；**仅 名称 / 性别 不可改**；`+`/`-` 打到玩家一律挡下（`weAddV2` / `weDelV2` 专门报错文案）；`~` 走 `weUpdV2Player` 只认 `PLAYER_AI_FIELDS` + 禁控制键。（v5.3.0 起：玩家**没有「内心想法」**，**「下一步计划」只能由作者手填**——AI 写这两项都会挡下，见「状态页」节。）
- **`$` 行协议**（走同一 `weParseLine` → `weApply` → patch 重放）：`$ 金钱｜账户｜±金额`（改已有账户余额；账户不存在 / 金额写不对 / 余额不足 → 挡下，**不自动透支、不自动记负债**，负债必须正文写出借贷动作后由 AI 另写 `$ 负债`）；**账户生命周期（v5.2.0 优化 3，用户拍板）**：`$ 金钱｜+ 账户名｜币种｜余额:金额` 新建账户（`curByToken` 认币种名 / 符号 / 单位名，可省略余额=0；多币种必须写币种；初始余额不得为负；重名挡下）、`$ 金钱｜~ 旧账户名｜改名:新账户名`（余额 / 币种不变，不能重名）、`$ 金钱｜- 账户名｜转入:另一已有同币种账户`（余额 >0 必须写 `转入`，引擎把余额全额转入后删除；无转入 / 转入不存在 / 同账户 / 跨币种一律挡下 —— **不能虚空删**；余额为 0 可省略 `转入`）；手动删除账户同规则（`playerAcctDel`：有余额必须 `prompt` 选同币种接收账户，无则挡下）。`$ 负债｜债主｜±金额（｜说明:…）`（按单位推断币种、同债主同币种累加、还款超总额挡下、到 0 删）；`$ 物品｜+/- /~ 名称｜随身或位置:…｜数量:N｜器物:名｜说明:…｜原位置:…`（同名同位置累加、`原位置` 消歧、`器物` 必须指向已存在条目）。重放在 `weApply` 内直接改 `base` 不入回收站，删楼回退自然复原。
- **货币模型**：`money: {base, currencies:[{id,name,symbol,units:[{name,step}],rate}], accounts:[{id,name,cur,balance}], debts:[{id,creditor,cur,amount,note?,ref?}]}`；**一律最小单位整数运算**（`base` = 基准币种主单位，1 该币种主单位 = `rate` 基准）；`units[0].step=1` 主单位、后续进位 `step≥2`（元/角/分 或 金加隆/银西可/铜纳特 同一套表达）；各级进位全为 10 的幂 → 小数显示（`320.00元`），否则逐级单位名（`2金加隆 3银西可 7铜纳特`）。多币种换算 = `toBaseMinor` / `totalInBase`（测试样例 7.2 折算三账户合计 1040.00元）。
- **确定性兜底**：`normPlayerExt` 给缺 id 的货币/账户/负债/物品按序补 `c1/a1/d1/pi1`（`nextListId` 取现有最大数字 +1），保证重放同构；`playerFromPortable` / `playerFromPortableD` 用同一规则，导入在重名检测**之前**解析玩家（否则玩家名会被判重名）。
- **关系与展示**：玩家作为 `角色·人物` 端点参与 R1 / R2 / R3 等（`check-world` 也要把 `portable.玩家` 先推入 `items` 当端点，否则报找不到人名）；面板/桌面关系候选与两端显示加「（玩家）」后缀（`playerTagged`），`openRelAddSheet` 选项同步。
- **默认名用 ST 宏 `<user>`（v5.0.0 实现修正，用户提出）**：桌面编辑器没有 persona，初版把默认名写死为「玩家」；插件当时取 `curPersona().name` 快照（取不到也落「玩家」），换 persona 不跟随。改为两端默认名都存 **`<user>`**：`PLAYER_DEFAULT_NAME = '<user>'`（桌面同步 `PLAYER_DEFAULT_NAME`），`normPlayerItem` / `playerFromPortable(D)` 把旧默认「玩家」迁移成宏。**注入前必须自己解析宏**：`setExtensionPrompt` 的内容在 ST 的 `openai.js` 里不保证过 `substituteParams`（`PromptManager.preparePrompt` 会替 prompt manager 的 prompt 解析，但扩展注入槽不稳），于是 `inject()` / 面板注入预览 / `sizeReport` / `injPageHtml` 统一过 `macroResolve(text)` → 优先 `ctx().substituteParams(text)`（`getContext()` 暴露，`<user>` / `<bot>` / `{{user}}` 都换成真名），没有该接口时兜底 `<user>`/`{{user}}` → `name1`。**引擎别名命中**：AI 在 prompt 里看到的是替换后的真名，`~` / `=` 里会写真人名（也可能照抄宏名或写「玩家」），所以 `titleHitsItem(it, target)` 在**玩家条目标题为宏**时额外认 `<user>` / `{{user}}` / 当前 `curPersona().name` / 「玩家」；`weLocateItem` / `weRelResolve` / `weAddV2`（防 `+ 角色｜真名` 另建同名角色）全部改用它；玩家一旦改成自定义名则只认自定义名（防与同名 persona 冲突）。测试夹具的假 ctx 补 `name1` + `substituteParams` mock 模拟 ST；`test-v2` §17 新增 10 项（宏注入 / 三种写法命中 / 自定义名不误伤 / 真名建删仍挡 / 旧默认名迁移）、`test-ui-v2` 5k +1、`test-desktop` 9c 断言默认名为 `<user>`。
- **`<user>` 与地理路径分隔符冲突（v5.0.0 二次修，桌面导出校验报「找不到地理路径 <user>」）**：`<user>` 自带 `>`，而关系端点解析先用 `/[\/／>＞›]/` 判断「是不是地理路径」——`<user>` 命中 → 走进地理分支报错。真实路径：桌面里玩家默认名成了 `<user>`，关系按名字导出/校验时端点写 `<user>` → `validate` / `parsePortable` 的 `findByName` 报 6 条「找不到地理路径「<user>」」。**凡把 `>` 当路径分隔符的解析器都要先排除宏名**：插件 `weRelResolve`、`parseImportEx` 的 `findOne`、桌面 `parsePortable` 的 `findByName`、`check-world` 的 `findOne` 全部改为 `if (/[\/／>＞›]/.test(n) && !isUserMacroName(n))` 才走地理路径；标题命中用 `titleHitsItem`（插件）/ `titleHitsItemD`（桌面：新增 `isUserMacroNameD`，认 `<user>` / `{{user}}` / 「玩家」）；`check-world` 对「玩家」别名也回退到宏名玩家条目。教训：新宏 / 新命名进入「按名字引用」的字段后，要搜一遍全仓的路径 / 分隔符正则（`grep '>＞›'`），否则读路径和写路径不同步。
- **货币配置可发现性（v5.0.0 二次修，用户问「货币是不是因为桌面没有货币设置而无法用」）**：两端其实都有货币设置，但藏在 `<details>` 折叠里（桌面 / 插件都这样），没币种时点「＋ 账户」只弹一条 toast 就结束 → 用户以为货币不能用。修：① 币种区改成与「账户 / 负债」并列的控制台常显（去掉 `<details>`），`＋ 币种` 一直可见；② 无币种时点「＋ 账户 / ＋ 负债」直接打开「添加币种」浮层（模块级 `playerCurAfter` / `playerCurAfterD` 记住续接目标，保存币种后自动接着打开账户 / 负债浮层）；③ 添加币种浮层加三个快捷预设（人民币 元,角:10,分:10 / 美元 美元,美分:100 / 金加隆 金加隆,银西可:17,铜纳特:29）一键填名称 / 符号 / 单位链（`data-sjda-pcpreset` / `data-d-pcpreset`）；④ `$ 金钱` 缺账户 / 缺币种的反馈文案追加「先在面板「玩家」页 · 金钱 → ＋ 币种 / ＋ 账户 里添加」；⑤ 两端空态提示统一为「点下面『＋ 币种』添加」。**`$` 金钱/负债仍只认已存在币种（AI 不能凭空建币种）**；账户自 v5.2.0 优化 3 起可由 AI 新建 / 改名 / 删除（删除余额须转入同币种已有账户，不能虚空删）——首次使用仍需在玩家页配一次币种，之后剧情里开户 / 销户可由 AI 自动维护。入口做显眼 + 续接流程仍是正解。
- **面板 / 桌面双端**：插件 `playerPageHtml` 与桌面 `playerPageHtmlD` 同构（身份表单按 `PLAYER_FIELDS` 派生、关系区复用 `relFieldHtml`、币种 + 账户 + 负债 + 物品四类浮层、`data-sjda-p*` / `data-d-p*` 动作族）；桌面 `render()` 在 `ui.pane==='player'` 时不自动建玩家（只显示空态提示，避免「清空归零」类断言与误建），插件 `ensurePlayerForPanel()` 只在打开面板 / 切到玩家页签时建（默认名 `<user>` 宏）。
- 测试：`test-v2` §17（47 项：注入块 / 权限矩阵 / `$` 各分支 / 重放同构 / 多币种 / 无玩家不注入 / `<user>` 宏与别名命中 / 关系端点 `<user>` 不当地理路径）+ §18（14 项改条目名回归）、`test-ui-v2` 5k（25 项）+ 5l（6 项：币种常显 / ＋账户先建币种并续接 / 预设）+ 5m（2 项面板改名）、`test-desktop` 9c（25 项：含零配置金钱流程 / `<user>` 关系便携导入 / check-world / 导出）+ 改名回归（6 项）、`test-snapshot` §4（10 项：含 `<user>` 关系便携导入导出）；同步更新既有断言对玩家条目的过滤（test-panel / test-rel-inline / test-hint）。全量 28 支 1082 项全绿。

### 改条目名与关系名称（v5.0.0 回归，回答「3.2 时改名关系里名字不变」）

- **口径**：这是**当前主线**（v3.2.0 基线上重建的 v4.0.0 设定页大改 + v5.0.0 玩家页），不是被废弃的旧 `v4.4.6` / `v5.0.2`（原 `archive/v4` / `archive/v5` 分支已删除，仅标签保留）。
- **v3.2（扁平结构 `v:1`）为什么会「改名后关系里名字没变」**：v3.2 线的设定是扁平正文 `body` 字符串，关系以文本写在各自条目正文里（`关系：某某（同学）`），改名只改标题，不会回写别条正文里的名字；该结构在当前即 legacy `v:1`（只读、不注入，无法在新面板里改）。**当前主线 v4.0.0 设定页大改引入 schema `v:2`：所有固定关系统一是隐藏分类「人物关系」里的边 `{rel:{kind,a,b,ab,ba}}`，端点只存条目 id，不存名字**；所有展示 / 注入 / 导出都在读取时用 `relIndex()` 的 `nameOf(id)` / `R.nameMap` 现算当前标题 → 改标题（面板 `saveItemV2` 原地改 `editing.title`、id 不变；AI `~ 分类｜旧名｜标题:新名` 走 `weUpdV2` 的 `draft.title`，id 不变）后，两端关系行、地理端补位、势力 主要成员 / 器物 属于 / 动物 主人 / 历史 关联人物 / 角色 常住地址 / 玩家块 关系·所属·宠物 全部自动换成新名；便携 / 模板导出在导出时现取标题，也是新名。旧 v3.2 结构（v1）在当前版本是只读 legacy（不注入、不参与新写入）。
- **仍按文本存、改名不会自动变的，本轮补齐**：① **触发词**：`trigger` 是独立字符串数组，原改名后会留着旧名（默认触发词 = 标题的地理条目改名后还会失配）→ 新增 `followTriggerRename(item, oldTitle, newTitle)`（插件 `saveItemV2` / `weUpdV2`、桌面 `followTriggerRenameD` / `saveForm`）：把数组里与旧标题**完全相等**的词换成新标题并去重，其他别名保留；② **玩家负债债主**：`debts[{creditor, ref?}]` 的 `creditor` 是文本、`ref` 才是条目 id；原来 `$ 负债` 只按 `x.creditor === cred` 匹配 → 挂 ref 的负债在条目改名后，AI 写新名会匹配不上（还会另建一笔）。修：新增 `findCreditorRef(base, name)`（角色 / 势力组织里唯一同名条目才挂），`$ 负债` 新建或累加时自动挂 `ref`；匹配改用 `debtMatches = x.cur===cur.id && (x.creditor===cred || creditorName(base,x)===cred)`（新名、旧名都认）；玩家负债浮层「债主」预填改用 `creditorName(base,d)`；`playerDebtOk` 选了关联条目时以条目当前标题覆盖 `creditor` 文本（桌面同构）。
- **仍属「文本」而非引用的**（改名不会跟着变，属预期）：关系称谓（同学/学生/成员…是标签不是名字）、玩家物品的「位置」自由文本、未关联条目的债主 / 物品说明等纯文本、已保存的模板快照（模板存的是当时的数据）。测试：`test-v2` §18（AI 改角色/地理/势力名 → 全链路注入名称替换、关系边 id 不变、触发词跟随、`$ 负债` 挂 ref 与新旧名还款、旧名定位不到）；`test-ui-v2` 5m（面板改标题 → 对方关系行显示新名）；`test-desktop` 9c（桌面改名 → 双方显示 / 触发词 / 势力端 / 导出便携端点写新名）。

### AI 写入保护：正文写明的照抄 + 禁止「不详」覆盖已有明确值（v5.0.0 同日修，用户实盘样本）

- **事故样本**：用户正文给了姚曦明确年龄，AI 在 `<world_edit>` 里写 `+ 角色｜姚曦｜性别:女｜年龄:不详｜性格:…｜种族:人类｜外貌:…`（整条全字段写回，连没变的 种族:人类 也写）——既把明确年龄写成「不详」，又把整条角色所有字段复写一遍。根因三连：① 03 原文「必填缺了会被挡下，**拿不准写「不详」，不要省字段**」在鼓励模型拿不准就填「不详」；② 03 原文「**写 + 撞上同名也会按字段合并**，不会重复建一条」在鼓励模型对已有条目也用 `+` 整条写回（模型理解成「每次全字段复写也没关系」）；③ 引擎 `weAddV2` 同名合并 `Object.assign({}, draft.fields, fields)` / `weUpdV2` 直接赋值，**占位值会覆盖已有明确值**（34 → 不详）。
- **提示词三处收紧**（世界书 03 总字数 3397 ≤ 3400；动态块 536 ≤ 540）：① 03 键表头改为「新建一次写齐必填，缺了会被挡下；**正文写明的照原文写，仅正文没提的必填才写「不详」，已有明确值不许改成「不详」**」；② 03 更新行改为「**改已有条目只用 ~**，只写正文明确写到的字段，其余不动；**+ 只用于新建条目**，不要用 + 重写已有条目」；③ 动态 `<world_edit_rule>` 额度行改为「正文写明的照抄，不许用「不详」盖掉已有值；+ 只新建，改已有用 ~」；引擎报错尾巴也由「拿不准写不详」改为「正文没提的必填才写不详」。**删除「+ 同名合并」的宣传**（引擎仍兼容同名 `+` 合并，只是不再引导模型这样用；测试改为断言新文案）。
- **引擎硬保护（不进提示词也拦得住）**：新增 `weIsPlaceholderVal`（不详/未知/不明/未知晓，容忍句末标点）与 `wePlaceholderOverwriteWhy`；三处 AI 写入口——`weUpdV2`（`~` 字段）、`weAddV2` 同名合并（`+`）、`weUpdV2Player`（玩家 `~`）——若**新值是占位值而现值非空且不是占位值** → 整条 op 挡下进反馈：`「年龄」已有明确值「34」，不能用「不详」覆盖（正文没写就保留原值，不要改）`（`+` 合并被挡时另加「改已有条目请用 ~ 只写变化的字段；+ 只用于新建条目」）。占位→占位、占位→明确值（补全）、明确→明确 都放行；面板手改不受此限（用户自己的明确动作）。
- **另一层常见误会**：新建角色用 `+` 时按协议**必须一次写齐必填**（人物：性别、年龄、性格、种族、外貌），所以 `种族:人类` 等字段出现是正常要求；只有「已有条目被 `+` 整条写回」才是问题，现已由提示词 + 引擎双拦。测试：`test-v2` §19（8 项：`~`「不详/未知」覆盖明确值被挡、`+` 同名整条回写含「不详」合并被挡且不动其它字段、同名 `+` 值一致/更新允许、占位→占位放行、玩家字段同拦、动态规则新文案）；`test-worldbook` 断言同步（43 项）。全量 28 支 1094 项全绿。

### 自动整理（副 API 整理关系与触发词，v5.1.0，用户拍板）

- **与废案 §14 的区别（别自己吓自己）**：§14 否决的是「每轮由独立副 API 替代主 API 提取全部设定变更」（双脑割裂、补扫 UI、每轮成本）。这里重新用副 API 的前提是**低频 + 只读目录 + 只改索引类信息**：每 N 轮（默认 10，默认关）跑一次，只增删改**关系边（R1–R8）**与**触发词**，**绝不改标题/字段/分类/上级/启停/锁定、不建/删条目**，不参与叙事；每条操作必须带 `why`、可整体撤销。这正是「机械可验证、不需要主模型叙事规划」的活，副 API（且可指定便宜 profile）是合理选择。
- **玩家边界**：玩家条目触发词不动（它本身常驻、没有触发词字段）；**玩家作端点的关系允许整理**（`about 历史→玩家`、所属势力 / 宠物 / 人物关系 / 常住地址等，用户明确）。
- **「禁止整理」`orgLock` 独立于 `lock`**：同是条目布尔字段，但 `lock` 管「主 AI 不能改/删这一条」，`orgLock` 管「自动整理不改这一条的关系与触发词」。它要被 `normItem` 保留、导出便携写 `禁整`、导入还原、桌面编辑器表单/徽标/导出/导入同步、`check-world` 放行并提示非布尔；端点任一端 `orgLock` → 任何关系操作拒绝。
- **目录编号映射**：给模型的是临时编号 `i1…` / `r1…`（附真实 id 映射），模型只写编号，引擎映射回真实 id。原因：模型抄长 id / 内部 id 易错，面板又不暴露内部 id；编号方案同时让「越界编号→丢弃」有了清晰报错。
- **JSON 输出 + 引擎强校验**：`{triggers:[{item,op,words,why}], relations:[{op,kind,a,b,ab,ba,why}|{op:'remove'|'update',rid,why}]}`；关系 `add` 直接走 `relUpsert`（复用 perA/perPair/multi 去重与 place 写时归一，传 `{noFx:true}` 不写回收站）；`update` 只改称谓（换端点/类型 = remove+add），避免绕过 perA/perPair 约束。触发词 2–20 字、虚词黑名单、不与其他条目标题相同（防串台）、去重；**最短不重叠**（v5.1.0 修：触发是 `indexOf` 子串匹配，长词包含短词就永远轮不到它——`orgWordContains` + `add` 时「包含已有短词→丢弃」「被已有长词包含→用短词替换长词」、`set` 时组内收敛为最短；提示词写明「已有『麦格』不要再加『麦格教授』，不同称呼如『麦格』『米勒娃』才各留一个」）；单批 12+12 上限；空 `why` 丢弃；解析失败不落盘（`orgState.err` 记录）。
- **批次 = before/after 快照**：`triggers:[{itemId,title,from,to,why}]`、`rels:[{id,before,after,why}]`（`after:null`=删边）；关系改动用「操作前后对关系分类做 id→JSON 快照 diff」捕获（`relUpsert` 的合并/替换/位置归一带来的连带变化都会进 diff，撤销能精确还原）。`orgApplyBatch(base,batch)` 同时用于落地与重放。
- **不破坏删楼回退（最重要的工程点）**：
  - `WE_ORG_WRITING` 守卫让整理写 `writeBase` 时**跳过 `weMarkBasis`**（否则每 10 轮清一次 `basis`/`patches`，删楼回退全废）。
  - `sjda_ops` 新增 `org[]`（活跃批次，最多 20；可撤销）+ `orgLog[]`（封存只读，最多 12）+ `orgState{n,at,err}`；`readOps()` 必须把这三样带出来（否则 `writeOps(o)` 写回时被丢）。
  - `weRebuild` 末尾按序 `orgApplyBatch(ops.org)`：**重放顺序 = 基线 → 楼层补丁 → 整理批次**。批次是快照式操作（设 `to`/设 `after`/删除），重复套用幂等。
  - **封存**：任何推进基线（`weMarkBasis`：面板保存/导入/套模板/删除…）或 `weAdoptExternal` 检测到外部改写时，`orgSealOps(o)` 把活跃 `org` 移入 `orgLog`（新基线已含整理结果，不能再重放二次套用/盖掉手改；UI 标「已封存不可撤销」）。顺手修了旧缺陷：`weAdoptExternal` 改完 `o.basis` 却没 `writeOps(o)` → `consumeWorldEdit` 在 `body == null` 时直接 return，新基线会丢（下次又检测一次外部改写）。
  - **超上限**：`org` > 20 批时丢最老批次 → 以当前 base（含旧批次效果）为新基线并清 patches（剩下批次幂等，重放仍一致）。
  - **撤销**：只撤销 `org` 最后一批；逆序检查当前值仍等于 `to/after` 才恢复 `from/before`（否则视为之后被改过，跳过并报数）；写回同样走 `WE_ORG_WRITING` 并 `pop` 该批。
- **调度**：`MESSAGE_RECEIVED` 钩子（`consumeWorldEdit(); inject();` 之后）→ `orgAfterMessage()`：开关开 + 非 legacy + 未在跑 + `chatLen()-orgState.n >= every*2` → `setTimeout(1500)` 异步 `orgRun('auto')`（回调里再确认开关仍开 + 聊天没切）；失败/无有效改动也推进 `orgState.n`（防每轮重试）；`orgBusy` 防重入；`await` 前后比对 chat key 防跨聊天写入。
- **模型调用**：默认 `ctx().generateRaw({systemPrompt,prompt,responseLength:4096})`（当前主 API 连接的额外请求，不进聊天记录；TauriTavern 2.5.1 / ST 1.19.1 的 `getContext()` 确有此函数与 `ConnectionManagerRequestService`）；指定 profile 走 `ConnectionManagerRequestService.sendRequest(profileId, [{role:'system'…},{role:'user'…}], 4096, {stream:false, includePreset:false, includeInstruct:false})`，取 `content`，失败/空回退 `generateRaw`。`extensionSettings.connectionManager.profiles` 读 profile 列表。**默认开关关闭**（不擅自动用户 API）。
- **手动优先 + 模型名可填 + 不套主预设（v5.1.0 第二轮，用户 21:34 / 21:38 反馈）**：
  - **手动优先**：主入口是面板标题栏「整理」按钮（任何页签可见）→ 跑完弹「整理结果」浮层（逐条变化 + 理由 + 被跳过 + 「撤销这次整理」；无改动时不出现撤销按钮）；标题栏在 `sjda_ops.org` 非空时另显示「撤销」快捷按钮。从结果浮层撤销 → 关浮层并回滚；从设置抽屉撤销 → 重开设置刷新。自动整理只作设置里的可选项（默认关）。
  - **模型名（`sjda_orgcfg.model`，可空）**：用户不会用主 API 的重模型跑整理，要「同 API 配置 + flash 轻量模型」。设置抽屉在「整理模型」下拉旁加「模型名」输入框：填了 → ① 选「跟随主 API」时沿用主 API 的 `chat_completion_source` / 密钥（`secret_id`）/ 代理 / `custom_url` 等，**只把 `payload.model` 换成填的模型名**；② 选了 Connection Manager profile 时 `sendRequest(..., overridePayload={model})` 覆盖该 profile 的模型。主 API 路径**直接用 `ctx().ChatCompletionService.processRequest(orgMainPayload(msgs, model), {}, true)`**，不再走 `generateRaw`（原因见下）。`orgMainPayload` 从 `ctx().chatCompletionSettings` 复制 `chat_completion_source` / `custom_url` / `custom_api_format` / `custom_include_*` / `reverse_proxy` / `proxy_password` / `secret_id` / `vertexai_*` / `azure_*` 等（有值才带），`max_tokens:4096, temperature:0.2, use_sysprompt:true`。① 失败（显式指定了模型/配置）直接抛错、**不悄悄回退主模型**（否则用户以为在用轻量模型却烧了重模型）；只有「跟随主 API 且没填模型名」时的主路径失败才回退 `generateRaw`。
  - **破限 / 主预设结论（用户 21:38 问；21:47 修订为「手动勾选破限片段」）**：整理请求**不套酒馆整份主预设**、不带角色卡/聊天历史/世界书。① `ChatCompletionService.processRequest(payload, {})` 的 `options` 为空 → `presetName` / `instructName` 均不传，`sendRequest` 直接 fetch `/api/backends/chat-completions/generate`，**不 emit `CHAT_COMPLETION_PROMPT_READY` / `CHAT_COMPLETION_SETTINGS_READY`** → Prompt Template / 记忆表格等监听这两个事件的扩展也插不进请求；② profile 路径 `includePreset:false, includeInstruct:false` → 不带 profile 绑定的 preset/instruct；③ `generateRaw` 本身也不带主预设（`createRawPrompt` 只拼 systemPrompt+prompt），但它会 emit `CHAT_COMPLETION_PROMPT_READY` 等事件被第三方扩展插手，所以只作非 chat 主 API / 服务缺失时的兜底。**v1.2 起不再「一刀切不带破限」**：部分模型/供应方会拒答整理任务，用户在设置「破限 / 预设片段」里手动勾选要带的片段（见下一条）；不勾就仍是纯 `system` + `user` 两条。
  - **破限 / 预设片段（v5.1.0 第三轮，用户 21:47 反馈：「把破限的选项拿到，排列出来，我手动取消勾选那些文风、格式之类的内容，只保留破限」）**：
    - **读预设（ST 1.19.1 / TauriTavern 2.5.1 源码核实）**：`ctx().getPresetManager('openai')` → `getPresetList()` 返回 `{ presets, preset_names, settings }`（**`preset_names` 可能是数组也可能是 `{ name: index }` 对象**，两种都要接）；`getCompletionPresetByName(name)` 按名取预设对象（找不到会 `console.error`，用 try/catch 包住）；`getSelectedPresetName()` 标「当前预设」；兜底 `getAllPresets()`（读 DOM select，测试无 DOM 时不用）。**预设对象结构**：`prompts: [{ identifier, name, role, content, marker?, system_prompt? }]` + `prompt_order: [{ character_id, order: [{ identifier, enabled }] }]`（聊天补全用全局 `dummyId = 100001`）——**启用状态在 `prompt_order` 里，不在 `prompts` 条目上**。
    - **可挑片段过滤**：`marker === true` 的（chatHistory / worldInfoBefore / charDescription / personaDescription 等占位标记）一律不列，内容 `trim()` 为空的也不列；其余按 `prompt_order`（优先 `character_id === '100001'`，缺则第一份 order；不在 order 里的排在后面、enabled 缺省 true）排序；`role` 只认 system / user / assistant（非法按 system）。
    - **默认勾选 = 预设里启用的片段**；用户自己取消文风 / 格式 / 主提示，只留破限。勾选结果存全局 `sjda_orgcfg.preset / picks`（`picks` 是 identifier 数组）。UI 在设置抽屉「模型名」下方：`<select data-sjda-orgpreset>`（`不使用预设片段` + 预设列表）+ `[data-sjda-orgpickbox]` 逐条 `<label class="sjda-secrow"><input type="checkbox" data-sjda-orgpick="id">` 名称 + role 徽标 + 内容预览（100 字）+「预设里未启用」徽标；`[data-sjda-orgpickcount]` 显示「已勾选 N / 共 M 段」；`data-sjda-orgpickreset` 按预设启用状态重选；切预设默认重算 picks 并只重绘 pickbox（不整层重绘）；勾选只更新计数。
    - **发送顺序**：`[{system: 整理规则}, ...extras（role 照条目）, {user: 目录}]`；片段内容先过 `ctx().substituteParams`（`{{user}}` / `<user>` 等宏替换）。主 API（ChatCompletionService）、连接配置（sendRequest）、`generateRaw` 兜底三条路径同一份 `msgs`（兜底把片段内容按序 `join('\n\n')` 并入 `systemPrompt`）。找不到预设 / 没勾选 → 自动退回 2 条消息；批次 `model` 标注追加 `· 预设片段 N 段（预设名）`（找不到则 `· 预设「x」找不到（未带片段）`）。
    - **边界**：只取当前所选**聊天补全**预设的条目（不支持跨预设混合或手输文本）；不套该预设的其它参数（temperature / max_tokens 仍固定 4096 / 0.2）；不传 presetName / 不触发事件，所以 PT/记忆表格仍插不上手。
  - **测试要点**：`test-v2` §20（44 项：合法改动 / 禁整·玩家·撞标题·禁整端点·不存在编号逐一被挡 / why / 撤销 / 整理后 AI 楼层写入再删楼回退 / 外部改写封存 / 非 JSON 不落盘 / 自动调度满 10 轮·未满不触发·默认关 / 主 API 同配置+自定义模型名走 ChatCompletionService（payload.model、2 条消息、options={}）/ 显式模型失败不回退主模型 / profile+模型名 overridePayload / 破限片段：只勾破限 3 条消息+宏替换+排除未勾·未启用·marker·空+批次标注 / 多段按预设顺序与 role / profile 路径带片段 / 预设找不到退回 2 条 / generateRaw 并入 systemPrompt / **触发词最短不重叠：已有「麦格」丢弃「麦格教授」、短词「米勒娃」换掉长词「米勒娃·麦格」、set 收敛、同批短长只留短、撤销恢复、提示词规则**）；`test-ui-v2` 5n（31 项）+ 5o（8 项：下拉/默认勾启用/逐条列表/取消勾选与计数/请求只带破限/重选/切回清空）；`test-desktop` §12（7 项）；`test-snapshot` §5（2 项）。全量 28 支 1198 项 0 失败。

### 副 API 接管设定维护（v5.2.0，2026-12-27 22:25 用户拍板实现）

- **用户洞察**：主 API 要兼顾正文，对设定只能「最小改动」；副 API 不理解主 AI 的想法。双模式直接切换（不做影子），要求管理员同样守「最小改动」。
- **拍板**：1A 每轮 AI 回复后自动；2A 全部权限（新建/修改/删除/关系/触发词/玩家金钱物品/设定方向，删除进回收站）；3B 双模式直接切换 + 独立「配置」页（不与设置抽屉混）；4A 管理员上下文 = 整库设定正文 + 条目目录 + 最近 N 轮对话（默认 6）。
- **模式与规则切换**：全局 `sjda_mgrcfg = {mode:'main'|'sub', rounds}`。`books/sub/01|02|03.md` 由 `ext/build-ext.mjs` 打进 `ext/rules.js` 的 `SUB_RULES`；`index.js` 在 `buildRulesWorldbookObject` 按 `readMaintainMode()` 替换同 uid 条目的 `content`（位置/深度/顺序不变；04/05 不变）。`applyMaintainModeRuntime`（`__sjdaExtApplyMode`）就地对已注入的 `data.globalLore` 条目改 `content/comment`；回退模式走 `syncManagedWorldbook`。编辑器 `mgrSyncModeGlobal` 同步 `__sjdaMode` 到宿主/页面全局。
- **副模式注入**：`injectCore` 不追加 `<world_edit_rule>`；`beforeBlock` 不注入 `<setting_goal>`；`consumeWorldEdit` 直接 return（主 AI 万一写 `<world_edit>` 也不解析）；设定正文/玩家块注入不变；隐藏层保留兜底。
- **管理员调用**：`MESSAGE_RECEIVED`（副模式）→ 500ms 防抖 → `mgrRunFloor(null,{manual:false})`；`MESSAGE_SWIPED`/`MESSAGE_EDITED`（末条为 AI）也排队。`orgCallModel(mgrSystemPrompt(), mgrUserPrompt())` → `[system 规则, ...破限片段, user 上下文]`。
  - `mgrSystemPrompt`：最高原则「最小改动」（只记本轮正文明确写到的事实；已存在且无新信息不重写/不复述/不预测/不补脑/不编造）；占位保护/锁定/禁整/停用；`+ ~ - = $ ! ?`、`- =`、`$ 金钱/负债/物品`、关系八种；字段模板由 `CAT_DEFS` 生成（防漂移）；只输出一个 `<world_edit>…</world_edit>`。
  - `mgrUserPrompt`：`coreText(base, base)`（整库含玩家块）+ `orgCatalog(base).text` + 跟踪方向 + 最近 `rounds*2` 条对话（剥离 `<world_edit>`）+ 任务说明。
- **应用与回退**：`mgrOrgLockBlock` 先过滤 `orgLock` 条目与含禁整端点的关系（记跳过）→ `weParseLine` → `weApply({allowAdd:true, manual:true, base:work, dry:true, layerKey})` → 成功行存 `patches[key] = {fp, lines, idxs, src:'sub', model}` → `weCommit({base:work})` → 跳过写反馈页 + 诊断。删楼/编辑/swipe 由 `weRebuild` 重放自动回退本层。手动「管理本层」先删本层旧 patch、重放到本层之前写回 base 再调模型（不叠旧结果）；「撤销本层管理」删 patch 重放。失败（无 `<world_edit>` / 抛错 / 楼层变 / 模式切）不改设定不写 patch，`mgrLast` 记录并在配置页显示。`readOps` 必须带出 `mgrLast`（否则 writeOps 丢字段）。
- **⚠️ 重放同构关键修（opIdx 持久化）**：`weApply` 的 `done` 记录每行原始 `opIdx`（`idx`，含 `=` 延迟处理的原始序号）；patch 存 `idxs`；`weRebuild` 解析 patch 行时还原 `op.idx`。原因：新条目 id = `newId(['item', layerKey, opIdx, cat, sub, title])`、新关系 id = `newId(['rel', layerKey, opIdx, kind, a, b, labels])`；`=` 关系行在 done 中后置（且跳过行不存 patch），不还原 opIdx 会导致重放生成不同 id → `weAdoptExternal` 误判外部改写并清空 patches（症状：删楼回退失效 / 下一层管理丢 patch）。旧 patch 无 `idxs` 时按原序兼容。
- **UI**：`TAB_IDS` 加 `cfg`（配置页）；`cfgPageHtml` = 模式单选（`data-sjda-mgrmode`）+ 副模式下轮数（`data-sjda-mgrrounds`）/状态（`mgrLast`）/「立即管理本层」/「撤销本层管理」+ 「副 API 模型/破限/旧版整理」`orgSheetHtml()`；设置抽屉移除 `orgSheetHtml`（仅提示去配置页）；标题栏副模式显示「管理本层」+「撤销」，主模式仍「整理」；`orgSheetHtml` 在副模式隐藏旧版自动整理开关/间隔/立即整理。
- **v5.2.0 优化（同日真机复验无问题后）**：
  - **页面分工**：「最近 AI 设定变更」明细卡从注入页移到**反馈页**底部（`fbPageHtml` 追加 `weRecentHtml()`；注入页只留体量 / 注入原文 / 命中 / 诊断卡）；`weDiagCardHtml` 副模式分支显示管理员最近一次状态 + 单批上限 30 行/30 条新增 + 不再提示 `<world_edit_rule>`。
  - **上限 12→30 与重放同构**：`MGR_MAX_OPS = 30`；`weApply` 支持 `opts.maxOps / opts.maxNew`（不传保持主 AI 12 行 / 3·5 条新增、手动重试 12/12）；管理员单批 30 行 / 30 条新增（跳过文案「超过单批 30 行上限」）。patch 记 `src:'sub', cap:30`；`weRebuild` 遇到 `src==='sub'` 必须按 30 行 / 30 条重放——否则删后楼层时 30 行补丁被截回 12 行，30 条里的后 18 条凭空消失（重放同构的第二个坑，已加测试守住）。
  - **记录 + 整理合并**：管理员提示词补全控制项（触发 / 粘性 / 停用 / 跟随 / 标题改名 / 上级）、【触发词整理】（最短不重叠、麦格/麦格教授例、克制常驻↔触发、玩家触发词不动）、【关系整理】（补齐明确缺失 / 修正写反称谓 / 去重）；任务行改为「只处理最后一条 AI 正文 + 顺手整理整库（同一批，最多 30 行）」。旧版整理在副模式继续禁用/隐藏（职责已并入管理员），主模式保持原样。行协议触发词写入统一走 `weNormTriggers`（`+` / `~` 只留彼此不重叠的最短叫法，主 AI 与管理员共用；旧 `orgWordContains` 只服务旧整理 JSON 路径）。
  - **主 AI 维护提示清干净**：`playerBlockText(full, withHowto)` / `coreText(base, full, withHowto)`；副模式下注入 / 预览 / 字号统计传 `withHowto=false` → `【玩家】` 块保留但不再带 `【玩家维护】…` 语法行；`mgrUserPrompt` 仍传默认 true 保留。副模式主 AI 实际只收到 `books/sub` 01/02/03 + `<world_auto>` 设定正文（无 howto 的【玩家】块）+ 04/05 特殊系统规则；`consumeWorldEdit` 忽略区块、`orgAfterMessage` 跳过旧整理。
  - **禁整语义文案**：副模式下 `orgLock` 拦截管理员对该条的改 / 删及关系（`mgrOrgLockBlock`），比主模式的旧版整理更严；插件表单、卡片徽标 tooltip、桌面编辑器、`orgCatalog` 标记统一写明。
  - **玩家维护补全（v5.2.0 优化 2；账户部分被优化 3 扩展）**：管理员提示词新增【玩家】专段——可改字段（年龄 / 种族 / 外貌 / 衣装 / 爱好 / 补充；名称 / 性别禁改、触发词不动）；**衣装**在正文明确换装 / 衣着变化时必须 `~ 角色｜玩家名｜衣装:当前穿戴`（写当前这一身，不写换衣过程）；`$ 金钱` 在正文明确花钱 / 收钱 / 转账 / 付款时用 `$ 金钱｜账户名｜±金额` 改余额（账户名与金额单位照【玩家】块或【玩家·金钱】节原样写，余额不足挡下）；账户新建 / 改名 / 删除见优化 3；`$ 负债` 只在明确借贷 / 还款时写；`$ 物品` 明确获得 / 消耗 / 移动 / 改变时写；玩家关系照常 `=` / `- =`；任务行点名衣装与 `$ 金钱`。引擎本来就支持衣装（`weUpdV2Player` / `wePlayerOp`），缺的是管理员提示词里的字段说明（`CAT_DEFS` 字段表没有玩家独有的「衣装」）；`orgCatalog` 玩家条目补显示「衣装」字段，玩家标注改为「可改 年龄/种族/外貌/衣装/爱好/补充；触发词不动；关系可整理；金钱/物品/负债用 $ 行」。
  - **账户生命周期（v5.2.0 优化 3，用户：「账户应该允许新建、改名或删除，删除要保证钱有其他去处，不能虚空删」）**：`wePlayerOp` 的 `$ 金钱` 支持 `+ 账户名｜币种｜余额:金额`（新建，`curByToken` 认币种名/符号/单位名，可省略余额=0，多币种必须写币种，重名挡下）、`~ 旧账户名｜改名:新账户名`（余额/币种不变）、`- 账户名｜转入:另一已有同币种账户`（余额 >0 必须写 `转入`，全额转入后删除；无转入/转入不存在/同账户/跨币种挡下，**不能虚空删**；余额 0 可省略 `转入`）；普通 `±金额` 仍只改已有账户余额。提示词同步：格式行 + 【玩家】账户新建/改名/删除三段 + `【玩家维护】` 尾行 + 任务行；`mgrUserPrompt` 新增【玩家 · 金钱账户与币种】节（列出币种名称/单位与各账户名称/余额，模型照抄不写错）；`orgCatalog` 玩家标注含钱款行。手动删除 `playerAcctDel` 同规则：余额 >0 时 `prompt` 要求选同币种接收账户（无同币种账户则 toast 挡下提示先添加或清零），输入后全额转入再删；余额 0 才普通 confirm。测试：test-v2 §21 F8（6 项：新建含币种与初始余额 / 改名 / 有余额不写转入挡下 / 跨币种转入挡下 / 同币种转入后删除 / 省略余额=0 建后无转入删除）+ F7 提示词断言更新；test-ui-v2 5k 删除拦截 1 项。
  - **顶栏与配置页触控（v5.2.0 优化 2）**：顶栏按钮（管理本层 / 整理、撤销、⚙ 设置、☾ 主题、关闭）统一收进 `.sjda-actions`（不再塞在 `.sjda-title` 文字流里），桌面 34px 高 / 13px 字、手机 36px 高 / 13.5px 字；主操作 `.sjda-gear-pri` 强调色；手机端管理按钮在左、关闭 `margin-left:auto` 靠右。配置页维护模式两个单选项改为整块卡片 `.sjda-mgrpick`（18px 圆点左、说明右），修掉 `.sjda-secrow` span 被长文本 `flex-wrap` 挤到下一行的问题。
  - **设定方向 · 立即执行（v5.2.0 优化 4，用户：「现在也是走副 API？会让设定晚一轮，能不能把设定方向单独增加一个立即执行的按钮」）**：副模式下方向默认随每轮管理员执行（`MESSAGE_RECEIVED` 后 500ms），用户新增方向要等下一轮 AI 回复才落地。加「设定方向」页标题栏主按钮「**立即执行**」（`data-sjda-dirrun`，副模式且存在 `goalAlive` 方向时显示；主模式隐藏，帮助写明主 AI 下一轮按 `<setting_goal>` 执行）+ 状态行「上次立即执行：时间 · 第 N 楼前 · 生效 X 条 / 跳过 Y 条 / 失败 · 模型」（`dirLast`）。`mgrRunDirections()`：方向专用提示词 `mgrSystemPrompt('dir') / mgrUserPrompt('dir')`（只处理跟踪中方向，不记录正文其它新信息、不顺手整理整库；方向清单细化 建设 分类/需新增/已新增/还差、修改 目标、自动判断 目标/分类）；同一套 `weApply` + 30 行/30 条上限 + `orgLock` 拦截 + 回收站；结果批次 `{lines,idxs,layerKey:'dir|锚点key|序号',src:'sub',cap:30}` 存 `sjda_ops.dirPatches[锚点key]`（锚点=最近一条 AI 楼层），`readOps` 必须带出 `dirPatches/dirLast`；`weRebuild` 在本层补丁后重放 dir 批次（无本层补丁也重放）；`rebuildFromChat` 删楼清失效锚点；`weUndoFloor`/`mgrUndoFloor` 同撤该楼 dir 批次；所有 `patches={}` 的推进基线处同步清空 `dirPatches`；强制重跑同层时先把该楼 dir 批次回放到本层之前再重跑，新补丁记 `dirsFirst:true` 重放先 dir 后补丁；无 AI 楼层可挂时结果直接定为新基线；等待期间模式/聊天/锚点楼层变化或设定被手改 → 丢弃不落盘；失败无 `<world_edit>` 记 `dirLast.err` 不改设定不加批次。控制台 `__sjdaDirRun()`。测试：test-v2 §21 F9（6 项）+ F10（2 项）。
- **测试**：`test-v2` §21（59 项）+ §20（44）+ §13（当前状态 8 项）→ 总 322；`test-ui-v2` 5n/5o 改配置页 + 5p（17 项）→ 201；`test-desktop` → 195；`test-worldbook` → 44；`test-extension` §9（7 项）→ 70；全量 **28 支 1287 项 0 失败**。文档：`_docs/需求-副API维护模式.md`、README v5.2.0 节（含「v5.2.0 优化」表）、`_docs/需求-自动整理.md` 说明、`_docs/需求-玩家页.md` v2.3 变更记录。

### 角色 / 玩家「当前状态」字段（v5.2.0 优化 5，2026-12-28 用户要求）—— ⚠️ 已被 v5.3.0「状态页」取代（见文末「状态页」节；以下保留作历史）

- **需求**：给玩家和所有角色（人物 / 动物）加一个「当前状态」字段，放在「补充」下面，自建非必填；作者需要时可以手动改某个人「下一步准备做什么」，主 AI 与副 API 管理员自动维护。
- **Schema**：`CAT_DEFS` 角色·人物 / 角色·动物末尾（`补充` 之后）加 `{ k: '当前状态', t: 'text' }`（非必填）；`PLAYER_FIELDS` 末尾加同名；`PLAYER_AI_FIELDS` 末尾加 `'当前状态'`；`WE_ALL_FIELD_KEYS` 自动派生；`FIELD_ALIAS` 加 `状态 / 当前状况 / 近况 → 当前状态`（`normFieldKey` 末尾按分类校验，只对有该字段的角色生效）。桌面编辑器 `CAT_DEFS` 镜像、玩家字段数组（保存 / 渲染 / 文本域判定 / 导出 / 导入）、`check-world` 的 `FIELDS` 与玩家 `allowF` 同步；`playerToPortable / playerFromPortable` 改为由 `PLAYER_FIELDS` 循环（防止硬编码再漂移）。
- **顺序**：定义在 `补充` 后 → 编辑表单 / 玩家页 / 注入（`itemRenderLines`、`playerBlockText` pushF）/ 目录 / 便携导出全部自动按「补充 → 当前状态」；为空整行省略。
- **自动维护**：
  - 主 AI（主模式）：`books/frag/03-写入格式.md` 键表加「另有 爱好、补充、当前状态」「另有 年龄、性格、补充、当前状态」+ 新行「- 当前状态：此刻处境+下一步打算；变了 ~ 角色｜名｜当前状态:…。」→ `node books/build.mjs` 重建世界书（**3399 ≤ 3400**，靠压缩旧冗余 —— 历史括号、重复措辞 —— 腾字）；每轮 `recordBlock` 动态规则加「角色处境或下一步打算变了用 ~ 角色｜名｜当前状态:… 覆盖（写此刻处境 + 下一步打算）」（536 → 582 字）。
  - 副 API 管理员：`mgrSystemPrompt` 新增【当前状态（所有角色 · 玩家都适用）】段（定义二三十字、只写当下不写过去 / 不复述外貌性格、正文明确写到处境 / 意图 / 打算变化时用 `~ 分类｜标题｜当前状态:…` **覆盖更新**、同批多人有变化都写、无变化不每轮复述、新建可空、玩家 `~ 角色｜玩家名｜当前状态:…`）+ 示例 `~ 角色｜沈砚｜当前状态:在巷口等接应，准备夜探钟楼`；任务行点名；【玩家】可改字段与 `【玩家维护】` 尾行、`orgCatalog` 玩家标注同步加 `当前状态`。
- **测试**：`test-v2` §13（8 项：非必填 / ~ 写入 / + 新建可带 / 注入顺序在补充后 / 覆盖更新 / 别名「状态」归一 / 动态规则提醒；玩家段 2 项：~ 当前状态 + 【玩家】块与【玩家维护】行）；§21 F7（管理员【当前状态】段 + 任务行 + 同批写玩家与姚曦当前状态 + 删楼回退，lines 3→4）；`test-ui-v2`（人物 / 动物表单当前状态无必填 * 且紧跟补充 / 玩家页渲染与保存落库）；`test-desktop`（角色当前状态保存、可空、玩家页保存 / 导出 / 导入）；`test-worldbook`（键表 + 维护行）；全量 28 支 1287 项 0 失败。
- **经验**：① 常驻世界书字数贴线（3397/3400）时新增字段键表必须同步压缩旧冗余 —— 字段语义（何时改）放 03 一条 + 动态规则提醒，详细维护规则放管理员提示词（不占常驻额度）；② 「补充下面」= 数组最后，但关系字段在渲染时另排，故编辑表单和注入自动表现为「补充 → 当前状态 → 关系行」；③ 玩家字段在两个端（插件 / 桌面）有 5 处硬编码副本，2026-12-28 把插件端的便携导入导出改为 `PLAYER_FIELDS` 派生，桌面端仍需要手工同步（它没有引用插件常量）。

### 常驻世界书护栏上调（2026-12-28 用户定：「只用副 API，主 API 解放了，可以放多些」）

- 背景：副 API 模式下主 AI 只读 `books/sub` 01/02/03 短规则（`index.js` 运行时替换同 uid 条目 `content`），不再读主规则 `books/frag` 01/02/03 → 主规则字数只影响主模式（或切回主模式），不必再为省字数牺牲措辞。
- 调整：`books/skeleton.json` `tokenBudget` / `extensions.budget` **3600 → 5200**；`_test/test-worldbook.mjs` 两条断言 `总字数 ≤ 3400` → `≤ 5000`、`tokenBudget = 3600` → `= 5200`；`books/build.mjs` 重建 `books/世界基底-自动-世界书.json`、`ext/build-ext.mjs` 重建 `ext/rules.js`。
- `books/frag/03-写入格式.md` 恢复 2026-12-28 早些时候为塞进 3400 而压缩的完整措辞（`字段写成 字段名:值`、`也不要写 # 行`、`缺了会被挡下`、`可写 类别:`、`两端才都知道`、`不要用 + 重写已有条目`、`相关时才注入`、`命中后多注入几轮`、`常驻也不会出错`、`就把该挂其下`、历史括号），保留「当前状态」键表与维护行；`03` 1414 字，5 条共 **3444 字 ≤ 5000**。
- 不变：5 条规则 position / depth / order（`0,4,-2|4,1,1|4,1,2|0,4,0|4,1,3`）；`books/sub` 副模式短规则；动态 `<world_edit_rule>`（582 字，仅主模式注入，不占常驻预算）；`ignore_budget: true`。
- 经验：常驻字数护栏是「自设工程护栏」而非硬限制；当某个模式不再把该规则喂给生成模型时，应同步评估护栏对象（主规则 vs sub 规则），别让旧护栏反过来逼着压缩提示词。(`audit-injection` 只量 `<world_edit_rule>` + `<world_auto>`，不量常驻世界书。)

### 衣装扩为所有角色（v5.2.0 优化 6，2026-12-28 用户真机反馈 + 「放到外貌后面好了」）

- 现象：管理员对普通角色写 `~ 角色｜莫莉·韦斯莱｜衣装:碎花家居长裙` 被挡：「字段『衣装』不在『角色·人物』的模板里；可用字段：…」——衣装此前只在 `PLAYER_FIELDS` / `PLAYER_AI_FIELDS`（玩家独有），`CAT_DEFS` 角色模板没有。
- 修改：`CAT_DEFS` 角色·人物在 `外貌` 后、角色·动物在 `种族` 后加 `{ k: '衣装', t: 'text' }`（可空、非必填、不标 `*`、留空省略）；`FIELD_ALIAS` 加 `服装 / 衣着 / 穿着 / 服饰 → 衣装`（`normFieldKey` 末尾只对有该字段的分类生效）；桌面编辑器 `CAT_DEFS` 镜像 + `check-world` `FIELDS` 同步；`orgCatalog` 删除 v5.2.0 为玩家单独补「衣装」的旧补丁（模板已含，否则目录里重复两次）；`weAddV2` 撞玩家条目的报错字段列表改用 `PLAYER_AI_FIELDS.join('/')`（此前漏了当前状态）。
- 位置：人物直填区 = 性别、年龄、性格、种族、外貌、**衣装**、爱好、补充、当前状态（关系字段仍单独在下）；动物 = 性别、年龄、性格、种族、**衣装**、〔主人〕、补充、当前状态；玩家页顺序不变。
- 提示词：常驻 `03` 键表「另有 衣装、爱好、补充、当前状态」/「另有 年龄、性格、衣装、补充、当前状态」+ 一行「衣装：此刻穿着；换装 / 衣着明显变化时 ~ 角色｜名｜衣装:当前穿戴（不写换衣过程，不把衣服写进外貌）。」（03 1414 → 1476 字；5 条 3444 → **3506 ≤ 5000**）；管理员 `mgrSystemPrompt` 把【玩家】段里的衣装行提成独立【衣装（所有角色 · 玩家）】段（通用 `~ 分类｜标题｜衣装:当前穿戴`，示例 莫莉·韦斯莱 / 玩家名；新建可带、没写可空；别的规则不动）；管理员示例 `~ 角色｜沈砚｜年龄:20｜外貌:换了风衣` 改 `｜衣装:黑色风衣`（旧示例本身在教模型把衣服写进外貌）；任务行「有人换装写 ~ 分类｜标题｜衣装:当前穿戴」。
- 修复前已进反馈页的 `衣装` 行，更新 `dev` 后在反馈页点「重试」即可按新模板落地（重试走当前校验）。
- 测试：`test-v2` §13 +6（~ 普通人物衣装 / 动物衣装 / + 新建可带 / 别名 服装→衣装 / 注入顺序 外貌→衣装→补充 / 动物 衣装→补充）；§21 F7 管理员同批给姚曦写 当前状态+衣装 并删楼回退（lines 4）；`test-ui-v2` 人物 / 动物表单顺序 + 衣装无 `*`；`test-desktop` 人物 / 动物顺序 + 衣装可空 + 保存衣装；`test-worldbook` 键表 + 衣装行；全量 **28 支 1296 项 0 失败**。
- 经验：字段从「玩家独有」扩为「所有角色」时，假定它独有的分支都要查：模板（`CAT_DEFS` / 桌面镜像 / `check-world`）、目录里的特判补字段（`orgCatalog` 的 `if (pl)` 补衣装 → 删）、把玩家专用写法泛化到所有角色（管理员衣装段 / 任务行）、以及示例里的旧习惯（「外貌:换了风衣」）。

### 状态页：当前动作 / 内心想法 / 下一步计划（v5.3.0，2026-12-28 用户提出 + 拍板）

- **背景**：v5.2.0 的「当前状态」把「此刻处境 + 下一步打算」混在一格，主 AI / 副 API 管理员 / 作者三方都能写 —— 作者用来引导剧情的「下一步打算」会被 AI 从正文归纳的处境整格覆盖。用户提出拆成三格并给玩家与角色条目做状态页。
- **拍板（2026-12-28 08:10 / 08:17）**：
  1. 旧「当前状态」内容迁入「当前动作」并删旧字段；别名 `状态 / 当前状况 / 近况 / 当前状态 → 当前动作`。
  2. 内心想法允许 AI 覆盖作者手写。3. **玩家不需要「内心想法」**（用户自己控制玩家），玩家保留 `当前动作` + `下一步计划`。
  4. 入口不新增顶栏页签：玩家页头部按钮「当前状态」→ 玩家状态页浮层；角色分类条目卡片「改」右邻「状态」按钮 → 角色状态页浮层（复用 `openSheet`）。条目编辑表单仍保留三格字段（同一份数据）。
  5. **「下一步计划」仅作者手填**（涉及剧情走向，副 API 不知道）——主 AI / 管理员写它整行挡下。
  6. 护栏 5000 → **7000**（`tokenBudget` 5200 → **7200**）。
  7. 提示词写明：方向（全局剧情走向）vs 下一步计划（单个角色/玩家接下来想做什么）。
- **Schema**：`CAT_DEFS` 角色·人物 / 动物 末尾：`补充 → 当前动作 → 内心想法 → 下一步计划`（全 `text`、非必填）；`PLAYER_FIELDS` 末尾：`补充 → 当前动作 → 下一步计划`；`PLAYER_AI_FIELDS` 去 `当前状态` 加 `当前动作`（不含 `下一步计划`）；新常量 `PLAYER_STATE_FIELDS / ROLE_STATE_FIELDS / STATE_FIELD_LIMIT`（30/30/40 字软上限，仅提示）。
- **引擎拦截（不靠模型自觉）**：`weUpdV2` / `weAddV2` 在 `normFieldKey` 之后：`fk === '下一步计划'` → 挡下（`「下一步计划」只能由作者手填，AI 不能写`）；`weUpdV2Player`：旧键 `当前状态/状态/当前状况/近况 → 当前动作`、`内心想法` → 挡下（`玩家没有「内心想法」字段`）、`下一步计划` → 挡下。
- **旧数据兼容（零操作别名归一，不写迁移脚本）**：
  - 读归一：`normItem` / `normPlayerItem` 取字段时 `f.k === '当前动作'` 且新键为空 → 回退读旧键 `src['当前状态']`（避免 `normItem` 只按新模板过滤把旧值静默丢掉）。
  - 旧楼层补丁：patch 里的行是文本 `~ 角色｜X｜当前状态:…`，`weRebuild` 重放经 `weUpdV2 → normFieldKey` 归一为 `当前动作`；`weAdoptExternal` 比较双方都过 `normBase` → 不会误判外部改写。
  - 桌面编辑器：`CAT_DEFS` 镜像；玩家表单 / 便携导出导入 / 条目表单显示 / 便携导入 key 归一（`当前状态/状态/当前状况/近况 → 当前动作`）全部同步；`playerSaveIdentityD` 保存身份时保留状态两格。
- **UI**：`openStateSheet(kind, id)` + `stateSheetOk(kind, id)`（`data-sjda-stateok="kind|id"` 挂 `SHEET_ACTIONS`；`data-sjda-pstate` / `data-sjda-itemstate` 挂 `PANEL_ACTIONS`）；玩家页身份表单去掉旧「当前状态」输入，`playerSaveIdentity` 保存资料时保留状态两格（否则会清空）；角色卡片「状态」按钮只给 `角色` 分类且非玩家条目。
- **注入**：角色条目随模板（`itemRenderLines` 自动）；`playerBlockText` 的 `pushF`：`… 补充 → 当前动作 → 下一步计划`；副模式主 AI 注入（`withHowto=false`）照常含三字段（读得到计划作剧情引导）。
- **提示词**：`books/frag/03` 键表 + 两行维护（当前状态三定义 / 下一步计划仅作者）；主模式动态规则 2 处；`mgrSystemPrompt`：规则 5 加禁写句、玩家可改字段、【当前状态（角色 · 玩家）】段、示例 `~ 角色｜沈砚｜当前动作:…｜内心想法:…`、`mgrSchemaText` 把 `下一步计划` 标「（仅作者，不可写）」；`mgrUserPrompt` 任务行；`orgCatalog` 玩家标注；`【玩家维护】` 尾行。
- **护栏**：`books/skeleton.json` `tokenBudget` / `extensions.budget` 5200 → **7200**；`test-worldbook` 断言 ≤ **7000** / `= 7200`；5 条世界书 3506 → **3679 字**（03 增加键表措辞与两行维护）。
- **测试**：`test-v2`（状态三格写入 / 注入顺序 / 覆盖 / 别名 `状态` 与旧键 `当前状态` / ★AI 写下一步计划 ~ 与 + 都挡 / 玩家无内心想法挡下 / 旧键补丁删楼重放落当前动作 / 管理员段与任务行 / 管理员写下一步计划被挡 / 删楼回退）；`test-ui-v2`（角色卡片「状态」按钮 + 浮层三格保存 / 玩家页「当前状态」按钮 + 浮层两格保存 / 留空=清空 / 保存资料不清空状态两格 / 表单三字段顺序与可空）；`test-desktop`（人物 / 动物表单顺序、保存三格、玩家保存保留状态两格、便携含状态两格 / 不含内心想法）；`test-worldbook`；`check-world`。全量 **28 支 1312 项 0 失败**（v5.2.0 发布时 1296）。
- **经验**：① 「谁能写」是需求，不是提示词 —— 真正靠得住的是引擎拦截（`下一步计划` 在 `weUpdV2` / `weAddV2` / `weUpdV2Player` 三处都挡，提示词只是减少被挡次数）；② 降级/改字段名必须同时改「读路径的过滤逻辑」—— `normItem` 只按新模板拷贝字段，旧键会被静默丢弃，必须在读归一时回退旧键；③ 身份表单删掉某字段后，保存函数若按 `PLAYER_FIELDS` 全量重建就会清空它 —— 保存时要保留未渲染的字段；④ 旧楼层补丁是文本行，别名归一（`FIELD_ALIAS`）一改，删楼重放自动跟着迁移，不必写数据迁移脚本。

### 器物隐式跟随与注入配额（v5.3.1，2026-12-28 用户提出 + 拍板）

- **问题**：用户指出「AI 不会维护跟随关系」——主 AI 写入协议 `03` 没有 `跟随` 键；管理员提示词只在控制项图例里写了 `跟随:是/否` 而无任何规则教它何时写；旧整理明确不碰 follow → 实际只是作者手动开关。而不少物品（器物）正文不写名字、触发词不可靠，适合「跟随主人」。
- **拍板**：① 只做「器物 → 归属人物」；动物 / 宠物不加（宠物靠自身触发词；人物注入时宠物名字由关系行带出，不注入条目内容）；② **方案 A：引擎隐式跟随**（AI 不参与判断）；③ 跟随唤醒 3 → **7 条/轮**，**独立配额不占触发上限**；④ 触发上限 12 → **20**；⑤ 7 条名额隐式与手动**共享**、按关系条目顺序先到先得；⑥ 器物卡片也显示「跟随」徽标；⑦ **玩家不参与跟随唤醒**（归属玩家不自动跟随；玩家不作任何 follow 的在场端点——修掉“玩家常驻 → 挂在玩家边上的 follow 每轮被唤醒”的隐性行为；玩家要用物品在输入里写名字走触发词，要每轮在就设常驻）；⑧ `SIZE_WARN` 建议上限 3000 → **5000**。
- **实现**（`activeBase()` · `script/编辑器.src.js`）：
  - `MAX_INJECT_HIT` 12 → 20；`WOKE_MAX` 3 → 7；跟随唤醒**不再 `left--`、不再因 `left <= 0` 中断**（独立计数）。
  - 玩家端点排除：`const actOn = (id) => !!id && !!keep[id] && id !== PLAYER_ID;`（玩家 hidden 常驻条目在 `keep` 里但不算在场；挂玩家边上的候选因 `keep[player]` 跳过）。
  - 隐式跟随判定：候选 `oi.cat === '器物' && r.rel.kind === 'own'` 且活跃端 `act.cat === '角色' && act.item.sub === '人物' && !isPlayerItem(act.item)` → `followOk = true`；仍要求候选有触发词（常驻条目本来就在，不参与唤醒）。
  - 徽标辅助 `implicitFollowOwnerId(base, it)`（器物 + 有触发词 + `relIndex(base).ownerOf[it.id]` 指向非玩家人物）；`itemCardHtml` 在 `follow!==true` 时回退到隐式跟随显示「跟随」（`title` 区分「器物归属自动跟随」）；桌面 `implicitFollowOwnerD` / `badgesHtml` 同步。
  - `SIZE_WARN` 3000 → 5000；跟随文案（表单勾选行 / `relfollowhint`）更新「最多 7 条（与自动跟随共用）」「器物与普通人物有归属关系时自动跟随（归属玩家不自动跟随）」；桌面 `followRowD` / `relFollowNoteD` 同步。
- **测试**：`test-v2` §11 重写（隐式跟随进入 / 主人不在场不注入（角色 sticky 0 + 新楼层）/ 停用器物不进 / 无关系边不进 / 归属玩家不跟随 / 玩家不作手动跟随端点 / 写「手机」走触发词进 / 手动跟随仍生效 / 7 条截断且常驻器物不占名额 / 20 触发 + 7 跟随同轮共存（21 条触发截断到 20）/ 一跳不连锁）；`test-trigger` 上限 12 → 20；`test-ui-v2` 5j2（器物卡徽标四种情形 / 注入页「建议上限 5000」）；`test-desktop`（器物表单文案 + 徽标）；全量 **28 支 1328 项 0 失败**。
- **经验**：① 机制早就存在但“没人维护”= 提示词里没有它 —— 判断“AI 会不会做某事”先查三类提示词（`03` / 动态规则 / 管理员 + 整理），不要凭图例里出现一个键就以为 AI 会用；② 能用引擎确定性表达的默认行为（归属即跟随）不要交给模型判断：可测、零波动、不用加提示词；③ 「常驻在场」的隐藏条目（玩家）会把挂在它边上的 follow 变成“事实上常驻”，设计唤醒端点时要把这类条目显式排除；④ 两个上限（触发 / 跟随）原本共享一个预算变量 `left`，要“独立配额”就把唤醒路径里的扣减与短路一起删掉，并加“同轮 20+7 共存”的回归断言。

### 玩家资料页 + 编辑模式（v5.3.2，2026-12-28 用户提出 + 拍板）

- **问题**：玩家页整页是常驻编辑表单（只有点「保存资料」才落盘、AI 自动写入与手工输入混在一起）；所有文本字段共用 `min-height: 132px` 多行框 → 外貌 / 衣装 / 补充等短内容下方大片空位。用户要求做「精美的资料页 + 按钮进编辑模式」，AI 改资料自动保存、自己的编辑手动保存。
- **实现（`script/编辑器.src.js`）**：
  - `playerPageHtml(base)` 按 `UI.playerEdit && playerDraft && !isLegacyChat()` 分派：`playerProfileHtml`（只读资料页，`data-sjda-pmode="view"`）/ `playerEditHtml`（编辑表单，`data-sjda-pmode="edit"`）。
  - 资料页：头部卡（`.sjda-pfhead`：首字头像 + 名称 + 性别·年龄·种族 标签 + 当前状态 / 编辑资料按钮）；状态卡（`.sjda-pfstate`：当前动作 + 下一步计划（「你填写」小标））；外在卡（`.sjda-pfgrid`：外貌 / 衣装 / 补充 段落随内容 + 爱好 行内 kv）；关系 / 金钱 / 物品沿用原区块（`data-sjda-pfield` 保留、行内「改/删/＋」弹层即改即存）。空值浅灰「未填写」。资料页**无任何 `data-sjda-pf` 输入框**。
  - 编辑模式：`PLAYER_EDIT_FIELDS`（性别/年龄/种族/外貌/衣装/爱好/补充；名称单独处理）；`playerDraft = { base（进编辑时快照）, cur（草稿） }`（模块变量，临时态不落盘）；root `input` 监听把 `[data-sjda-pf]` 输入实时记入 `playerDraft.cur`；`openPanel` 重置 `UI.playerEdit=false; playerDraft=null`。
  - `playerSaveIdentity`：以 base 最新值为底（`Object.assign({}, pl.fields)`），**只写回与 `playerDraft.base` 不同的字段**；未改字段保留 AI 最新值；状态两格始终保留；没改动 → 直接 `playerEditExit()` 退出不写盘（不推基线）；名称非空 + 不重名校验；保存后退出编辑回资料页。
  - 草稿保护：编辑页渲染值取 `playerDraft.cur`（重绘不丢输入）；每次渲染比较 `playerEditSnapshot(pl)` 与 `playerDraft.base`，有差异就在顶部渲染 `.sjda-pfainote`「设定已被 AI 更新（年龄：18 → 19；外貌：短发 → 银色长发）；保存时只写回你改过的字段，其余保留 AI 的最新值」。
  - AI 改玩家资料：不变（写 base → `weCommit` → `inject` → `rerender`，自动保存、资料页实时反映）。
  - CSS：`sjda-profile` 覆盖 `sjda-formpage` 边框/底 → 头部卡 / 卡片 / 自适应网格 / 段落 `white-space:pre-wrap` / kv 行 / 空态 / 提示条（用现有主题变量；≤520px 按钮换行）。
- **测试**：`test-ui-v2` 5k 改走「资料页 → 点编辑资料 → 输入 → 保存 → 回资料页」；新增 5k2（默认资料页无输入框 + 空态占位 / 编辑进入 / 保存落库回资料页 / AI 改玩家字段自动保存且资料页反映 / 编辑期间 AI 更新草稿保留 / 顶部提示文案 / 保存只写回改过的字段（未改的 年龄/外貌 保留 AI 最新 19/银色长发）/ 没改动点保存不写盘不推基线 / 取消丢弃）；全量 **28 支 1340 项 0 失败**。
- **经验**：① “查看态 + 编辑态”双模式的关键不只是样式：**手工保存要按「进入编辑时的基线快照」做字段级 diff**，否则 AI 在编辑期间更新过的字段会被旧表单整包覆盖；② AI 自动重绘会重建 DOM，草稿必须存进模块变量（`playerDraft`）并让渲染从草稿取值，否则输入会被冲掉；③ 「没改动点保存」要短路（不写盘不推基线），否则每次点保存都会无谓重置 `weMarkBasis` 清掉楼层补丁；④ 只读资料的排版按内容选容器（段落 / chips / kv 行），**不要沿用编辑表单的输入框 CSS**（`min-height:132px` 在查看态就是大块空白）。

### 强制注入：本轮点名（v5.3.3，2026-12-28 用户提出 + 拍板）

- **问题**：历史等条目的触发词正文很难主动写（作者输入扮演时不便写触发词），但这一轮想让 AI 知道它。触发词靠命中不可靠、常驻每轮占体量、设定方向是让 AI 建/改条目而非塞上下文、导演指令只能靠文字包含间接命中 → 需要**按条目、一次性、不占配额**的注入。
- **实现（`script/编辑器.src.js`）**：
  - `FORCE_KEY = 'sjda_force'`；`forceSlot` 存本聊天元数据 `{ ids, at: aiDepth() }`（不写 base、不进补丁体系）。
  - `forceStateAlive(st)`：`aiDepth()===at`（未回复）或 `at===now-1 && 末条是 AI`（已回复仍属同一轮）→ 生效；`readForceState()` 读时发现失效就删键（防止删楼回退让旧强注复活）。`activeForceIds(base)` 剔除不存在 / 关系 / 玩家 / 停用条目。
  - `activeBase()`：主循环 `isForced` 直接入列（`tr.length && !isForced` 才扣 `left`），循环后再补一遍漏的；强制条目写入 `keep` → 后续跟随唤醒 / 地理祖先 / 历史连带按“在场”自然联动。不写 `hits`。
  - UI：`itemCardHtml` / `geoTreeHtml` 加 `data-sjda-forceitem` 按钮与 `.sjda-forcebadge` 徽标；`catItemsHtml` 统一算 `forceSetNow(base)` 传入；`live` 把强注条目显示为激活；`PANEL_ACTIONS` 加动作 → `toggleForce(id)`（落槽 / 取消 / 停用提示 + `inject()` + `rerender()`）。
- **测试**：`test-v2` §22（14 项）覆盖：进入 / 未点名不进 / 不写 hits / 回复后有效 / swipe 有效 / 下条用户消息失效并清槽 / 删楼不复活 / 20 触发 + 强注共 21 条 / 强注且命中不扣配额（21 条全进）/ 多条累积 + 停用与无效 id 跳过 / 过期 `at` 作废 / 历史连带 + 地理祖先 + 归属器物跟随；`test-ui-v2` 5q（12 项）。全量 **28 支 1366 项 0 失败**。
- **经验**：① 一次性状态不要另发明计时器：沿用 `aiDepth()` + 末条是否 AI 的纯函数判定（与导演指令同规则）—— auto 回复后与 swipe 期间仍属同一轮、下一条用户消息到达即失效，天然自愈且能防“删楼回退让旧状态复活”（失效时顺手删键）；② 「不占配额」要在**主循环内**就豁免，不能只在补入阶段加——否则条目同时命中触发词时会先扣掉 1 个名额；③ 想让强制条目“只塞它自己、不牵连”就得在后置连带之前/之后权衡；按在场处理时直接写进 `keep` 即可复用全部连带逻辑；④ 条目标题 / 停用 / 删除的校验放在**读时**（`activeForceIds`）与**点击时**（toast）两处：点击给反馈、读时兜底，避免状态陈旧造成静默无效注入。

### 反馈随楼层清理（v5.3.4，2026-12-28 用户真机截图反馈）

- **问题**：删除最新 AI 楼层（回撤该楼 AI 改的设定、保留自己的输入，补好设定再重新生成）后，反馈页仍显示「1 条待裁决」的旧「未生效的记录」（如 `= 马尔福家来信｜莫莉·韦斯莱｜归属` 被挡）。根因：`sjda_feedback` 是独立聊天元数据，写入时**不记录来自哪层 AI 回复**；`rebuildFromChat()` 删楼 / 编辑 / swipe 时只按 `weKey(msg)` 清 `sjda_ops.patches` 并重放设定，不碰反馈。同类残留：重跑「管理本层」旧跳过项叠加；`weRecentHtml` 无存活补丁时退回显示已删楼层的 `o.last`。
- **实现**：
  - `fbNewItem` 增 `mkey`（`weKey(msg)` = 内容哈希 + `swipe_id` + 长度）；写入处带 `floor`（`idx + 1`，卡片显示「第 N 楼」）与 `mkey`：`mgrRecordSkips(r, msg, idx)`（`mgrRunFloor` 与 `mgrRunDirections` 都传锚点消息）、`consumeWorldEdit` skip 循环、`weApply` 的 `?` 提问（新增 opts `floor` / `fbMkey`）、`fbRescanLast`。
  - `fbPruneDeadFloors()`：按现存 AI 聊天的 `weKey` 集合过滤；`mkey` 非空且不在 → 删（删空即删槽）；无 `mkey` 的旧记录保留不动。在 `rebuildFromChat()` 最前调用（早于 `!o.basis` 提前返回）。
  - `fbDropFloorKeys([key])`：`mgrRunFloor` 解析出 body 后、正式 `weApply` 前清掉本层旧反馈（顺序很重要：必须在 `weApply` 之前，否则会把本次新写的 `?` 提问一起删掉）。
  - `o.last` 增 `key`；`rebuildFromChat` 里若 `o.last.key`（或无 key 时 `fp`）已不对应现存 AI 消息 → `o.last = null` 并写回，避免 `weRecentHtml` 的 fallback 把已回退楼层当「最近变更」显示。
  - `fbPageHtml`：`canRescan = !mgrIsSub() && open.some(isBlocked)`（副模式主 AI 正文无 `<world_edit>`，重扫必失败）。
- **测试**：`test-v2` §21 H（7 项）+ §22 F（2 项，主 AI 模式）；`test-ui-v2` 5r（5 项：反馈页第 2 楼标签 / 删楼后空态 / 设定回退 / 最近变更卡消失 / 副模式隐藏重扫）。全量 **28 支 1380 项 0 失败**。
- **经验**：① 任何“派生记录 / 提示”挂到消息楼层上时，都要像 patch 一样用 `weKey(msg)` 做归属，事件（删 / 编辑 / swipe）里统一 `prune` —— 只清理主数据（patch/base）不清理派生产物，就会出现“设定回退了、反馈还在”的半回退；② `weKey` 含 `swipe_id` 与内容哈希，天然覆盖 swipe / 编辑；③ 清理旧反馈必须放在**产生新反馈之前**（`weApply` 会写 `?` 项），顺序反了会误删新记录；④ 没有归属字段的历史数据要保守跳过（空 `mkey` 不删），否则老用户升级后会丢待办。

### 动物外貌 + 下一步计划一次性（v5.3.5，2026-12-28 用户真机截图 + 要求）

- **问题**：① 管理员给动物（猫头鹰 埃罗尔）写 `外貌:` 被「字段不在『角色·动物』模板里」挡下，同批 `= 埃罗尔｜莫莉·韦斯莱｜主人` 因条目没建成也连带失败；② 作者填的「下一步计划」在下一轮 AI 回复落地后不会消失，会一直留在条目里持续注入。
- **实现**：
  - **动物加可选 `外貌`**：`CAT_DEFS` 角色·动物 `种族 → 外貌 → 衣装 → 主人 → 补充 → 当前动作 / 内心想法 / 下一步计划`（`text`、非必填）；同步 `桌面编辑器.html`、`_test/check-world.mjs`、`books/frag/03` 动物键表 + 重建世界书（3714 字）；管理员 `mgrSchemaText` 由 `CAT_DEFS` 生成自动同步。
  - **下一步计划一次性**：`MESSAGE_RECEIVED` 与 `MESSAGE_SWIPED` 在 `consumeWorldEdit()` 后调 `clearConsumedPlans()`（主 / 副模式都走）。`clearNextPlanInBase(b)` 删除所有条目非空 `下一步计划`；若 `ops.basis.base` 存在，则**同时清当前 base 与 basis.base**，`WE_AI_WRITING = true` 下调 `writeBase(base)` 并 `writeOps(o)`（**不能走 `weMarkBasis`**，否则清掉楼层补丁 / 破坏删楼回退）。AI 被引擎禁止写 `下一步计划`，patch 里不会出现它 → 重放 = 当前 base 一致。无 plan 时直接返回不写盘；UI 若开着会重绘。
  - 文案：状态页说明「…填了会在下一轮 AI 回复落地后自动清空（一次性剧情钩子）」；占位符「（只由你填写；下一轮 AI 回复后自动清空）」；`03`「下一步计划」行补自动清空说明。
- **测试**：`test-v2` §23 共 11 项（动物外貌新建/关系成功/顺序/`~` 改；主模式回复清空 + patch/basis 一致 + 清空后删楼回退；swipe 清空；副 API 模式清空 + 管理员正常 + 回退）；`test-ui-v2` 5s 4 项 + 动物字段顺序更新；`test-desktop` / `test-worldbook` 断言同步。全量 **28 支 1395 项 0 失败**。
- **经验**：① 给「作者手填、由运行时消费」的字段做自动清理时，**先确认 AI 能不能写它**：不能写（引擎已挡）就能安全地只改 `base` 与 `basis.base` 两处快照而保留 `patches`；若 AI 能写，就必须把清理记成楼层补丁或推进基线。② 直接 `writeBase` 会触发 `weMarkBasis()`，悄悄清空所有楼层补丁 —— 任何“非作者手动”的写入都要设 `WE_AI_WRITING = true` 绕过。③ 模板缺字段时模型会反复踩同一个坑（自然语言描写塞进 `外貌:`），与其只改提示词，不如让 Schema 接住模型合理意图（动物也有外貌）；一个字段被挡还会让同批引用它的关系行连带失败，反馈页会一次冒多条。

### v6.0.0 记忆能力补齐与精简（2026-12-28，P1–P5 实战）

> 背景：用户对照 `st-memory-enhancement`（记忆增强表格）与 `LSR 的记忆增强表格预设 v2.3.0` 评估后确认——世界基底已覆盖实体档案 / 关系 / 触发注入 / 按楼回退，缺的是「分类级提示词调控、当前场景、事件流水 + 大总结、整库维护」。拍板 6 项（A–F），按 P1–P6 落地；目标是用固定 8 类 Schema + 副 API 自动维护覆盖记忆插件核心能力后，日常不再需要装记忆插件。

- **F 删除特殊系统（P1）**：整块删除 `script/特殊系统.src.js` / `ext/special.js` / `books/frag/04·05` / 3 支测试；`index.js` 去 `bootSpecial` / `enableSpecial` / 抽屉 / 冲突书 / `spTop`·`spD1` 槽（旧 `tsxt_*` 槽启动清空，旧数据不读不注入）；编辑器去「导演指令」联动与「导演命中」徽标；世界书 5 条 → 3 条（2773 字）。经验：**删功能要连「构建管线 / 规则槽 / 世界书条目 / 测试 / README」一起删**，只删面板会留幽灵注入槽；旧版本遗留的状态键（`tsxt_*`）保守清槽而不迁移。
- **E 下一步计划 → 全局下一步剧情（P2）**：
  - 角色（人物 / 动物）与玩家删 `下一步计划` 全链路（Schema / PLAYER_FIELDS / 状态页 / 01·03 / 主模式动态规则 / 管理员提示词 / 桌面 / check-world / 测试）；旧值直接丢弃（`normItem` 按新模板过滤 + 旧补丁该行重放跳过）。
  - 新全局 `sjda_story.next = { text, at }`（聊天元数据，不进 base/补丁，删楼不复活）；剧情页最顶部栏（仅作者）+ 页签小标记；`injectCore` 在主 / 副模式都拼 `【下一步剧情 · 本轮引导】`（`<world_auto>` 之外）；`MESSAGE_RECEIVED` / `MESSAGE_SWIPED` 清空（复用 `aiDepth` 同口径一次性语义）。
  - 玩家「当前动作」并入资料编辑页（`PLAYER_STATE_FIELDS` 取消，去掉玩家状态浮层）；角色状态页保留两格。
  - 经验：**「玩家 / 角色状态」这类混合语义字段拆走后，要先盘点谁写谁不能写**；引入全局一次性引导时，放「聊天元数据 + 按轮清空」而不是塞进 base（否则删楼回退会把一次性引导复活）。
- **A 分类提示词 + 分类停用（P3）**：
  - `books/frag/03` 按 8 类拆段：`ext/rules.js` 导出 `PROTOCOL_TEMPLATE`（文本 + 每类「键行 / 写法行」归属）、`PROTOCOL_FILE`、`CAT_DEFAULT_PROMPTS`；`index.js` 导出 `normCatsMap / buildProtocolText / ruleContentForMode`（主模式按 `chatMetadata.sjda_cats` 动态拼 03；副模式仍 `books/sub` 不动）。**全启用且无改写 = 原 03 逐字**（零回归 + `test-cats` 断言逐字；`test-drift` 守编辑器 `CAT_DEFAULT_PROMPTS` 与 `rules.js` 双源一致）。
  - 配置 `sjda_cats = { v:1, cats: { 类: { off?, prompt? } } }`（与默认相同不落盘）；停用语义三处一致：提示词不注入（拼装删段）、管理员字段表跳过 + 规则写「已停用分类」、引擎 `weApply` 挡 `+ ~ -` 且 `weRelV2 / weRelDelV2` 挡任一端在停用类的关系；已有条目仍照常注入、作者仍可手动编辑。
  - UI：设定页工具栏「分类」浮层（8 行：开关 / 提示词 / 恢复默认 / 字数）+ 分类头「已停用」徽标；`applyCatsRuntime()` 调宿主 `__sjdaExtApplyMode` 刷新内存世界书；设定模板 `cats` 随 `tplUpsert / tplNormLib / tplUse / applyTemplateIfEmpty` 携带。
  - 经验：**「提示词按分类绑定」要把单一真源切成可拼装的段，并先保证「全启用 = 原文逐字」**，否则任何拼装误差都会悄悄改掉主协议；停用不能只在提示词层做（模型不听话），必须同时有引擎闸门。
- **B+C 剧情页（P4）**：
  - `sjda_story` 扩为 `{ scene, next, events[], summaries[], autoSum, autoSumAt }`（`storySlot` accept 归一；`autoSum` 开着时 `isEmpty` 不删槽）。
  - 管理员同一次调用多输出 `@ 场景｜时间:…｜地点:…｜在场:…｜备注:…`、`@ 事件｜时间｜地点｜事件内容`（`@` 行不进 `weParseLine / weApply`、不进补丁；`mgrExtractBody` 行首兜底加 `@＠`）。场景按字段覆盖（未写保留、写空清空、未知或玩家在场名忽略进 skip；**全部名字不认识时不清空原名单**）；事件 ≤2 条/轮、时间地点留空取场景、重复忽略；事件 `mkey = weKey(msg)` 绑楼：`rebuildFromChat` 调 `storyPruneDeadEvents()`（删楼 / 编辑 / swipe 清该层），`mgrRunFloor` 同层重跑先 `storyDropFloorKeys` 防叠加；**场景是单例最新态，不随删楼回退**。
  - 注入顺序 `<world_auto>` 内 `【玩家】→【当前场景】→【剧情纪事】→ 分类条目`：`coreText` 加第 4 参 `withStory`（管理员传 false，避免场景 / 事件混进「设定正文」，改用独立小节）；空块省略；不占触发 / 跟随配额。
  - 大总结：`storyGenSummary`（生成 / 重生成以更早一版为底 / 编辑 / 清空 / 看上一版）；输入 = 上一版 + 其后未总结事件 + 当前场景 + 追加要求；≤400 字、保留最近 2 版；`eventIds` 记录覆盖事件，引用已删事件 → `storySummaryStale` 显示「可能包含已删除的楼层 / 事件，可重生成」；自动每 20 轮（AI 楼层数 % 20 === 0 且 `autoSumAt` 防同轮重复），默认关。
  - 经验：① 事件 / 总结是**叙事进度**，与设定分槽存（不进 base / 模板）；② 删楼清理要像 patch 一样按 `mkey` 归属；③ 注入顺序放在「玩家之后、分类之前」，并给 `coreText` 一个「不含叙事块」的调用口径，避免管理员把场景误当设定；④ 自动任务用「计数 + 已触发标记」防重入，模型调用失败不推进标记语义要清楚。
- **D 整库维护（P5）**：
  - 入口：设定页「维护」浮层（4 模式单选 / 8 类复选 / 追加要求）；范围过滤出有内容分类逐批 `orgCallModel`（不是一次全库大请求），单批 30 行由 `weApply` 上限约束。
  - 模式闸门 `maintModeBlock`：整理 `~` 仅控制项 + 禁 `+ / -`；简化仅 `~` 内容字段（禁关系 / 控制项 / 增删）；修复允许 `~` / 关系 / `+`（错分类迁移）；重建全开；`mgrOrgLockBlock` 拦禁整；引擎 lock / 玩家 / 停用分类 / 校验照常；只收 `+ ~ - = - =`。
  - `-` 行不直接应用：克隆 base 干跑 `weApply` 校验通过才进「待删（默认不删，预览勾选才删；未勾选计 `skipN`）」；最终 base 与维护前 `weStable` 相同 → 短路「没有实际改动」不建基线不存快照。
  - 预览 `maintDiff(before, work)`：改（字段 + 控制项 旧→新）/ ＋新增 / 关系变化；整理另有本地 `maintReportTidy`（重名 / 触发词包含或冗余 / 悬空关系 / 无关系条目）；跳过列表（raw + why）。
  - 应用：`sjda_maint_snap` 存维护前 base（仅 1 份，覆盖）→ 从快照重放各批 doneLines（+ 勾选 delOps）→ `writeBase(finalBase)` 触发 `weMarkBasis`（新基线清 `patches / dirPatches`、封存活跃整理批次）→ `o.maint = { mode, cats, at, n, skipN, model, fromTo:{items,chars} }` → 结果浮层 + toast；`maintUndo` 恢复快照 → `writeBase` 重 mark 基线 → 删快照与 `o.maint`。
  - 教训（踩坑）：**`readOps()` 返回白名单对象**——新增 `o.maint` 字段必须在 `readOps` 补上，否则 `writeOps(o)` 时被静默丢掉（表现为记录明明写了却读不到）；同理新增任何 ops 字段都要检查 `readOps`。**待删校验不能跳过引擎**：先试运行 `weApply`，否则 `- 角色｜<user>` 会被当成合法待删而不是被玩家保护挡下。**预览 / 应用两段式重放**：预览存 doneLines 不存全部行，重放 id 种子可能因跳过行位移而变，但语义同构（按标题 / 关系匹配），可接受。
  - 调试入口：`__sjdaMaintPreview(form)` / `__sjdaMaintApply({ del })` / `__sjdaMaintUndo()`。
- **测试 / 文档**：新增 `test-cats`（23）+ `test-v2 §24`（30）/ `§25`（20）+ `test-ui-v2 5s/5t/5u/5v`（4+10+23+18）；全量 **26 支 1371 项 0 失败**；`_docs/需求-记忆补齐与精简.md` §13 逐阶段实现记录 + `_docs/验收-v6.0.0.md` 统一验收清单；版本 6.0.0。


### v6.1.0 习惯 / 性癖字段（2026-12-28）

- **落点**：CAT_DEFS 角色·人物在「爱好」后加可选 习惯 / 性癖（line、非必填）；角色·动物在「衣装」后只加 习惯，**明确不加 性癖**（AI 对动物写 性癖 按「字段不在模板里」挡下并进反馈）；PLAYER_FIELDS / PLAYER_AI_FIELDS / PLAYER_EDIT_FIELDS 同步两字段；玩家资料页外在卡 kv(习惯) / kv(性癖)（只读）+ 编辑资料表单两输入框（字段级 diff 保存照旧）；【玩家】块 pushF 顺序 外貌 → 衣装 → 爱好 → 习惯 → 性癖 → 补充 → 当前动作；【玩家维护】行与管理员目录玩家标注同步。
- **提示词**：03 角色键表更新 + 新增「习惯与性癖」维护行 + 示例补 习惯；build-ext extraPrefix 角色 加 - 习惯与性癖：（否则分类停用时该行不会随段剥离，且 CAT_DEFAULT_PROMPTS 会漏它）；管理员新增【习惯 / 性癖（人物 · 玩家；动物只有习惯，没有性癖）】段 + 字段表自动（人物含两字段 / 动物只含习惯）+ 玩家可改字段 / 任务行 / 示例。
- **不变量**：非必填、空则注入整行省略；不新增别名 / 迁移（旧数据无字段自然为空）；weAddV2 / weUpdV2 的模板校验自动挡动物写 性癖、放行人物 / 玩家两字段。
- **测试**：全量 **26 支 1383 项 0 失败**（test-v2 §26 人物 / 动物 / 玩家写入、注入顺序、动物性癖拦截、管理员字段表；UI / 桌面 / 世界书断言同步）。详见 _docs/需求-角色习惯与性癖.md。


### v6.2.0 剧情驱动引擎（2026-12-28）

- **数据**：聊天元数据 `sjda_plot = { events[], director{injectLevel,maxActive}, history[], snaps{} }`（分槽于 `sjda_story`，不进 base 补丁）。Event 含 `lead/agency(player|world|co)/stage(起线·延展·成形·收束·淡出)/desc/next/onstage/secret/clues/reveal/progress/stall/pin`；`clues` 状态 未投放/已投放/已发现/已理解/已验证。
- **隔离**：`secret` 只在副 API 上下文与作者引擎页（折叠）可见，主 AI 永不接收；只有 `stage=收束` 且门槛通过后简报才带揭示要点。主 AI 注入 `【剧情驱动 · 本轮简报】`（最多 1 主 + 可选 1 微痕；含事件主角/推进权/阶段/下一步/台前切口/主角小步；位于下一步剧情之后）。
- **门槛与重查**：悬念默认 3 有效回复 / 2 关键线索已理解 / 1 验证；`@ 验证｜失败` 或收束后推翻 → verify=failed、退回成形、已验证线索降级已理解、简报不再含真相，补线索后可重新调查；AI 写 `阶段:收束`/`@ 剧情收束` 未满足门槛由引擎挡下并入反馈。
- **推进权**：`player` 拒绝 `@ 主角小步`；`world/co` 允许主角按 `cooldown` 小步（只进台账与台前迹象，不写别处完整场景、不结算结果、不替玩家回应）。锁线 `pin` 拒所有 AI `@` 行；暂搁 `stall` 不注入简报。
- **每轮副 API**：同一次 `<world_edit>` 里追加 `@ 剧情进展/@ 线索/@ 主角小步/@ 台前切口/@ 验证/@ 剧情收束`（解析失败/门槛/冷却/锁线进未生效记录，不影响设定写入）；每轮有效回复 `rounds+1`；每层先存 `snaps[mkey]`，`plotDropFloorKeys` 同层重跑先恢复快照，`plotRebuildAfterChat` 删楼/编辑/swipe 回退最近一层。
- **总编剧**：手动「AI 策划」→ `<plot_plan>` 单事件策划 → 预览 → 应用（保留作者设定的主角/推进权/类型；覆盖前进历史）；默认无自动触发。
- **界面**：同面板顶栏新增「引擎」页（不做第二套扩展面板）；事件 CRUD、线索板行编辑、简报预览、侵入度、锁线/暂搁/收束/淡出/删、撤销改动。
- **测试**：全量 **26 支 1416 项 0 失败**（test-v2 §27 18 项 / test-ui-v2 5w 14 项）。详见 `_docs/需求-剧情驱动引擎.md`。
