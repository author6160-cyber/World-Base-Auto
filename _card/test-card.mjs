/**
 * 「世界基底（自动）」工具卡 · 结构与防漂移校验
 * ------------------------------------------------------------------
 * 跑法（在本目录下）：node test-card.mjs
 *
 * 三层（与「剧情指令」工具卡同一套）：
 *   A. 结构自检 —— 卡格式是否合规（spec / 双写 / character_book / position 双轨 / 正则 / 脚本）
 *   B. 防漂移   —— 卡内内容是否**逐字**等于三份源文件（改了源没重打包，这里必须报警）
 *   C. 反证     —— 故意造几个坏卡，证明上面的检查不是空跑
 *
 * 为什么 B 段最重要：这张卡的价值全在「内容与源一致」。
 * 源文件改了而卡没重打包，用户导入的就是旧版 —— 那比没有卡更糟
 * （尤其本项目刚改过世界书条款与脚本，很容易忘）。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const 本目录 = dirname(fileURLToPath(import.meta.url));
const 基底目录 = join(本目录, '..');

/* v2.22.0：上帝版封存 → 只有一张卡。
 * 用法：node test-card.mjs */
const 变体 = {
  卡文件: '世界基底-自动-工具卡',
  书文件: '世界基底-自动-世界书.json',
  脚本文件: '世界基底-自动-设定编辑器脚本.js',
  脚本文件2: '特殊系统-面板脚本.js',
  标签: '扮演版 + 特殊系统',
  书书名: '【世界基底（自动）】',
  脚本名: '【世界基底（自动）】编辑器',
  脚本名2: '【世界基底（自动）】特殊系统',
  条数: 5,
};

const 卡 = JSON.parse(readFileSync(join(基底目录, 变体.卡文件 + '.json'), 'utf8'));
const PNG = readFileSync(join(基底目录, 变体.卡文件 + '.png'));
const 世界书源 = JSON.parse(readFileSync(join(基底目录, 变体.书文件), 'utf8'));
const 正则源 = JSON.parse(readFileSync(join(基底目录, '世界基底-自动-卡内正则.json'), 'utf8'));
const 脚本源 = readFileSync(join(基底目录, 变体.脚本文件), 'utf8');
const 脚本源2 = readFileSync(join(基底目录, 变体.脚本文件2), 'utf8');

let 通过 = 0, 失败 = 0;
const 记 = [];
function check(名, 条件, 细节 = '') {
  if (条件) { 通过 += 1; 记.push(`  PASS  ${名}`); }
  else { 失败 += 1; 记.push(`  FAIL  ${名}${细节 ? '  → ' + 细节 : ''}`); }
}

/* ================================================================== *
 * 检查器本体：输入卡对象，返回问题清单（抽成函数以便 C 段对坏卡复用）
 * ================================================================== */

const V2必填 = ['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example',
  'creator_notes', 'system_prompt', 'post_history_instructions', 'alternate_greetings',
  'tags', 'creator', 'character_version', 'extensions'];

