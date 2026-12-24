/**
 * 「世界基底（自动）」工具卡 · 打包器
 * ------------------------------------------------------------------
 * 把三份源文件装进一张可导入的角色卡（JSON + PNG）：
 *   ① 世界基底-自动-世界书.json → data.character_book
 *   ② 世界基底-自动-设定编辑器脚本.js   → data.extensions.tavern_helper.scripts
 *   ③ 世界基底-自动-卡内正则.json  → data.extensions.regex_scripts
 *
 * 与「剧情指令」工具卡同一套做法（那边已验证过一版），差异只有两处：
 *   · 世界书只有一本（v2.22.0 起上帝版封存，只留这 3 条）
 *   · 卡面换青色系、条状改成「地基」式层叠，便于在角色列表里一眼区分
 *   · 正则 **1 条** —— 藏 <world_edit> 区块。
 *     `世界基底-自动-卡内正则.json` 里就这一条。
 *
 * 依据（回源核过，不凭记忆）：
 *   - 卡内世界书 entry 字段与 position 双轨：A2 §4.2 / §4.3 / §4.4
 *   - 正则字段结构：A2 §7.1（regex_scripts 是 ST 官方字段，作用域 SCOPED）
 *   - 酒馆助手脚本结构：A2 §8（tavern_helper.scripts）
 *   - PNG：chara(V2) 与 ccv3(V3) 两个 tEXt chunk，位置在 IEND 之前（A2 §5.1）
 *   - 顶层与 data 层字段必须双写（A2 §11.1）
 *
 * 三条实测结论（沿用剧情指令那边的记录，别再重踩）：
 *   1. ⚠️ 卡内 character_book **不会自动参与提示词注入**。ST 的 world-info.js
 *      `getCharacterLore()` 只读 `data.extensions.world` 与 `world_info.charLore[].extraBooks`，
 *      **完全不读 character_book**。必须点一次「Import Card Lore」才会落成真实世界书文件。
 *   2. 卡内正则作用域是 SCOPED（角色绑定），需手动「移动到全局」。
 *   3. 卡内脚本落在酒馆助手的「角色脚本库」，转全局需手动复制。
 *
 * 无第三方依赖：PNG 由 Node 内置 zlib 手工构造，tEXt chunk 手工拼装并回读校验。
 *
 * 用法（在本目录下）：
 *   node build-card.mjs
 * 产物：../世界基底-自动-工具卡.json|.png（内嵌 世界基底-自动-设定编辑器脚本.js）
 *       ⚠️ 上帝版已整体封存（见 ../_archive/上帝版/），本打包器只出扮演版一张卡。
 * 深度校验另见 test-card.mjs。
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';

const 本目录 = dirname(fileURLToPath(import.meta.url));
const 基底目录 = join(本目录, '..');
// v2.14.0 起只有一本世界书，就在本目录下（旧的无约束版/完整版二分已废）
const 读源 = (绝对路径, 说明) => {
  if (!existsSync(绝对路径)) throw new Error(`源文件不存在：${说明} → ${绝对路径}`);
  return readFileSync(绝对路径, 'utf8');
};

/* ================================================================== *
 * 0. 卡的身份（会显示在角色列表里）
 * ================================================================== */

/* ================================================================== *
 * 0.0 身份（v2.22.0：上帝版整体封存，只剩扮演版一张卡）
 *     用法：node build-card.mjs
 *     世界书由 books/build.mjs 从片段源生成，脚本由 script/build-scripts.mjs 生成。
 * ================================================================== */
const 变体配置 = {
  卡名: '世界基底（自动）（工具卡）',
  标签: '扮演版 + 特殊系统',
  世界书名: '【世界基底（自动）】',
  /* v3.1.0：两个脚本分开（各自一套 window / 面板 / 注入槽），共用同一本世界书 + 同一份设定存储。
   * 两个脚本名都带同一个【世界基底（自动）】标签（内置库「标签化」按数组完全相等匹配）。 */
  脚本们: [
    { 源: '世界基底-自动-设定编辑器脚本.js', 名: '【世界基底（自动）】编辑器', id种子: 'sjda-editor-v1',
      info: '世界基底（自动）面板：增删改设定（含触发词/粘性轮数）、按聊天存储、每轮按触发分流注入；AI 在正文末尾 <world_edit> 记录设定变化。按钮名「编辑世界基底（自动）」。',
      按钮: [{ name: '编辑世界基底（自动）', visible: true }] },
    { 源: '特殊系统-面板脚本.js', 名: '【世界基底（自动）】特殊系统', id种子: 'tsxt-panel-v1',
      info: '特殊系统面板：导演指令（一次性注入 IN_CHAT d0；不分模式、不代发消息；生成后保留可重新生成重试，发下一条消息后自动撤）+ 上帝模式。按钮名「编辑特殊系统」。',
      按钮: [{ name: '编辑特殊系统', visible: true }] },
  ],
  书: '世界基底-自动-世界书.json',
  出: '世界基底-自动-工具卡',
  配色: null,                                   // 青色系（沿用）
};

