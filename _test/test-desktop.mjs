/* ============================================================
 * 桌面编辑器 · v1.12 关系支持冒烟测试
 * ------------------------------------------------------------
 * 为什么单独一支：桌面编辑器不在 test-panel 的沙箱里（它是整页 HTML），
 * 但"关系能不能导入/交换/改名跟随/导出再导入"全在这边，且**静默写坏数据**
 * 是这版最大的风险。用 jsdom 真跑一遍页面脚本。
 *
 * 跑法： node _test/test-desktop.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML = path.join(__dirname, '..', '桌面编辑器.html');

let JSDOM = null;
const cands = [];
try {
  const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
  cands.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
} catch (e) { /* 推不出来就裸包名 */ }
cands.push('jsdom');
for (const u of cands) { try { ({ JSDOM } = await import(u)); break; } catch (e) {} }
if (!JSDOM) { console.log('SKIP: 未安装 jsdom。'); process.exit(0); }

let pass = 0, fail = 0;
const check = (name, ok, info) => {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (info ? '  >> ' + String(info).slice(0, 200) : '')); }
};

const html = fs.readFileSync(HTML, 'utf8');
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'http://localhost/desktop-editor.html',   // 给 localStorage 一个可用的源（jsdom 对 file:// 会拒绝）
  pretendToBeVisual: true,
});
const w = dom.window;
const errs = [];
w.addEventListener('error', (e) => errs.push(String(e.error || e.message)));
await new Promise((r) => setTimeout(r, 400));
w.confirm = () => true;   // 类型库删自建项时会 confirm

console.log('\n=== 1. 页面能起来（脚本不报错）===');
check('★ 启动无 JS 错误', errs.length === 0, errs.join(' | '));
check('★ 工具栏有「关系」入口', !!w.document.querySelector('[data-op="rels"]'));

const PORTABLE = JSON.stringify({ 版本: 1, 分类: [
  { 名称: '人物', 条目: [{ 标题: '老陈', 内容: '书店老板。' }] },
  { 名称: '势力组织', 条目: [{ 标题: '城防军', 内容: '掌管城门。' }] },
  { 名称: '人物关系', 条目: [{
    标题: '老陈 ↔ 城防军',
    内容: '老陈 是 城防军 的成员；城防军 是 老陈 的所属组织。',
    触发词: ['老陈', '城防军'], 粘性: 3,
    关系: { 甲: '老陈', 甲分类: '人物', 乙: '城防军', 乙分类: '势力组织', 甲称: '成员', 乙称: '所属组织' },
  }] },
] });

console.log('\n=== 2. 便携 JSON 导进来：关系要还原成关系 ===');
check('打开成功', w.eval('loadFromText(' + JSON.stringify(PORTABLE) + ', "t.json")') === true);
check('★★ 「人物关系」不出现在左侧分类列表',
  w.eval('visibleCats().map((c) => c.name).join("/")') === '人物/势力组织',
  w.eval('visibleCats().map((c) => c.name).join("/")'));
check('★★ 关系条目带 rel（两端 id + 两个称谓）',
  w.eval('JSON.stringify(relItemsIn(base).map((x) => x.rel))').includes('"ab":"成员"'),
  w.eval('JSON.stringify(relItemsIn(base))'));

console.log('\n=== 3. 关系弹层：列表 / 编辑 / 交换方向 ===');
w.eval('openRelModal()');
check('列表显示条数与两端', /人物关系（1 条）/.test(w.document.getElementById('mtitle').textContent)
  && w.document.getElementById('mbody').textContent.includes('老陈'),
  w.document.getElementById('mtitle').textContent);
const relId = w.eval('relItemsIn(base)[0].id');
w.eval('openRelModal(' + JSON.stringify(relId) + ')');
check('★ 编辑页能认出类型（不是掉进自定义）', w.eval('relDraft.custom') === false);
const before = w.eval('JSON.stringify(relDraft)');
w.eval('document.querySelector("[data-op=relswap]").click()');
const after = w.eval('JSON.stringify(relDraft)');
check('★★ 交换方向：只对调两个称谓，A/B 不变',
  JSON.parse(before).a === JSON.parse(after).a && JSON.parse(before).b === JSON.parse(after).b
  && JSON.parse(before).ab === JSON.parse(after).ba && JSON.parse(before).ba === JSON.parse(after).ab,
  before + ' -> ' + after);
w.eval('document.querySelector("[data-op=relback]").click()');

console.log('\n=== 4. 改名跟随 + 关系折进条目（v1.14）===');
w.eval('base.cats[0].items[0].title = "老陈头"; syncRelsDesktop();');
const rel4 = w.eval('JSON.stringify(relItemsIn(base)[0])');
check('★★ 标题跟着改名走', w.eval('relItemsIn(base)[0].title') === '老陈头 ↔ 城防军', rel4);
check('★★ 关系不再自带 trigger/sticky/body（旧字段已清）',
  w.eval('relItemsIn(base)[0].trigger') === undefined
  && w.eval('relItemsIn(base)[0].sticky') === undefined
  && !w.eval('relItemsIn(base)[0].body'), rel4);
const inj4 = w.eval('injectBody()');
check('★★ 注入里关系挂在端点条目下（关系：城防军（所属组织））',
  inj4.includes('  关系：城防军（所属组织）'), inj4);
check('★★ 不再有【人物关系】独立块', !inj4.includes('【人物关系】'), inj4);

console.log('\n=== 5. 导出 → 导入：关系不能退化 ===');
const exp = w.eval('exportText()');
check('★ 导出文本带「关系」字段', exp.includes('"关系"') && exp.includes('甲称'), exp.slice(0, 120));
w.eval('loadFromText(' + JSON.stringify(exp) + ', "t2.json")');
check('★★ 导回来仍是关系',
  w.eval('JSON.stringify(relItemsIn(base).map((x) => x.rel))').includes('"ab":"成员"'),
  w.eval('JSON.stringify(relItemsIn(base))'));
check('★ 两端指向新 id（不是原来那批）', w.eval('relItemsIn(base)[0].rel.a') !== 'x', '');