function 检查卡(卡对象, 参照) {
  const 问题 = [];
  const 记问题 = (说明) => 问题.push(说明);
  const d = 卡对象.data || {};

  /* --- A1. spec 与双写 --- */
  if (卡对象.spec !== 'chara_card_v3') 记问题('spec 不是 chara_card_v3');
  if (卡对象.spec_version !== '3.0') 记问题('spec_version 不是 3.0');
  for (const f of ['name', 'description', 'first_mes']) {
    if (卡对象[f] !== d[f]) 记问题(`顶层与 data 层 ${f} 不一致`);
  }
  for (const f of V2必填) {
    if (!(f in d)) 记问题(`data 层缺 V2 必填字段 ${f}`);
  }
  if (!Array.isArray(d.alternate_greetings)) 记问题('alternate_greetings 不是数组');
  if (!Array.isArray(d.tags)) 记问题('tags 不是数组');
  if (!d.extensions || typeof d.extensions !== 'object') 记问题('data.extensions 不是对象');

  /* --- A2. character_book --- */
  const book = d.character_book;
  if (!book) 记问题('缺 character_book');
  else {
    if (!book.extensions || typeof book.extensions !== 'object') 记问题('character_book.extensions 缺失或非对象（V2 校验会失败）');
    if (!Array.isArray(book.entries)) 记问题('character_book.entries 不是数组');
    if (!book.name) 记问题('character_book.name 为空（导入时世界书会没有名字）');
  }

  /* --- A3. 条目 position 双轨（A2 §4.3 / §11.3） --- */
  const 条目们 = (book && book.entries) || [];
  for (const e of 条目们) {
    if (!['before_char', 'after_char'].includes(e.position)) {
      记问题(`条目 ${e.id} 顶层 position 非法：${JSON.stringify(e.position)}`);
    }
    if (typeof (e.extensions || {}).position !== 'number') {
      记问题(`条目 ${e.id} extensions.position 不是数字（真实位置必须靠它）`);
    }
    if (typeof e.insertion_order !== 'number') 记问题(`条目 ${e.id} insertion_order 不是数字`);
    if (typeof e.constant !== 'boolean') 记问题(`条目 ${e.id} constant 不是布尔`);
    if (typeof e.enabled !== 'boolean') 记问题(`条目 ${e.id} enabled 不是布尔`);
    if (!Array.isArray(e.keys)) 记问题(`条目 ${e.id} keys 不是数组`);
    if (!Array.isArray(e.secondary_keys)) 记问题(`条目 ${e.id} secondary_keys 不是数组`);
  }

  /* --- A4. 正则 --- */
  const 正则们 = (d.extensions || {}).regex_scripts;
  if (!Array.isArray(正则们)) 记问题('regex_scripts 不是数组');
  else {
    for (const r of 正则们) {
      if (typeof r.findRegex !== 'string' || !r.findRegex.startsWith('/')) {
        记问题(`正则「${r.scriptName}」findRegex 不是 /pattern/flags 形式`);
      }
      if (!Array.isArray(r.placement) || r.placement.length === 0) {
        记问题(`正则「${r.scriptName}」placement 为空`);
      }
      if (r.substituteRegex !== 0) 记问题(`正则「${r.scriptName}」substituteRegex 不是 0`);
      if (!r.id) 记问题(`正则「${r.scriptName}」缺 id`);
      if (typeof r.disabled !== 'boolean') 记问题(`正则「${r.scriptName}」disabled 不是布尔`);
    }
  }

  /* --- A5. 酒馆助手脚本 --- */
  const th = (d.extensions || {}).tavern_helper;
  if (!th || !Array.isArray(th.scripts)) 记问题('tavern_helper.scripts 缺失或不是数组');
  else {
    for (const s of th.scripts) {
      if (s.type !== 'script') 记问题(`脚本「${s.name}」type 不是 script`);
      if (typeof s.enabled !== 'boolean') 记问题(`脚本「${s.name}」enabled 不是布尔`);
      if (!s.id) 记问题(`脚本「${s.name}」缺 id`);
      if (!s.name) 记问题('有脚本缺 name');
      if (typeof s.content !== 'string' || !s.content) 记问题(`脚本「${s.name}」content 为空`);
      if (!s.button || typeof s.button !== 'object') 记问题(`脚本「${s.name}」缺 button 对象`);
      else {
        if (typeof s.button.enabled !== 'boolean') 记问题(`脚本「${s.name}」button.enabled 不是布尔`);
        if (!Array.isArray(s.button.buttons)) 记问题(`脚本「${s.name}」button.buttons 不是数组`);
        else if (!s.button.enabled || s.button.buttons.filter((b) => b && b.name).length === 0) {
          记问题(`脚本「${s.name}」没有声明任何脚本按钮（v1.10 主入口是魔棒菜单项，按钮是兜底 —— 兜底也得有）`);
        }
      }
      if (!('data' in s)) 记问题(`脚本「${s.name}」缺 data`);
      if (!s.export_with || typeof s.export_with !== 'object') 记问题(`脚本「${s.name}」缺 export_with`);
    }
  }

  /* --- B. 防漂移：与源文件逐字比对 --- */
  if (参照) {
    const 源条目 = Object.values(参照.世界书.entries);
    if (条目们.length !== 源条目.length) {
      记问题(`世界书条目数不符：卡内 ${条目们.length} / 源 ${源条目.length}`);
    } else {
      for (let i = 0; i < 源条目.length; i += 1) {
        const 卡条 = 条目们[i], 源条 = 源条目[i];
        if (卡条.content !== 源条.content) 记问题(`世界书条目 ${i} content 与源不逐字一致`);
        if (卡条.comment !== 源条.comment) 记问题(`世界书条目 ${i} comment 与源不一致`);
        if (卡条.constant !== 源条.constant) 记问题(`世界书条目 ${i} constant 与源不一致`);
        if (卡条.enabled !== !源条.disable) 记问题(`世界书条目 ${i} enabled 未按 disable 取反`);
        if (卡条.insertion_order !== 源条.order) 记问题(`世界书条目 ${i} insertion_order 与源 order 不一致`);
        if (卡条.extensions.position !== 源条.position) 记问题(`世界书条目 ${i} extensions.position 与源 position 不一致`);
        if (卡条.extensions.depth !== 源条.depth) 记问题(`世界书条目 ${i} depth 与源不一致`);
        if (卡条.extensions.role !== 源条.role) 记问题(`世界书条目 ${i} role 与源不一致`);
        if (卡条.extensions.ignore_budget !== 源条.ignoreBudget) 记问题(`世界书条目 ${i} ignore_budget 与源不一致`);
        // 期望的顶层字符串：源 position 0 或 4(atDepth) → before_char，其余 → after_char
        const 期望 = (Number(源条.position) === 0 || Number(源条.position) === 4) ? 'before_char' : 'after_char';
        if (卡条.position !== 期望) 记问题(`世界书条目 ${i} 顶层 position 应为 ${期望}`);
      }
    }

    if (正则们.length !== 参照.正则.length) {
      记问题(`正则条数不符：卡内 ${正则们.length} / 源 ${参照.正则.length}`);
    } else {
      正则们.forEach((r, i) => {
        const s = 参照.正则[i];
        for (const f of ['id', 'scriptName', 'findRegex', 'replaceString', 'placement',
          'disabled', 'markdownOnly', 'promptOnly', 'runOnEdit', 'substituteRegex',
          'minDepth', 'maxDepth', 'trimStrings']) {
          const a = JSON.stringify(r[f]), b2 = JSON.stringify(s[f]);
          if (a !== b2) 记问题(`正则 ${i} 字段 ${f} 与源不一致：卡=${a} 源=${b2}`);
        }
      });
    }

    if (th && Array.isArray(th.scripts)) {
      for (const sRef of (参照.脚本们 || [{ 名: 参照.脚本名, 正文: 参照.脚本正文 }])) {
        const s = th.scripts.find((x) => x.name === sRef.名);
        if (!s) 记问题(`卡内找不到名为「${sRef.名}」的脚本`);
        else if (s.content !== sRef.正文) 记问题(`脚本「${sRef.名}」content 与源 .js 文件不逐字一致`);
      }
    }
  }

  return 问题;
}

