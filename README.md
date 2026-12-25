# 世界基底（自动）v5.0.2

> **SillyTavern 原生模块化扩展 · 主 API `<world_edit>` 日常维护 + v4 结构化底座 · 双模式 AI 设定工坊（主 API 默认 / 独立副 API 可选） · 零酒馆助手依赖**
> 完整架构与演进复盘见 [`经验库/README.md`](经验库/README.md)。

## 核心特性

1. **主 API 主导日常维护（回归 `v3.2.0` `<world_edit>` 行协议，零额外调用）**
   - 日常对话由主 API 在整条回复绝对最末输出 `<world_edit>` 行协议（`+` 新增 / `~` 局部追加与改写 / `-` 删除 / `=` 关系 / `?` 提问 / `!` 设定方向达成），并原生支持 **`+ 编年史｜...`**（兼容 `事件` / `大事记` / `时间线`）、**`+ / ~ 伏笔｜...`**（兼容 `线索` / `任务` / `谜团`；均不占实体新增额度，每轮各上限 2 条），以及完整角色状态字段（**`位置` / `状态` / `伤势` / `情绪` / `装束` / `持物` / `获得` / `失去`** 与题材专属 `stateFieldsSchema` 字段自动映射）。
   - **贴身 `IN_CHAT d0` 强顺从提示（v5.0.2）**：将精炼的 `<world_edit_rule>`（含动态题材字段名、可照抄 `<world_edit>` 示例，以及活跃 `<setting_goal>` 的逐条行动清单与「只写在正文里不算落实设定」警示）移至最靠近生成的 `wb4_director_d0`（`IN_CHAT d0`），对抗中文预设结尾状态栏/折叠块对 `<world_edit>` 的覆盖。
   - **双层无损隐藏**：显示层仅改写 `.mes_text`（含流式尾巴剥离与包裹 `<world_edit>` 的代码围栏清理），提示词层通过 `generate_interceptor` 浅克隆去块，**绝不原地修改 `ctx.chat[i].mes`**。
   - **解析容错与机械治理**：兼容全角符号、竖线族、括号分类前缀、反引号包裹行、Markdown 列表前缀及省略分类的 `~`/`-` 简写，`+` 撞同分类同名自动转为更新且不占新增额度；每轮最多处理 8 行（默认新增上限 1 条，存在活跃设定方向时放宽至 3 条）。未锁定非规则 `+`/`~`/`=`/`!` 自动写入；锁定目标、`-` 删除、世界规则、歧义目标、超额/格式错误行与 `?` 提问进入「待确认」（拦截行独立卡片支持**修改行并重试**，不混入 AI 提问合并栏）。
   - 支持 **空开局（方案 A）**：开启 `mainApiAutoEdit` 时，即使 0 条目仍注入核心规则、静态 `<world_edit>` 协议与贴身 `<world_edit_rule>`；关闭后空世界严格零注入。
2. **反硬塞 + 反性格矫枉过正（v5.0.0 重点修复）**
   - 保留 `v3.2.0`「基底即事实」「是本来如此，不是刚刚变动」「静默底色，绝非本轮必提清单（严禁顺嘴提一嘴）」「关系正反读法示例」以及「`<special_system>` / `<director_note>` 作者级最高优先级与防破戏约束」。
   - **修复性格/情绪矫枉过正（纸片人/木头人）**：将**客观事实**（身份、能力、关系、位置、伤势）与**活人性格/本轮起手情绪**严格分离——明确「第 2 条只管设定本身是什么样，管不着人如何真实反应」，第 4 条写明情绪仅代表本轮起手状态，第 6 条与贴身 `IN_CHAT d1` 锚点明令**严禁性格矫枉过正**：遭遇侮辱、挑衅、背叛或触及底线时，冷静/温柔角色也必须有真实的愤怒、刺痛、难堪、反击或破防，性格只决定反应阈值与表达方式。