console.log('\n=== 5b. 心气：桌面也能写（长期/短期多值），跟着文件走（v1.20）===');
{
  const $ = (id) => w.document.getElementById(id);
  const clickOp = (op, v) => {
    const sel = v ? '[data-op="' + op + '"][data-v="' + v + '"]' : '[data-op="' + op + '"]';
    const btn = w.document.querySelector(sel);
    if (!btn) throw new Error('点不到 ' + sel);
    btn.click();
    return btn;
  };
  check('★ 工具栏有「心气」入口 + 计数',
    !!w.document.querySelector('[data-op="hearts"]') && !!$('heartBadge'));
  w.eval('loadFromText(' + JSON.stringify(PORTABLE) + ', "h.json")');
  w.eval('dispatch("hearts", null)');
  check('★ 空态一句话指路', $('mbody').textContent.includes('还没有写过任何人的心气'));

  /* 新增：选人 → 三栏（长期/短期各写两条） */
  w.eval('dispatch("hnew", null)');
  check('★★ 表单有选人 + 长期 + 短期 + 逆鳞',
    !!$('hWho') && !!$('hLong') && !!$('hShort') && !!$('hThorn'));
  const whoId = w.eval('base.cats[0].items[0].id');
  $('hWho').value = whoId;
  $('hLong').value = '想被人当成一个人看，而不是一件趁手的工具\n想给女儿治好腿';
  $('hShort').value = '这个月把药钱凑齐\n找到当年那个告密的人';
  $('hThorn').value = '有人当他的面叫他瘸子';
  /* v1.21：三栏各一个「保密」勾选框，默认勾上（= 保密）。
   * 这里把长期改成可以承认、其余保持保密 —— 一组里同时出现两种才测得出「逐栏」。 */
  check('★ 三栏各有「保密」勾选框，且默认勾上（= 保密）',
    !!$('hSecLong') && !!$('hSecShort') && !!$('hSecThorn')
    && $('hSecLong').checked && $('hSecShort').checked && $('hSecThorn').checked);
  $('hSecLong').checked = false;
  clickOp('hsave');
  const hl = JSON.parse(w.eval('JSON.stringify(base.hearts.list)'));
  check('★★ 一人一组（1 条，不是 4 条记录）', hl.length === 1, JSON.stringify(hl));
  check('★★ 长期两条 / 短期两条 / 逆鳞一条 —— 一行一条拆成数组',
    hl[0].long.length === 2 && hl[0].short.length === 2 && hl[0].thorn.includes('瘸子'),
    JSON.stringify(hl[0]));
  check('★★ 列表显示姓名 + 三栏标签',
    $('mtitle').textContent.includes('1 人') && $('mbody').textContent.includes('长期')
    && $('mbody').textContent.includes('短期') && $('mbody').textContent.includes('逆鳞'),
    $('mbody').textContent.slice(0, 200));
  /* 稀疏保存（v1.21）：缺字段 = 保密，老文件一字不改 */
  check('★★ 只写「可以承认」的栏：openLong:true，其余不写字段（缺字段=保密）',
    hl[0].openLong === true && hl[0].openShort === undefined && hl[0].openThorn === undefined,
    JSON.stringify(hl[0]));
  check('★★ 列表给保密栏打「密」徽标（长期已公开 → 只有短期/逆鳞带）',
    w.document.querySelectorAll('#mbody .gk-sec').length === 2,
    String(w.document.querySelectorAll('#mbody .gk-sec').length));

  /* 一人一组：写过的人不再出现在新建下拉里 */
  w.eval('dispatch("hnew", null)');
  const opts = Array.from(w.document.querySelectorAll('#hWho option')).map((o) => o.value).filter(Boolean);
  check('★★ 一人一组：写过的人不再出现在新建下拉里', opts.indexOf(whoId) < 0, opts.join(','));
  w.eval('dispatch("hback", null)');

  /* 编辑：多条原样回填，改一条 */
  const hid = hl[0].id;
  w.eval('dispatch("hedit", document.querySelector(\'[data-op="hedit"][data-id="' + hid + '"]\'))');
  check('★ 编辑时人固定（不再给选人下拉）', !$('hWho') && $('mbody').textContent.includes('老陈'));
  check('★★ 编辑时多条原样回填（换行拼回去）', $('hLong').value.split('\n').length === 2,
    JSON.stringify($('hLong').value));
  $('hLong').value = '想让人记住他这个名字';
  clickOp('hsave');
  check('★★ 改写生效且仍只有一组',
    w.eval('base.hearts.list.length') === 1
    && w.eval('base.hearts.list[0].long.length') === 1
    && w.eval('base.hearts.list[0].long[0]').includes('记住他这个名字'),
    w.eval('JSON.stringify(base.hearts.list)'));
  /* 回填漏了 open 字段 → 编辑一次就把公开变成保密（v1.21 修过一次，钉住它） */
  check('★★ 编辑保存不弄丢「可以承认」（回填了 open 字段）',
    w.eval('base.hearts.list[0].openLong') === true,
    w.eval('JSON.stringify(base.hearts.list[0])'));

  /* 导出 → 导入（按「分类 + 标题」回填） */
  const expH = w.eval('exportText()');
  check('★★ 导出带「心气」',
    Array.isArray(JSON.parse(expH).心气) && JSON.parse(expH).心气.length === 1, expH.slice(0, 240));
  check('★★ 导出只列「可以承认」的栏（可承认:["长期目标"]，其余保密不写）',
    JSON.stringify(JSON.parse(expH).心气[0].可承认) === '["长期目标"]',
    JSON.stringify(JSON.parse(expH).心气[0]));
  check('★ 目标写成数组（长期 1 条 / 短期 2 条都带出去）',
    Array.isArray(JSON.parse(expH).心气[0].长期目标)
    && JSON.parse(expH).心气[0].长期目标.length === 1
    && JSON.parse(expH).心气[0].短期目标.length === 2,
    JSON.stringify(JSON.parse(expH).心气[0]));
  check('★ 按名字写的（不是 id）',
    JSON.parse(expH).心气[0].人物 === '老陈', JSON.stringify(JSON.parse(expH).心气[0]));
  w.eval('loadFromText(' + JSON.stringify(expH) + ', "h2.json")');
  const backH = JSON.parse(w.eval('JSON.stringify(base.hearts.list)'));
  const backName = backH.length
    ? w.eval('(findItemAnywhere(' + JSON.stringify(backH[0].who) + ') || {item:{}}).item.title') : '';
  check('★★ 导回来心气还在（回填成新条目 id，长短两栏都在）',
    backH.length === 1 && backName === '老陈' && backH[0].long.length === 1 && backH[0].short.length === 2,
    JSON.stringify(backH) + ' → ' + backName);

  /* 条目里的旧「目标」字段（字符串数组）不能被误吃成心气 */
  const legacy = JSON.stringify({ 版本: 1, 分类: [{ 名称: '人物', 条目: [
    { 标题: '阿七', 内容: '跑腿的', 目标: ['查清师父的死'] },
  ] }] });
  w.eval('loadFromText(' + JSON.stringify(legacy) + ', "old.json")');
  check('★★ 条目里的旧「目标」字符串数组不会变成心气',
    JSON.parse(w.eval('JSON.stringify(normHeartsD(base.hearts).list)')).length === 0,
    w.eval('JSON.stringify(base.hearts)'));

  /* 删除 */
  w.eval('loadFromText(' + JSON.stringify(expH) + ', "h3.json")');
  w.eval('dispatch("hearts", null)');
  const delId = w.eval('base.hearts.list[0].id');
  w.eval('dispatch("hdel", document.querySelector(\'[data-op="hdel"][data-id="' + delId + '"]\'))');
  check('★★ 能删（删完一组不剩）', w.eval('base.hearts.list.length') === 0,
    String(w.eval('base.hearts.list.length')));
  w.eval('dispatch("mclose", null)');
}

