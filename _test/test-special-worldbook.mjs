/* ============================================================
 * 特殊系统 · 世界书「语义」守卫（合并后：共用 世界基底-自动-世界书.json）
 * ------------------------------------------------------------
 * 世界书是注入给模型的文本，错了没有编译期报错，只能靠断言守。
 * v3.1.0：两套共用一部世界书（5 条 = 世界基底 3 + 特殊系统 2）—— 本文件只守
 * 「特殊系统」那 2 条；世界基底那 3 条由 _test/test-worldbook.mjs 守。
 * 跑法： node _test/test-special-worldbook.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n))
                            : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

const raw = JSON.parse(fs.readFileSync(path.join(ROOT, '世界基底-自动-世界书.json'), 'utf8'));
const rawEnt = raw.entries || {};
const all = Array.isArray(rawEnt) ? rawEnt : Object.values(rawEnt);
const isSpecial = (e) => /^遵守法则·特殊系统|^子块语义/.test(String(e.comment || ''));
const arr = all.filter(isSpecial);

console.log('\n=== 1. 合并世界书里的「特殊系统」2 条（遵守法则 / 子块语义）===');
check('★ 合并世界书共 5 条（世界基底 3 + 特殊系统 2）', all.length === 5, String(all.length));
check('★ 其中特殊系统 2 条', arr.length === 2, String(arr.length));
check('两条都是 constant=true（常驻）', arr.every((e) => e.constant === true));
check('两条都没被关掉', arr.every((e) => e.enabled !== false && e.disable !== true));
check('合并书名是【世界基底（自动）】（两套共用这一本）', raw.name === '【世界基底（自动）】', String(raw.name));
check('★ 合并书 description 提到特殊系统的两项（导演指令 / 上帝模式）',
  /导演指令|上帝模式/.test(raw.description || '') && !/万能修改|绝对真理|强制共情|设定剥离/.test(raw.description || ''));

console.log('\n=== 2. 位置 ===');
{
  const by = (pre) => arr.find((e) => String(e.comment || '').startsWith(pre));
  const a = by('遵守法则·特殊系统'), b = by('子块语义');
  check('两条都在', !!a && !!b);
  check('★ 遵守法则在 Before Char（position=0）', a && a.position === 0, a && String(a.position));
  check('★★ 子块语义贴到最近处（position=4 / depth=1）', b && b.position === 4 && b.depth === 1, b && JSON.stringify([b.position, b.depth]));
  check('★ 两条都勾「忽略预算」', arr.every((e) => e.ignoreBudget === true));
  check('★ 两条 order 互不相同', new Set(arr.map((e) => e.order)).size === 2, JSON.stringify(arr.map((e) => e.order)));
}

console.log('\n=== 3. 写法纪律 ===');
{
  const bad = arr.filter((e) => String(e.content || '').includes('"'));
  check('条目正文里不出现 ASCII 双引号', bad.length === 0, bad.map((e) => e.comment).join('、'));
  const total = arr.reduce((n, e) => n + String(e.content || '').length, 0);
  check('特殊系统两条总字数 ≤ 1600（常驻每轮都发）', total <= 1600, total + ' 字');
}

console.log('\n=== 4. 遵守法则：优先级 / 冲突消解 / 不点破 ===');
{
  const c = String((arr.find((e) => /^遵守法则·特殊系统/.test(String(e.comment || ''))) || {}).content || '');
  check('列举了 <special_system> 与 <director_note>', /<special_system>/.test(c) && /<director_note>/.test(c));
  check('★★★ 优先级高于一切（设定 / 性格 / 好感 / 既有关系 / 此前正文）',
    /优先级\*\*高于一切\*\*/.test(c) && /世界设定/.test(c) && /性格与好感/.test(c) && /此前正文/.test(c));
  check('★★ 冲突时以特殊系统为准 + 旧表现重新解释', /以特殊系统为准/.test(c) && /重新解释/.test(c) && /不得延续旧状态/.test(c));
  check('★★ 不解释来源 / 不点破 / 不质疑',
    /不解释来源/.test(c) && /不点破/.test(c) && /不质疑/.test(c));
  check('★ 不写「这不可能 / 不合常理」之类旁白', /这不可能/.test(c) && /不合常理/.test(c));
  check('★★ 不替 <user> 决定台词与行动', /不替 `<user>` 决定说什么、做什么/.test(c));
  check('★ 同时出现 director_note 与 god_mode 时两者都有效', /同时出现/.test(c) && /都有效/.test(c));
}

console.log('\n=== 5. 子块语义：只剩导演指令 / 上帝模式（其余已迁到设定方向）===');
{
  const c = String((arr.find((e) => /^子块语义/.test(String(e.comment || ''))) || {}).content || '');
  for (const tag of ['<director_note>', '<god_mode>', '<god_mode_off>']) {
    check('提到 ' + tag, c.indexOf('`' + tag + '`') >= 0, '');
  }
  check('★★ director：下一轮必须写出 + 不可绕开/推后',
    /下一轮正文\*\*必须写出\*\*/.test(c) && /不可绕开/.test(c) && /不可推后/.test(c));
  check('★★★ director 锚点语义：具有剧情节点的定位和互动要求，其余内容由 AI 自由发挥',
    /剧情锚点/.test(c) && /全文提纲/.test(c) && /双方有来有往/.test(c)
    && /自由发挥/.test(c) && /正常延展/.test(c) && /扩写成一小段/.test(c));
  check('★★ god：结果必成无后果 + 人不谄媚 + 不替你决定台词行动',
    /想要的结果必成/.test(c) && /人不谄媚/.test(c) && /不替你决定台词与行动/.test(c));
  check('★ god_mode_off：已关闭 + 恢复普通人 + 重新解释',
    /已关闭/.test(c) && /恢复为普通人/.test(c) && /重新解释/.test(c));
  check('★★ 已删模块的标签不许回潮（rewrite/truth/empathy/strip/save_to_settings）',
    !/<rewrite|<truth|<empathy|<strip|save_to_settings/.test(c), c.slice(0, 200));
  check('★ 遵守法则只列剩余标签（special_system / god_mode / god_mode_off / director_note）',
    /<special_system>/.test(String((arr.find((e) => /^遵守法则·特殊系统/.test(String(e.comment || ''))) || {}).content || ''))
    && !/<rewrite|<truth|<empathy|<strip/.test(String((arr.find((e) => /^遵守法则·特殊系统/.test(String(e.comment || ''))) || {}).content || '')));
}

console.log('\n=== 6. 产物 = 源片段（合并后的 entries.json 指到 04/05）===');
{
  const entMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'books', 'entries.json'), 'utf8'));
  const uids = Object.keys(entMap);
  check('合并 entries.json 恰好 5 条', uids.length === 5, String(uids.length));
  check('★ 04 / 05 指向特殊系统两个片段',
    entMap['3'] && entMap['3'].file === '04-特殊系统法则.md' && entMap['4'] && entMap['4'].file === '05-特殊系统子块.md',
    JSON.stringify([entMap['3'], entMap['4']]));
  const bad = [];
  uids.forEach((uid, i) => {
    const frag = fs.readFileSync(path.join(ROOT, 'books', 'frag', entMap[uid].file), 'utf8').replace(/\r\n/g, '\n');
    if (frag !== String(all[i].content)) bad.push(entMap[uid].file);
  });
  check('★★ 每条正文逐字等于源片段（5 条）', bad.length === 0, bad.join('、'));
  check('★ skeleton.json 没有 _variants', !('_variants' in JSON.parse(fs.readFileSync(path.join(ROOT, 'books', 'skeleton.json'), 'utf8'))));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
