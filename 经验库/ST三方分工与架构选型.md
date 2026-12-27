# ST 三方分工与架构选型

> 适用时机：动手开发任何需要跨轮持久状态、界面交互、打包分发或与其他扩展共存的 SillyTavern（ST）扩展前，先用本文确定边界与隔离方案。
> 权威口径：枚举与内部行为以 ST 官方源码（jsdelivr `@release`）及酒馆助手文档核对为准，标注可信度见 [README.md](./README.md)。

---

## 一、三方各自的合法领地

| 载体 | 能做什么 | 不能做什么 | 关键字段 |
|---|---|---|---|
| **世界书** | 注入**设定文本**给模型（世界观 / 规则 / 协议定义）；`key` 关键词触发；`constant` 常驻 | ❌ 不持有运行时状态（静态文本，每轮原样送） | `constant`、`key`、`position`、`depth`、`order`、`scanDepth`、`extensions.ignore_budget` |
| **正则** | 在**显示层 / prompt 层 / 用户输入层**做文本替换、删除或改写 | ❌ 无逻辑判断（无 `if`）、❌ 不持有状态、❌ 不能跨轮记忆 | `findRegex`、`replaceString`、`placement`、`markdownOnly`、`promptOnly`、`runOnEdit`、`minDepth`、`maxDepth` |
| **脚本** | 读写 `chatMetadata` 持有状态；监听事件；调 `setExtensionPrompt` 注入；挂载 UI | ❌ 不要重复世界书该做的静态设定/协议说明（浪费上下文） | `MESSAGE_RECEIVED` 等事件、`chatMetadata`、`setExtensionPrompt` |

**一句话记忆**：世界书管「是什么」，脚本管「现在怎样」，正则管「显示（或发送）成什么样」。

---

## 二、五种典型架构形态

根据「状态从哪来、给谁看」两个问题选型。

### 形态 1：纯世界书（无状态）
- 适用：纯设定类扩展（世界观、人物、规则），没有跨轮变化。
- 三件套：只有世界书。

### 形态 2：世界书 + 脚本（状态由脚本确定性推导）
- 适用：状态可由用户输入或系统事件确定性算出，无需模型输出记账（如好感度累计、时间推进、随机事件表）。
- 三件套：世界书（设定 + 告知「状态由外部提供」）+ 脚本（读事件 → 写 `chatMetadata` → 注入）。
- **注意**：删掉世界书里「要求模型输出区块」的段落，否则模型仍会吐出多余内容。

### 形态 3：世界书 + 脚本 + 正则（模型记账，最完整）
- 适用：状态需要模型**语义判断**产生（「这轮对话改变了什么事实」），无法靠代码穷举。
- 三件套：
  1. 世界书：设定 + 要求模型每轮末尾输出结构化区块（含格式示例）。
  2. 正则：藏起该区块（单勾 `markdownOnly:true` 仅藏显示保留 prompt，或双勾 `markdownOnly+promptOnly` 显示与历史提示词都藏——区别见第六节）。
  3. 脚本：`MESSAGE_RECEIVED` 抽取区块 → 写 `chatMetadata` → 下轮 `setExtensionPrompt` 注入。
- 代表：天地权能持久账本、世界基底（自动）`<world_edit>` 设定维护。

### 形态 4：世界书 + 脚本 + 自建 UI（人工记账）
- 适用：状态由用户手动维护，不信任模型自动记账（如手动规则台账）。
- 三件套：世界书（设定）+ 脚本（编辑面板 + 注入）。**正则可删**。
- **双轨共存**：若脚本遵守「有区块才更新、没区块就保留」，则天然兼容「形态 3（AI 记账）+ 形态 4（人工编辑纠错）」。