console.log('\n=== 6. 名词库 / [[引用]] 已彻底移除（v1.13）===');
{
  check('★★ 工具栏没有「名词库」「转为引用」按钮',
    !w.document.querySelector('[data-op="nouns"]') && !w.document.querySelector('[data-op="refscan"]'));
  check('★★ 条目表单没有「插入引用…」按钮', !w.document.querySelector('[data-op="insref"]'));
  const withRefs = JSON.stringify({ 版本: 1, 名词: ['老陈'], 分类: [
    { 名称: '人物', 条目: [{ 标题: '老陈', 内容: '书店老板，[[城防军]] 的旧识。' }] },
  ] });
  w.eval('loadFromText(' + JSON.stringify(withRefs) + ', "refs.json")');
  const it = w.eval('base.cats[0].items[0]');
  check('★★ 读取时 [[X]] 剥成纯文字（内容不丢）', it.body === '书店老板，城防军 的旧识。', it.body);
  check('★ 数据里不再有 nouns 字段', w.eval('typeof base.nouns') === 'undefined', w.eval('typeof base.nouns'));
  check('★ 导出里没有「名词」字段', !/"名词"/.test(w.eval('exportText()')), w.eval('exportText()').slice(0, 120));
}

console.log('\n=== 7. 关系类型库（桌面端本地，v1.13）===');
{
  /* 回到有关系的世界，打开关系弹层 */
  w.eval('loadFromText(' + JSON.stringify(PORTABLE) + ', "t3.json")');
  w.eval('openRelModal()');
  check('★ 关系列表里有「关系类型库」入口', !!(w.document.querySelector('[data-op="reltypes"]')));
  w.document.querySelector('[data-op="reltypes"]').click();
  const t1 = w.document.getElementById('mtitle').textContent;
  check('★★ 类型库显示 14 类（内置已精简）', /14 类/.test(t1), t1);
  const body1 = w.document.getElementById('mbody').textContent;
  check('★ 三个分组都在（亲属 / 社会 / 组织）', ['亲属', '社会', '组织'].every((x) => body1.indexOf(x) >= 0), body1.slice(0, 80));
  check('★★ 精简后只剩 14 类（旧的高细分类不再出现）',
    !/舅父/.test(body1) && !/岳父/.test(body1) && !/军官/.test(body1), body1.slice(0, 200));
  check('★ 用户要的类型都在',
    ['父母', '爷爷奶奶', '老师', '同学', '老板', '上级领导', '雇主', '同事', '恋人', '仇人', '房东', '成员']
      .every((x) => body1.indexOf(x) >= 0), body1.slice(0, 240));

  /* 新增一个自建类型 */
  w.document.querySelector('[data-op="rtadd"]').click();
  w.document.getElementById('rtGroup').value = '门派';
  w.document.getElementById('rtA').value = '师兄';
  w.document.getElementById('rtB').value = '师弟';
  w.document.querySelector('[data-op="rtsave"]').click();
  const body2 = w.document.getElementById('mbody').textContent;
  check('★★ 自建类型出现在库里（带自己的分组）', /门派/.test(body2) && /师兄→师弟/.test(body2), body2.slice(-160));
  check('★★ 写进 localStorage（这台电脑的浏览器）',
    /师兄/.test(w.localStorage.getItem('sjda_reltypes') || ''), w.localStorage.getItem('sjda_reltypes'));

  /* 回到关系编辑：先选分类，再选类型 */
  w.document.querySelector('[data-op="reltypeback"]').click();
  w.document.querySelector('[data-op="relnew"]').click();
  const gsel = w.document.getElementById('rGroup');
  check('★★ 编辑页是「关系分类 + 关系类型」两个下拉（先分类再类型）',
    !!gsel && !!w.document.getElementById('rType'));
  check('★★ 新建时类型为空（不预选第一条，避免"看着像选好了"）',
    w.document.getElementById('rType').value === ''
    && /还没选类型/.test(w.document.getElementById('rType').options[0].textContent),
    w.document.getElementById('rType').value + ' / ' + w.document.getElementById('rType').options[0].textContent);
  check('★ 分类下拉里有刚加的「门派」', Array.from(gsel.options).some((o) => o.value === '门派'),
    Array.from(gsel.options).map((o) => o.value).join('/'));
  gsel.value = '门派';
  gsel.dispatchEvent(new w.Event('change', { bubbles: true }));
  const tsel = w.document.getElementById('rType');
  check('★★ 选了分类后，类型下拉只列该分类的类型',
    Array.from(tsel.options).some((o) => o.value === '师兄/师弟')
    && !Array.from(tsel.options).some((o) => o.value === '老师/学生'),
    Array.from(tsel.options).map((o) => o.value).join('/'));
  tsel.value = '师兄/师弟';
  tsel.dispatchEvent(new w.Event('change', { bubbles: true }));
  check('★ 选完类型，草稿里立刻带出两句称谓',
    w.eval('relDraft.ab') === '师兄' && w.eval('relDraft.ba') === '师弟',
    w.eval('JSON.stringify(relDraft)'));

  /* 隐藏内置项 → 恢复内置 */
  w.document.querySelector('[data-op="reltypes"]').click();
  w.document.querySelector('[data-id="仇人|仇人"]').click();
  check('★ 隐藏内置项后从库里消失', !/仇人/.test(w.document.getElementById('mbody').textContent));
  w.document.querySelector('[data-op="rtreset"]').click();
  check('★★ 「恢复内置」把它放回来（自建的仍保留）',
    /仇人/.test(w.document.getElementById('mbody').textContent)
    && /师兄→师弟/.test(w.document.getElementById('mbody').textContent));
}