3. **四槽动静分流注入 + 事件溯源精准回滚（v5.0.2 加固）**
   - **`wb4_rules_top`（`IN_PROMPT d0`）**：极低变动（核心规则 + 静态 `<world_edit>` 协议 + 常驻世界规则），利好 Prompt Cache。
   - **`wb4_canon_mid`（`BEFORE_PROMPT d0`）**：低权重后台背景（归档章节、近期事件、非在场/1 跳 `L1` 实体、活跃伏笔、三形态 `<setting_goal>` 与 6000 字全文上下文、`L0` 名录）。
   - **`wb4_scene_d1`（`IN_CHAT d1`）**：前台核心实体（在场 / 钉选 / `alwaysOn` / 主角 / 直接点名，同对多关系聚合与单边去重）、前台相关 `<secret_boundaries>` 及 `<special_system>` 上帝模式（2 轮收尾冷却；不再注入 `<scene_now>`）。
   - **`wb4_director_d0`（`IN_CHAT d0`）**：最高权重贴身尾部——一次性 `<director_note>`（`oneShotAlive` 生命周期，支持反复重新生成重试）+ 贴身 `<world_edit_rule>`（写入提醒、动态字段、设定方向行动清单与示例）。
   - 完整挂载 `GENERATION_AFTER_COMMANDS`、`MESSAGE_SENT`、`MESSAGE_RECEIVED`、`MESSAGE_SWIPED`、`MESSAGE_EDITED`、`MESSAGE_DELETED`、`GENERATION_ENDED`：支持 **swipe A↔B 即时重解析**、**编辑补全截断标签后自动修复并重放后续楼层**、**重新生成前精准回滚且保留导演锚点**；新增 `basisFloorKey` 精确基线锚定（设定方向增改独立走 `commitGoalState`，绝不推进基线或清空补丁）、`GENERATION_ENDED` 未消费楼层幂等兜底，以及总览页四态透明诊断（检测到未读取 `<world_edit>` 时显示「读取本楼写入」）。
4. **双模式 AI 设定工坊（主 API 默认 / 独立副 API 可选）**
   - **主 API 模式（默认，零配置）**：工坊立即生成、开局一键拆解、待确认提问 AI 代定与编年史归档直接走官方 `generateRaw()`，内置 `isGenerating` 检测与 `workshopMainApiBusy` 重入锁，防止干扰主聊天回滚或一次性指令。
   - **独立副 API 模式（可选）**：保留 `primary` 独立连接（支持 ST Connection Manager Profile 或 OpenAI 兼容接口）、模型感知自适应 `max_tokens`（常规 `8192` / 推理 `16384`，截断自动扩容封顶 `32768`，HTTP-400 自动降档）、Wrapper 预设（实时跟随酒馆主预设 / 一键读取 / 粘贴 JSON 提取）与四层防拒答检测。
   - 移除已淘汰的日常每轮异步提取器、前置 AI 精筛器、手动补扫、单楼重扫、快速便签、只读 MVU 桥与常驻楼层微胶囊。
5. **三形态设定方向、全局模板库与回收站**
   - 支持 **建设新条目（`build`，带 `已新增 X/Y 条` 衍生进度）**、**修改指定条目（`modify`）**、**自动判断（`auto`）** 三种设定方向，自动达标后停注。
   - 全局模板库支持 **Persona 1 对 1 自动挂载**、无聊天独立模板编辑模式与局部条目片段库；备份 JSON 支持**幂等合并导入 / 覆盖导入**。
   - 档案页角色状态栏自动隐藏与固定项重复的空 `location`/`holding` 字段；待确认采纳 AI 删除条目时自动连带存活关系移入回收站，可在「历史回溯」一键恢复。
6. **4+4 移动端优先工作台与精简 HUD**
   - 暗色优先双主题（Dark / Light / Auto）；桌面端 2 组 8 项侧栏，移动端（`<960px`）底栏固定 5 格（**总览 / 档案 / 图谱 / 工坊 / 更多**），低频入口（**待确认 / 编年史 / 模板 / 设置**）收纳于「更多」抽屉，采用 `#sheld.getBoundingClientRect().bottom -> --wb4-h` 高度跟随。
   - 移除楼层微胶囊，仅保留可拖拽悬浮球（有待确认时显示数量角标，上一轮 `<world_edit>` 疑似截断时显示 `⚠` 提醒）。

## 版本对比：v3.2.0 vs v4.4.5 vs v5.0.2

