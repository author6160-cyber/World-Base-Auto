# 世界基底（自动）v4.4.5

> **SillyTavern 原生模块化扩展 · 零酒馆助手（Tavern Helper）依赖 · 副 API 双槽驱动 · 静默底色四槽调度 · 自适应扩容与极简工作台**
> 完整架构与需求设计见 [`_docs/方案-v4.0架构与需求设计.md`](_docs/方案-v4.0架构与需求设计.md)，实战沉淀见 [`经验库/README.md`](经验库/README.md)。

## 核心特性

1. **主 API 彻底解耦（零 `<world_edit>`）与 `v3.2` 静默底色纪律**
   - 正文生成不再输出更新标签，让主模型 100% 专注文风与演绎，不拖慢首字与生成速度。
   - 内置核心规则完整继承 `v3.2.0` 的「基底即事实」「是本来如此，不是刚刚变动」「静默底色，绝非本轮必提清单（严禁顺嘴提一嘴）」「关系正反读法示例」以及「`<special_system>` / `<director_note>` 作者级最高优先级与防破戏约束」。
   - 统一使用 `wb4_*` 命名空间，与旧版 `sjda_*` / `tsxt_*` 及第三方变量彻底隔离；保留历史聊天中旧版 `<world_edit>` 标签的浅克隆拦截剥离与 CSS 隐藏兜底（不原地修改原始 `chat[i].mes`）。
2. **严格双槽副 API + 全量分层上下文 + 模型感知自适应上限**
   - 仅保留 **`primary`**（提取 / 归档 / 工坊 / 开局拆解 / 批量定案）与可选 **`selector`**（回合前选条，默认 `sharePrimary: true` 复用主槽）。
   - 同时支持 SillyTavern Connection Manager Profile（`st_profile`）与独立 OpenAI 兼容端点（`custom_openai`），兼容推理模型无 `temperature` 参数约束。
   - 后台提取自动携带**只读近期历史窗口**（硬声明禁止从历史重复提取旧事件）、**全量精简名录**以及本轮关联的 **1 跳设定全文与既有关系网**，避免跨楼层失忆与重复建条。
   - `max_tokens` **留空即自动**：按模型族设定默认上限（常规模型 `8192` / 推理模型 `16384`）；遇 `MAX_TOKENS` / `length` 截断自动逐级扩容重试（不误判拒答）；遇 HTTP-400 上限错误自动降档；会话级自适应下限封顶 `32768`。
3. **四槽动静分流注入 + 防硬塞调度 + 单边关系去重**
   - **`wb4_rules_top`（`IN_PROMPT d0`）**：高度稳定的常驻核心规则与世界法则，利好 Prompt Cache。
   - **`wb4_canon_mid`（`BEFORE_PROMPT d0`）**：低权重后台背景（归档章节、近期事件、非在场/1 跳 `L1` 实体、活跃伏笔、设定方向、`L0` 名录），附静默表头；已解决/废弃线索在未提及时不主动注入。
   - **`wb4_scene_d1`（`IN_CHAT d1`）**：仅放当前场景、前台活跃核心实体（在场 / 钉选 / `alwaysOn` / 主角 / 直接点名，附**同对多关系聚合、单边去重与悬空过滤**）、仅限前台相关的 `<secret_boundaries>` 信息差红线，以及 `<special_system>` 包裹的 `<god_mode>` / `<god_mode_off>`（2 轮收尾冷却）。
   - **`wb4_director_d0`（`IN_CHAT d0`）**：一次性最高权重 `<director_note>`（`oneShotAlive` 生命周期，回复落地不删，支持反复重新生成重试）。
   - 完整挂载 `GENERATION_AFTER_COMMANDS`、`MESSAGE_SENT`、`MESSAGE_RECEIVED`、`GENERATION_ENDED` **无条件**刷新注入与冷却清理（即使后台自动整理关闭或跳过当前轮也不滞后）。