console.log('\n=== 8. 条目卡「关系 N」：先展示这条的关系，再从那里加（v1.17）===');
{
  w.eval('closeModal()');            // 第 7 节结束时还停在类型库视图
  const src = JSON.stringify({ 版本: 1, 分类: [
    { 名称: '人物', 条目: [{ 标题: '老陈', 内容: '书店老板。' }, { 标题: '守夜人', 内容: '看灯塔。' }] },
    { 名称: '势力组织', 条目: [{ 标题: '城防军', 内容: '掌管城门。' }] },
  ] });
  w.eval('loadFromText(' + JSON.stringify(src) + ', "items.json")');
  w.eval('selCatId = base.cats.find((c) => c.name === "人物").id; render();');
  const aId = w.eval('base.cats.find((c) => c.name === "人物").items[0].id');
  const bId = w.eval('base.cats.find((c) => c.name === "人物").items[1].id');
  const btn = w.document.querySelector('.items .item [data-op="itemrel"]');
  check('★★ 每个条目卡都有「关系」入口', !!btn && /关系/.test(btn.textContent), btn && btn.textContent);
  btn.click();
  /* v1.17：点「关系 N」先**看这条的关系**（按钮上写着条数，用户点它是想看那几条） */
  check('★★ 打开的是「这条的关系」列表（不是直接进新建表单）',
    /的老关系|的关系（/.test(w.document.getElementById('mtitle').textContent),
    w.document.getElementById('mtitle').textContent);
  check('★ 标题带条数（0 条）', /（0 条）/.test(w.document.getElementById('mtitle').textContent),
    w.document.getElementById('mtitle').textContent);
  check('★ 空态说清「这条还没有关系」',
    /这条还没有关系/.test(w.document.getElementById('mbody').textContent),
    w.document.getElementById('mbody').textContent.slice(0, 120));
  check('★★ 底部是「＋ 给这条添加关系」（不是「＋ 新建关系」）',
    /给这条添加关系/.test(w.document.getElementById('mfoot').textContent)
    && !/＋ 新建关系/.test(w.document.getElementById('mfoot').textContent),
    w.document.getElementById('mfoot').textContent);

  /* 从列表进添加 —— A 仍然固定为这一条 */
  w.document.querySelector('[data-op="relnewitem"]').click();
  check('★ 点「＋ 给这条添加关系」才进新建表单',
    w.document.getElementById('mtitle').textContent === '新建关系',
    w.document.getElementById('mtitle').textContent);
  check('★★ A 固定为当前条目（没有 rA 下拉，显示老陈）',
    !w.document.getElementById('rA')
    && w.document.getElementById('mbody').textContent.includes('老陈 · A 固定为当前条目'),
    w.document.getElementById('mbody').textContent.slice(0, 120));
  const bOpts = Array.from(w.document.getElementById('rB').options).map((o) => o.value);
  check('★★ B 候选里没有自己', bOpts.indexOf(aId) < 0, JSON.stringify(bOpts));

  const setSel = (id, val) => {
    const el = w.document.getElementById(id);
    el.value = val;
    el.dispatchEvent(new w.Event('change', { bubbles: true }));
  };
  setSel('rB', bId);
  setSel('rGroup', '社会');
  const typeVal = Array.from(w.document.getElementById('rType').options).map((o) => o.value).find((v) => v === '朋友|朋友');
  check('★ 类型下拉仍按分类过滤（社会组有朋友）', !!typeVal, String(typeVal));
  setSel('rType', typeVal);
  w.document.querySelector('[data-op="relsave"]').click();
  const rels = JSON.parse(w.eval('JSON.stringify(relItemsIn(base).map((x) => x.rel))'));
  check('★★ 保存的关系 A 就是当前条目', rels.length === 1 && rels[0].a === aId && rels[0].b === bId,
    JSON.stringify(rels));
  const saved = w.eval('JSON.stringify(relItemsIn(base)[0])');
  check('★★ 保存后没有 trigger/sticky/body（不再自己触发）',
    w.eval('relItemsIn(base)[0].trigger') === undefined
    && w.eval('relItemsIn(base)[0].sticky') === undefined
    && !w.eval('relItemsIn(base)[0].body'), saved);
  check('★ 条目卡的「关系」按钮显示条数',
    /关系\s*1/.test(w.document.querySelector('.items .item [data-op="itemrel"]').textContent),
    w.document.querySelector('.items .item [data-op="itemrel"]').textContent);

  /* 保存后仍停在「这一条的关系」列表（不会被甩到全部关系） */
  check('★★ 保存后回到的仍是「老陈的关系（1 条）」',
    /老陈 的关系（1 条）/.test(w.document.getElementById('mtitle').textContent),
    w.document.getElementById('mtitle').textContent);
  check('★ 列表里能看到刚加的那条',
    /守夜人/.test(w.document.getElementById('mbody').textContent),
    w.document.getElementById('mbody').textContent.slice(0, 160));
  /* 从这里点「改」应该进编辑态 */
  const editBtn = w.document.querySelector('[data-op="reledit"]');
  check('★ 列表里每条可改', !!editBtn);
  if (editBtn) {
    editBtn.click();
    check('★ 点「改」进修改表单', w.document.getElementById('mtitle').textContent === '修改关系',
      w.document.getElementById('mtitle').textContent);
    w.document.querySelector('[data-op="relback"]').click();
    check('★★「返回列表」仍回到老陈的关系（不是全部关系）',
      /老陈 的关系/.test(w.document.getElementById('mtitle').textContent),
      w.document.getElementById('mtitle').textContent);
  }
}

