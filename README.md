# 世界基底（自动）v4.0.0

> **SillyTavern 原生模块化扩展 · 零酒馆助手（Tavern Helper）依赖 · 副 API 双槽驱动 · 三档 LOD 硬预算调度 · 四层防拒答体系**
> 完整架构与需求设计见 [`_docs/方案-v4.0架构与需求设计.md`](_docs/方案-v4.0架构与需求设计.md)。

## 核心特性

1. **主 API 彻底解耦（零 `<world_edit>`）**
   - 正文生成不再输出更新标签，避免拖慢主回复速度与破坏文风。
   - 统一使用 `wb4_*` 命名空间，与旧版 `sjda_*` / `tsxt_*` 及第三方变量彻底隔离。
   - 保留历史聊天中旧版 `<world_edit>` 标签的浅克隆拦截剥离与 CSS 隐藏兜底（不原地修改原始 `chat[i].mes`）。
2. **严格双槽副 API 架构**
   - 仅保留 **`primary`**（提取 / 归档 / 工坊 / 开局拆解）与可选 **`selector`**（回合前选条，默认 `sharePrimary: true` 复用主槽）。
   - 同时支持 SillyTavern Connection Manager Profile（`st_profile`）与独立 OpenAI 兼容端点（`custom_openai`），并兼容 Claude 4.7+/推理模型无 `temperature` 参数约束。
3. **双模精细化 LOD 调度与 4 槽 Prompt Cache 注入**
   - **Mode A（默认，零额外延迟）**：本地多维评分（在场实体 > 正文提及/别名 > 1–2 跳图谱扩展 > 上轮 `predictedNextIds` 预热 > 轮次热度衰减）。
   - **Mode B（可选）**：回合前 `selector` 基于紧凑 L0 目录选条，内置超时熔断（默认 `3000ms`）自动回退本地模式。
   - **三档 LOD 硬预算（`L2` / `L1` / `L0`）** 与 **4 槽注入**（`wb4_rules_top`、`wb4_canon_mid`、`wb4_scene_d1`、`wb4_director_d0`），尽量稳定前缀以利缓存命中。
4. **四层防拒答体系**
   - 中立虚构数据库语义框架与最小单轮上下文；
   - 可插拔 Wrapper 预设（`triggerMode: 'on_refusal' | 'always' | 'off'`，默认 `'on_refusal'`），支持 Assistant Prefill 续写拼接、Gemini 5 类安全阈值设置，以及从 ST 预设 JSON 一键提取破限段落；
   - 显式 `RefusalDetector`（API 过滤状态、HTTP 安全错误、空响应、中英文拒答特征 + 合法 JSON 保护防误判）；
   - 自动附带 Wrapper 重试 1 次，若二次拒答则保持状态不变并在楼层微胶囊标记 `refused`，支持重试、跳过、10 秒速记与批量补采。
5. **事件溯源时光机与治理队列**
   - 静态设定（`canon`）与动态状态（`state`）分离，内置认知隔离字段（`visibility: 'secret' / knownBy`）。
   - 低风险变动自动落库；高风险操作（`DELETE`、`LOCKED`、`WORLD_RULE`、`CORE_CANON_REWRITE`、`MAJOR_REL_CHANGE`、`AMBIGUOUS_TARGET`、`CONFLICT`、`AI_QUESTION`）拦截至待审裁决队列。
   - 指纹锚定（`hash|swipe_id|len`）事件溯源，在删楼、重生成/滑动、编辑消息时精确回滚，支持单步撤销、楼层回退与滚动压缩。
6. **双端自适应 9 视图工作台 & 非侵入 HUD**
   - 暗色优先双主题（Dark / Light / Auto），桌面三栏布局与移动端 `<960px` 单列适配（采用 `#sheld.getBoundingClientRect().bottom -> --wb4-h` 高度跟随）。
   - 9 个视图：**仪表盘 / 世界档案 / 关系图谱（原生 SVG）/ 编年史 / 待审与时光机 / 透视镜与调度沙盒 / 工坊与设定方向 / 导演干预 / 设置**。
   - 非侵入聊天楼层微胶囊 + 可折叠悬浮球 + 魔棒菜单 + ST 扩展设置抽屉；关闭/卸载时彻底清理所有监听器与 `ResizeObserver`。