/* ================================================================== *
 * PNG 回读
 * ================================================================== */

function 从PNG读卡片(缓冲) {
  if (!缓冲.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { 签名对: false, 找到: {}, chunk顺序: [] };
  }
  let 偏移 = 8;
  const 找到 = {};
  const chunk顺序 = [];
  while (偏移 + 12 <= 缓冲.length) {
    const 长度 = 缓冲.readUInt32BE(偏移);
    const 类型 = 缓冲.subarray(偏移 + 4, 偏移 + 8).toString('latin1');
    const 数据 = 缓冲.subarray(偏移 + 8, 偏移 + 8 + 长度);
    chunk顺序.push(类型);
    if (类型 === 'tEXt') {
      const 零位 = 数据.indexOf(0);
      const 关键字 = 数据.subarray(0, 零位).toString('latin1').toLowerCase();
      const 正文 = 数据.subarray(零位 + 1).toString('utf8');
      if (关键字 === 'chara' || 关键字 === 'ccv3') {
        找到[关键字] = JSON.parse(Buffer.from(正文, 'base64').toString('utf8'));
      }
    }
    if (类型 === 'IEND') break;
    偏移 += 12 + 长度;
  }
  return { 签名对: true, 找到, chunk顺序 };
}

/* ================================================================== *
 * 开始
 * ================================================================== */

const 参照 = { 世界书: 世界书源, 正则: 正则源, 脚本正文: 脚本源, 脚本名: 变体.脚本名,
  脚本们: [{ 名: 变体.脚本名, 正文: 脚本源 }, { 名: 变体.脚本名2, 正文: 脚本源2 }] };

console.log('=== A/B. 结构自检 + 防漂移 ===');
{
  const 问题 = 检查卡(卡, 参照);
  check('卡结构 + 与三份源文件逐字一致', 问题.length === 0, 问题.join(' ␟ '));
}

console.log('\n=== 标签一致性（v2.19.1）===');
{
  /* 内置库「标签化」的规则（读源码确认）：从**书名 / 脚本名 / 正则名**里提取 `【…】`，
   * 统一小写后按**数组完全相等**匹配，匹配不上就禁用那一项。
   * 所以三处标签必须逐字一致 —— 写错一个字，正则会被判成"别的套"而禁用，
   * 症状是"聊天里又看得见那段隐藏块了"，而且不报错。
   * 这条断言就是为了让它在构建期红，而不是在真机上莫名其妙地露馅。 */
  const 取标签 = (str) => (String(str).match(/【[^】]*】/g) || []).map((x) => x.slice(1, -1));
  const 书标签 = 取标签(卡.data.character_book.name);
  check('★ 书名带标签且只有一个（【世界基底（自动）】）',
    书标签.length === 1 && /^世界基底（自动）/.test(书标签[0]), JSON.stringify(书标签));

  const rawScripts = 卡.data.extensions.tavern_helper.scripts;
  const 脚本列表 = Array.isArray(rawScripts) ? rawScripts : JSON.parse(rawScripts || '[]');
  check('★ 卡内脚本名的标签与书名一致',
    脚本列表.length > 0 && 脚本列表.every((x) => JSON.stringify(取标签(x.name)) === JSON.stringify(书标签)),
    JSON.stringify(脚本列表.map((x) => 取标签(x.name))));

  /* MIND_RX_NAME 是**历史名**：v2.19 起不再新建它，只在打开面板时用它找到旧版留下的那条
   * 并删掉（清理幽灵配置）。所以它必须保持旧标签 —— 拿它跟当前书名比会误报。 */
  const rxNames = [...脚本源.matchAll(/(?:MIND_RX_NAME|FB_RX_NAME)\s*=\s*'([^']+)'/g)]
    .map((m) => m[1]).filter((n) => !/隐藏 <mind_now>/.test(n));
  check('★★ 自动正则名的标签与书名一致（写错就被标签化禁用，块会露出来）',
    rxNames.every((n) => JSON.stringify(取标签(n)) === JSON.stringify(书标签)),
    JSON.stringify(rxNames));
  check('★★ 没有第二套标签（不许出现【世界基底（自动）·上帝】这类变体）',
    rxNames.every((n) => 取标签(n).length === 1), JSON.stringify(rxNames));
}