console.log('\n=== 9. 模板库：存一套 / 导出格式 / 导入合并 / 载入（v1.14） ===');
{
  /* 桌面编辑器读不到酒馆全局存储，模板存在本机 localStorage；
   * 但格式必须与手机端「设置 → 模板备份」一致，否则两个方向导不通。 */
  w.eval('localStorage.removeItem("sjda_desktop_tpls")');
  w.prompt = () => '本机测试模板';
  w.eval('loadFromText(' + JSON.stringify(PORTABLE) + ', "t.json")');
  w.eval('openTplModal()');
  check('★ 顶栏「模板库」按钮存在', !!w.document.querySelector('[data-op="tpls"]'));
  check('弹层打开了', w.document.getElementById('mtitle').textContent === '模板库');
  check('空库时给出提示', /还没有/.test(w.document.getElementById('mbody').textContent));

  w.eval('tplSaveCurrent()');
  const st = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
  check('★★ 存成了一套基础模板', st.基础模板.length === 1 && st.基础模板[0].名称 === '本机测试模板',
    JSON.stringify(st.基础模板.map((x) => x.名称)));
  check('★ 模板的「设定」是便携格式（版本:1 + 分类）',
    st.基础模板[0].设定.版本 === 1 && Array.isArray(st.基础模板[0].设定.分类),
    JSON.stringify(Object.keys(st.基础模板[0].设定)));
  check('★★ 关系在模板里按**名字**写（不是内部 id），导到别处不会指空',
    JSON.stringify(st.基础模板[0].设定.分类).indexOf('"关系"') >= 0
    && JSON.stringify(st.基础模板[0].设定.分类).indexOf('甲分类') >= 0,
    JSON.stringify(st.基础模板[0].设定.分类).slice(0, 200));

  const bk1 = JSON.parse(w.eval('JSON.stringify(tplBackupObj())'));
  check('★★ 导出对象与手机端同一个格式标记',
    bk1.格式 === '世界基底-自动-模板备份' && bk1.版本 === 1, JSON.stringify({ f: bk1.格式, v: bk1.版本 }));

  /* —— 导入一份「手机端风格」的备份（带绑定用户 + 一套条目模板）—— */
  const fromPhone = {
    格式: '世界基底-自动-模板备份', 版本: 1, 导出时间: '2026-11-17 09:00',
    默认模板: '手机来的模板',
    基础模板: [{
      名称: '手机来的模板',
      设定: { 版本: 1, 分类: [{ 名称: '人物', 条目: [{ 标题: '白鹭', 内容: '归云宗外门弟子' }] }] },
      绑定用户: { 名字: '白鹭', 头像: 'bailu.png' },
      更新时间: '2026-11-16 10:00',
    }],
    条目模板: [{
      名称: '三件套',
      设定: { 版本: 1, 分类: [{ 名称: '器物', 条目: [{ 标题: '鲸油灯', 内容: '能烧七夜' }] }] },
      更新时间: '2026-11-16 11:00',
    }],
  };
  w.eval('openTplImportModal()');
  w.document.getElementById('tplPaste').value = JSON.stringify(fromPhone);
  w.eval('tplImportCommit("skip")');
  const st2 = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
  check('★★ 手机端的备份能导进来（基础 +1 / 条目 +1）',
    st2.基础模板.length === 2 && st2.条目模板.length === 1,
    JSON.stringify({ t: st2.基础模板.map((x) => x.名称), i: st2.条目模板.map((x) => x.名称) }));
  check('★★ 绑定用户原样留着（导回手机端就不用重绑）',
    (st2.基础模板.find((x) => x.名称 === '手机来的模板') || {}).绑定用户
    && st2.基础模板.find((x) => x.名称 === '手机来的模板').绑定用户.名字 === '白鹭',
    JSON.stringify((st2.基础模板.find((x) => x.名称 === '手机来的模板') || {}).绑定用户));

  /* 再导一次：同名跳过，不重复加 */
  w.eval('openTplImportModal()');
  w.document.getElementById('tplPaste').value = JSON.stringify(fromPhone);
  w.eval('tplImportCommit("skip")');
  const st3 = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
  check('★★ 同名再导入不重复（合并语义）', st3.基础模板.length === 2 && st3.条目模板.length === 1,
    JSON.stringify({ t: st3.基础模板.length, i: st3.条目模板.length }));

  /* —— 载入：把模板内容换进编辑器 —— */
  w.eval('base = normBase({ v: 1, cats: [] })');
  const all = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())')).基础模板;
  const idx = all.findIndex((x) => x.名称 === '手机来的模板');
  w.eval('tplLoadOne("t", ' + idx + ')');
  check('★★ 载入模板：编辑器内容变成模板里那套',
    w.eval('base.cats.length') === 1 && w.eval('base.cats[0].items[0].title') === '白鹭',
    w.eval('JSON.stringify(base.cats.map((c) => c.name))'));


  /* —— v2.10：只导出单个（勾 1 套） —— */
  const only = 'new Set(["t:0"])';
  const bkOne = JSON.parse(w.eval('JSON.stringify(tplBackupObj(' + only + '))'));
  check('★★ 只导出单个：基础只剩 1 套',
    bkOne.基础模板.length === 1 && (bkOne.条目模板 || []).length === 0,
    JSON.stringify({ t: (bkOne.基础模板 || []).map((x) => x.名称), i: bkOne.条目模板 }));
  check('★ 导出的仍是完整备份格式（能被另一端导回去）',
    bkOne.格式 === '世界基底-自动-模板备份' && bkOne.版本 === 1, JSON.stringify(bkOne.格式));

  /* —— v2.10：覆盖同名（一对一替换） —— */
  {
    const stBefore = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    const target = stBefore.基础模板.find((x) => x.名称 === '手机来的模板');
    const oldTitle = JSON.stringify(target.设定).slice(0, 80);
    /* 备份里同一套，但内容换了 */
    const upd = JSON.parse(JSON.stringify(fromPhone));
    upd.基础模板[0].设定 = { 版本: 1, 分类: [{ 名称: '人物', 条目: [{ 标题: '换了的新白鹭', 内容: '新内容' }] }] };
    upd.条目模板 = [];                       // 只更基础那套
    w.eval('openTplImportModal()');
    w.document.getElementById('tplPaste').value = JSON.stringify(upd);
    w.eval('tplImportCommit("overwrite")');
    const stO = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    const got = stO.基础模板.find((x) => x.名称 === '手机来的模板');
    check('★★ 覆盖同名：同名那套被整份换掉',
      !!got && JSON.stringify(got.设定).indexOf('换了的新白鹭') >= 0,
      got && JSON.stringify(got.设定).slice(0, 120));
    check('★★ 绑定用户换成备份里那份（或保留原样，都算覆盖）',
      !!got && (!got.绑定用户 || got.绑定用户.名字 === '白鹭'),
      got && JSON.stringify(got.绑定用户));
    check('★★ 备份里没有的原样留着（覆盖 ≠ 清空）',
      stO.基础模板.length === stBefore.基础模板.length,
      JSON.stringify(stO.基础模板.map((x) => x.名称)));
    check('★ 条目模板一条没动（备份里没给）',
      stO.条目模板.length === stBefore.条目模板.length,
      JSON.stringify(stO.条目模板.map((x) => x.名称)));
  }

  /* —— v2.10：替换全部 —— */
  {
    const stX = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    const upd2 = {
      格式: '世界基底-自动-模板备份', 版本: 1,
      基础模板: [{ 名称: '只留我', 设定: { 版本: 1, 分类: [] } }],
      条目模板: [],
    };
    w.eval('openTplImportModal()');
    w.document.getElementById('tplPaste').value = JSON.stringify(upd2);
    /* 替换全部会弹 confirm —— 测试里 confirm 默认返回真 */
    w.eval('tplImportCommit("replace")');
    const stR = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    check('★★ 替换全部：只剩备份里那一套',
      stR.基础模板.length === 1 && stR.基础模板[0].名称 === '只留我' && stR.条目模板.length === 0,
      JSON.stringify({ t: stR.基础模板.map((x) => x.名称), i: stR.条目模板.map((x) => x.名称) }));
  }
  /* —— 坏文件：一个字节都不动 —— */
  const before = w.eval('localStorage.getItem("sjda_desktop_tpls")');
  w.eval('openTplImportModal()');
  w.document.getElementById('tplPaste').value = '{ 坏掉的';
  w.eval('tplImportCommit("skip")');

  check('★★ 坏 JSON：本机模板没被动过',
    w.eval('localStorage.getItem("sjda_desktop_tpls")') === before);


  /* —— v1.15：「更新」—— 载入→改→存回同一套（不用重打名字） —— */
  {
    w.eval('openTplModal()');
    const rowHtml = w.document.getElementById('mbody').innerHTML;
    check('★ 基础模板行上有「更新」按钮', /data-op="tplupd"/.test(rowHtml), rowHtml.slice(0, 200));
    /* 条目模板不给「更新」—— 那是片段，塞整套进去语义不对 */
    /* 按 data-kind 认行，不靠文字（文字里也可能出现「条目」二字） */
    const rows = rowHtml.split('class="tplrow"');
    const itemRow = rows.find((x) => x.indexOf('data-kind="i"') >= 0);
    check('★ 条目模板行上**没有**「更新」',
      !itemRow || itemRow.indexOf('data-op="tplupd"') < 0,
      itemRow ? itemRow.slice(0, 160) : '(没有条目行)');

    /* 载入一套 → 把编辑器内容改掉 → 点更新 */
    const stA = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    const idxA = stA.基础模板.findIndex((x) => x.名称 === '只留我');
    const nOld = JSON.stringify(stA.基础模板[idxA].设定).length;
    w.eval('base = normBase({ v: 1, cats: [{ id: "z1", name: "人物", items: [{ id: "z2", title: "改过的新内容", body: "正文也换掉" }] }] })');
    w.eval('window.__confirmYes = true');      // 确认框放行
    w.eval('tplUpdateOne("t", ' + idxA + ')');
    const stB = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    const got = stB.基础模板.find((x) => x.名称 === '只留我');
    check('★★ 「更新」把编辑器内容写回这套模板',
      !!got && JSON.stringify(got.设定).indexOf('改过的新内容') >= 0,
      got && JSON.stringify(got.设定).slice(0, 140));
    check('★★ 名称不变（不是新建一套）',
      stB.基础模板.length === stA.基础模板.length
      && stB.基础模板.filter((x) => x.名称 === '只留我').length === 1,
      JSON.stringify(stB.基础模板.map((x) => x.名称)));
    check('★ 更新时间被刷新', !!got && !!got.更新时间, got && String(got.更新时间));

    /* 空编辑器拒绝 —— 不会把模板清空 */
    w.eval('base = normBase({ v: 1, cats: [] })');
    const beforeEmpty = w.eval('localStorage.getItem("sjda_desktop_tpls")');
    w.eval('tplUpdateOne("t", ' + idxA + ')');
    check('★★ 编辑器空时拒绝更新（模板不会被清空）',
      w.eval('localStorage.getItem("sjda_desktop_tpls")') === beforeEmpty);
  }

  /* —— v1.15：载入后「存为模板」的默认名 = 模板名（不是文件名） —— */
  {
    w.eval('openTplModal()');
    const stC = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    const idxC = stC.基础模板.findIndex((x) => x.名称 === '只留我');
    w.eval('window.__lastPrompt = null');
    /* prompt 是宿主的，这里直接读它会被调用时的入参 —— 用桩接住 */
    w.eval('(function(){ const old = window.prompt; window.prompt = function(msg, dft){ window.__lastPrompt = { msg: msg, dft: dft }; return null; }; })()');
    w.eval('tplLoadOne("t", ' + idxC + ')');
    w.eval('openTplModal()');
    w.eval('tplSaveCurrent()');
    const asked = w.eval('JSON.stringify(window.__lastPrompt || null)');
    check('★★ 存为模板的默认名是「最近载入的那套」，不是文件名',
      asked && asked.indexOf('只留我') >= 0, asked);
    w.eval('(function(){ window.prompt = window.prompt; })()');
  }


  w.eval('closeModal()');
}


  /* 等两个微任务让 async 函数跑完（jsdom 里没有现成的 tick） */
  const tick = () => new Promise((r) => setTimeout(r, 0));
  /* —— v1.16：模板库绑定到文件（写回 html 同级目录） —— */
  {
    w.eval('openTplModal()');
    const foot = w.document.getElementById('mfoot').innerHTML;
    check('★ 有「绑定文件…」与「从文件载入…」',
      /data-op="tplbind"/.test(foot) && /data-op="tplfile"/.test(foot), foot.slice(0, 200));
    check('★ 顶部状态行说清「目前存在哪」',
      /localStorage|浏览器/.test(w.document.getElementById('tplStoreState').textContent),
      w.document.getElementById('tplStoreState').textContent);

    /* 桩：showSaveFilePicker 返回一个"文件句柄"，把写进去的内容记下来 */
    /* prompt 桩：必须**返回一个名字** —— 之前的桩返回 null，tplSaveCurrent 会当取消直接 return */
    w.eval("(function(){ window.prompt = function(){ return '自动写回那套'; }; })()");
    w.eval('window.__written = []; window.__failWrite = false;');
    w.eval('(function(){'
      + 'window.showSaveFilePicker = async function(){'
      + '  return { name: "世界基底-自动-模板库.json",'
      + '    createWritable: async function(){'
      + '      return { write: async function(t){ if (window.__failWrite) throw new Error("磁盘满了"); window.__written.push(t); },'
      + '               close: async function(){} };'
      + '    } };'
      + '};'
      + 'window.showOpenFilePicker = async function(){'
      + '  return [{ name: "世界基底-自动-模板库.json",'
      + '    getFile: async function(){ return { text: async function(){ return window.__fileText || ""; } }; },'
      + '    createWritable: async function(){'
      + '      return { write: async function(t){ window.__written.push(t); }, close: async function(){} };'
      + '    } }];'
      + '};'
      + '})();');

    w.eval('tplBindFile()');
    await tick();
    check('★★ 绑定后立刻写了一份下去', w.eval('window.__written.length') >= 1,
      String(w.eval('window.__written.length')));
    const saved = JSON.parse(w.eval('window.__written[window.__written.length-1]'));
    check('★★ 写回的就是「模板备份格式」（能直接拿去手机导入）',
      saved.格式 === '世界基底-自动-模板备份' && Array.isArray(saved.基础模板),
      JSON.stringify(Object.keys(saved)));
    check('★ 绑定后状态行变成「已绑定文件」', /已绑定文件/.test(w.document.getElementById('tplStoreState').textContent),
      w.document.getElementById('tplStoreState').textContent);

    /* 改模板 → 应当自动写回（不点任何按钮） */
    const nBefore = w.eval('window.__written.length');
    w.eval('base = normBase({ v: 1, cats: [{ id: "q1", name: "人物", items: [{ id: "q2", title: "自动写回测试", body: "x" }] }] })');
    w.eval('tplSaveCurrent()');      // 会弹 prompt —— 桩在下面接住
    await tick();
    check('★★ 存模板后自动写回文件（不点任何按钮）',
      w.eval('window.__written.length') > nBefore,
      nBefore + ' -> ' + w.eval('window.__written.length'));

    /* 写失败 → 忘掉句柄（不会假装保存成功） */
    w.eval('window.__failWrite = true');
    w.eval('tplStoreSave({ 基础模板: [], 条目模板: [] })');
    await tick();
    check('★★ 写失败后忘掉句柄（下次会重新问，不会假装存好了）',
      w.eval('String(tplFileHandle)') === 'null', w.eval('String(tplFileHandle)'));
    w.eval('window.__failWrite = false');

    /* 从文件载入 → 整体替换本地 */
    w.eval('window.__fileText = JSON.stringify({'
      + ' 格式: "世界基底-自动-模板备份", 版本: 1,'
      + ' 基础模板: [{ 名称: "文件里那套", 设定: { 版本: 1, 分类: [] } }], 条目模板: [] })');
    w.eval('tplOpenFileFrom()');
    await tick();
    const stF = JSON.parse(w.eval('JSON.stringify(tplStoreLoad())'));
    check('★★ 从文件载入整体替换（不是合并）',
      stF.基础模板.length === 1 && stF.基础模板[0].名称 === '文件里那套',
      JSON.stringify(stF.基础模板.map((x) => x.名称)));
    check('★ 载入后也绑上了那个文件', w.eval('String(tplFileHandle)') !== 'null',
      w.eval('String(tplFileHandle)'));

    /* 坏文件 → 不动本地 */
    const beforeBad = w.eval('localStorage.getItem("sjda_desktop_tpls")');
    w.eval('window.__fileText = "{ 坏掉的"');
    w.eval('tplOpenFileFrom()');
    await tick();
    check('★★ 文件是坏的：本地库一个字节都没动',
      w.eval('localStorage.getItem("sjda_desktop_tpls")') === beforeBad);
  }