| 维度 | v3.2.0（原生旧版） | v4.4.5（副 API 版） | v5.0.2（当前版本） |
|---|---|---|---|
| 短期正文质量 | 良好（主 API 同源维护），但无防木头人反制 | 较易受副 API「盲猜意图」与硬塞/性格僵化影响 | **最佳**：主 API 同源 `<world_edit>` + 静默底色 + 反性格矫枉过正 |
| 长期正文逻辑 | 较好（行协议 + 事件溯源），UI/关系/模板较简陋 | 强（关系网、秘密隔离、回收站、模板），但存在双脑割裂与漏扫问题 | **最强**：继承 v4 完整数据底座 + `d0` 强顺从写入 + 完整状态字段与精准重放 |
| 成本与延迟 | 零额外调用，仅尾部多几行 `<world_edit>` | 每轮额外调用副 API，需维护补扫/重试/微胶囊 | **最低**：日常零额外调用，工坊默认复用主 API（可按需切独立副 API） |
| 结论 | 理念正确但底座老旧 | 底座优秀但日常副 API 是天然短板 | **已全面替代 v3.2.0 与 v4.4.5** |

## 快速安装

本仓库根部即 SillyTavern 原生扩展（`manifest.json` + `index.js` + `style.css` + `src/`），**无需酒馆助手、全局世界书或全局正则**：

- **公开仓库**：在酒馆「扩展 → 安装扩展」填入：
  `https://github.com/author6160-cyber/World-Base-Auto.git`
- **私有仓库 / 手动安装**：`git clone` 到 `data/<用户名>/extensions/third-party/World-Base-Auto`，刷新酒馆页面即可。

## 存储兼容性与旧版共处

- **100% 兼容 `wb4_*`**：保留全部 `wb4_*` 聊天/全局键名、四槽注入 ID 与主要 DOM ID，从 v4.x 升级无需迁移数据。
- **与旧版 v3.2.0 隔离**：与旧版 `sjda_*` / `tsxt_*` 彻底隔离；安装后请停用旧版全局世界书（`【世界基底（自动）】` / `【特殊系统】` / `世界基底-自动-世界书`）与旧正则（检测启用时抽屉顶部自动黄条提醒）。
- **回退旧版 v3.2.0**：完整快照永久保存在 Git Tag `v3.2.0` 与分支 `legacy/v3.2`。

## 仓库结构

```text
World-Base-Auto/
├── manifest.json              # ST 原生扩展清单（v5.0.2，generate_interceptor: worldBaseV4Interceptor）
├── index.js                   # ST 原生扩展入口与生命周期钩子（activate / onEnable / onDisable / onDelete）
├── style.css                  # 样式入口（导入 src/ui/theme.css?v=5.0.2 + <world_edit> 隐藏兜底）
├── src/
│   ├── core/                  # 常量、Schema、world-edit 行协议引擎、校验器、Store、事件溯源、模板库
│   ├── director/              # 单轮导演指令（oneShotAlive）、<special_system> 上帝模式与 2 轮收尾冷却
│   ├── scheduler/             # 多维评分、图谱扩展、LOD 硬预算、反硬塞/反僵化渲染器、4 槽注入
│   ├── subapi/                # 主 API generateRaw 适配器、可选副 API 客户端、Wrapper 预设、拒答检测、工坊提示词
│   ├── ui/                    # DOM/工具、弹窗、精简悬浮球 HUD、4+4 双端主壳、主题样式、视图模块
│   └── runtime/               # app.js 运行时总控 + display-hide.js <world_edit> 显示层无损隐藏
├── _test/v4/                  # 9 个零依赖 Node ESM 单元测试 + e2e-browser.py 双视口 Playwright E2E
├── _docs/                     # 设计方案与测试样例（含样例-东北纺织厂1998.json、样例-模板库.json）
├── 经验库/                    # ST 架构、协议、提示词与重构方法论沉淀（9 篇）
├── .agents/skills/            # 精选 SillyTavern 开发与校验 Skills
└── agent/                     # 辅助脚本与校验模板
```

## 开发与校验

所有单元测试均为零依赖纯 Node ESM（Node 22+）：

```bash
# 运行全部 v5 单元测试（9 个文件）
set -e
for f in test-entry test-core test-event-sourcing test-world-edit test-scheduler test-subapi test-director test-templates test-ui-runtime; do
  echo "=== $f ==="
  node "_test/v4/${f}.mjs"
done

# 运行真实浏览器桌面（1280×800）+ 移动（390×844）全链路 E2E
python3 _test/v4/e2e-browser.py

# 校验 ST 扩展清单与导出钩子
node .agents/skills/sillytavern-extension-dev/scripts/validate-extension-manifest.mjs --root .

# 语法检查
node --check index.js && find src -name '*.js' -exec node --check {} +
```