### 形态 5：ST 原生扩展 + 独立副 API 异步维护 + 四槽分流注入（v4.x，已实测）
- 适用：希望**主模型零输出协议负担**、专注正文叙事，同时维护结构化实体/状态/关系/秘密/编年史。
- 组成：ST 原生扩展（`manifest.json` + `index.js` + `style.css`）+ 发前本地多维打分（可选极速精筛）→ 4 槽 `setExtensionPrompt` 按权重分层注入 + 回合后副 API 异步提取 JSON 补丁 → 串行写入 + 治理分级。
- **代价与收益**：免除主模型吞格式、漏写记录和正则隐藏压力；代价是需要处理副 API 预填/拒答/非正文块剥离、开场白保护与异步并发写一致性（详见 [ST状态管理与协议设计.md](./ST状态管理与协议设计.md) §2.3 / §5.4）。

---

## 三、架构决策树

```text
需要跨轮持久状态吗？
├─ 不需要 → 形态 1（纯世界书）
└─ 需要
   ├─ 状态能由代码确定性推导吗？（用户输入/时间/事件）
   │  ├─ 能 → 形态 2（世界书 + 脚本）
   │  └─ 不能，需模型语义判断
   │     ├─ 允许独立后台副模型维护，解放主模型 → 形态 5（ST 原生扩展 + 副 API + 四槽注入）
   │     ├─ 信任主模型自动记账 → 形态 3（+ 正则藏区块）
   │     └─ 想人工维护 / 加纠错与编辑入口 → 形态 3 + 形态 4 叠加
```

---

## 四、选型高频误判

1. **误判「正则删了，世界书也整条删」**：正则只在形态 3 有用；但世界书仍需保留「机制存在 + 状态由外部提供」的说明段，删的只是「要求 AI 输出区块」与格式示例。
2. **误判「去掉 AI 输出，脚本必须重写」**：若脚本本来是「有区块就更新、无区块就保留」，去掉输出要求后脚本一行不用改，自动降级为形态 4。
3. **误判「世界书里用 `//` 写注释」**：ST 世界书有独立 `comment` 字段；正文里写 `//` 会被原样发给模型，`constant:true` 条目每轮都在烧上下文。
4. **误判「凭记忆填位置/枚举字段」**：例如 `regex_placement.AI_OUTPUT` 是 **2**（非旧版 4），`extension_prompt_types.IN_CHAT` 是 **1**（非 0），`world_info_position` 是 `before=0 / after=1 / ANTop=2 / atDepth=4`。改前必须核对官方源码。

---

## 五、「不碰 MVU」共存纪律

核心约束：**跳过 MVU，防止与自带 MVU 的角色卡冲突**。
1. 只用 ST 核心 API（`chatMetadata` + `eventSource` + `setExtensionPrompt`），不碰 `stat_data`。
2. 状态存在独立命名空间键（如 `tdqn_ledger` / `sjda_base` / `tsxt_*`）。
3. 注入统一走 `setExtensionPrompt`，不挤 MVU 变量注入链。
→ 结果：可叠加在任意自带 MVU 的卡上互不干扰。

---

## 六、正则的完整用法矩阵

已核 ST 官方源码（`engine.js`、`script.js` 与 `zh-cn.json`）：`placement` 枚举为 `USER_INPUT = 1`、`AI_OUTPUT = 2`、`WORLD_INFO = 5`、`REASONING = 6`（`MD_DISPLAY = 0` 已废弃）。

### 6.1 三种典型模式对比

| 模式 | `markdownOnly` | `promptOnly` | `placement` | 适用场景与关键语义 |
|---|---|---|---|---|
| **仅藏显示**（保留 prompt） | `true` | `false` | `[2]` | 模型需要参考历史输出区块以保持自洽（如天地权能账本） |
| **双勾隐身**（藏显示 + 藏历史 prompt） | `true` | `true` | `[2]` | **脚本消费后注入真值**（如 `<world_edit>`）；防止历史里残留旧区块诱使模型模仿或把已回滚内容误当当前事实。**必须同时开 `runOnEdit: true`** |
| **用户输入层变形** | `false`（写文件）或按需 | `true`（不写文件，仅发 prompt 时生效） | `[1]` | 如每字间插零宽空格 `&#8203;` 切开敏感词 |

