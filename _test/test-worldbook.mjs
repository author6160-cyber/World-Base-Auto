/* ============================================================
 * 世界基底（自动） · 内置常驻规则「语义」守卫（v3.2.0：ext/rules.js 单一真源）
 * ------------------------------------------------------------
 * 为什么要有这个测试：
 *   常驻规则是**注入给模型的文本**，它错了没有任何编译期报错，只能靠断言守。
 *   历史上的坑：措辞过度泛化 → 模型把 NPC 反应压成"不做最安全"；
 *   常驻条目没勾 ignore_budget → 预算顶满时被**静默丢弃**（现已改由原生扩展内置注入）。
 *
 * 源：books/frag/*.md + books/skeleton.json + books/entries.json
 * 产物：ext/rules.js（由 `node ext/build-ext.mjs` 生成）
 * 跑法： node _test/test-worldbook.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_RULES, RULES_BOOK_NAME } from '../ext/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

const skeleton = JSON.parse(fs.readFileSync(path.join(ROOT, 'books', 'skeleton.json'), 'utf8'));
const entMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'books', 'entries.json'), 'utf8'));
const arr = BUILTIN_RULES.map((r) => ({ ...(skeleton.entries[String(r.uid)] || {}), ...r }));
const text = arr.map((e) => String(e.content || '')).join('\n');

console.log('\n=== 1. 5 条常驻（世界基底 3 + 特殊系统 2）===');
check('恰好 5 条（合并规则：世界基底 3 + 特殊系统 2）', arr.length === 5, String(arr.length));
check('五条都是 constant=true（常驻）', arr.every((e) => e.constant === true));
check('五条都没被关掉', arr.every((e) => e.enabled !== false && e.disable !== true));
check('规则集名称是【世界基底（自动）】', RULES_BOOK_NAME === '【世界基底（自动）】', String(RULES_BOOK_NAME));

console.log('\n=== 1b. ★ 位置：压平的在 Before Char，两条贴到最近处 ===');
{
  const by = (pre) => arr.find((e) => String(e.comment || '').startsWith(pre));
  const a = by('遵守法则·设定即基底'), b = by('最高铁律'), d = by('写入协议'), sp = by('遵守法则·特殊系统'), sd = by('子块语义');
  check('五条都在（遵守法则 / 最高铁律 / 写入协议 / 特殊系统法则 / 子块语义）', !!a && !!b && !!d && !!sp && !!sd);
  check('★ 遵守法则·设定即基底在 Before Char（position=0）', a && a.position === 0, a && String(a.position));
  check('★★ 最高铁律贴到最近处（position=4 / depth=1）', b && b.position === 4 && b.depth === 1);
  check('★★ 写入协议也常驻（position=4 / depth=1）', d && d.position === 4 && d.depth === 1);
  check('★★ 特殊系统法则在 Before Char（position=0）', sp && sp.position === 0, sp && String(sp.position));
  check('★★ 子块语义贴到最近处（position=4 / depth=1）', sd && sd.position === 4 && sd.depth === 1);
  check('★ 五条都勾了「忽略预算」（含 extensions.ignore_budget）',
    arr.every((e) => e.ignoreBudget === true && e.extensions && e.extensions.ignore_budget === true));
  check('★ order 互不相同（5 条）', new Set(arr.map((e) => e.order)).size === 5, JSON.stringify(arr.map((e) => e.order)));
}

console.log('\n=== 2. ★ 删除的功能不许回潮（想法 / 目标 / 事件 / 心气）===');
{
  check('★★ 没有 <mind_set>', !/<mind_set>/.test(text));
  check('★★ 没有 <mind_now>', !/<mind_now>/.test(text));
  check('★★ 没有 <goal_set>', !/<goal_set>/.test(text));
  check('★★ 没有 <event_set>', !/<event_set>/.test(text));
  check('★★ 没有 <heart_set>（心气 v3.0.0 已删）', !/<heart_set>/.test(text));
  check('★ 没有「心气」这条', !arr.some((e) => /^心气/.test(String(e.comment || ''))));
  check('★ 写入协议里不再有 & 心气行', !/^&\s*人物/m.test(text) && !/长期:…/m.test(text));
  check('★ 没有「人物想法」这条', !arr.some((e) => /人物想法/.test(String(e.comment || ''))));
  check('★ 没有「目标」这条', !arr.some((e) => /^目标/.test(String(e.comment || ''))));
  check('★ 没有「事件」这条', !arr.some((e) => /^事件/.test(String(e.comment || ''))));
}

console.log('\n=== 3. 写法纪律：中文一律用全角引号 ===');
{
  const bad = arr.filter((e) => String(e.content || '').includes('"'));
  check('条目正文里不出现 ASCII 双引号', bad.length === 0, bad.map((e) => e.comment).join('、'));
}

console.log('\n=== 4. 遵守法则：基底即事实 + 关系行怎么读 ===');
{
  const c = String((arr.find((e) => /^遵守法则·设定即基底/.test(String(e.comment || ''))) || {}).content || '');
  check('引用的是 <world_auto>', /<world_auto>/.test(c));
  check('★★ 关系行的读法写明（XX 是此人的什么，不得反读）',
    /关系：XX（称谓）/.test(c) && /XX 是此人的什么/.test(c) && /不得反读/.test(c));
}

console.log('\n=== 5. 最高铁律 / 写入协议 ===');
{
  const c2 = String((arr.find((e) => /^最高铁律/.test(String(e.comment || ''))) || {}).content || '');
  check('最高铁律指向 <world_edit> 区块', /<world_edit>/.test(c2));
  const c3 = String((arr.find((e) => /^写入协议/.test(String(e.comment || ''))) || {}).content || '');
  check('写入协议列出符号表（+ ~ - = - = ? !；# 停用不写进表）',
    /^\+ 分类｜标题｜字段:值…/m.test(c3) && /^~ 分类｜标题｜字段:新值…/m.test(c3)
    && /^- 分类｜标题/m.test(c3) && /^= 甲｜乙｜甲称:称谓/m.test(c3)
    && /^- = 甲｜乙｜关系类型/m.test(c3) && /^\? 对象｜问题/m.test(c3));
  check('★★ 写入协议含 8 类字段键表（8 个分类名 + 关键字段全在 + 角色 衣装 / 补充 / 当前动作 / 内心想法 / 下一步计划）',
    ['世界规则','地理环境','律法制度','势力组织','角色','器物','历史','力量体系'].every((n) => c3.includes(n))
    && /适用范围、规则内容/.test(c3) && /体系内容、适用范围/.test(c3) && /必填：介绍/.test(c3) && /可写 位置:方位/.test(c3)
    && /内容、适用范围/.test(c3) && /性别、年龄、性格、种族、外貌/.test(c3) && /历史内容/.test(c3)
    && /另有 衣装、爱好、补充、当前动作、内心想法、下一步计划/.test(c3) && /另有 年龄、性格、外貌、衣装、补充、当前动作、内心想法、下一步计划/.test(c3)
    && /下一步计划只有作者会写，AI 不要写/.test(c3));
  check('★ 写入协议含「衣装」维护行（此刻穿着；换装变了 ~ 角色｜名｜衣装:当前穿戴）',
    /衣装：此刻穿着；换装 \/ 衣着明显变化时 ~ 角色｜名｜衣装:当前穿戴（不写换衣过程，不把衣服写进外貌）/.test(c3));
  check('★ 写入协议含「当前状态」三字段维护行（当前动作 / 内心想法 + 下一步计划仅作者、AI 禁写）',
    /当前状态：当前动作 = 此刻正在做的事 \/ 处境（客观可见）；内心想法 = 此刻心里的念头（未必说出口）/.test(c3)
    && /变了才用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖/.test(c3)
    && /下一步计划（接下来打算做什么）只有作者会写：AI 不要写、不要改、不要清空（写了会被挡下）/.test(c3)
    && !/当前状态:…/.test(c3));
  check('★★ 关系八种规范名 + 甲称语义（甲是乙的 X）全在',
    ['角色关系','常住地址','归属','隶属','位置','势力关系','主人','关联'].every((n) => c3.includes(n))
    && /甲称:X 表示「甲是乙的 X」/.test(c3) && /身份\/职位必填/.test(c3) && /- = 林知夏｜北京｜常住地址/.test(c3)
    && /位置：= 青藤中学｜北京｜位置｜甲称:主校区/.test(c3) && /只允许这八种/.test(c3));
  check('★ 势力组织 13 个二级枚举全在键表（含 政府机构 / 学校 / 医院 / 基金会 / 俱乐部）',
    /政府机构/.test(c3) && /军队/.test(c3) && /家族/.test(c3) && /学校/.test(c3) && /医院/.test(c3) && /基金会/.test(c3) && /俱乐部/.test(c3));
  check('★★ 历史口径 + 地理归位句在写入协议里', /只记正文没演出来的世界背景与旧事/.test(c3) && /需要上级时才建上级/.test(c3));
  check('★ 说明「已有就用 ~ 补」+「改已有条目只用 ~、+ 只用于新建」（v5.0.0 修）',
    /已经有这一条了就用 ~ 补它/.test(c3) && /改已有条目只用 ~/.test(c3) && /\+ 只用于新建条目/.test(c3));
  check('★ 写明正文写明的照原文写、已有明确值不许改成「不详」（v5.0.0 修）',
    /正文写明的照原文写/.test(c3) && /已有明确值不许改成「不详」/.test(c3));
  check('★ 说明触发词可留空（常驻）', /拿不准就留空/.test(c3));
  check('★ 不再出现旧 v1 正文写法', !/正文:新正文/.test(c3) && /字段:值/.test(c3));
}

console.log('\n=== 6. 体量 ===');
{
  const rTotal = arr.reduce((n, e) => n + String(e.content || '').length, 0);
  check('★★ 总字数 ≤ 7000（护栏 3400 → 5000 → 7000；tokenBudget 7200 的余量，用户 2026-12-28 批准）', rTotal <= 7000, rTotal + ' 字');
  check('★★ skeleton.tokenBudget = 7200（护栏 5000 → 7000 随副 API 接管上调；2026-12-28 用户批准）', Number(skeleton.tokenBudget) === 7200 && Number(skeleton.extensions && skeleton.extensions.budget) === 7200, String(skeleton.tokenBudget));
  check('★ 5 条规则的 position / depth / order 与改前逐项一致（摆放位置不动）',
    arr.map((e) => [e.position, e.depth, e.order].join(',')).join('|') === '0,4,-2|4,1,1|4,1,2|0,4,0|4,1,3',
    arr.map((e) => [e.position, e.depth, e.order].join(',')).join('|'));
}

console.log('\n=== 7. 产物 = 源片段（改了片段忘了 ext/build-ext.mjs 会在这里红）===');
{
  const uids = Object.keys(entMap);
  check('entries.json 恰好 5 条', uids.length === 5, String(uids.length));
  check('★ 不再有 scope 字段（entries.json 保持纯映射）',
    uids.every((u) => entMap[u].scope === undefined), JSON.stringify(uids.map((u) => entMap[u].scope)));
  const bad = [];
  uids.forEach((uid, i) => {
    const frag = fs.readFileSync(path.join(ROOT, 'books', 'frag', entMap[uid].file), 'utf8').replace(/\r\n/g, '\n');
    if (frag !== String(arr[i].content)) bad.push(entMap[uid].file);
  });
  check('★★ 每条正文逐字等于源片段', bad.length === 0, bad.join('、'));
  check('★ 片段目录里没有 mind / goal / 事件 / 心气 相关文件',
    !fs.readdirSync(path.join(ROOT, 'books', 'frag')).some((f) => /mind|goal|事件|心气/.test(f)),
    fs.readdirSync(path.join(ROOT, 'books', 'frag')).join('、'));
  check('★ skeleton.json 里没有 _variants（双版构建已下线）', !('_variants' in skeleton));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