4. **四层防拒答体系 + 直连酒馆主预设**
   - 中立虚构数据库语义框架与最小单轮上下文；
   - 可插拔 Wrapper 预设（`triggerMode: 'on_refusal' | 'always' | 'off'`，默认 `'on_refusal'`），支持**直接使用酒馆当前主预设（自动跟随）**、一键读取主预设或粘贴 JSON 提取；
   - 修复 Assistant Prefill 空响应拼接与多行换行保留（编辑框使用 `<textarea>`）；
   - 显式 `RefusalDetector`（区分拒答与 `MAX_TOKENS` 截断）；所有异步入口统一配备可关闭的**页内持久错误条**与直挂 `document.body` 的顶层 Toast，绝不静默丢错。
5. **渐进披露提取、批量定案、事件溯源与回收站**
   - 坚持**渐进披露**：初登场人物/事物只记录正文已露事实，不强求补全完整履历；每楼层最多产出 **1 条** `AI 提问待确认`；待确认队列支持**多条提问单次 AI 合并定案**，以及「回答并入库 / 让 AI 帮我定 / 记为待解伏笔 / 先不管」四出路。
   - 静态设定（`canon`）与动态状态（`state`）分离，内置认知隔离字段（`visibility: 'secret' / knownBy`）。低风险变动（含同对反向等价关系更新）自动落库，高风险操作拦截至待确认队列。
   - 指纹锚定（`hash|swipe_id|len`）事件溯源，删楼 / swipe / 编辑时精确回滚；提供可逆安全快照、**已删除条目回收站一键恢复（含连带存活关系）**，以及备份 JSON **幂等合并导入（四重判重、按需建分类） / 覆盖导入**。
6. **极简 8 标签工作台、全局模板库（Persona 自动挂载）与静默 HUD**
   - 暗色优先双主题（Dark / Light / Auto），桌面分组侧栏与移动端 `<960px` 固定 5 格底栏 + 4 格「更多」抽屉（采用 `#sheld.getBoundingClientRect().bottom -> --wb4-h` 高度跟随）。
   - 8 个主标签：**总览（集成快捷导演与上帝模式）/ 世界档案 / 关系图谱（角色·势力·器物三视角）/ 编年史 / 待审与时光机 / 设定工坊 / 模板库 / 设置（调度预览收拢在高级与诊断）**。
   - 全局模板库支持 **Persona 1 对 1 自动挂载**、无聊天独立模板编辑模式与局部条目片段库。
   - 聊天楼层微胶囊默认静默（仅异常或待确认时提示），最小权限降低游玩干扰。
7. **可选只读 MVU 桥接**
   - 默认关闭（`mvuReadOnlyBridge: false`），开启后仅作只读参考，绝不写入 `stat_data`。

## 快速安装

本仓库根部即 SillyTavern 原生扩展（`manifest.json` + `index.js` + `style.css` + `src/`），**无需酒馆助手、全局世界书或全局正则**：

- **公开仓库**：在酒馆「扩展 → 安装扩展」填入：
  `https://github.com/author6160-cyber/World-Base-Auto.git`
- **私有仓库 / 手动安装**：`git clone` 到 `data/<用户名>/extensions/third-party/World-Base-Auto`，刷新酒馆页面即可。

## 与旧版 v3.2.0 共存与回退

- **八面隔离，互不干扰**：`v4.4.5` 全量使用 `wb4_*` 命名空间，不会修改或删除旧版 `sjda_*` / `tsxt_*` 聊天数据（自 `v4.2` 起已移除旧版数据自动迁移弹窗与 UI，避免频繁打扰）。
- **防重复注入提醒**：安装 `v4.4.5` 后，请取消勾选旧的全局世界书（`【世界基底（自动）】` / `【特殊系统】` / `世界基底-自动-世界书`）并停用旧版酒馆助手脚本或旧正则；若检测到旧世界书仍处于启用状态，ST 扩展设置抽屉顶部会自动给出黄色提醒。
- **新聊天快速起档**：可通过「模板库」（或挂载到 Persona 自动带入）、「AI 设定工坊 → 开局一键拆解」，或在「设置」中使用「合并导入 JSON / 覆盖导入 JSON」导入 v4 备份。
- **回退旧版 v3.2.0**：`v3.2.0` 完整快照已永久归档在 Git Tag `v3.2.0` 与分支 `legacy/v3.2`，如需切回旧版：
  ```bash
  git checkout v3.2.0
  # 或
  git checkout legacy/v3.2
  ```