> ⚠️ **双勾隐身的致命坑（已实测）**：如果两个 `only` **都不勾**，ST 会在「生成后写入」阶段（`script.js:6478`）直接把区块从 `mes` 里永久删掉，导致 `MESSAGE_RECEIVED` 脚本从此读不到，且没有任何报错！
> 对策：在脚本启动时做 `hideRegexState()` 自检并打印日志，检查正则是否「存在 / 未停用 / `markdownOnly && promptOnly` / `runOnEdit`」。

### 6.2 与其他表格类正则共存
若用户同时装有记忆表格插件（`</tableEdit>`），AI 有时会把 `<world_edit>` 紧接在 `</tableEdit>` 同行末尾。行首锚定正则可兼容为：
```regex
/(^[ \t]*|<\/tableEdit>[ \t]*)<world_edit>[\s\S]*?<\/world_edit>[ \t]*$/gm
```
替换为 `$1`（保留 `</tableEdit>` 本身，只擦掉 `<world_edit>`）。

### 6.3 用户输入层正则三条硬结论（已核 ST 源码）
1. **`replaceString` 会被 `substituteParams` 解码**（`engine.js:444`）：写字面实体 `&#8203;`（8 个字符），实际落进 `mes` 的是真 `U+200B`。比手粘不可见的真零宽字符稳得多（后者会在复制/编辑/导入导出中静默丢失）。
2. **`promptOnly` 只决定「要不要永久写进聊天文件」，不决定「新输入会不会被处理」**：两条路径（`sendMessageAsUser()` 即 `script.js:5875` 新输入、以及 `script.js:4503` 发送时重扫历史 `isPrompt:true`）都会生效。
3. **深度字段边界**：
   - 新输入走 `sendMessageAsUser()` 时不传 `depth`，引擎判断 `if (typeof depth === 'number')`（`engine.js:362`）直接跳过 → **`minDepth` / `maxDepth` 都伤不到新输入**。
   - **`minDepth` 绝不能设成 1**：新消息在下一轮正是 `depth = 0`，设 1 会出现「第一次被切，之后反而不切」的怪象；留空或设 `0` 即可。
   - `maxDepth` 只限制重扫历史消息（隐藏/系统消息不计入深度）。若已确认审核方只审新增 user turn 与模型输出（可用反证确认），设 `maxDepth` 只减运算、无额外风险；不要把已排除的「历史被审」当风险反复劝阻。
4. **字符类慎选**：`[\u4e00-\u9fa5A-Za-z0-9]` 会把英文单词逐字母切开、损伤英文理解；只写中文时去掉 `A-Za-z0-9`。

---

## 七、角色卡打包与作用域陷阱

把「世界书 + 脚本 + 正则」打成 V3 角色卡（JSON / PNG）方便一次分发与备份。装配位置：

| 源 | 卡内位置 |
|---|---|
| 世界书 | `data.character_book.entries` |
| 酒馆助手脚本 | `data.extensions.tavern_helper.scripts` |
| 正则 | `data.extensions.regex_scripts`（与独立正则文件同结构，可逐字复制） |

**核心陷阱：卡内三件套全是「角色绑定」，导入 ≠ 全局生效**（已回源核对）：

| 组件 | 卡内作用域 | 转全局路径 |
|---|---|---|
| 世界书 | `character_book`（**不会自动注入**） | 角色面板 `More → Import Card Lore` → 落成独立世界书并在世界书面板勾选启用 |
| 正则 | `SCOPED`（角色绑定） | 正则面板 → SCOPED 栏 → 勾选 → **移动到全局**（`#bulk_regex_move_to_global`） |
| 脚本 | 酒馆助手「角色脚本库」 | 复制脚本内容到**新建的全局脚本**（并加同名按钮） |

