# 经验库 · 索引与速查

> **当前仓库状态（2026-12-28）**：`main` 稳定版为 **`v6.1.1`**（已发布，tag `v6.1.1`，发布后保持禁推）；**`dev` 在 `v6.2.0` 开发完成、待用户真机验收**（v6.0.0 记忆能力补齐 + 精简 + v6.1.0 习惯/性癖 + v6.1.1 剧情事件行/注入块修复 + **v6.2.0 剧情驱动引擎**（事件台账 / 事件主角 / 推进权 player·world·co / 悬念门槛与验证失败重查 / 台前-后台真相隔离 / 副 API 轻同步 + 手动总编剧 / 顶栏「引擎」页）；全量 26 支 1416 项 0 失败；验收 + 用户解禁后再合入 `main` 打 tag `v6.2.0`）；上一稳定版 `v5.3.5` 标签 `v5.3.5`（`8459526`）；再早 `v5.2.0` 标签 `v5.2.0`（`8976ef5`）；`v5.0.0` 标签 `v5.0.0`（`6c68a4d`）；`v4.0.15` 标签 `v4.0.15`（`355b8a3`）。历史快照：`v3.2.0-legacy-main`（旧 `main`）、`v3.2.0-builtin-wi`、`v3.2.0-wb-sync`、`v3.2.0-worldbook`；`v4`（标签 `v4.4.6`）与 `v5`（标签 `v5.0.2`）**已废弃（DEPRECATED）**，对应分支 `archive/v4` / `archive/v5` 已于 2026-12-27 **删除**（远端与本地），仅保留标签作旧架构快照（勿参照/勿复用）。本目录完整保留截至当前的实战经验沉淀。
>
> **版本号口径（别混淆）**：当前主线是在 `v3.2.0`（纯安装壳原生扩展：世界书管规则 + 原生扩展持状态与面板）基线上**封存旧 `archive/v4`、`archive/v5`（已废弃、分支已删除，仅标签 `v4.4.6` / `v5.0.2` 保留，勿参照/勿复用）后重建并重新编号**的——`v4.0.x` = 设定页大改系列、`v5.0.0` = 玩家页；它们与已废弃的旧 `v4.4.6` / `v5.0.2` **不是同一套架构**。文中「v2 结构 / v1 旧结构」指聊天设定 `sjda_base` 的 schema 版本（当前线 v4.0.0 引入 `v:2`），不是主线版本号。
>
> ST（SillyTavern）+ 酒馆助手（JS-Slash-Runner）实战沉淀的可复用经验库，覆盖**架构选型、状态与协议、提示词与世界书、UI 与移动端、零依赖测试、重构维护、废案与待定**。
> 本目录位于本仓库独立子目录 `经验库/` 下，随仓库版本化，内容与单个项目实现解耦；提及历史项目（「天地权能」「剧情指令」「防外审」「世界基底」等）仅作为经验来源说明，不含失效跨目录链接。

---

## 文档地图（11 篇）

| 文档 | 什么时候看 | 一句话内容 |
|---|---|---|
| [ST三方分工与架构选型.md](./ST三方分工与架构选型.md) | 动手前定三件套职责、打包工具卡或处理多插件共存 | 三方边界 + 五种架构形态（含副 API 四槽注入）+ 不碰 MVU + 正则矩阵 + 角色卡作用域 + 八面隔离 + ST 主预设/连接复用 + 固定分类治理 |
| [ST状态管理与协议设计.md](./ST状态管理与协议设计.md) | 设计持久化、回滚、轮次计数、模板、副 API 提取或 AI 写入协议 | `getContext()` 不缓存 + 群聊落盘 + `basis+patches` + 异步提取并发/开场白/重提 + 模板 Persona 绑定 + `<world_edit>` + JSON/Prefill/提问闭环 |
| [AI提示词与世界书设计.md](./AI提示词与世界书设计.md) | 写世界书常驻规则、行为约束、LOD 调度或排查叠加冲突 | 正向义务 + 堵「换说法」+ 保密分层 + 剧情锚点 + 位置即权重 + LOD 防削弱 + 常驻六陷阱 + 工坊/提取防跑偏 + 注入审计四问 |
| [酒馆助手可视化方案库.md](./酒馆助手可视化方案库.md) | 给脚本做展示/编辑 UI 或排查移动端交互与软键盘 | 官方能力边界 + 自建面板 + 跨 document + 移动端软键盘（跟随 `#sheld`）+ 多视图防反人类清单（滚动/草稿保活、去黑话、分视角图谱） |
| [ST脚本零依赖测试方法论.md](./ST脚本零依赖测试方法论.md) | 写完脚本要本地回归、防漂移或做双视口真浏览器验证 | 可移植 `jsdom` + 双 document 沙箱 + 反证 + 防漂移 + XSS 审计 + 持久化/防抖 + Playwright 双视口全链路 E2E |
| [工程维护与重构手册.md](./工程维护与重构手册.md) | 删功能、跨端同步重构、批量改 JS 或大版本重构 | 删功能四步法 + 跨端六面 + 契约型死代码 + Python 写 JS 避坑 + 架构收敛判据 + 大版本重构防退化五守则 |
| [废案.md](./废案.md) | 想提新功能或重做旧功能前先查一眼 | 16 条已论证否决或被替代的方案与否决理由（含日常强制副 API 异步提取与前置 AI 精筛、v4/v5 路线封存、将世界书常驻规则迁入 `setExtensionPrompt`、心气、cross-script 移交、55vh 打字视图、旧版迁移弹窗、自由建类、纯粘贴预设 JSON、过度暴露后台开关、固定低值/无上限 `max_tokens`） |
| [待定.md](./待定.md) | 规划下一阶段优化时看 | 当前条件未成熟、暂缓但成立的想法（及已失效待定项的经验归档） |
| [常配生态插件.md](./常配生态插件.md) | 已装/想装记忆增强表格、Prompt Template，或排查它们与世界基底的相互影响 | 两个必装插件的存储 / 注入 / 事件事实（核自源码）+ 与世界基底的共存要点（键名、末位竞争、EJS 扫描、token 计数失准） |
| [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md) | 改造/扩展设定 Schema、固定关系、地理树、玩家页或做旧数据结构迁移前 | v4.0.0 设定页大改实战：CAT_DEFS/REL_DEFS 单一真源、v2 模型与 legacy 只读门、确定性 id 与重放同构、R1–R8 渲染/校验、地理树与祖先链（含 R8 折叠归并 / 位置可空）、字段扫描器、世界书扩字与动态规则分工、桌面编辑器迁移、工程坑；v5.0.0 玩家页（隐藏常驻条目、`【玩家】` 注入、`~`/`$` 权限矩阵、货币最小单位整数运算、双端同构） |

**新扩展推荐阅读顺序**：
1. 先读 [ST三方分工与架构选型.md](./ST三方分工与架构选型.md) → 定形态、划边界、定隔离命名空间。
2. 涉及状态、模板或 AI 写入 → 读 [ST状态管理与协议设计.md](./ST状态管理与协议设计.md)。
3. 涉及规则文本、世界书或提示词注入 → 读 [AI提示词与世界书设计.md](./AI提示词与世界书设计.md)。
4. 需要 UI → 读 [酒馆助手可视化方案库.md](./酒馆助手可视化方案库.md)。
5. 写完与改动 → 按 [ST脚本零依赖测试方法论.md](./ST脚本零依赖测试方法论.md) 与 [工程维护与重构手册.md](./工程维护与重构手册.md) 验证。
6. 提新点子前 → 查一眼 [废案.md](./废案.md)。