const 卡名 = 变体配置.卡名;

/* 两个版本号各走各的，别再混：
 *   · 卡版本 = character_version，卡片内容变了就升（内嵌脚本 / 世界书 / 说明）。
 *   · 脚本版本 = 脚本里的 VERSION，**面板标题旁显示的是这个**。
 * ⚠️ 说明文本必须引用**脚本**版本，且从脚本里提取，不许手写 —— 两处手写迟早又对不上。 */
const 版本 = '2.1.4';
const 脚本们配置 = 变体配置.脚本们.map((s) => {
  const 正文 = 读源(join(基底目录, s.源), s.源);
  const 版 = (正文.match(/const VERSION\s*=\s*'([\d.]+)'/) || [])[1];
  if (!版) throw new Error(s.源 + ' 里找不到 VERSION —— 自检说明会写错版本，先修脚本再打包');
  return { ...s, 正文: 正文, 版本: 版 };
});
const 脚本版本 = 脚本们配置[0].版本;
const 特殊系统版本 = 脚本们配置[1].版本;

/** 世界书名 = 点「Import Card Lore」后落成的世界书文件名
 *  ⚠️ 本套标签是 `【世界基底（自动）】` —— 世界书与两个脚本名都带同一个标签（标签化按数组完全相等匹配）。
 *  没装标签化也没有副作用：`【】` 只是名字的一部分。 */
const 世界书名 = 变体配置.世界书名;

const 角色描述 = [
  '（工具卡 · 不用于扮演）',
  '',
  '这张卡本身不是角色。它的用途是：把「世界基底（自动）+ 特殊系统」这一层（**共用 1 本世界书 + 2 个脚本 + 1 条隐藏正则**）一次装进你的酒馆。',
  '',
  '「世界基底（自动）」= 给这个世界打的**底色**（设定即事实；设定方向支持 建设 / 修改 / 自动判断）；',
  '「特殊系统」= 导演指令（一次性注入）+ 上帝模式。两个脚本相互独立，各点各的按钮。',
  '',
  '导入后请按「创作者备注」里的步骤，把它转成全局，然后这张卡就可以从角色列表删掉了。',
].join('\n');

const 首消息 = [
  '这张卡是**工具卡**，不是用来聊天的。',
  '',
  '请打开 **创作者备注（Creator\'s Notes）**，按里面的步骤把它转成全局：',
  '1. 世界书 —— 点一次「Import Card Lore」（1 本 · 5 条常驻：世界基底 3 + 特殊系统 2）',
  '2. 正则 —— 在正则面板把这 1 条 SCOPED 正则「移动到全局」（藏 <world_edit> 区块）',
  '3. 脚本 —— 把 2 个角色脚本复制成全局脚本：编辑器（编辑世界基底（自动））+ 特殊系统（编辑特殊系统）',
  '',
  '做完这三步，把它们从这张卡上摘下来，这张卡就能删了。',
].join('\n');