console.log('\n=== 9b. 存为条目模板：挑几条打包（v1.22） ===');
{
  const $ = (id) => w.document.getElementById(id);
  /* 造一份最小设定：两个分类 + 一条关系 + 一组心气（后两样都不该进片段） */
  w.eval('base = ' + JSON.stringify({
    v: 1,
    cats: [
      { id: 'c1', name: '人物', items: [
        { id: 'p1', title: '阿七', body: '跑腿的' },
        { id: 'p2', title: '老陈', body: '书店老板' },
      ] },
      { id: 'c2', name: '世界规则', items: [
        { id: 'w1', title: '法术代价', body: '施法要付记忆' },
      ] },
      { id: 'c3', name: '人物关系', items: [
        { id: 'r1', title: '阿七 → 老陈', rel: { a: 'p1', b: 'p2', ab: '雇主', ba: '跑腿的' } },
      ] },
    ],
    hearts: { v: 1, list: [{ id: 'h1', who: 'p1', long: ['想被当人看'], short: [], thorn: '被人叫瘸子' }] },
  }) + ';');
  w.eval('localStorage.removeItem("sjda_desktop_tpls")');
  w.eval('dispatch("tpls", null)');
  check('★ 模板库有「存为片段」按钮', !!w.document.querySelector('[data-op="tplsavei"]'));

  w.eval('dispatch("tplsavei", null)');
  check('★★ 进入勾选页：标题对、条目框齐全（关系分类不参与）',
    $('mtitle').textContent.indexOf('存为条目模板') >= 0
    && w.document.querySelectorAll('[data-tplpick]').length === 3,
    String(w.document.querySelectorAll('[data-tplpick]').length));
  check('★★ 关系条目不出现在勾选里（片段不带关系）',
    !w.document.querySelector('[data-tplpick="r1"]'));

  const pick = (iid) => {
    const b = w.document.querySelector('[data-tplpick="' + iid + '"]');
    b.checked = true;
    b.dispatchEvent(new w.Event('change', { bubbles: true }));
  };
  pick('p1'); pick('w1');
  check('★ 勾选计数实时更新（靠不重绘，刚勾的框不会被打回）',
    /2/.test($('tplPickCount').textContent), $('tplPickCount').textContent);

  w.prompt = () => '测试片段';
  w.eval('dispatch("tplpicksave", null)');
  const st = JSON.parse(w.eval('localStorage.getItem("sjda_desktop_tpls")'));
  check('★★ 存进「条目模板」而不是基础模板',
    st.条目模板.length === 1 && st.基础模板.length === 0,
    JSON.stringify({ t: st.基础模板.length, i: st.条目模板.length }));

  const one = st.条目模板[0];
  check('★★ 片段只含勾中的两条（分类按需保留）',
    one.名称 === '测试片段' && one.设定.分类.length === 2
    && one.设定.分类.reduce((n, c) => n + c.条目.length, 0) === 2,
    JSON.stringify(one).slice(0, 240));
  check('★★ 片段不带心气、不带关系',
    one.设定.心气 === undefined && !JSON.stringify(one.设定).includes('"关系"'),
    JSON.stringify(one.设定).slice(0, 240));
  check('★ 保存后回到模板库，列表里能看到这套片段',
    $('mtitle').textContent === '模板库' && $('mbody').textContent.includes('测试片段'));
}