---

## 核心结论速查

### 三句话总纲
- **三方分工**：世界书管「是什么」，脚本管「现在怎样」，正则管「显示（或发送）成什么样」。
- **可视化选型**：轻量提示用宿主 `toastr`；展示/编辑用「魔棒菜单/脚本按钮 + 自建遮罩面板」；**别用常驻浮层**。
- **给 AI 写约束**：只写禁令 → AI 选「不做最安全」；必配**正向义务 + 可恢复性 + 自检判据**，并堵住「换个说法的 X」。

### 必记字段枚举与关键官方接口（已核 ST 官方源码，别凭记忆）

| 枚举 / 接口 | 实测值 / 要点 |
|---|---|
| `regex_placement`（`engine.js:281`） | `USER_INPUT = 1`、`AI_OUTPUT = 2`（非旧版 4）、`WORLD_INFO = 5`、`REASONING = 6`（`MD_DISPLAY = 0` 已废弃） |
| `world_info_position` | `before_char = 0`、`after_char = 1`、`ANTop = 2`、`atDepth = 4` |
| `extension_prompt_types` | `NONE = -1`、`IN_PROMPT = 0`、`IN_CHAT = 1`（非 0）、`BEFORE_PROMPT = 2` |
| 常用 `event_types` | `MESSAGE_RECEIVED: 'message_received'`、`CHAT_CHANGED: 'chat_id_changed'`、`MESSAGE_SWIPED`、`MESSAGE_DELETED`、`MESSAGE_EDITED`、`PERSONA_CHANGED`、`GENERATION_AFTER_COMMANDS`、`GENERATION_ENDED` |
| `getPresetManager('openai')` | 暴露 `getSelectedPresetName()`、`getPresetList('openai')`（`preset_names` 兼容数组或对象）、`getCompletionPresetByName(name)`，兜底内存 `chatCompletionSettings`（**已验证（静态）**） |
| `ConnectionManagerRequestService` | 后台结构化提取调用 `sendRequest(...)` 须传 `{ includePreset: false }`，防文风/CoT 污染 JSON（**已验证（静态）**） |
| `World Info API`（`st-context.js` / `world-info.js`） | `loadWorldInfo` / `saveWorldInfo(name, freshObj, true)`（直接缓存不深拷贝）/ `updateWorldInfoList` / `getWorldInfoNames`；`selected_world_info` 是模块私有 `let`（**不在 `extensionSettings`**，真源在 `#world_info` 与顶层 `globalSelect`）；调 `SlashCommandParser.commands.world.callback` 时 **`silent` 必须传字符串 `'true'`**（`isTrueBoolean` 对布尔抛 `TypeError`），且 `initWorldInfo()` 晚于扩展 `activate()`（**已核 ST 上游源码**） |
| `WORLDINFO_ENTRIES_LOADED`（ST v1.14.0+，`world-info.js:4869`） | 每次 `checkWorldInfo()` → `getSortedEntries()` 必触发（零全局世界书勾选也触发），向 `data.globalLore` push `{ uid, world, ... }` 即可纯内存走 ST 原生 `worldInfoBefore` + `customDepthWI_1_0` 管线（**已核 ST 上游源码，已实测**） |
| `ctx.messageFormatter`（ST 1.15+/1.18+，`message-formatter.js`） | 在 `BEFORE_REGEX`（`order: EARLIEST`）同步去块，跑在 Showdown / `DOMPurify` / `applyStreamFadeIn` 之前（零闪烁零竞态，不改 `chat[i].mes`）；**注意** `DOMPurify` 会剥掉未知 `<world_edit>` 标签却保留内部文本，DOM 判重绝不可只查 `!WE_OPEN_RE.test(el.textContent)`，必须用双指纹 + 内部设定行探针（**已核 ST 上游源码，已实测**） |

> 注：`getContext()` 未暴露 `extension_prompt_types`，脚本内需硬编码兜底 `IN_CHAT = 1`；世界书忽略预算运行时读的是 **`extensions.ignore_budget`**，只写顶层 `ignoreBudget` 不生效；`/api/worldinfo/get` 遇缺文件会打后端报错日志并返回 `{ entries: {} }`，创建前应先查 `getWorldInfoNames()`。

### 九大致命坑

1. **跨 document 静默失败**：脚本跑在 iframe，UI 节点、`style`、`input[type=file]` 必须用 `hostDoc()` 创建并挂载；`toastr` / `clipboard` / `FileReader` 必须走 `hostWin()`。
2. **事件委托裸 `closest`**：遮罩是按钮祖先时，`t.closest('[data-close]')` 会把全部点击判成关闭；必须校验命中元素不含遮罩类，且把 `nodeType === 3` 文本节点归一到父元素。
3. **空区块误清账本**：抽取函数必须三态返回（`null` 没找到 / `''` 空区块 / `{clear:true}` 显式哨兵），空字符串只能保留原状态。
4. **缓存 `getContext()`**：ST 的 `chat_metadata` 是 `export let`，`updateChatMetadata()` 会整体换引用；必须每次 `const ctx = () => getCtx() || {}` 现场读取，只可缓存常量表。
5. **移动端 `fixed` 面板软键盘遮挡与闪退**：别用 `visualViewport` 测键盘高（WebView 常恒 0），也别用聚焦骤缩 `55vh` 顶置打字视图（真机双动画突变闪退）；正解是 `fixed` 铺满但高度跟随 `#sheld.getBoundingClientRect().bottom`。
6. **`<draft>`/CoT 未剥离 + 过小截断上限腰斩正文**：后台提取直接 `.slice(0, 3200)` 会让 `<draft>`/`<style>` 吃光额度、腰斩正文，导致副模型误判截断并狂报假疑问；必须先剥离非正文块（含孤立 `</draft>`）并将上限放大至 16000 字级、超长首尾保留。
7. **Prefill 拼空回复 + 单行 `<input>` 吞换行**：`on_refusal` 首轮不附带 prefill，空原始响应严禁拼 prefill（否则掩盖 `empty_output` 并引发 `JSON.parse` 崩溃）；预填编辑框须用多行 `<textarea>`，独立 JSON 判据禁走 `findBalancedJsonObject`。
8. **LOD 调度两端退化（既防削弱人设，也防冷门塞进 `IN_CHAT d1` 诱发强行提一嘴）**：阈值过严会让核心角色掉到 L0 导致人设无感；反之把冷门或 1 跳邻居塞进贴身位 `IN_CHAT d1` 会诱发正文「强行提一嘴」。须保底核心进 `d1` L2，同时严禁将零分条目或 1 跳邻居抬升进 `d1`，后台档案/编年史/线索/方向/名录一律退回 `BEFORE_PROMPT d0` 并配静默底色锚点。
9. **`MAX_TOKENS` 误判拒答与静默吃错**：推理模型思考耗尽 `max_tokens` 时返回 `finish_reason: MAX_TOKENS` + 空正文，绝不能归类为拒答套破限重试；须采用模型感知默认上限（常规 `8192` / 推理 `16384`）+ 自动扩容重试 + HTTP-400 自动降档 + 会话有界下限（封顶 `32768`），且 Toast 必须直挂 `document.body` 并配页内持久错误条。