/** 创作者备注 —— 不进提示词，是本卡最重要的一块 */
const 创作者备注 = [
  '【这是什么】',
  'v3.2.0：**共用 1 本世界书 + 2 个脚本**（脚本分开、互不依赖）——',
  '· 世界基底（自动）脚本：给世界打的**底色**（设定即事实；AI 只能在正文末尾的 <world_edit> 里记录设定变化）；',
  '  面板 4 页：设定 / 设定方向 / 反馈 / 注入。',
  '· 特殊系统脚本：导演指令（一次性注入，不分模式、不代发消息）+ 上帝模式。',
  '  原「万能修改 / 绝对真理 / 强制共情 / 设定剥离」已删除 —— 它们都能用世界基底的「设定方向 · 自动判断」直接写进设定',
  '  （带触发词 / 粘性，不再常驻注入），不再需要特殊系统这一层移交。',
  '',
  '本版能力（世界基底）：',
  '· **触发分流**：每条设定可填「触发词」。留空 = 常驻（每轮都注入）；填了 = 只在最近几条消息出现该词、',
  '  或还在「粘性轮数」内时才注入。',
  '· **人物关系**：选两个人 + 一个称谓 → 自动生成一条「关系行」跟着条目注入；同一对可多条（合并成一行）。',
  '· **两种模板**：基础模板（整套设定，可绑 <user>，新聊天自动带入）/ 条目模板（片段，只合并不覆盖）。都存 ST 全局。',
  '· **主 API 记录**：AI 在正文末尾输出 <world_edit>，按行协议记录设定变化',
  '  （+ 新增 / ~ 整段改写 / - 删除 / = 关系 / # 分类 / ? 提问 / ! 设定方向达成）；四条闸门：新增默认 1 条/轮、',
  '  有设定方向时 3 条；锁定条目不可改删；每轮 ≤6 行；删除进回收站；写 + 撞同名自动按修改处理。',
  '· **设定方向页（v3.2.0）**：三类 —— 建设（要新增几条，按新增数算进度）/ 修改（指定目标条目）/',
  '  **自动判断**（只写要求，AI 自己看现有条目决定 ~ 改写还是 + 新建）。',
  '  · 条数够 / 目标条目被 ~ 改写 → 自动标记已达成；自动判断类满足后写 ! 设定方向｜原文｜达成 自动标记。',
  '  · 注入 <setting_goal> 时附带「相关现有条目全文」（目标条目 / 目标分类下所有条目，超过 70 字也完整）——',
  '    AI 不必依赖触发词是否命中就能读到完整正文；~ 是整段替换，提示它保留仍成立的内容不要写丢。',
  '  · 有方向在跟踪时 <world_edit_rule> 明说「即使正文没有变化也必须写 <world_edit>」；空设定也注入规则。',
  '· **反馈页 = AI 提问箱**：被挡下的记录可重试 / 重扫；AI 用 ? 行提问，你裁决。',
  '',
  '本版能力（特殊系统）：',
  '· **导演指令**：一句话 = 下一轮必须发生的**剧情锚点**（一次性；只走注入，不代发你的消息；不是全文提纲）——',
  '  指令涉及的人 / 对白要**完整演出（双方有来有往）**，其余环境、旁人反应与后续由 AI **自由发挥、正常延展写足**，',
  '  不得只把指令扩写成一小段；不是 <user> 的台词；只约束走向，不替你写台词行动。',
  '  · **不删、可重试**：回复落地后指令**不删除**，面板显示「已生效 · 可重新生成重试」；不满意就直接点重新生成 / 继续，',
  '    每次重试都会带上它；直到你发出下一条消息才自动清除（也可点取消）。',
  '· **上帝模式**：<user> 想要的结果必成、无不良后果；但人不捧着他；关闭后 2 轮明确纠偏。',
  '· 旧功能怎么替代：万能修改 / 绝对真理 → 设定方向「自动判断」写一句要求（如「世界规则：所有人到午夜忘记名字」）；',
  '  强制共情 → 自动判断「把『林晚』改成：对 <user> 情感被强制为爱慕」；设定剥离 → 修改「把『林晚』改成：能力/身份/记忆被剥夺，打回白板」。',
  '',
  '【装完先自检（30 秒，强烈建议）】',
  '点「编辑世界基底（自动）」→ 标题旁应显示 **v' + 脚本版本 + '**；',
  '点「编辑特殊系统」→ 标题旁应显示 **v' + 特殊系统版本 + '**；',
  '→ 世界基底「注入」页：原文里应有 <world_auto>（有设定方向时还会带 <setting_goal> 与相关现有条目全文）+ <world_edit_rule>。',
  '→ 去「日志查看器」搜 [世界基底（自动）] / [特殊系统] 可看加载日志。',
  '',
  'ℹ️ 本卡带的是**合并世界书**：1 本 5 条常驻（遵守法则 / 最高铁律 / 写入协议 + 特殊系统遵守法则 / 子块语义）。',
  '   若你之前装过旧的【世界基底（自动）】或【特殊系统】世界书，请先禁用或删掉旧的，否则同名规则会重复注入。',
  '',
  '【装完以后怎么转成全局】',
  '',
  '① 世界书（必须点一次，否则不生效）',
  '   ⚠️ 卡内世界书【不会自动注入】。ST 只认「已导出的世界书文件」，不认卡里的 character_book。',
  '   - 导入本卡时若弹出「This character has an embedded World/Lorebook. Would you like to import it now?」→ 点确认。',
  '   - 没弹 → 选中本卡，打开角色面板右下角的「More...」菜单 → 点「Import Card Lore」。',
  '   - 结果：世界书列表里出现一本叫「' + 世界书名 + '」的书（5 条），并自动绑定到本卡。',
  '   - 要「全局生效」：打开世界书面板，在顶部那个世界书下拉里选中「' + 世界书名 + '」（可多选）。',
  '   ⚠️ 如果你之前已经导入过一份同名的全局世界书（或旧的【特殊系统】那本），会变成两本内容相同的书，请只启用一本；',
  '     两本同时启用会重复注入（白烧 token）。',
  '',
  '② 正则（1 条：隐藏 <world_edit> 区块 —— 只有世界基底需要）',
  '   - 到正则面板把这 1 条 SCOPED 正则「移动到全局」。',
  '',
  '③ 脚本（2 个：世界基底编辑器 + 特殊系统面板 —— 脚本分开、互不依赖）',
  '   - 打开酒馆助手 → 脚本库 → 角色脚本区，找到「【世界基底（自动）】编辑器」与「【世界基底（自动）】特殊系统」。',
  '   - 做法：各新建一个**全局脚本**，把内容整段复制过去；并给它们加上同名按钮「编辑世界基底（自动）」/「编辑特殊系统」。',
  '',
  '【⚠️ 先决定你要哪种用法，再照 ①②③ 做】',
  '',
  'A. 想对所有聊天都生效',
  '   就按 ①②③ 把世界书、正则和 2 个脚本转成全局。',
  '   代价：以后要手动关掉它们（或配合内置库「标签化」）。',
  '',
  'B. 几套换着玩，希望「换套」只动一处',
  '   正则和脚本别转全局，留在卡内（正则 Scoped / 脚本放角色脚本区）；',
  '   世界书点一次 Import Card Lore 后也留在角色里。这样切角色卡就等于切套。',
  '   - 若还想让它们跟着「世界书面板里选中哪本」自动开关：',
  '     去酒馆助手 → 脚本库 → 内置库，添加「标签化」。本套世界书与两个脚本名字都带【世界基底（自动）】，',
  '     它会按当前世界书名里的【…】自动开关对应的正则和脚本。',
  '     ⚠️ 它管不到世界书本身（世界书仍要你自己选）；没装也没副作用，只是要手动开关。',
  '',
  '【做完这三步之后】',
  '- 把世界书 / 正则 / 2 个脚本都转成全局后，这套东西对所有角色、所有聊天都生效。',
  '- 这时本卡就没用了，可以从角色列表删掉（删卡不会删掉已经转出去的全局世界书 / 正则 / 脚本）。',
  '',
  '【一张卡能带走什么】',
  '- 本卡可当备份与分享用：把 .png 或 .json 给别人，对方导入后照上面三步即可装好。',
  '- 卡里内嵌的就是源文件本身，逐字一致（由 test-card.mjs 守住）。',
].join('\n');