- **最反直觉的一点**：ST 的 `getCharacterLore()` 只读 `data.extensions.world` 与 `world_info.charLore[].extraBooks`，**完全不读 `character_book`**。只导卡不点「Import Card Lore」→ 面板能开，但 AI 收不到任何规则。
- **顶层 `position` 字符串只是兜底**：`convertCharacterBook()` 按 `entry.extensions?.position ?? (entry.position === 'before_char' ? 0 : 1)` 取值；手写卡时两处都写、以数字为准。
- **防双书同开**：转全局产生的新书别与旧同名/同内容书同时勾选，否则规则注入两遍。
- **手工构造 PNG 的静默越界坑**：写像素时单行 Buffer 必须用**行内偏移** `1 + x*3`，不能误用整块绝对偏移 `1 + y*(宽*3) + x*3`。Node `Buffer` 越界赋值会**静默忽略**（只有第一行有像素、其余全黑且不报错）。验证工具卡 PNG 必须做**逐像素抽验**，只验 `chara`/`ccv3` chunk 回读抓不到。
- **版本分离**：卡版本（`character_version`）与脚本内 `VERSION` 各走各的；打包说明文案里的脚本版本号应**从脚本源码正则提取**，禁止两处手写。

---

## 八、多插件共存与同系多版本隔离

### 8.1 与第三方插件共存的三坑（已实测）

共同根因：双方都在操作宿主共享资源，而宿主没给隔离机制。

1. **`replaceScriptButtons` 是「整份替换按钮表」，不是「移除自己」**
   - 正确做法：`getScriptButtons()` 读全表 → 只减去自己那一项 → 写回。
   - 三条纪律：① 列表里没有自己那一项则一次都不写（干净安装零副作用 + 自终止）；② 写回时别人的项（含 `visible:false`）原样保留；③ 仅在有替代入口（如魔棒菜单）时才移除兜底按钮。
2. **共享容器禁用通用 class「复用」**
   - 实战：`menu.querySelector('.extension_container')` 误命中了其他插件（如 `yuzuki-Memory`）的入口节点，按钮挂成其子节点后被对方 `pointerdown` 的 `event.preventDefault()` 吞掉 `click`，表现为「看得见、点不动」。
   - 正确做法：永远自建容器并使用专属 id（如 `#sjda-ext-menu-wrap`）。class 是分类，不是命名空间。
3. **宿主框架（Vue 等）托管节点会被重建，监听静默失效**
   - ST 的魔棒按钮/菜单可能被其他插件触发重建，挂在旧节点上的监听消失且无报错。
   - 正确做法：事件挂 `window` / `document` 级**捕获委托**（早于冒泡，挡住别人 `stopPropagation`）；**每次脚本执行都替换旧监听**，禁止用 `document.__xxxBound = true` 挡重绑（旧监听随旧 iframe 死亡后新实例又拒绝绑定，只能整页刷新）；入口判据改成「节点是否仍在容器里」而非「id 是否在 document 里」，游离节点直接重建。

### 8.2 同系多版本 / 多脚本「八面隔离清单」

同一套系统衍生出新版本或拆分多个协作脚本时，**任何一面退回旧值都会串数据或互覆盖**（对照《世界基底（自动）》实践）：