### 可信度标注约定

| 标注 | 含义 |
|---|---|
| **已实测** | 真机 / 真实 ST 环境跑过，有观察现象或用户反馈 |
| **已验证（静态）** | 本机脚本测试 / 源码核对通过，尚未上真机 |
| **待验证** | 推断合理但未经实测，绝不伪装成结论 |

### 交付前 7 项总检
1. `node --check`、版本联动校验（`manifest.json` / 运行时常量 / `style.css?v=`）与构建一致性通过；
2. 双 document DOM 回归 + 逻辑回归 + 持久化换引用回归全绿，关键断言带反证；
3. 桌面 `1280×800` + 移动 `390×844` Playwright E2E 全绿（零报错、移动端零横向溢出、零开发黑话/裸 `ent_xxx` 泄露）；
4. 注入类功能过一遍「注入污染审计·四问」（见 [AI提示词与世界书设计.md](./AI提示词与世界书设计.md)）；
5. 存在两份实现或产物时跑防漂移测试（函数 + 常量 + 行尾一致性）；
6. 测试/构建脚本不写死用户名、盘符或父级中文目录名；
7. 交付说明明确区分「已实测 / 已静态验证 / 需真机验证」。

---

## 本库不做的事

- 不存放具体项目的成品文件（世界书/脚本/工具卡放在各自工程目录）。
- 不记录一次性调试日志、临时输出与本机绝对路径。
- 不把未验证的推断伪装成实测结论。

---

## 演进时间线

- **2026-10-08**：首版，沉淀自「天地权能」三件套实战（ST 1.18.0 + JS-Slash-Runner 4.9.5）及「防外审」用户输入层正则实测。
- **2026-10-09 ~ 10-13**：沉淀自「剧情指令」与「世界基底」v1.6–v1.7（轮次幂等、预览同源、编号回报、正向义务、多扩展划界、角色卡作用域、离线单文件 `showSaveFilePicker` 实测纠偏、模板六语义、稀疏保存、世界书常驻陷阱）。
- **2026-11-17 ~ 11-19**：沉淀自「世界基底」v2.x（多插件共存三坑、删功能四步法+跨端六面、截断配额反模式、注入型文本分流、堵「换个说法的 X」、长期/短期欲望拆分、保密分层与露钩子）。
- **2026-12-02 ~ 12-23**：沉淀自「世界基底（自动）」v3.0–v3.2 与「特殊系统」v2.0–v2.3（八面隔离、双勾隐身正则、`<world_edit>` 行协议与 `+` 撞同名降级、`basis+patches` 事件溯源回滚、`goalContextText` 全文注入、`oneShotAlive` 防重生成丢指令、`IN_CHAT d0` 剧情锚点语义、移动端 `#sheld` 高度跟随纠偏、跨脚本零耦合收敛）。
- **2026-12-24（重构）**：重构为当前 9 文件模块化结构，清除本机路径与失效相对链接，去重并完成实测口径纠偏。
- **2026-12-24（v4.0–v4.3.6）**：沉淀 ST 原生扩展 + 独立副 API + 四槽分流注入实战（固定分类与同义词归一、Persona 模板绑定与开场白保护、有向关系视角与默认本人知情、LOD 防削弱、工坊增量防覆盖正则、`<draft>`/CoT 剥离与 16000 字首尾保留、Prefill 四联避坑、`PresetManager` 主预设直连、`AI 提问待确认` 四出路闭环、移动端滚动/草稿保活及双视口 Playwright E2E）。
- **2026-12-25（v4.4.0–v4.4.5）**：沉淀副 API 历史窗口与全量名录分层、反向等价关系自动落库、模型感知自适应 `max_tokens`（`8192`/`16384` + `MAX_TOKENS` 扩容 + HTTP-400 降档 + `32768` 封顶）、渐进披露与多提问合并定案、最小权限与静默 HUD、静默底色 `IN_CHAT d1` / `BEFORE_PROMPT d0` 分层防硬塞，以及对照 `v3.2.0` Tag 逐项补齐 `<special_system>` 防破戏包裹、全事件无条件刷新、关系聚合与单边去重、单条回收站恢复（含关系）和备份 JSON 幂等合并导入。
- **2026-12-25（v5.0.0）**：沉淀回归主 API `<world_edit>` 日常维护 + v4 结构化底座收敛架构（淘汰日常每轮盲副 API 与前置精筛器，见 [废案.md](./废案.md) §14）、双模式设定工坊（主 API `generateRaw` 默认 + `workshopMainApiBusy` 防重入锁 / 可选独立副 API）、`store.js` 白名单字段防丢失与 `floorKey`/`floorIndex` 透传教训、`MESSAGE_SWIPED`/`MESSAGE_EDITED` 重解析重放，以及性格/情绪矫枉过正（纸片人木头人）四联修法。
- **2026-12-25（v3.2.0 纯安装壳原生扩展）**：封存 `v4`/`v5` 后在 `v3.2.0` 基线上移除 `setExtensionPrompt` 规则注入，改用 SillyTavern World Info API 自动维护并勾选真实全局世界书 `【世界基底（自动）】`（恢复 `Before Char` + 合并 `@D depth 1` 原位），沉淀 `saveWorldInfo` 缓存不深拷贝、`selected_world_info` 非 `extensionSettings` 真源、`/world` 命令 `silent: 'true'` 字符串陷阱及 `initWorldInfo()` 启动时序坑。
- **2026-12-25（合回单 `main` 最新版 + 三层隐藏修复）**：纯内存 `WORLDINFO_ENTRIES_LOADED` 方案合并回 `main`（稳定快照留 tag `v3.2.0-wb-sync`，清理 `beta` 分支，确保酒馆正常更新）；修复每轮对话后 `<world_edit>` 露出的根因——`DOMPurify` 剥除未知标签留下纯文本设定行导致旧单指纹 `!WE_OPEN_RE.test(el.textContent)` 误判已隐藏，改为 `ctx.messageFormatter`（`BEFORE_REGEX`）+ 双指纹/行探针 + `makeLast`/延迟复核三层隐藏。
- **2026-12-26（`v3.2.0-builtin-wi` 稳定定版）**：经真实 SillyTavern 验证当前纯内存内置规则世界书 + 三层 `<world_edit>` 隐藏方案可用且无异常，打稳定版标签 `v3.2.0-builtin-wi`（代码基线 `dbeb166`），同步更新主 README 与经验库实测口径。
- **2026-12-26（常配生态插件登记）**：登记必装的记忆增强表格（v2.2.20）与 Prompt Template（v1.17.10.1）链接与源码级共存事实（`chatMetadata.sheets` / `CHAT_COMPLETION_PROMPT_READY` 注入消息 / `CHAT_COMPLETION_SETTINGS_READY` 扫全量 messages 的 `<% %>` / `WORLDINFO_ENTRIES_LOADED` 装饰器与加载顺序）。