/* ================================================================== *
 * 1. 世界书：独立世界书格式 → 卡内 character_book 条目
 *    依据 A2 §4.2 / §4.3 / §4.4
 * ================================================================== */

const 世界书源 = JSON.parse(读源(join(基底目录, 变体配置.书), '世界书'));

/**
 * A2 §4.3：顶层字符串只有 before_char / after_char 两个合法值，
 * 且 ST 读取时**优先用 extensions.position 数字**（源码 convertCharacterBook：
 *   position: entry.extensions?.position ?? (entry.position === 'before_char' ? 0 : 1)
 * ）—— 字符串只在数字缺失时兜底。
 * A2 §11.3 施工规范：atDepth（数字 4）这类高级位置的兼容值统一写 before_char。
 */
const 位置字符串 = (数字) => (Number(数字) === 0 || Number(数字) === 4 ? 'before_char' : 'after_char');

function 造条目扩展(条) {
  return {
    position: Number(条.position ?? 0),
    exclude_recursion: Boolean(条.excludeRecursion ?? false),
    display_index: 条.displayIndex ?? 0,
    probability: 条.probability ?? 100,
    useProbability: 条.useProbability ?? true,
    depth: 条.depth ?? 4,
    selectiveLogic: 条.selectiveLogic ?? 0,
    outlet_name: 条.outletName ?? '',
    group: 条.group ?? '',
    group_override: Boolean(条.groupOverride ?? false),
    group_weight: 条.groupWeight ?? 100,
    prevent_recursion: Boolean(条.preventRecursion ?? false),
    delay_until_recursion: Boolean(条.delayUntilRecursion ?? false),
    scan_depth: 条.scanDepth ?? null,
    match_whole_words: 条.matchWholeWords ?? null,
    use_group_scoring: 条.useGroupScoring ?? null,
    case_sensitive: 条.caseSensitive ?? null,
    automation_id: 条.automationId ?? '',
    role: Number(条.role ?? 0),
    vectorized: false,
    sticky: 条.sticky ?? 0,
    cooldown: 条.cooldown ?? 0,
    delay: 条.delay ?? 0,
    match_persona_description: Boolean(条.matchPersonaDescription ?? false),
    match_character_description: Boolean(条.matchCharacterDescription ?? false),
    match_character_personality: Boolean(条.matchCharacterPersonality ?? false),
    match_character_depth_prompt: Boolean(条.matchCharacterDepthPrompt ?? false),
    match_scenario: Boolean(条.matchScenario ?? false),
    match_creator_notes: Boolean(条.matchCreatorNotes ?? false),
    triggers: 条.triggers ?? [],
    ignore_budget: Boolean(条.ignoreBudget ?? false),
    cfSortKey: Number(条.order ?? 0),
  };
}