| # | 隔离面 | 示例（世界基底（自动） / 特殊系统 / 旧版世界基底） | 不隔离后果 |
|---|---|---|---|
| ① | `chatMetadata` 键 | `sjda_*` / `tsxt_*` / `sjdb_*` | 读写同一份聊天状态 |
| ② | `setExtensionPrompt` key | `sjda_base`, `sjda_before` / `tsxt_state`, `tsxt_dir` / `sjdb_*` | 同 key 是覆盖写，整段互相顶掉 |
| ③ | 全局存储键 | `sjda_templates`, `sjda_itemtpls`, `sjda_reltypes` / 无 / `sjdb_*` | 共用模板与配置互相污染 |
| ④ | DOM id / CSS 前缀 | `sjda-panel`, `.sjda-*` / `tsxt-panel`, `.tsxt-*` / `sjdb-*` | 面板与魔棒入口互相命中 |
| ⑤ | `window` 全局标记 | `__sjdaEntryHandler`, `__sjdaOpen` / `__tsxt*` / `__sjdb*` | 后加载实例摘掉前一个监听 |
| ⑥ | 注入 XML 包裹标签 | `<world_auto>`, `<setting_goal>`, `<world_edit_rule>` / `<special_system>`, `<director_note>` / `<world_base>` | 模型看到两份同名块 |
| ⑦ | 世界书 / 脚本名 `【】` 前缀 | `【世界基底（自动）】`（共用同一标签） / `【世界基底-扮演】` | 内置库「标签化」按 `【】` 数组相等成组开关 |
| ⑧ | 脚本稳定 id 种子 | `sjda-editor-v1` / `tsxt-panel-v1` / `sjdb-editor-v1` | 酒馆助手把新脚本认成旧条直接覆盖 |

### 8.3 跨脚本零耦合原则（v3.1 → v3.2 演进结论）
能通过单一脚本闭环完成的事，**不要设计跨脚本移交接口**。
《世界基底（自动）》v3.1 曾通过 `window.__sjdaApi` + `__tsxtAfterWorldEdit` 让特殊系统把「万能修改/绝对真理/强制共情/设定剥离」移交给世界基底写入；v3.2 实测发现最终落点都是设定条目，多一层常驻注入与跨脚本回调既增复杂度又容易在重生成/加载顺序下出问题，于是整体删除 4 项与联动接口，改由世界基底「设定方向 · 自动判断」直接完成，实现两脚本**零耦合**。

---

## 九、世界书工程化构建（分片源 + 构建器）

当世界书规则超过 2~3 条时，不要直接手改几百行转义后的单文件 JSON——拆成三层由构建脚本（如 `books/build.mjs`）生成：
- `books/skeleton.json`：书顶层元数据 + 每条条目元数据（`content` 留空，保留键顺序；**`extensions.ignore_budget: true` 写在此处**）。
- `books/entries.json`：`uid → { file }` 顺序映射。
- `books/frag/*.md`：纯粹的条目 Markdown 正文，可读、易 diff。
- **防 JSON 破坏与防漂移**：构建时自动把 CRLF 归一为 LF 写出产物；配套测试断言「每条产物正文 === 对应 `frag/*.md` 原文」。世界书中文正文统一用全角引号 `「」` / `“”`，避免 ASCII 双引号引发转义事故。

---

## 九之二、ST 原生第三方扩展形态（彻底不依赖酒馆助手）

当需要给用户「贴 GitHub 链接一键安装 + 零手工配置」体验时，可将三件套收拢为标准 ST 原生扩展（根目录 `manifest.json` + `index.js` + `style.css`）：