- **2026-12-27（v4.0.0 设定页大改）**：沉淀固定 8 类 Schema 单一真源、v2 数据模型与 legacy 只读全入口门挡、确定性 id（layerKey+opIdx）与重放同构、R1–R7 固定关系（单边挂/两端字段/历史连带注入）、地理树与祖先链/级联组恢复、字段扫描器与「先合并后校验」、世界书 03 扩字（3170/3400）与动态规则分工、桌面编辑器离线迁移；新增 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)。
- **2026-12-27（v4.0.11–v4.0.13 设定页二次修订）**：分类顺序（世界规则→地理环境→律法制度→势力组织→角色→器物→历史→力量体系）、角色「补充」字段与编辑页字段分区（直填在上/关系在下）、修正 / 未写二级定位不到动物；势力组织二级 6→13 项（其他兜底）+ 新增 R8「位置」（势力→地理，多地点、标签可空，非文本字段），同步插件/桌面/世界书/check-world/测试。
- **2026-12-27（v4.0.14 位置按地理树归并）**：R8 位置同一势力同一地理链只保留最具体一处（写时归一 + 读时折叠 + 地理改上级 / 导入触发 + 地理端补位 `势力：青藤中学（海淀区·主校区）`），纯靠地理树祖先关系不限定行政级别（同人 / 原创通用）；多校区与标签不同仍并存；同步插件 / 桌面 / 测试 / 动态规则（522/540）。
- **2026-12-27（v4.0.15 地理位置可空）**：地理环境「位置」改为可空（方位 / 大区不重要可不写，如 海淀区 在 北京 下）、「介绍」仍必填；空字段注入整行省略；同步 `CAT_DEFS`（插件 + 桌面）、`check-world` FIELDS、世界书 `03` 键表（3386 字 ≤ 3400）、UI / 桌面 / 写入测试（全量 28 支 940 项全绿）。
- **2026-12-27（v5.0.0 玩家页）**：沉淀隐藏常驻玩家条目（`id="player"`、不进第 9 类、`playerExt` 货币/账户/负债/物品）、`【玩家】` 块置顶注入 + 极简 `【玩家维护】` 尾行、玩家默认名存 ST 宏 `<user>`（注入前 `macroResolve` 调 `substituteParams`，引擎按真名/宏名/「玩家」别名命中；**`<user>` 含 `>`，所有把 `>` 当地理路径分隔符的解析器须先排除宏名**）、AI 字段权限矩阵（仅名称/性别不可改）与 `$` 行协议（余额不足挡下、负债须正文动作、走 patch 重放可回退）、最小单位整数货币与两级换算（CNY/USD 汇率 + 金加隆进位）、金钱配置常显 + 无币种点＋账户先建币种并续接 + 预设、双端（插件/桌面）同构与模板/便携/`check-world` 带玩家、无关系分类隐藏「跟随关系」、**改条目名回归**（关系边按 id 存 → 两端名称自动跟随；触发词等于旧名的跟随；`$ 负债` 债主自动挂 ref 并认新旧名）、**占位值保护**（提示词改为正文写明的照原文写、不宣传 `+` 同名合并；`~`/`+` 合并/玩家字段禁止用「不详·未知·不明」覆盖已有明确值）；全量 28 支 1094 项全绿。
- **2026-12-27（v5.0.0 回滚 · 自动插 ST 正则踩坑 + 记忆表格对照）**：`dd87ff6` 自动往 `extensionSettings.regex` 首位插 `sjda-world-edit-hide`（`markdownOnly`、`placement:[2]`）→ 在 **TauriTavern 2.5.1（兼容基线 ST 1.19.1）** 真机造成「老楼层美化闪烁 / 不停加载」→ 回滚（`c883c6d`）+ 启动清理残留（`8204272`，只删自身 id/名称）后恢复。对照记忆增强表格（`st-memory-enhancement` v2.2.20）源码：**它完全不碰 ST 正则配置**（无 `extensionSettings.regex`/`markdownOnly`/`getRegexedString`/`messageFormatter`），主 API 输出只读 `chat[i].mes` 用 `/<tableEdit>(.*?)<\/tableEdit>/gs` 解析，显示隐藏交给预设正则（或独立 API 模式不进聊天）。教训：隐藏保持内置三层，**不要自动改 ST 正则表**；要抢先后就放到预设侧正则。另记用户运行环境为 **TauriTavern**。
- **2026-12-27（v5.0.0 修 · 隐藏层「就地清理」）**：用户真机确认「只要没有设定方向就正常，一旦有设定方向就不美化、显示 HTML 代码」= 有方向 → AI 必写 `<world_edit>` → 命中 `hideOneMessageDisplay` → 旧逻辑 `el.innerHTML = messageFormatting(cleanMes)` 整条重绘，**冲掉正文美化（`<now_plot>` 正则把 ```html 代码块变 iframe）的 DOM 后处理**。修：无泄漏（不论有无 `messageFormatter` 钩子）只记指纹不重绘；有泄漏先 `cleanLeakedWorldEditInDom` 就地删块文本/残留标签（新 `WE_ANY_RE` 覆盖 `</world_edit>` 闭标签字面）；混排清不干净才回退重绘。顺带排除：记忆表格本体不碰渲染；LSR 预设 `to_chat_container` 只是「推送到聊天」状态栏（CSS 作用域内、反复删插 `#tableStatusContainer`、强制开 Prompt Template 默认项），用户关掉整个记忆插件仍复现 → 非原因。`test-extension` §5b 3 项；全量 1098 项 0 失败。
- **2026-12-27（v5.0.0 修2 · 保前端卡片 + TauriTavern ChatSurface 内容处理器）**：用户真机反馈「重新生成还是 HTML」→ 深挖 TauriTavern 2.5.1 源码（`script.js` 的 ChatSurface 内容准备 / `participants` / `content-preparation` / `message-render-transaction` / `message-formatter.js`）确认：消息 DOM 归 ChatSurface 所有，酒馆助手通过 `prepareContent` 在 detached 内容上包 `.TH-render` 并 claim，runtime 异步挂 iframe；**事后整条重绘 = 拆卡片 + 可能令 source 失联 fault 整个 epoch**。修：① `hideOneMessageDisplay` 在楼层含 `iframe/.TH-render/.xiaobaix-iframe-wrapper` 时**绝不整条重绘**（残留也只保卡片 + log）；混排文本节点改**只剪探针子串**（不再回退重绘）；② `messageFormatter` 钩子一律 `streaming:true` 删块（漏写闭标签也删）+ 注册失败可重试（APP_READY / CHAT_CHANGED / 首帧）；③ **新增 TauriTavern ChatSurface 内容处理器**：`manifest.hooks.chatSurface = registerChatSurface`（真实命名导出，`try/catch` 绝不抛错）→ `api.registerContentProcessor({ id:'world-base-auto/world-edit-hide', prepare(ctx, renderBase) })` 用 `cleanDisplayHtml()` 在 HTML 字符串阶段剪块（含被卷进 `<pre><code>` 的块），运行时/显示层都不用事后动 DOM；`activate()` 里再补注册一次（晚到会 throw 已 catch）；④ 扩展设置抽屉新增「隐藏诊断」行（钩子已挂/命中次数/TauriTavern托管/最近楼层 泄漏·动作）。测试 `test-extension` 63 项（+10）；全量 28 支 1108 项 0 失败。**2026-12-27 20:13 用户真机确认问题已解决**（更新 `dev` 并重启 TauriTavern 后重生成，美化正常）；用户指示**暂不推送 `main`**。
- **2026-12-27（v5.0.0 发布 · dev 合 main）**：对上一 `main`（v4.0.15，`355b8a3`）打附注标签 **`v4.0.15`** 存档；`dev`（f374418 + 发布文档提交）快进合入 `main` 成为新的稳定版 `v5.0.0`；`dev` 与 `main` 回到同一提交，HANDOFF 先置**空闲**再合入；`README.md` / `经验库/README.md` / `_docs/优化方案-玩家页.md` §12 / `_docs/需求-玩家页.md` 同步「main = v5.0.0、上一稳定版 v4.0.15 存档、dev 继续开发」。版本号升 5.0.0（`VERSION` / `manifest.json` / `ext/editor.js`）。
- **2026-12-27（v5.1.0 整理 / 副 API 整理关系与触发词 · 手动优先）**：沉淀「低频只读目录整理器」与废案 §14 的边界（不写内容、只增删改关系边与触发词、每条带 why、可撤销）；`sjda_ops.org`（活跃批次，重放顺序 = 基线→楼层补丁→整理批次）/ `orgLog`（推进基线时封存只读）/ `WE_ORG_WRITING`（跳过 `weMarkBasis`，不破删楼回退）/ `orgSealOps`；`weAdoptExternal` 改基线须 `writeOps`；目录临时编号 `iN`/`rN` → 真实 id 映射；`relUpsert` 复用 + diff 快照 before/after；`orgLock`（禁止整理，独立于 `lock`）两端（插件/桌面/便携 `禁整`/`check-world`）；玩家触发词不动但玩家关系可整理；**手动优先**（标题栏「整理」→「整理结果」浮层 + 「撤销这次整理」；自动为可选默认关）；**模型名可填**（`sjda_orgcfg.model`：同 API 配置只换 `payload.model`；主 API 路径走 `ChatCompletionService.processRequest(payload, {})`，profile 走 `sendRequest(..., {includePreset:false,includeInstruct:false}, overridePayload)`）；**不套主预设/破限/角色卡/聊天历史**（只发 system+user；避开 `generateRaw` 的 `CHAT_COMPLETION_PROMPT_READY` 事件被 PT/记忆表格插手）；显式模型失败不回退主模型。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md) 同名小节与 `_docs/需求-自动整理.md`。
- **2026-12-27（v5.1.0 增补 · 破限 / 预设片段手动勾选）**：用户反馈「不行，需要使用破限。把破限的选项拿到排列出来，我手动取消勾选文风、格式之类，只保留破限」→ 在设置抽屉新增「破限 / 预设片段」：`ctx().getPresetManager('openai')` 的 `getPresetList()`（`preset_names` 数组 / `{name:index}` 对象两种形态都接）+ `getCompletionPresetByName(name)` 读预设；**预设结构 `prompts`（条目内容）+ `prompt_order`（启用状态，`character_id=100001`）**；只列 `marker !== true` 且有内容的条目（按 order 排序），默认勾选预设里启用的，用户自己取消文风/格式只留破限；`sjda_orgcfg.preset / picks` 落盘；发送顺序 `整理规则(system) → 勾选片段(role 照条目、`substituteParams` 宏替换) → 目录(user)`，主 API / profile / `generateRaw`（并入 systemPrompt）三路生效；批次 model 标「预设片段 N 段（预设名）」，预设找不到则退回 2 条消息并在标注说明。`test-v2` §20（44）+ `test-ui-v2` 5o（8）；**触发词最短不重叠**（用户回传：已有「麦格」又被加了「麦格教授」→ 提示词加规则 + 引擎 `orgWordContains` 丢弃包含已有短词的长词、短词覆盖长词、set 组内收敛为最短；`test-v2` 新增 6 项）；全量见 HANDOFF。
- **2026-12-27（v5.2.0 副 API 接管设定维护 · 双模式 + 独立配置页）**：用户拍板 1A 每轮自动 / 2A 全部权限 / 3B 直接双模式 + 独立配置页（不做影子）/ 4A 整库正文+目录+最近 N 轮。沉淀：模式配置 `sjda_mgrcfg {mode,rounds}`；主 AI 副模式只写正文——世界书 01/02/03 运行时换 `books/sub` 文本（`ext/rules.js` 导出 `SUB_RULES`，位置/深度/顺序同 uid；04/05 不变），`injectCore` 不注入 `<world_edit_rule>`、`beforeBlock` 不注入 `<setting_goal>`、`consumeWorldEdit` 直接 return；`index.js` `readMaintainMode / applyMaintainModeRuntime` 就地刷新 `data.globalLore` 条目内容。管理员每轮 `MESSAGE_RECEIVED` 500ms 后调 `orgCallModel`（复用整理模型/破限片段），上下文 = `coreText` 整库 + `orgCatalog` 目录/关系 + 跟踪方向 + 最近 N 轮对话（剥离 `<world_edit>`）；规则由 `CAT_DEFS` 生成字段表，强调「最小改动、不重写无新信息条目、不补脑」；输出 `<world_edit>` 行协议经 `weParseLine + weApply`（全开；`orgLock` 禁整另行用 `mgrOrgLockBlock` 拦截），成功行存楼层 `patches[key] = {lines, idxs, src:'sub'}`；删楼/编辑/swipe 由 `weRebuild` 重放自动回退；强制重跑先摘旧补丁回到本层之前；`mgrModeEpoch` 丢弃切模式在途结果。⚠️ **重放同构关键修**：`weApply` 的 `done` 增加每行原始 `idx`（opIdx），patch 存 `idxs`，`weRebuild` 还原 `op.idx`——新条目/新关系 id 是 `newId(['item'|'rel', layerKey, opIdx, …])` 确定性生成，而 `=` 行在 done 里被后置导致顺序变化，不还原 opIdx 会生成不同 id → 被 `weAdoptExternal` 误判外部改写并清空 patches。配置页 `cfg` 页签（模式切换 / 轮数 / 副 API 模型/破限 / 旧版自动整理），设置抽屉不再放副 API 配置。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「副 API 接管设定维护」节与 `_docs/需求-副API维护模式.md`。
- **2026-12-27（v5.2.0 优化 · 真机复验无问题后）**：「最近 AI 设定变更」明细卡从注入页移到反馈页（注入页诊断卡按模式分支：副模式显示副 API 管理员状态 / 30 行上限 / 不再提 `<world_edit_rule>`）。管理员单批上限 `MGR_MAX_OPS=30`（`weApply` 支持 `opts.maxOps/maxNew` 覆盖，主 AI 仍 12 行/3·5 新增）；**第二个重放同构坑**：patch 记 `src:'sub', cap:30`，`weRebuild` 对 `src==='sub'` 按 30 行/30 条重放，否则 30 行补丁在删后楼层时被截回 12 行。管理员提示词合并旧版整理（控制项 触发/粘性/停用/跟随/标题/上级 + 触发词最短不重叠 + 关系补齐/修正/去重），一批同时完成记录与整理；行协议触发词统一 `weNormTriggers` 引擎收敛（`+`/`~`，主 AI 与管理员共享）。副模式主 AI 注入清干净：`coreText` 的 `withHowto=false` 去掉 `【玩家】` 块末尾 `【玩家维护】…` 行（管理员上下文仍带）；`consumeWorldEdit` 忽略区块、`orgAfterMessage` 跳过旧整理。禁整文案统一为副模式语义（管理员不改/不删该条，也不动关系与触发词）。**优化 2**：顶栏按钮收进 `.sjda-actions` 并放大触控（桌面 34px / 手机 36px；主操作 `.sjda-gear-pri`），配置页单选改整块卡片 `.sjda-mgrpick`；管理员提示词新增【玩家】专段（衣装换装必须 `~ 角色｜玩家名｜衣装:当前穿戴`；`$ 金钱` 仅正文明确钱款变化时写、账户名/单位照【玩家】块原样抄且只能动已有账户；`$ 负债`/`$ 物品` 规则），`orgCatalog` 玩家条目补衣装字段与标注。**优化 3**：用户拍板「账户应该允许新建、改名或删除，删除要保证钱有其他去处，不能虚空删」→ `$ 金钱` 扩展账户生命周期：`+ 账户名｜币种｜余额:金额`（新建，`curByToken` 认币种名/符号/单位名，余额可省=0，多币种必须写币种，重名挡下）、`~ 旧账户名｜改名:新账户名`、`- 账户名｜转入:另一已有同币种账户`（余额>0 必须转入，全额转入后删；无转入/不存在/同账户/跨币种挡下；余额 0 可省略）；`mgrUserPrompt` 增【玩家 · 金钱账户与币种】节，提示词格式/【玩家】段/`【玩家维护】` 尾行同步；手动 `playerAcctDel` 同规则（有余额 prompt 选同币种接收账户，无则挡下）。**优化 4**：用户发现副模式设定方向走管理员会晚一轮 → 设定方向页（副模式 + 有活跃方向时）加「立即执行」按钮：`mgrRunDirections()` 用方向专用提示词（只执行跟踪中方向，不记录正文其它新信息、不整理），同一套校验/30 行上限，结果作为 `dirPatches[最近AI楼层key]` 批次挂载并重放（`weRebuild` 紧跟本层补丁后；`weMarkBasis/weAdoptExternal/mgrSetMode/orgRun/撤销楼层/删楼` 同步清理；强制重跑同层 `dirsFirst:true` 先 dir 后补丁）；方向页显示上次执行状态，控制台 `__sjdaDirRun()`；主模式不显示按钮（主 AI 下一轮按 `<setting_goal>` 执行）。测试 28 支 1275 项 0 失败。
- **2026-12-28（v5.2.0 优化 5 · 角色 / 玩家「当前状态」字段）**：用户要求给玩家和所有角色加可空「当前状态」（补充下面、自建非必填），可手动改下一步安排并自动维护。沉淀：Schema 末尾加 `{ k: 当前状态, t: text }`（人物 / 动物 / 玩家 `PLAYER_FIELDS`；`PLAYER_AI_FIELDS` 加；`FIELD_ALIAS` 增 `状态 / 当前状况 / 近况 → 当前状态`，仅角色生效）；注入 / 编辑表单 / 目录 / 便携按「补充 → 当前状态 → 关系行」排列；常驻 `03` 键表 + 维护行（**3399 ≤ 3400**，靠压缩旧冗余腾字）与动态规则提醒（536→582）；管理员规则新增【当前状态（所有角色 · 玩家都适用）】段（定义 / 变化才覆盖 / 不每轮复述 / 新建可空 / 玩家写法）+ 示例 + 任务行；`【玩家维护】` 与 `orgCatalog` 玩家标注同步；`playerToPortable / playerFromPortable` 改由 `PLAYER_FIELDS` 驱动；桌面编辑器镜像 5 处同步。测试 28 支 1287 项 0 失败。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「角色 / 玩家『当前状态』字段」节。
- **2026-12-28（常驻世界书护栏 3400 → 5000，用户定）**：用户「目前只用副 API 了……护栏上限提高吧，现在主 API 解放了，可以放多些」→ 副模式下主 AI 只读 `books/sub` 短规则、不读主规则 01/02/03，主规则预算放宽：`books/skeleton.json` `tokenBudget` / `extensions.budget` 3600 → 5200；`test-worldbook` 上限 3400 → 5000；`03` 恢复此前被压缩的完整措辞（保留当前状态键表与维护行），现 `03` 1414 字 / 5 条共 **3444 字 ≤ 5000**；规则 position / depth / order、`books/sub`、动态规则不变。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「常驻世界书护栏上调」节。
- **2026-12-28（衣装扩为所有角色，v5.2.0 优化 6）**：真机管理员给莫莉·韦斯莱写 `~ 角色｜…｜衣装:…` 被「不在模板里」挡下 → `CAT_DEFS` 人物（外貌后）/ 动物（种族后）加可空 `衣装`，`FIELD_ALIAS` 加 服装/衣着/穿着/服饰→衣装；桌面镜像、`check-world` 同步；删 `orgCatalog` 玩家补衣装旧补丁；`03` 键表 + 衣装维护行（3506 ≤ 5000）；管理员独立【衣装（所有角色 · 玩家）】段 + 示例改 `衣装:黑色风衣` + 任务行通用化；测试 28 支 1296 项 0 失败。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「衣装扩为所有角色」节。
- **2026-12-28（v5.2.0 发布 · dev 合 main）**：用户真机确认 v5.2.0 无问题并明确允许推送 main；旧 `main`（`6c68a4d`，v5.0.0 时代）打附注 tag **`v5.0.0`** 存档，`dev` 快进合入 `main`（不改写历史），新 `main` 打附注 tag **`v5.2.0`**；`VERSION` / `manifest.json` = 5.2.0；`dev` 与 `main` 同步，HANDOFF 置空闲。v5.2.0 含 v5.1.0 整理（副 API 手动优先）、v5.2.0 副 API 接管设定维护（双模式 / 独立配置页 / 管理员 30 行记录+整理合并 / 方向立即执行 / 账户生命周期 / 玩家维护）、顶栏触控放大、护栏 3400→5000、角色·玩家当前状态、衣装扩所有角色；测试 28 支 1296 项 0 失败。
- **2026-12-28（v5.3.0 状态页：当前动作 / 内心想法 / 下一步计划，dev 待验收）**：用户提出把 v5.2.0 混合字段「当前状态」拆成三格并给玩家与角色条目做状态页。拍板并落地：角色三格（当前动作 / 内心想法 / 下一步计划）、**玩家两格（当前动作 / 下一步计划，无内心想法）**、全非必填；`当前动作 / 内心想法` 主 AI + 管理员可写可覆盖作者手写；**`下一步计划` 仅作者手填 —— `weUpdV2` / `weAddV2` / `weUpdV2Player` 三处引擎挡**（提示词只是减少被挡）；玩家写「内心想法」也挡；入口不新增页签：玩家页「当前状态」按钮 → 玩家状态页浮层（`openStateSheet('player')`）、角色卡片「改」右邻「状态」按钮 → 角色状态页浮层，复用 `openSheet`；保存走 `writeBase → inject → rerender` 作者手改路径；玩家身份表单去掉旧格、`playerSaveIdentity` 保存时保留状态两格。**兼容**：`FIELD_ALIAS` 旧键 `当前状态/状态/当前状况/近况 → 当前动作`，`normItem / normPlayerItem` 读归一回退旧键（`normItem` 只按新模板拷贝，不回退会静默丢旧值），旧楼层 patch 是文本行 → `weRebuild` 重放自动落 `当前动作`（不写迁移脚本）；桌面编辑器 6 处同步。护栏 5000 → **7000**（`tokenBudget` 5200 → **7200**），世界书 3506 → **3679 字**。全量 **28 支 1312 项 0 失败**（test-v2 333 / test-ui-v2 212 / test-desktop 197 / test-worldbook 45 / test-drift 37）。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「状态页」节与 `_docs/需求-状态页.md`。
- **2026-12-28（v5.3.1 器物归属隐式跟随 + 注入配额，dev 待验收）**：用户提出「AI 不会维护跟随关系」且物品触发词不可靠 → 拍板只做「器物 → 归属人物」、**方案 A 引擎隐式跟随**（器物有归属关系边 + 有触发词 + 归属端为普通人物（非玩家）且本轮注入 → 自动跟随，不用勾 follow、AI 不参与）；动物/宠物不做；手动 follow 保留、与隐式**共享 7 条/轮**先到先得；**玩家不参与跟随唤醒**（归属玩家不跟随、玩家不作任何 follow 的在场端点——修掉玩家常驻导致挂玩家边上的 follow 每轮被唤醒）；`MAX_INJECT_HIT` 12 → **20**，`WOKE_MAX` 3 → **7** 且**独立配额不占 20**；`SIZE_WARN` 建议上限 3000 → **5000**；器物卡片/桌面徽标显示「跟随」；提示词不改。全量 **28 支 1328 项 0 失败**。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「器物隐式跟随与注入配额」节与 `_docs/需求-跟随.md`。
- **2026-12-28（v5.3.2 玩家资料页 + 编辑模式，dev 待验收）**：用户指出玩家页「编辑常驻外露、分不清哪些已保存」「所有文本框 132px 固定高导致短内容下方大片空位」→ 拍板：玩家页默认**只读资料页（view）**（头部卡 + 状态卡 当前动作/下一步计划 + 外在卡 外貌/衣装/补充 段落随内容 + 爱好 + 关系/金钱/物品保留行内按钮即改即存；无输入框）；点「编辑资料」进**编辑模式（edit）**（表单 + 保存资料/取消）；**AI 改资料自动保存**（写 base 即重绘）、**自己的编辑手动保存**（按进入编辑时快照做字段级 diff：只写回改过的字段、未改保留 AI 最新、没改动不写盘不推基线、取消丢弃）；编辑期间 AI 更新用 `playerDraft` 草稿保留输入 + 顶部提示。全量 **28 支 1340 项 0 失败**（ui-v2 229）。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「玩家资料页与编辑模式」节与 `_docs/需求-玩家资料页.md`。
- **2026-12-28（v5.3.3 强制注入，dev 待验收）**：用户提出「某个历史条目触发词正文很难主动写、输入不便写触发词，要一个按钮把条目强制注入一轮且不占总注入条目数」→ 拍板：生命周期=本轮有效（含 swipe / 重新生成，发下一条用户消息后撤销，沿用导演指令 `aiDepth` 规则）；按在场处理（历史→关联、地理→祖先、角色→归属器物跟随）；范围=所有非关系条目（普通卡片 + 地理树），可同轮多条累积、再点取消。实现：`sjda_force = { ids, at }` 存本聊天元数据；`activeBase()` 主循环强注条目直接入列不扣 `MAX_INJECT_HIT`（同时命中触发词也不扣）+ 补入；不写 `sjda_hits`；卡片「强制注入 / 已强注」按钮 + 「强注」徽标；提示词 / 世界书 / 桌面编辑器不改。全量 **28 支 1366 项 0 失败**（test-v2 356 / test-ui-v2 241）。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「强制注入（本轮点名）」节与 `_docs/需求-强制注入.md`。
- **2026-12-28（v5.3.4 删楼后反馈残留修复，dev 待验收）**：真机反馈：删除最新 AI 楼层（回撤该楼 AI 改的设定、保留自己的输入）后，反馈页仍挂「1 条待裁决」的旧「未生效的记录」。根因：反馈是独立元数据、未记录来自哪层楼；`rebuildFromChat()` 只清 patches 不碰反馈。修：`fbNewItem` 加 `mkey`（`weKey(msg)`）+ 写入处带 `floor`；`rebuildFromChat` 开头 `fbPruneDeadFloors()` 按期清（删楼 / 编辑 / swipe）；`mgrRunFloor` 重跑同层前 `fbDropFloorKeys([key])`；`rebuildFromChat` 校验 `o.last.key/fp` 失效置空（最近变更卡不残留已回退楼层）；副 API 模式反馈页隐藏「重扫上一条」。老数据无 `mkey` 不误清。全量 **28 支 1380 项 0 失败**（test-v2 365 / test-ui-v2 246）。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「反馈随楼层清理」节与 `_docs/修复-删楼后反馈残留.md`。
- **2026-12-28（v5.3.5 动物外貌 + 下一步计划自动清空，dev 待验收）**：真机截图：管理员给猫头鹰 埃罗尔写 `外貌` 被「角色·动物模板里没有」挡下、同批主人关系连带失败 → 动物模板加可选 `外貌`（种族后、衣装前），桌面镜像 / `check-world` / `03` 世界书重建（3714 字）同步。用户要求「下一步计划下一轮后自动消失」→ 改为一次性剧情钩子：`MESSAGE_RECEIVED` / `MESSAGE_SWIPED` 在 `consumeWorldEdit` 后调 `clearConsumedPlans()` 清空所有角色/玩家的 `下一步计划`；同时清当前 base 与 `ops.basis.base`（`WE_AI_WRITING=true`，不推进基线、保留 patches）→ 删楼回退仍正常。全量 **28 支 1395 项 0 失败**（test-v2 376 / test-ui-v2 250）。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「动物外貌 / 下一步计划一次性」节与 `_docs/修复-动物外貌与下一步计划清空.md`。
- **2026-12-28（v5.3.5 发布 · dev 合 main）**：用户真机跑十几轮确认无问题并明确授权「打 tag、推送 dev 到 main」；版本号按 `manifest` / `VERSION` 定为 **`v5.3.5`**——旧 `main`（`8976ef5`，v5.2.0）已有 tag `v5.2.0` 不动；`dev` 快进合入 `main`（不改写历史，无合并提交），`main` 打附注 tag **`v5.3.5`**；发布后 `main` 仍保持禁推（下次需用户再次明确解禁），日常只在 `dev` 开发。v5.3.5 含 v5.3.0 状态页 / v5.3.1 器物隐式跟随与配额 / v5.3.2 玩家资料页与编辑模式 / v5.3.3 强制注入 / v5.3.4 删楼反馈清理 / v5.3.5 动物外貌与下一步计划自动清空；全量 28 支 1395 项 0 失败。
- **2026-12-28（v6.0.0 记忆能力补齐 + 精简：P1–P6，dev 待统一验收）**：用户提出「世界基底已覆盖记忆插件 / LSR 记忆表格预设大部分功能，补齐缺口后准备不再用记忆插件」，拍板 6 项并分 P1–P6 落地：**F 删特殊系统**（面板 / 导演指令 / 上帝模式 / 世界书 04·05 / 3 支测试；世界书 5 条 → 3 条 2773 字）；**E 下一步计划 → 下一步剧情**（删角色/动物/玩家字段及提示词/拦截/状态页/桌面；旧值丢弃；新增 sjda_story.next，剧情页最顶部栏，仅作者、一次性、回复落地清空；玩家当前动作并入资料编辑页）；**A 分类提示词 + 停用**（ext/rules.js 导出 PROTOCOL_TEMPLATE / PROTOCOL_FILE / CAT_DEFAULT_PROMPTS；03 按 8 类分段，全启用无改写=原 03 逐字；index.js 主模式按 sjda_cats 动态拼 03；停用类提示词不注入 + 引擎挡 + 关系挡；管理员字段表跳过 + 作者补充写法；分类浮层 + 徽标；模板携带；test-cats + test-drift 双源守卫）；**B+C 剧情页**（sjda_story 扩 scene/events/summaries/autoSum/autoSumAt；管理员 @ 场景 按字段覆盖 / 未知在场忽略 / 全不认识不清空、@ 事件 ≤2 条/轮 / 时间地点留空取场景 / 重复忽略；事件 mkey 绑楼、删楼/编辑/swipe storyPruneDeadEvents、重跑 storyDropFloorKeys；注入 <world_auto> 内 【玩家】→【当前场景】→【剧情纪事】→ 分类（coreText 第 4 参 withStory）；大总结手动/重生成/编辑/清空/看上一版、≤400 字、保留 2 版、stale 提示、自动每 20 轮默认关、autoSumAt 防重复）；**D 整库维护**（设定页「维护」浮层：整理/修复/简化/重建，范围 8 类复选，重建必选且禁全选；按有内容分类分批 orgCallModel；只收 + ~ - = - = 并按模式收窄；- 行干跑后进待删默认不删需勾选；预览 diff：改/新增/待删/关系变化/整理报告/跳过；应用=新基线（写 base 触发 weMarkBasis 清补丁）+ sjda_maint_snap 快照（1 份）+ ops.maint；maintUndo 恢复快照重 mark 基线；readOps 必须带出 maint 否则 writeOps 丢）；P6 版本 6.0.0 / README / 经验库 / _docs/验收-v6.0.0.md；全量 **26 支 1371 项 0 失败**。详见 _docs/需求-记忆补齐与精简.md §13 与「设定Schema与固定关系设计.md」v6.0.0 节。：新会话 git push 报 schannel `CRYPT_E_NO_REVOCATION_CHECK`（本机到 CRL/OCSP 不通；`HTTPS_PROXY` 端口每会话变化，出现 14178/4876/11765）；**`-c http.schannelCheckRevoke=false` 单独无效，必须同时 `-c http.sslBackend=schannel`（再加 `-c http.version=HTTP/1.1` 稳）**；`openssl` 后端证书链失败不可用；curl 加 `--ssl-no-revoke` 可判断代理/直连 200；`relay.mjs checkpoint` 自动 push 失败但本地提交成功 → 用该命令手动补推 `HEAD:dev`。方案文档 `_docs/GitHub推送方案.md`（含诊断、报错对照表、可选全局 git config、新会话提示）。
- **2026-12-28（v6.1.0 角色「习惯 / 性癖」字段，dev 待验收）**：用户要求给「人物 + 玩家」加 `习惯` / `性癖` 两个可选字段（放 `爱好` 之后），并明确动物不加 `性癖`。落地：`CAT_DEFS` 人物加 `习惯 / 性癖`、动物只加 `习惯`（不写 `性癖`，引擎按字段不在模板里挡）；`PLAYER_FIELDS / PLAYER_AI_FIELDS / PLAYER_EDIT_FIELDS` 加两字段；`03` 键表 + 新增「习惯与性癖」维护行 + 示例；`build-ext` `extraPrefix` 同步 → `CAT_DEFAULT_PROMPTS` 双源一致；管理员【习惯 / 性癖】规则段 + 字段表自动 + 玩家可改字段 / 任务行 / 示例；注入人物按模板顺序、玩家块 `pushF` 与【玩家维护】行同步；玩家资料页（只读 + 编辑）；桌面编辑器与 `check-world` 同步。全量 **26 支 1383 项 0 失败**。详见 [设定Schema与固定关系设计.md](./设定Schema与固定关系设计.md)「v6.1.0 习惯 / 性癖字段」节与 `_docs/需求-角色习惯与性癖.md`。
- **2026-12-28（v6.1.1 修复：剧情事件行挤压 + 注入页剧情注入块，dev 待验收）**：真机截图事件行文字一格一字 → 移动端 `.sjda-diracts{width:100%}` 误伤 `.sjda-storyev` 行内操作区；改为只作用于 `.sjda-dirrow .sjda-diracts` 并给 `.sjda-storyev .sjda-diracts` 设 `width:auto;flex:0 0 auto`。注入页新增「剧情注入」块（`data-sjda-injstory`）展示 `【当前场景】`/`【剧情纪事】` 原文，注明不占 20 触发 / 7 跟随配额、不计入条目数、字数计入总字数。全量 **26 支 1384 项 0 失败**；详见 `_docs/修复-剧情页事件与注入可见性.md`。
- **2026-12-28（v6.2.0 剧情驱动引擎（事件主角 / 推进权 / 悬念门槛 / 台前-后台隔离），dev 待验收）**：借鉴 NDE（总编剧/场记两档、后台真相与台前切口物理隔离、1 主切口+1 微痕、让戏、后台时钟/伏笔/废案）、初月随机事件导演（事件寿命与有效回复计数、重生成/swipe 不计数、条件收束）与构画「线」（`agency=player/world`、起线/延展/成形/收束/淡出、Desc/Next、暂搁/锁线、NPC 小步不结算关键结果/不替玩家回应/无新依据不推进），新增聊天元数据 `sjda_plot` 与顶栏「引擎」页：事件主角（人物/势力/玩家/环境）+ 推进权（player/world/co）、悬念线索板与揭晓门槛（默认 3 轮/2 关键线索/1 验证，**验证失败退回成形并可重新调查**）、`secret` 永不注入主 AI、副 API 每轮 `@ 剧情进展/@ 线索/@ 主角小步/@ 台前切口/@ 验证/@ 剧情收束` 轻同步（与设定同一次调用，失败不影响设定，门槛/冷却/锁线拦截进反馈）、`【剧情驱动 · 本轮简报】`（在下一步剧情之后，1 主+可选 1 微痕）、手动总编剧「AI 策划」（`<plot_plan>` 预览→应用，保留作者设定的主角/推进权）、历史撤销与按楼层快照回退；全量 **26 支 1416 项 0 失败**（test-v2 §27 / test-ui-v2 5w）。详见 `_docs/需求-剧情驱动引擎.md` 与 `_docs/参考-剧情引擎插件吸收.md`。
- **2026-12-29（v6.2.1 引擎「新建事件」表单精简，dev 待验收）**：用户反馈新建事件 13 个字段全展开太重。核实 `plotSheetOk` 只校验标题、其余都有默认值（只是界面没表达）。落地纯呈现层折叠：首屏 5 项（标题* / 类型 / 事件主角 / 想法种子 / 后台真相）；协助方/推进权/阶段/时机/Next/台前切口/线索板/揭晓门槛收进「更多设置」`<details>` 默认收起（编辑悬念事件与类型改悬念自动展开）；底部新增「保存并让 AI 策划」（保存→总编剧→先预览再应用）。经验：**表单字段「全部 Optional 但都显性展开」等于让用户按必填心态度对待 —— 应把「真正必须现在填」的收窄到首屏、其余可折叠并写明默认值；折叠用 `<details>` 不删 DOM，`querySelector` 取值与既有测试零改动**。全量 **26 支 1423 项 0 失败**。