7. **可选只读 MVU 桥接**
   - 默认关闭（`mvuReadOnlyBridge: false`），开启后仅作只读参考，绝不写入 `stat_data`。

## 快速安装

本仓库根部即 SillyTavern 原生扩展（`manifest.json` + `index.js` + `style.css` + `src/`），**无需酒馆助手、全局世界书或全局正则**：

- **公开仓库**：在酒馆「扩展 → 安装扩展」填入：
  `https://github.com/author6160-cyber/World-Base-Auto.git`
- **私有仓库 / 手动安装**：`git clone` 到 `data/<用户名>/extensions/third-party/World-Base-Auto`，刷新酒馆页面即可。

## 从 v3.2.0 无损升级与旧版归档

- **无损迁移**：升级后在工作台「仪表盘」或「设置」中点击一键迁移旧版聊天数据，可自动读取 `sjda_*` / `tsxt_*` 键并转换为 v4 状态。**原始 `sjda_*` / `tsxt_*` 键永久保留，不会被删除。**
- **历史 `<world_edit>` 兼容**：旧版聊天中的 `<world_edit>` 区块会在提示词拦截器中浅克隆剥离，并在显示层隐藏。
- **建议动作**：安装 v4.0.0 后，请取消勾选旧的全局世界书（`【世界基底（自动）】` / `【特殊系统】`）并停用旧版酒馆助手脚本或旧正则，以免重复注入。
- **回退旧版 v3.2.0**：v3.2.0 完整快照已永久归档在 Git Tag `v3.2.0` 与分支 `legacy/v3.2`，如需使用旧版可直接切回：
  ```bash
  git checkout v3.2.0
  # 或
  git checkout legacy/v3.2
  ```

## 副 API 配置与防拒答指引

1. 打开工作台「设置」：
   - **`primary` 槽**：选择 ST Connection Manager Profile，或配置独立 OpenAI 兼容接口（Base URL / API Key / Model）。
   - **`selector` 槽（可选）**：默认勾选「复用主槽（`sharePrimary`）」；如需开启 Mode B 回合前选条，建议绑定低延迟轻量模型。
2. **Wrapper 防拒答预设**：
   - 默认模式 `on_refusal`：仅在检测到拒答/安全拦截时自动挂载 Wrapper 重试 1 次；
   - 可选 `always`（每次附加）或 `off`（关闭）；
   - 支持直接导入 ST 预设 JSON，自动提取破限段落并过滤无关格式标记。

## 仓库结构

```text
World-Base-Auto/
├── manifest.json              # ST 原生扩展清单（v4.0.0，generate_interceptor: worldBaseV4Interceptor）
├── index.js                   # ST 原生扩展入口与生命周期钩子（activate / onEnable / onDisable / onDelete）
├── style.css                  # 样式入口（导入 src/ui/theme.css + 旧 <world_edit> 隐藏兜底）
├── src/
│   ├── core/                  # 常量、Schema、校验器、持久化 Store、事件溯源、v3 迁移器
│   ├── director/              # 单轮导演指令（oneShotAlive）、上帝模式、场景覆写
│   ├── scheduler/             # 多维评分、图谱扩展、LOD 硬预算、渲染器、只读 MVU 桥、4 槽注入
│   ├── subapi/                # 双槽客户端、Wrapper 预设、拒答检测、提示词、选条器、提取器、工坊
│   ├── ui/                    # DOM/工具、模态框、HUD 微胶囊/悬浮球、主壳、主题样式、9 个视图
│   └── runtime/app.js         # 运行时总控与事件装配
├── _test/v4/                  # 零依赖 Node ESM 单元测试套件（8 个文件）
├── _docs/                     # 设计方案与迁移测试样例（含样例-东北纺织厂1998.json、样例-模板库.json）
├── 经验库/                    # ST 架构、协议与测试方法论参考
├── .agents/skills/            # 精选 SillyTavern 开发与校验 Skills
└── agent/                     # 辅助脚本与校验模板
```

## 开发与校验

所有测试均为零依赖纯 Node ESM（Node 22+）：

```bash
# 运行全部 v4 测试套件
for f in _test/v4/test-*.mjs; do echo "=== $f ==="; node "$f" || exit 1; done

# 校验 ST 扩展清单与导出钩子
node .agents/skills/sillytavern-extension-dev/scripts/validate-extension-manifest.mjs --root .

# 语法检查
node --check index.js && find src -name '*.js' -exec node --check {} +
```