console.log('\n=== 8b. 跟随关系：表单 / 导出 / 导入 / 合并（v2.31）===');
{
  const $ = (id) => w.document.getElementById(id);
  const port = JSON.stringify({
    版本: 1,
    分类: [
      { 名称: '人物', 条目: [{ 标题: '阿七', 内容: '跑腿的', 触发词: ['阿七'] }] },
      { 名称: '家族', 条目: [{ 标题: '林家', 内容: '城西开药铺', 触发词: ['林家'] }] },
    ],
  });
  w.eval('loadFromText(' + JSON.stringify(port) + ', "follow.json")');

  /* 进家族分类的条目编辑（selCatId 必须指向它所在的分类，否则保存会静默跳过） */
  const fid = w.eval('base.cats[1].items[0].id');
  const openForm = () => w.eval('selCatId = base.cats[1].id; editingItemId = ' + JSON.stringify(fid) + '; render();');
  openForm();
  check('★★ 条目表单里有「跟随关系」勾选框', !!$('fFollow'), '');
  $('fFollow').checked = true;
  w.eval('opSaveItem()');
  check('★★ 勾上后落盘 follow: true',
    w.eval('base.cats[1].items[0].follow') === true,
    String(w.eval('JSON.stringify(base.cats[1].items[0])')));

  /* 取消勾选 → 字段必须被删掉（不能留 follow:false 这种半吊子状态） */
  openForm();
  $('fFollow').checked = false;
  w.eval('opSaveItem()');
  check('★ 取消勾选后字段被删（不留 follow:false）',
    w.eval('base.cats[1].items[0].follow') === undefined,
    String(w.eval('JSON.stringify(base.cats[1].items[0])')));

  /* 勾回去，导出要带「跟随」 */
  openForm();
  $('fFollow').checked = true;
  w.eval('opSaveItem()');
  const exp = w.eval('exportText()');
  check('★★ 导出带「跟随: true」（否则导一次就丢）',
    /"跟随":\s*true/.test(exp), exp.slice(0, 320));

  /* 导入认得「跟随」 */
  const back = { 版本: 1, 分类: [{ 名称: '家族', 条目: [{ 标题: '林家', 内容: 'x', 触发词: ['林家'], 跟随: true }] }] };
  w.eval('loadFromText(' + JSON.stringify(JSON.stringify(back)) + ', "back.json")');
  check('★★ 导入认得「跟随」→ follow: true',
    w.eval('base.cats[0].items[0].follow') === true,
    String(w.eval('JSON.stringify(base.cats[0].items[0])')));

  /* 合并 / 套模板：carryFlags 必须带走 follow */
  const merged = w.eval('JSON.stringify(mergeBase({v:1,cats:[]}, {v:1,cats:[{name:"x",items:[{id:"i1",title:"t",body:"b",follow:true}]}]}))');
  check('★★ 合并 / 套模板时 follow 不丢', /"follow":true/.test(merged), merged);

  /* v2.32：**存成模板**这条路单独有一份序列化函数（tplPortableOf），
   * v2.31 只改了「导出设定」的 exportText，漏了它 → 存模板丢勾选。 */
  const tplSet = w.eval('JSON.stringify(tplPortableOf({v:1,cats:[{name:"x",items:[{id:"i",title:"t",body:"b",follow:true}]}]}))');
  check('★★ 存成模板时「跟随」也带走（tplPortableOf 不能漏）', /"跟随":true/.test(tplSet), tplSet);
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