1. **避免脆弱相对导入**：第三方扩展在不同安装模式（单用户 `data/<user>/extensions` vs 全局 `/scripts/extensions/third-party`）下目录深度可能不同，入口应直接用 `SillyTavern.getContext()` 与基于 `import.meta.url` 的纯 ASCII 相对模块（如 `./ext/rules.js`）。
2. **规则内置走 ST 原生世界书引擎（严禁用 `setExtensionPrompt` 替代原世界书常驻规则，详见 [废案.md](./废案.md) §16，已实测）**：由构建脚本将 `books/frag/*.md` 编译为 ESM 数据模块；ST `>= 1.14.0` 通过官方 `WORLDINFO_ENTRIES_LOADED` 向 `data.globalLore` 纯内存注入（零磁盘文件、不占下拉框，精准保留 `worldInfoBefore` + `customDepthWI_1_0` 合并原位，且同时设 `ignoreBudget: true` 与 `extensions.ignore_budget: true`）；ST `< 1.14.0` 自动回退调用 World Info API 同步真实全局世界书；同时自动取消勾选未改动旧托管书并提醒冲突旧书防重复。
3. **区块四层隐藏（零全局正则，已实测通过：TauriTavern 2.5.1 / ST 1.19.1，2026-12-27）**：
   - **总览**：四层 = ① `generate_interceptor` 提示词层 → ② `messageFormatter` BEFORE_REGEX 钩子（渲染前）→ ③ TauriTavern ChatSurface 内容处理器（HTML 字符串阶段，交给运行时前）→ ④ 显示层就地清理兜底（含前端卡片绝不整条重绘）。上游 ST 没有 ③，靠 ①②④ 即可。
   - **提示词层**：在 `manifest.json` 注册 `generate_interceptor`。⚠️ **官方硬约束**：`chat` 数组里的消息对象是可变的，**绝不能原地改 `chat[i].mes`**，必须浅克隆替换 `chat[i] = { ...m, mes: cleaned }`，确保磁盘/内存中的原始 `ctx().chat` 完好无损供脚本消费与重放。
   - **显示层优先通道（ST 1.15+/1.18+）**：注册官方 `ctx().messageFormatter.addHook(fn, { stage: BEFORE_REGEX, order: EARLIEST })`，在 Showdown / `DOMPurify` 之前同步去块（零闪烁零竞态，不改 `chat[i].mes`；因无 `removeHook`，须按实例防重复注册并在回调内检查扩展激活/开关及 `!isUser && !isReasoning`）。
   - **显示层 DOM 兜底**：由于 `DOMPurify` 会剥离未知 `<world_edit>` 标签却保留内部纯文本设定行，DOM 判重绝不可只查 `!WE_OPEN_RE.test(el.textContent)`；必须维护**双指纹（源码哈希 + 渲染 DOM 哈希）+ 内部设定行探针**，配合 `eventSource.makeLast`（`CHARACTER_MESSAGE_RENDERED` / `MESSAGE_UPDATED`）与流式/生成结束延迟复核，并在未泄露时避免覆盖第三方记忆卡片等 DOM 节点（保留未闭合流式尾正则 `/(^[ \t]*|\n[ \t]*|<\/[A-Za-z0-9_-]+>[ \t]*)<world_edit>[\s\S]*$/i` 与 CSS `world_edit, custom-world_edit { display: none !important; }` 兜底）。
   - ⚠️ **隐藏要走「就地清理」，绝不能对含块楼整条重绘（v5.0.0 修，用户真机 TauriTavern）**：`el.innerHTML = messageFormatting(cleanMes)` 会冲掉第三方在渲染后对 DOM 做的后处理（正文美化把 ```html 代码块变 iframe）→ 症状是「**只要 AI 写了 `<world_edit>`（有设定方向时每轮必写），正文美化就失效、显示成 HTML 代码**」；且旧逻辑只在 `formatterHookedObj === c.messageFormatter` 时才跳过重绘（无钩子/对象换壳时 DOM 已干净也会重绘）。现逻辑：① `!hasLeakedWorldEditInDom`（不管有没有钩子）只记指纹不重绘；② 有泄漏先 `cleanLeakedWorldEditInDom` 就地删块文本/残留标签（须同时认 `</world_edit>` 闭标签字面——`WE_OPEN_RE` 不含 `/`，会留下 `</world_edit>` 残留；用 `WE_ANY_RE`）；混排文本节点（正文 + 块行同段）改为**只剪探针子串**不再回退重绘；③ **只要楼层 DOM 含 `iframe` / `.TH-render` / `.xiaobaix-iframe-wrapper` 就绝不整条重绘**（残留清不干净也只保卡片，`log` 留痕；防止拆掉酒馆助手 / 小白盒 iframe 卡片、或令 TauriTavern ChatSurface 的 runtime source 失联）。`messageFormatter` 钩子（BEFORE_REGEX）一律 `stripWorldEdit(mes, { streaming: true })`（完整块照删 + 漏写 `</world_edit>` 的尾部也删），`formatterHookedObj` 只在 `addHook` 成功后才记录，并在 APP_READY / CHAT_CHANGED / 首帧重试注册。测试：`test-extension` §5b（就地清保留 `data-mark` 卡片 / DOM 干净不重绘 / 混排剪探针不重绘 / 代码块内块行剪掉且保 TH-render / 清不干净时跳过重绘 / 诊断行 / 钩子删尾部）。
   - ⚠️ **不要自动往 `extensionSettings.regex` 插「Global 置顶隐藏正则」（v5.0.0 踩坑，已撤回）**：`dd87ff6` 曾自动在 Global 正则首位维护 `id='sjda-world-edit-hide'`（`markdownOnly`、`placement:[2]`、覆盖别名/全角），在用户环境 **TauriTavern 2.5.1（兼容基线 ST 1.19.1）** 真机出现「老楼层**美化闪烁 / 不停加载**」；回滚（`c883c6d`）+ 启动清理残留（`8204272`，只认自身 id/名称、不碰用户正则）后恢复。**结论**：隐藏保持「interceptor + messageFormatter 钩子 + ChatSurface 内容处理器 + 显示层就地清理（含前端卡片绝不重绘）」，**不写 ST 正则配置**；若要与预设美化抢先后，把删块正则放到**预设侧**（与预设美化同一处）。另：用户实机是 **TauriTavern**（社区原生 app：上游 ST 前端 + Tauri v2/Rust 宿主层，版本 2.5.1 / 兼容基线 1.19.1），渲染/事件/API 行为不能默认等同于原版 ST 浏览器；记忆增强表格（st-memory-enhancement）源码也**不碰 ST 正则**（只读 `mes` 解析 `<tableEdit>`）。
   - 🧩 **TauriTavern 的 ChatSurface 事实与内容处理器（v5.0.0 修 + 2026-12-27 真机确认；源码核实 2.5.1 / ST 1.19.1）**：TauriTavern 把消息正文交给 **ChatSurface**（`window.__TAURITAVERN__.api.chatSurface`，`docs/API/ChatSurface.md`）：内容准备（`contentPreparation`：`formatMessageContent` → 注册的 content processors → 缓存 HTML 字符串）→ `prepareContent`（酒馆助手 `js-slash-runner/message-runtime` 等在**detached** `.mes_text` 上把前端 `<pre>` 包进 `.TH-render` 并 claim）→ 提交 DOM → runtime admission 在视口内**异步**挂 iframe。由此得出三条硬规则：**(a)** 不要指望「渲染后改 DOM」不影响卡片——重绘会令 claimed `pre`/wrapper 失联，可能 fault 整个有界 epoch（之后所有楼层都不再渲染 iframe）；**(b)** 最优注入点是 `manifest.hooks.chatSurface`（TauriTavern 启动时在首次投影前调用并等待；需真实命名导出、**绝不可抛错**否则拒绝 ChatSurface 启动）：`api.registerContentProcessor({ id, async prepare(ctx, renderBase) { return cleanDisplayHtml(await renderBase(), ctx.message.mes); } })` 在 HTML 字符串阶段剪块，运行时根本看不到 `<world_edit>`，也无需事后改 DOM（上游 ST 忽略该 hook；`registerContentProcessor` 必须在首次投影前调用，激活晚了会 throw，要 catch 忽略）；**(c)** 内容处理器只用于最终内容，流式中间内容仍走 `messageFormatter` BEFORE_REGEX 钩子（`script.js` 的 `prepareMessageFormatting` 对所有非 system 消息都会 `runStage('beforeRegex')`）。另：用户手机端无法开控制台 → 在扩展设置抽屉加一行「隐藏诊断」（钩子已挂?/命中次数/是否 TauriTavern 托管/最近楼层 泄漏·动作），真机排查靠它。
4. **生命周期清理**：在 `manifest.json` 声明 `hooks`（`activate` / `enable` / `disable` / `delete` / `chatSurface`）并兼容无 hook 自动启动（幂等守卫）；热停用时清掉所有注入槽、魔棒菜单、设置抽屉、定时器与 `window`/`document` 事件监听。
5. **私有仓库安装**：ST 扩展安装本质是后台 `git clone`；私有仓库可通过仅限该仓 `Contents: Read-only` 的 Fine-grained PAT URL 自用安装，或手动 `git clone` 至 `data/<user>/extensions/third-party/<name>`。
6. **复用 ST 连接配置与主预设的官方接口（已验证（静态），核对 ST `st-context.js` / `preset-manager.js`）**：
   - 连接复用：`ConnectionManagerRequestService.sendRequest(profileId, messages, maxTokens, { includePreset: false })` — 后台结构化 JSON 提取必须传 **`includePreset: false`**，防止文风/思维链预设污染输出；可支持用户可选覆盖模型名。
   - 主预设直读（零复制粘贴 JSON）：调用 `ctx.getPresetManager('openai')` 的 `getSelectedPresetName()`、`getPresetList('openai')`（注意 **`preset_names` 可能是数组或 `{ name: index }` 对象**）、`getCompletionPresetByName(name)`，并兜底内存 `ctx.chatCompletionSettings`（`oai_settings`）。默认自动过滤 `marker: true` 与文风/CoT 段，仅提取声明/破限段，并提供「保留全部非占位段落」开关。
7. **固定核心语义分类 + 同义词归一 + 禁副 API 自由建类（已实测）**：
   - 放任 AI 自由建类必然分裂出「人物/角色」「物品/器物」等重复分类；通用主体统一用「角色」（涵括人物、宠物、伙伴），内置同义词表自动归并，自动提取禁止自造新分类。
   - 关系图谱与导演出场微调严格按固定语义角色过滤，排除地点、世界规则和历史。

---

## 十、三件套交付检查与已知缺陷模式

### 交付清单
- [ ] 世界书：`constant` 条目无烧上下文废话，骨架/铁律条目的 `extensions.ignore_budget` 为 `true`。
- [ ] 世界书：要求模型输出区块的条目格式示例完整；动态/每轮变化的部分放注入块、静态表留世界书。
- [ ] 脚本：状态只写独立 `chatMetadata` 键，不碰 MVU 的 `stat_data`。
- [ ] 脚本：注入使用 `setExtensionPrompt`，`position`/`depth` 有明确理由，空内容传 `''` 占位清槽。
- [ ] 正则：核对 `placement` 与 `markdownOnly`/`promptOnly`/`runOnEdit` 组合，启动日志自检正则状态。
- [ ] 脚本：提供卸载清理 `teardown()`，禁用/卸载时清空 `setExtensionPrompt` 与定时器。

### 已知缺陷模式速查

| 缺陷模式 | 典型表现 | 修法方向 |
|---|---|---|
| 空区块清账本 | 模型输出空区块后历史全没 | 三态返回值，空串保留原状态 |
| swipe / 删楼不回滚 | 被删/换掉楼层的事实仍残留 | 监听 `MESSAGE_SWIPED` / `MESSAGE_DELETED` / `MESSAGE_EDITED` 重建（见 [ST状态管理与协议设计.md](./ST状态管理与协议设计.md)） |
| 关键词条目不触发 | 名词很久前提过不再激活 | 显式设 `scanDepth` 或脚本自管触发分流+粘性 |
| 标签写错/翻译导致静默跳过 | 模型输出 `<世界编辑>`，状态不变无提示 | 别名兜底 + 失败进反馈/toast 警告（安全方向保留旧值） |
| 正则双不勾吃掉区块 | AI 明明写了区块，脚本读不到 | 双勾 `markdownOnly + promptOnly` + `runOnEdit:true` + 启动自检 |
| 卸载残留 | 禁用脚本后注入仍在 | `pagehide` / `teardown()` 清 `setExtensionPrompt` |
| 账本无限堆积 | 元数据随轮次膨胀 | 全量快照 / `basis+patches` + 上限与去重 |