const 世界书条目 = Object.values(世界书源.entries).map((条) => ({
  id: Number(条.uid),
  keys: Array.isArray(条.key) ? 条.key : [],
  secondary_keys: Array.isArray(条.keysecondary) ? 条.keysecondary : [],
  comment: 条.comment ?? '',
  content: 条.content,
  constant: Boolean(条.constant),
  selective: Boolean(条.selective ?? (条.keysecondary && 条.keysecondary.length)),
  insertion_order: Number(条.order ?? 100),
  enabled: !条.disable,
  position: 位置字符串(条.position ?? 0),
  use_regex: Boolean(条.use_regex ?? false),
  extensions: 造条目扩展(条),
}));

/* ================================================================== *
 * 2. 正则：卡内 regex_scripts 与独立正则文件同结构，逐字复制（A2 §7.1）
 * ================================================================== */

const 正则脚本 = JSON.parse(读源(join(基底目录, '世界基底-自动-卡内正则.json'), '隐藏正则'));
if (!Array.isArray(正则脚本)) throw new Error('正则文件应是数组');

const 卡内正则 = 正则脚本.map((规则, i) => ({
  id: 规则.id || `sjda-regex-${i}`,
  scriptName: 规则.scriptName,
  findRegex: 规则.findRegex,
  replaceString: 规则.replaceString ?? '',
  trimStrings: 规则.trimStrings ?? [],
  placement: 规则.placement,
  disabled: Boolean(规则.disabled),
  markdownOnly: Boolean(规则.markdownOnly),
  promptOnly: Boolean(规则.promptOnly),
  runOnEdit: Boolean(规则.runOnEdit),
  substituteRegex: Number(规则.substituteRegex ?? 0),
  minDepth: 规则.minDepth ?? null,
  maxDepth: 规则.maxDepth ?? null,
}));

/* ================================================================== *
 * 3. 脚本：酒馆助手 Script 结构（A2 §8）
 * ================================================================== */

/* v2.18.0：脚本也分叉了 —— 来源是**同一份源**（script/编辑器.src.js）经
 * `script/build-scripts.mjs` 生成的两份产物（扮演 / 上帝）。
 * 所以这里只按变体取产物，不手写两份代码。 */
/* 脚本正文已在文件开头读过（那里要用它提取 VERSION 填「装完自检」）—— 不重复读。 */