## 副 API 配置与防拒答指引

1. 打开工作台「设置」：
   - **后台自动整理（`primary` 槽）**：选择 ST Connection Manager Profile，或配置独立 OpenAI 兼容接口（Base URL / API Key / Model）。`max_tokens` 留空即可自动适配常规（`8192`）/ 推理（`16384`）模型并在截断时自动扩容。
   - **发送前辅助挑选（`selector` 槽，可选）**：收纳在「高级与诊断」内，默认关闭；开启后默认勾选「共用主力模型」，如需低延迟精筛可绑定轻量模型。
2. **防拒答重试与预设包装**：
   - 默认模式 `on_refusal`：仅在检测到拒答/安全拦截时自动挂载 Wrapper 重试 1 次；
   - 支持「直接使用酒馆当前主预设（自动跟随）」或「直接读取当前主预设」，也可粘贴外部预设 JSON 提取破限段。

## 仓库结构

```text
World-Base-Auto/
├── manifest.json              # ST 原生扩展清单（v4.4.5，generate_interceptor: worldBaseV4Interceptor）
├── index.js                   # ST 原生扩展入口与生命周期钩子（activate / onEnable / onDisable / onDelete）
├── style.css                  # 样式入口（导入 src/ui/theme.css?v=4.4.5 + 旧 <world_edit> 隐藏兜底）
├── src/
│   ├── core/                  # 常量、Schema、校验器、持久化 Store（含回收站恢复）、事件溯源、模板库与幂等合并
│   ├── director/              # 单轮导演指令（oneShotAlive）、<special_system> 上帝模式与 2 轮收尾冷却
│   ├── scheduler/             # 多维评分、图谱扩展、LOD 硬预算、关系聚合去重渲染器、只读 MVU 桥、4 槽注入
│   ├── subapi/                # 双槽客户端（自适应扩容）、Wrapper 预设、拒答检测、提示词、选条器、提取器、工坊
│   ├── ui/                    # DOM/工具、弹窗、静默 HUD 微胶囊/悬浮球、主壳、主题样式、8 主标签 + 预览视图
│   └── runtime/app.js         # 运行时总控与事件装配（含全事件无条件刷新与旧世界书检测）
├── _test/v4/                  # 8 个零依赖 Node ESM 单元测试 + e2e-browser.py 双视口 Playwright E2E
├── _docs/                     # 设计方案与测试样例（含样例-东北纺织厂1998.json、样例-模板库.json）
├── 经验库/                    # ST 架构、协议、提示词与重构方法论沉淀（9 篇）
├── .agents/skills/            # 精选 SillyTavern 开发与校验 Skills
└── agent/                     # 辅助脚本与校验模板
```

## 开发与校验

所有单元测试均为零依赖纯 Node ESM（Node 22+）：

```bash
# 运行全部 v4 单元测试（8 个文件，80 项用例）
for f in _test/v4/test-*.mjs; do echo "=== $f ==="; node "$f" || exit 1; done

# 运行真实浏览器桌面（1280×800）+ 移动（390×844）全链路 E2E
python3 _test/v4/e2e-browser.py

# 校验 ST 扩展清单与导出钩子
node .agents/skills/sillytavern-extension-dev/scripts/validate-extension-manifest.mjs --root .

# 语法检查
node --check index.js && find src -name '*.js' -exec node --check {} +
```