console.log('\n=== 关键映射点（单列出来，便于一眼核对）===');
{
  const 条目们 = 卡.data.character_book.entries;
  check('世界书 ' + 变体.条数 + ' 条（' + 变体.标签 + '）', 条目们.length === 变体.条数, String(条目们.length));
  check('条目0 = 遵守法则 · Before Char（position 0）',
    条目们[0].position === 'before_char' && 条目们[0].extensions.position === 0,
    JSON.stringify([条目们[0].position, 条目们[0].extensions.position]));
  check('条目1 = 最高铁律 · atDepth1（extensions.position 4 · depth 1 · 顶层写 before_char 兼容）',
    条目们[1].extensions.position === 4 && 条目们[1].extensions.depth === 1
    && 条目们[1].position === 'before_char',
    JSON.stringify([条目们[1].extensions.position, 条目们[1].extensions.depth, 条目们[1].position]));
  /* v3.0.0：心气条目删除 → 第 3 条是写入协议（同样贴到最近处）。 */
  check('条目2 = 写入协议 · atDepth1（extensions.position 4 · depth 1）',
    条目们[2].extensions.position === 4 && 条目们[2].extensions.depth === 1
    && 条目们[2].position === 'before_char',
    JSON.stringify([条目们[2].extensions.position, 条目们[2].extensions.depth, 条目们[2].position]));
  /* v3.1.0：合并世界书 —— 第 4 / 5 条是特殊系统（遵守法则 / 子块语义）。 */
  check('条目3 = 特殊系统遵守法则 · Before Char（position 0）',
    条目们[3].position === 'before_char' && 条目们[3].extensions.position === 0,
    JSON.stringify([条目们[3].position, 条目们[3].extensions.position]));
  check('条目4 = 子块语义 · atDepth1（position 4 · depth 1）',
    条目们[4].extensions.position === 4 && 条目们[4].extensions.depth === 1
    && 条目们[4].position === 'before_char',
    JSON.stringify([条目们[4].extensions.position, 条目们[4].extensions.depth, 条目们[4].position]));
  check('★ 特殊系统两条都在（遵守法则 / 子块语义：只剩 <special_system> / <director_note> / <god_mode>）',
    /<special_system>/.test(条目们[3].content) && /<director_note>/.test(条目们[3].content)
    && /<director_note>/.test(条目们[4].content) && /<god_mode>/.test(条目们[4].content)
    && /<god_mode_off>/.test(条目们[4].content)
    && !/<save_to_settings>|<rewrite>|<truth>|<empathy>|<strip>/.test(条目们[3].content + 条目们[4].content));
  check('★ 写入协议引用 <world_edit>，且不再有 & 心气行',
    /<world_edit>/.test(条目们[2].content) && !/^&\s*人物/m.test(条目们[2].content));
  check('★ 已删除的心气条目不许回潮', !条目们.some((e) => /^心气/.test(String(e.comment || ''))));
  check('★ 已删除的三条规则不许回潮（想法 / 目标 / 事件）',
    !条目们.some((e) => /<mind_set>|<goal_set>|<event_set>|人物想法/.test(String(e.content) + String(e.comment || ''))));
  check('所有条目都是常驻（constant + enabled）', 条目们.every((e) => e.constant && e.enabled));
  check('插入顺序保持源值（-2 / 1 / 2 / 0 / 3）',
    JSON.stringify(条目们.map((e) => e.insertion_order)) === JSON.stringify([-2, 1, 2, 0, 3]),
    JSON.stringify(条目们.map((e) => e.insertion_order)));
  check('所有条目都勾「忽略预算」（ignore_budget）',
    条目们.every((e) => e.extensions.ignore_budget === true),
    JSON.stringify(条目们.map((e) => e.extensions.ignore_budget)));
  /* v1.9.0：共建条款整条移出世界书（规则随脚本走）——这里改成反向守卫，
   * 防止以后有人"顺手"把它加回来（那会白占每轮注入体量，而且与副 API 的措辞打架）。 */
  check('★ 世界书里**不再**含「设定共建」条款（v1.9 起规则随脚本走）',
    条目们.every((e) => !/<世界观补全>/.test(e.content)));
  check('世界书名叫「' + 变体.书书名 + '」',
    卡.data.character_book.name === 变体.书书名, 卡.data.character_book.name);
  /* 套名标签一致性（v1.7.5）：内置库「标签化」靠**名字里的 `【套名】`** 决定开关哪些
   * 正则与脚本，而它的匹配是"数组完全相等"，不做子串。所以三处必须**逐字相同** ——
   * 改一处漏一处，表现为"换了世界书但正则没跟着开"，极难排查。这里一次性钉死。 */
  {
    const 标签 = (s) => { const m = String(s).match(/【([^】]*)】/); return m ? m[1] : null; };
    const 书 = 标签(卡.data.character_book.name);
    const 正则们2 = 卡.data.extensions.regex_scripts;
    const 脚本们 = (卡.data.extensions.tavern_helper || {}).scripts || [];
    check('★ 世界书名带套名标签', 书.indexOf('世界基底（自动）') === 0, String(书));
    check('★ 1 条正则名带同一个标签',
      正则们2.every((r) => 标签(r.scriptName) === 书),
      JSON.stringify(正则们2.map((r) => r.scriptName)));
    check('★★ 两个脚本名都带同一个标签（标签化按数组完全相等匹配才一起开关）',
      脚本们.length === 2 && 脚本们.every((s) => 标签(s.name) === 书),
      JSON.stringify(脚本们.map((s) => s.name)));
  }

  /* 2026-12-02：主 API 会在正文末尾输出 <world_edit>，所以又需要一条隐藏正则。
   * 守卫两条不能退化的性质：
   *   ① 开标签**行首锚定**（不锚定的话，模型在思考里提一句就会成为起点 → 正文静默消失）；
   *   ② 显示层与提示词层**都**移除（否则历史里留着旧区块，模型会照着模仿）。 */
  const 正则们 = 卡.data.extensions.regex_scripts;
  check('★ 恰好 1 条隐藏正则（<world_edit>）',
    正则们.length === 1 && /world_edit/.test(正则们[0].findRegex), String(正则们.length));
  /* ⚠️ 这两个勾是**作用域**，不是开关：ST 的判断是
   *   (markdownOnly && isMarkdown) || (promptOnly && isPrompt) || (!both && !isMarkdown && !isPrompt)
   * 所以「两边都要改」的唯一正确写法是**两个都勾 true**；
   * 两个都 false 只会命中"既非显示也非提示词"的场合 —— 等于聊天里照样露出、历史里照样进 prompt。
   * 2026-12-02 就是在这里配反过一次，靠这条断言挡住。 */
  for (const rx of 正则们) {
    const nm = String(rx.scriptName || '');
    const mt = nm.match(/<([A-Za-z_]+)>/);
    const tag = mt ? mt[1] : '';
    const find = String(rx.findRegex || '');
    /* 2026-12-10：锚定规则升级。原来要求"必须以行首开头"，
     * 但真机上记忆表格插件会把 </tableEdit> 与 <world_edit> 写在同一行 ——
     * 行首锚定直接匹配失败，整块露在聊天里。
     * 现在允许**紧跟在已知块的闭合标签之后**，并用 $1 把那个闭合标签放回去
     * （不能一起删：它归插件的正则管，删了插件那边就露了）。
     * 仍然禁止"任意字符之后"—— 那会让正文里的提及变成块头（10-16 正文静默消失）。 */
    check('★★ ' + tag + '：开标签锚定（行首，或紧跟已知块的闭合标签）',
      find.indexOf('(^[ \\t]*|') === 1
      && find.indexOf(')<' + tag + '>') > 0
      && rx.replaceString === '$1',
      find);
    check('★★ ' + tag + '：显示层与提示层都移除（两个 only 都 true）',
      rx.markdownOnly === true && rx.promptOnly === true,
      JSON.stringify({ m: rx.markdownOnly, p: rx.promptOnly }));
    check('★★ ' + tag + '：只作用于 AI 输出（placement 含 2）',
      Array.isArray(rx.placement) && rx.placement.indexOf(2) >= 0, JSON.stringify(rx.placement));
  }

  const 脚本们 = 卡.data.extensions.tavern_helper.scripts;
  const 编辑器脚本 = 脚本们.find((s) => s.name === 变体.脚本名);
  const 特殊脚本 = 脚本们.find((s) => s.name === 变体.脚本名2);
  check('★★ 脚本 2 个且都已启用（编辑器 + 特殊系统；脚本分开）',
    脚本们.length === 2 && !!编辑器脚本 && !!特殊脚本 && 编辑器脚本.enabled === true && 特殊脚本.enabled === true,
    JSON.stringify(脚本们.map((s) => s.name + ':' + s.enabled)));
  check('脚本带按钮「编辑世界基底（自动）」',
    !!编辑器脚本.button && 编辑器脚本.button.enabled === true
    && 编辑器脚本.button.buttons.some((b) => b.name === '编辑世界基底（自动）'),
    JSON.stringify(编辑器脚本.button));
  check('★ 特殊系统脚本带按钮「编辑特殊系统」',
    !!特殊脚本.button && 特殊脚本.button.enabled === true
    && 特殊脚本.button.buttons.some((b) => b.name === '编辑特殊系统'),
    JSON.stringify(特殊脚本.button));
  check('★ 脚本正文与源**逐字一致**（两个脚本各自比对）',
    编辑器脚本.content === 脚本源 && 特殊脚本.content === 脚本源2,
    `编辑器 ${编辑器脚本.content.length} vs ${脚本源.length} ｜ 特殊系统 ${特殊脚本.content.length} vs ${脚本源2.length}`);
  check('★★ 两脚本零耦合（不再有 __sjdaApi / __tsxtAfterWorldEdit / 移交结算）',
    !/__sjdaApi|specialApiUpsert/.test(编辑器脚本.content)
    && !/__sjdaApi|__tsxtAfterWorldEdit|settleHandoff|handoffBlock/.test(特殊脚本.content));
  check('★★ 编辑器含 设定方向自动判断 + 相关条目全文注入（v3.2.0）',
    /kind === 'auto'/.test(编辑器脚本.content) && /function goalContextText/.test(编辑器脚本.content)
    && /相关现有条目全文/.test(编辑器脚本.content) && /整段替换/.test(编辑器脚本.content));
  check('★★ 特殊系统 v2.3.0：导演指令单键 oneShotAlive，生成后不删（可重新生成重试）',
    /function directorAlive/.test(特殊脚本.content) && /x\.at === now - 1 && lastMsgIsAI\(\)/.test(特殊脚本.content)
    && /function pruneDirector/.test(特殊脚本.content)
    && !/consumeDirectorIfUsed|pruneDirectorLast/.test(特殊脚本.content)
    && /data-tsxt-director-run/.test(特殊脚本.content)
    && !/sendAsUser|data-tsxt-director-hold|data-tsxt-director-mode/.test(特殊脚本.content)
    && !/function rewriteParts|function truthParts|function empathyBlock|function stripParts/.test(特殊脚本.content));
  check('脚本正文含既有核心能力（触发分流 / 注入）',
    /activeBase/.test(脚本们[0].content) && /function inject\(\)/.test(脚本们[0].content));
  /* v1.9.0：三页导航 + 分类下拉框 + 副 API。旧的「阅读/改设定双模式」「⋯ 菜单」已删，
   * 这里改为钉住**现在的**结构 —— 断言的意义是"装进去的是这一版"，不是"曾经有过什么"。 */
  check('★ 脚本正文含导航与设定页结构（三 tab / 分类下拉 / 条目卡 / 编辑页 / 注入页 / 反馈页）',
    /sjda-tabs/.test(脚本们[0].content) && /function catsOverviewHtml/.test(脚本们[0].content) &&
    /function itemCardHtml/.test(脚本们[0].content) && /function itemFormHtml/.test(脚本们[0].content) &&
    /function injPageHtml/.test(脚本们[0].content) && /function fbPageHtml/.test(脚本们[0].content));
  check('★ 脚本含魔棒入口（v1.10 起；AI 完善的三模式已随功能删除）',
    /extensionsMenu/.test(脚本们[0].content) && /sjda-ext-menu-item/.test(脚本们[0].content));
  /* v3.0.0：作弊页 / 系统页 / 剧情页 / 心气整块删除 —— 面板只剩 设定 / 设定方向 / 反馈 / 注入 */
  check('★ 脚本已删掉作弊页 / 系统页 / 剧情页 / 心气（v3.0.0）',
    !/data-sjda-hearts/.test(脚本们[0].content)
    && !/function openHeartSheet/.test(脚本们[0].content)
    && !/function cheatPageHtml/.test(脚本们[0].content)
    && !/function sysPageHtml/.test(脚本们[0].content)
    && !/function choiceCardHtml/.test(脚本们[0].content)
    && !/function questBlock/.test(脚本们[0].content)
    && /function clearOwnScriptButton/.test(脚本们[0].content)
    && /getScriptButtons/.test(脚本们[0].content));
  /* 2026-12-02：副 API 整体下线（主 API 直接在 <world_edit> 里改写）。
   * 卡里必须**不再**含评价/改写链路；反馈页只剩「AI 提问箱」。 */
  const 脚本文 = 脚本们[0].content;
  check('★★ 脚本不含副 API / 评价 / 改写链路（已下线）',
    /function fbPageHtml/.test(脚本文) &&
    !/subApi|runFbReview|function fbFix|FB_KINDS/.test(脚本文) &&
    !/data-sjda-fbrun|data-sjda-fbfix/.test(脚本文));
  check('★ 反馈页只剩提问箱（页面 + 裁决动作）',
    /function fbPageHtml/.test(脚本文) &&
    /sjda_feedback/.test(脚本文) &&
    /data-sjda-fbgoto/.test(脚本文) &&
    /data-sjda-fbdone/.test(脚本文) &&
    /data-sjda-fbignore/.test(脚本文));
  /* 2026-12-04：方向从"剧情往哪走"改成"设定要建成什么样"，
   * 槽位、数据键、文案全换 —— 旧 key 留着会让老聊天按新语义注入。
   * v2.1.0：BEFORE_PROMPT 进一步三槽合一（goal/plot/next → sjda_before），
   * 旧三个 key 首跑各写一次空串自清。 */
  check('★★ 设定方向是独立页 + BEFORE_PROMPT 单槽 sjda_before（三槽合一）',
    /function dirsPageHtml/.test(脚本文) &&
    /function goalBlock/.test(脚本文) &&
    /TAG_BEFORE\s*= 'sjda_before'/.test(脚本文) &&
    /LEGACY_BEFORE_KEYS/.test(脚本文) &&
    /GOAL_KEY\s*= 'sjda_setgoals'/.test(脚本文) &&
    !/function cheatPageHtml/.test(脚本文) &&
    !/function sysPageHtml/.test(脚本文));
  check('★★ 设定方向写明「前瞻 · 不要求正文使用」',
    /预先建好/.test(脚本文) && /不必为了它们让谁特意出场/.test(脚本文) &&
    !/不许提前达成/.test(脚本文));
  check('★★ AI 完善整块已从代码删除（不是隐藏开关）',
    !/function buildPageHtml/.test(脚本们[0].content) && !/AI_POLISH_ON/.test(脚本们[0].content) &&
    !/data-sjda-polish/.test(脚本们[0].content) && !/captureOverlay/.test(脚本们[0].content) &&
    !/sjda_prompts/.test(脚本们[0].content) && !/function readPending/.test(脚本们[0].content) &&
    !/data-sjda-tab="build"/.test(脚本们[0].content));
  check('★ 脚本含 v1.14 结构（关系跟随端点 / 条目内添加 / 关系行注入）',
    /function relationLines\(base, nameBase\)/.test(脚本们[0].content) &&
    /'关系：' \+ x\.nm/.test(脚本们[0].content) &&   // v2.6.2：多条关系合并成一行
    /data-sjda-reladd/.test(脚本们[0].content) &&
    /data-sjda-itemreledge/.test(脚本们[0].content) &&
    /relLockA/.test(脚本们[0].content) &&
    !/data-sjda-relnew/.test(脚本们[0].content));
  check('★ 脚本含 v1.13 结构（14 类三组类型库 / 两步选择 / 新建不预填）',
    /g: '亲属', a: '父母', b: '子女'/.test(脚本们[0].content) &&
    /function relTypeGroups/.test(脚本们[0].content) &&
    /data-sjda-reltypeback/.test(脚本们[0].content) &&
    /\{ a: '', b: '', ab: '', ba: '', custom: false \}/.test(脚本们[0].content) &&
    !/a: '舅父'|a: '岳父'|a: '军官'/.test(脚本们[0].content));
  check('★ 脚本含 v1.12 结构（称谓型关系 / 类型库 / 当前注入页 / 全屏覆盖）',
    /REL_TYPES_BUILTIN/.test(脚本们[0].content) && /function relTypesActive/.test(脚本们[0].content) &&
    /function injPageHtml/.test(脚本们[0].content) && /data-sjda-reltypepick/.test(脚本们[0].content) &&
    /--sjda-h/.test(脚本们[0].content) && /function trashSheetBodyHtml/.test(脚本们[0].content));
  check('★ 脚本含 v1.11 结构（人物关系 / 设置浮层）',
    /function relItems/.test(脚本们[0].content) && /sjda-relsave/.test(脚本们[0].content) &&
    /function openSettingsSheet/.test(脚本们[0].content));
  /* v2.9.0：关系上限整个删掉（它会让某个人的关系整片消失）；字数建议上限放宽到 3000。 */
  check('★★ 关系上限已删（REL_CAP / relCap / sjda-relcap 一个都不能剩）',
    !/REL_CAP/.test(脚本们[0].content) && !/relCap/.test(脚本们[0].content) &&
    !/sjda-relcap/.test(脚本们[0].content) && !/被上限挡住/.test(脚本们[0].content));
  check('★ 字数建议上限是 3000（SIZE_WARN 单点定义）',
    /SIZE_WARN      = 3000/.test(脚本们[0].content) && !/建议上限 1200/.test(脚本们[0].content));
  check('★ 旧结构确实已删除（双模式 / ⋯ 菜单 / 名词库 / 请求通道）',
    !/function readCatHtml/.test(脚本们[0].content) && !/function editCatHtml/.test(脚本们[0].content) &&
    !/sjda-moremenu/.test(脚本们[0].content) && !/function normNouns/.test(脚本们[0].content) &&
    !/function readReq\(/.test(脚本们[0].content));
  check('★ 脚本正文含 v1.6.x 新能力（回收站 / 覆盖快照 / 注入体量 / 命中可见 / 搜索 / 体量分布）',
    /sjda_trash/.test(脚本们[0].content) && /kind: 'all'/.test(脚本们[0].content) &&
    /sjda-count-inj/.test(脚本们[0].content) && /hitBadge/.test(脚本们[0].content) &&
    /searchResultsHtml/.test(脚本们[0].content) && /function sizeReport/.test(脚本们[0].content));

  /* v2.3：本版 0 条正则，备注里不再有「移动到全局」那一步 —— 改成钉住确实给了转全局的路子。 */
  check('创建者备注里写了「转全局」的路子（导入世界书 + 脚本转全局）',
    /Import Card Lore/.test(卡.data.creator_notes) &&
    /全局脚本|转成全局/.test(卡.data.creator_notes));
  check('创建者备注提醒「卡内世界书不会自动注入」',
    /不会自动注入|不生效/.test(卡.data.creator_notes));
  check('创建者备注提醒「两本同名世界书不要同时启用」', /只启用一本/.test(卡.data.creator_notes));
  check('★ 创建者备注写明「共用 1 本世界书 + 2 个脚本」（v3.1.0 合并）',
    /共用 1 本世界书 \+ 2 个脚本/.test(卡.data.creator_notes) && /特殊系统/.test(卡.data.creator_notes));
  check('★★ 创建者备注写明「设定方向 · 自动判断」+ 相关现有条目全文（v3.2.0）',
    /自动判断/.test(卡.data.creator_notes) && /相关现有条目全文/.test(卡.data.creator_notes)
    && /整段替换/.test(卡.data.creator_notes) && /原「万能修改/.test(卡.data.creator_notes));
  check('★★ 创建者备注写明导演指令 一次性注入 / 不删可重新生成重试（v2.3.0）',
    /只走注入/.test(卡.data.creator_notes) && /可重新生成重试/.test(卡.data.creator_notes)
    && /不删除/.test(卡.data.creator_notes)
    && !/写作模式|角色扮演模式/.test(卡.data.creator_notes));
  check('★★ 创建者备注写明 v3.1.1 设定方向修复（新增数 / 自动达成 / 正文无变化也必须写）',
    /新增数/.test(卡.data.creator_notes) && /自动标记.*已达成/.test(卡.data.creator_notes)
    && /即使正文没有变化也必须写/.test(卡.data.creator_notes));
check('创建者备注讲清了新能力（触发分流 / 反馈页 / 两种模板）',
    /触发分流/.test(卡.data.creator_notes) && /反馈/.test(卡.data.creator_notes) &&
    /模板/.test(卡.data.creator_notes));
  check('★★ 创建者备注写明只有 1 条正则（藏 <world_edit>），不再教人配三条',
    /1 条/.test(卡.data.creator_notes) && /world_edit/.test(卡.data.creator_notes)
    && !/三条一起勾选/.test(卡.data.creator_notes));
}

console.log('\n=== C. PNG 结构 ===');
{
  const { 签名对, 找到, chunk顺序 } = 从PNG读卡片(PNG);
  check('PNG 签名正确', 签名对);
  check('含 chara chunk 且可回读', 找到.chara !== undefined);
  check('含 ccv3 chunk 且可回读', 找到.ccv3 !== undefined);
  check('chunk 顺序：IHDR → 两个 tEXt(chara/ccv3) → IDAT → IEND',
    JSON.stringify(chunk顺序) === JSON.stringify(['IHDR', 'tEXt', 'tEXt', 'IDAT', 'IEND']),
    JSON.stringify(chunk顺序));
  check('ccv3 与 JSON 文件内容深度一致', JSON.stringify(找到.ccv3) === JSON.stringify(卡));
  check('chara 回读也能拿到同一张卡', 找到.chara && 找到.chara.name === 卡.name
    && 找到.chara.data.character_book.entries.length === 变体.条数);
  check('回读出的卡同样通过检查', 找到.ccv3 ? 检查卡(找到.ccv3, 参照).length === 0 : false);
}

console.log('\n=== D. 反证：把检查器对准坏卡，证明它不是空跑 ===');
{
  const 深拷贝 = () => JSON.parse(JSON.stringify(卡));
  const 变体 = [
    ['世界书内容被改一个字', (c) => { c.data.character_book.entries[0].content += '（篡改）'; }],
    ['第二条世界书内容被改', (c) => { c.data.character_book.entries[1].content = '【改过】'; }],
    ['脚本 content 被截断', (c) => { c.data.extensions.tavern_helper.scripts[0].content = c.data.extensions.tavern_helper.scripts[0].content.slice(0, 100); }],
    /* v1.9：正则已全部移除 → 反证改成"偷偷塞一条回去"。 */
    ['正则被偷偷塞回来', (c) => { c.data.extensions.regex_scripts.push({ scriptName: 'x', findRegex: '/世界观补全/', replaceString: '' }); }],
    ['atDepth 条目的 extensions.position 被改错', (c) => { c.data.character_book.entries[1].extensions.position = 1; }],
    ['顶层 position 写成非法字符串', (c) => { c.data.character_book.entries[1].position = 'atDepth'; }],
    ['character_book.extensions 被删掉', (c) => { delete c.data.character_book.extensions; }],
    ['顶层 description 与 data 层不一致', (c) => { c.description = '改了'; }],
    ['脚本按钮被清空', (c) => { c.data.extensions.tavern_helper.scripts[0].button = { enabled: false, buttons: [] }; }],
  ];
  for (const [名, 改] of 变体) {
    const 坏 = 深拷贝();
    改(坏);
    const 问题 = 检查卡(坏, 参照);
    check(`反证·${名} → 被抓到`, 问题.length > 0, 问题.length ? '' : '检查器没发现（说明检查是空跑）');
  }
}

/* ================================================================== *
 * 输出
 * ================================================================== */

console.log('\n----------------------------------------');
for (const 行 of 记) console.log(行);
console.log('----------------------------------------');
console.log('卡：' + 变体.标签 + '（' + 变体.卡文件 + '）');
console.log(`结果：${失败 === 0 ? 'PASS' : 'FAIL'} —— ${通过} 项通过 / ${失败} 项未通过`);
if (失败) process.exit(1);