const 助手脚本 = 脚本们配置.map((s) => ({
  type: 'script',
  enabled: true,
  name: s.名,
  id: stableId(s.id种子),
  content: s.正文,
  info: s.info,
  button: { enabled: true, buttons: s.按钮 },
  data: {},
  export_with: { data: false, button: true },
}));

/** 由名称派生稳定 id（两次打包一致，不用 uuid 依赖） */
function stableId(文本) {
  let h = 0x811c9dc5;
  for (let i = 0; i < 文本.length; i += 1) {
    h ^= 文本.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const x = h.toString(16).padStart(8, '0');
  return `${x}-${x.slice(0, 4)}-4${x.slice(1, 4)}-a${x.slice(0, 3)}-${x}${x.slice(0, 4)}`;
}

/* ================================================================== *
 * 4. 装配 V3 角色卡（顶层与 data 层双写）
 * ================================================================== */

const 顶层字段 = {
  name: 卡名,
  description: 角色描述,
  personality: '',
  scenario: '',
  first_mes: 首消息,
  mes_example: '',
  creatorcomment: 创作者备注,
  avatar: 'none',
  talkativeness: '0.5',
  fav: false,
  tags: ['工具卡', '世界基底（自动）', '设定', '酒馆助手', '全局'],
};

const data层 = {
  name: 卡名,
  description: 角色描述,
  personality: '',
  scenario: '',
  first_mes: 首消息,
  mes_example: '',
  creator_notes: 创作者备注,
  system_prompt: '',
  post_history_instructions: '',
  tags: 顶层字段.tags,
  creator: '',
  character_version: 版本,
  alternate_greetings: [],
  group_only_greetings: [],
  character_book: {
    name: 世界书名,
    description: '世界基底（自动）+ 特殊系统（共用一本 · 5 条常驻）：遵守法则 / 最高铁律 / 写入协议 / 特殊系统遵守法则 / 子块语义。',
    // V2 校验要求 character_book 必须有 extensions
    extensions: {},
    entries: 世界书条目,
  },
  extensions: {
    talkativeness: '0.5',
    fav: false,
    world: '',
    depth_prompt: { prompt: '', depth: 4, role: 'system' },
    regex_scripts: 卡内正则,
    tavern_helper: {
      scripts: 助手脚本,
      variables: {},
    },
  },
};

const 角色卡 = {
  ...顶层字段,
  spec: 'chara_card_v3',
  spec_version: '3.0',
  create_date: '2026-12-21',
  data: data层,
};

/* ================================================================== *
 * 5. PNG 构造（零依赖）
 * ================================================================== */

const CRC表 = (() => {
  const 表 = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    表[n] = c >>> 0;
  }
  return 表;
})();

function crc32(缓冲) {
  let c = 0xffffffff;
  for (let i = 0; i < 缓冲.length; i += 1) c = CRC表[(c ^ 缓冲[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function 造块(类型, 数据) {
  const 长度 = Buffer.alloc(4);
  长度.writeUInt32BE(数据.length, 0);
  const 类型缓冲 = Buffer.from(类型, 'latin1');
  const 校验 = Buffer.alloc(4);
  校验.writeUInt32BE(crc32(Buffer.concat([类型缓冲, 数据])), 0);
  return Buffer.concat([长度, 类型缓冲, 数据, 校验]);
}

function 造文本块(关键字, 文本) {
  return 造块('tEXt', Buffer.concat([
    Buffer.from(关键字, 'latin1'),
    Buffer.from([0]),
    Buffer.from(文本, 'utf8'),
  ]));
}

/** 400×600 卡面：深青→墨绿渐变，中央三条「地基」式层叠条（下宽上窄），四周细边框。
 *  与「剧情指令」工具卡同构但换色改形 —— 在角色列表里一眼能区分。 */
const 默认配色 = {
  顶色: [16, 34, 36], 底色: [32, 58, 58],
  条: [
    { y: 246, w: 212, c: [96, 200, 178] },
    { y: 284, w: 170, c: [78, 176, 156] },
    { y: 322, w: 132, c: [62, 150, 134] },
  ],
};
function 造底图(宽 = 400, 高 = 600, 配色 = 默认配色) {
  const 顶色 = 配色.顶色;
  const 底色 = 配色.底色;
  const 条 = 配色.条;
  const 条高 = 8;
  const 边距 = 26;

  const 行数组 = [];
  for (let y = 0; y < 高; y += 1) {
    const 行 = Buffer.alloc(1 + 宽 * 3);
    行[0] = 0; // filter: none
    const t = y / (高 - 1);
    for (let x = 0; x < 宽; x += 1) {
      let r = 顶色[0] + (底色[0] - 顶色[0]) * t;
      let g = 顶色[1] + (底色[1] - 顶色[1]) * t;
      let b = 顶色[2] + (底色[2] - 顶色[2]) * t;

      // 暗角：越靠边越暗
      const dx = Math.abs(x - 宽 / 2) / (宽 / 2);
      const dy = Math.abs(y - 高 / 2) / (高 / 2);
      const 暗角 = 1 - 0.30 * Math.max(dx, dy) ** 2;
      r *= 暗角; g *= 暗角; b *= 暗角;

      // 细边框
      if (x === 边距 || x === 宽 - 1 - 边距 || y === 边距 || y === 高 - 1 - 边距) {
        r += 26; g += 30; b += 28;
      }

      // 三条「地基」条
      for (const s of 条) {
        if (y >= s.y && y < s.y + 条高 && Math.abs(x - 宽 / 2) < s.w / 2) {
          r = s.c[0]; g = s.c[1]; b = s.c[2];
        }
      }

      // ⚠️ 这里用的是**行内**偏移。若误写成绝对偏移 1 + y*(宽*3) + x*3，
      //    在 y>0 时会越界，而 Buffer 越界赋值是**静默忽略**的 ——
      //    结果只有第一行有像素、其余全黑，且不报任何错。（同类打包器真实踩过）
      const p = 1 + x * 3;
      行[p] = Math.max(0, Math.min(255, Math.round(r)));
      行[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
      行[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }
    行数组.push(行);
  }

  const IHDR = Buffer.alloc(13);
  IHDR.writeUInt32BE(宽, 0);
  IHDR.writeUInt32BE(高, 4);
  IHDR[8] = 8;   // bit depth
  IHDR[9] = 2;   // color type: truecolor RGB
  IHDR[10] = 0;  // compression
  IHDR[11] = 0;  // filter
  IHDR[12] = 0;  // interlace

  return {
    签名: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    IHDR: 造块('IHDR', IHDR),
    IDAT: 造块('IDAT', deflateSync(Buffer.concat(行数组), { level: 9 })),
    IEND: 造块('IEND', Buffer.alloc(0)),
  };
}

function 造带卡片的PNG(卡片对象) {
  const 文本 = JSON.stringify(卡片对象);
  const base64 = Buffer.from(文本, 'utf8').toString('base64');
  const V3对象 = { ...卡片对象, spec: 'chara_card_v3', spec_version: '3.0' };
  const base64V3 = Buffer.from(JSON.stringify(V3对象), 'utf8').toString('base64');

  const { 签名, IHDR, IDAT, IEND } = 造底图(400, 600, 变体配置.配色 || 默认配色);
  // chara(V2) 与 ccv3(V3) 两个 chunk 都在 IEND 之前
  return Buffer.concat([
    签名,
    IHDR,
    造文本块('chara', base64),
    造文本块('ccv3', base64V3),
    IDAT,
    IEND,
  ]);
}

/* ================================================================== *
 * 6. 写出
 * ================================================================== */

const JSON路径 = join(基底目录, `${变体配置.出}.json`);
const PNG路径 = join(基底目录, `${变体配置.出}.png`);

const JSON文本 = JSON.stringify(角色卡, null, 2) + '\n';
writeFileSync(JSON路径, JSON文本, 'utf8');
const PNG缓冲 = 造带卡片的PNG(角色卡);
writeFileSync(PNG路径, PNG缓冲);

console.log(`=== 「世界基底（自动）」工具卡（${变体配置.标签}）打包完成 ===`);
console.log(`JSON : ${JSON路径}  ${(Buffer.byteLength(JSON文本) / 1024).toFixed(1)} KB`);
console.log(`PNG  : ${PNG路径}  ${(PNG缓冲.length / 1024).toFixed(1)} KB`);
console.log(`世界书条目 ${世界书条目.length} 条 · 正则 ${卡内正则.length} 条 · 内嵌脚本 ${助手脚本.length} 个`);
console.log('（深度校验见 test-card.mjs）');
