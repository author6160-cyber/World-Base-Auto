/* ============================================================
 * 世界基底（自动） · 桌面编辑器回归（离线单文件 HTML · jsdom）
 * 覆盖：
 *   ① 旧数据只读展示（旧设定导出 v1 / 旧模板备份 v1 / v2 备份里的旧模板）
 *   ② 新模板「新样式」可视化编辑：8 类固定 / Schema 表单 / 二级 / 地理树 / 固定关系（R1–R7）/
 *      必填与重名校验 / 新建时直接加关系 / 级联删除 / 导出（模板备份 + 便携设定）/ 导入 v2
 *   ③ Schema 与插件 script/编辑器.src.js 逐项防漂移
 * 跑法： node _test/test-desktop.mjs
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

function jsdomUrlCandidates() {
  const list = [];
  if (process.env.ST_JSDOM_URL) list.push(process.env.ST_JSDOM_URL);
  try {
    const ws = path.resolve(path.dirname(process.execPath), '..', '..', 'workspace', 'node_modules');
    list.push(pathToFileURL(path.join(ws, 'jsdom', 'lib', 'api.js')).href);
  } catch (e) { /* ignore */ }
  list.push('jsdom');
  return list;
}
let JSDOM;
{
  let lastErr = null;
  for (const c of jsdomUrlCandidates()) {
    if (!c) continue;
    try { ({ JSDOM } = await import(c)); break; } catch (e) { lastErr = e; }
  }
  if (!JSDOM) { console.log('SKIP: 未安装 jsdom（' + (lastErr && lastErr.message) + '）'); process.exit(0); }
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, '桌面编辑器.html'), 'utf8');
const PLUGIN_SRC = fs.readFileSync(path.join(ROOT, 'script', '编辑器.src.js'), 'utf8');

let pass = 0, fail = 0;
const check = (n, c, e) => c ? (pass++, console.log('  PASS  ' + n)) : (fail++, console.log('  FAIL  ' + n + (e ? '  >> ' + e : '')));

const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/desktop.html' });
const win = dom.window;
const doc = win.document;
win.confirm = () => true;
const api = win.__wbaDesktop;
check('页面脚本已加载（__wbaDesktop：旧展示 / 校验 / 新编辑器 API）', !!(api && api.renderOld && api.validate && api.schema && api.getState && api.portableOfState));

/* ---------- DOM 驱动小工具 ---------- */
const click = (el) => { if (!el) throw new Error('click null'); el.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); };
const fire = (el, type) => el.dispatchEvent(new win.Event(type, { bubbles: true }));
const setVal = (el, v) => { el.value = v; fire(el, 'input'); fire(el, 'change'); };
const st = () => api.getState();
const itemsOf = (cat) => (st().cats[cat] || []);
const findIt = (cat, title) => itemsOf(cat).find((x) => x.title === title);
const totalItems = () => Object.keys(st().cats).reduce((n, c) => n + st().cats[c].length, 0);
const catRow = (name) => Array.from(doc.querySelectorAll('.sjda-catrow')).find((c) => c.querySelector('.sjda-cardname').textContent === name);
const openCat = (name) => {
  const c = catRow(name);
  const body = c.querySelector('.sjda-cardbody');
  if (!body || body.style.display === 'none') click(c.querySelector('[data-d-opencat]'));
};
const formOpen = () => !!doc.querySelector('.sjda-formpage');
const msg = () => doc.getElementById('newMsg').textContent;
const setT = (v) => setVal(doc.querySelector('[data-d-f-title]'), v);
const setF = (k, v) => {
  const el = doc.querySelector('.sjda-field[data-d-field="' + k + '"] [data-d-f]');
  if (!el) throw new Error('no field ' + k);
  setVal(el, v);
};
const save = () => click(doc.querySelector('[data-d-saveitem]'));
const back = () => click(doc.querySelector('[data-d-formback]'));
const openAdd = (name) => click(catRow(name).querySelector('[data-d-additem]'));
const editItem = (cat, title) => {
  if (formOpen()) back();
  openCat(cat);
  const row = catRow(cat);
  const el = Array.from(row.querySelectorAll('[data-d-item]')).find((x) => {
    const t = x.querySelector('.sjda-itemtitle, .sjda-geotitle');
    return t && t.textContent === title;
  });
  if (!el) throw new Error('no item ' + cat + ' › ' + title);
  click(el.querySelector('[data-d-edititem]'));
};
const modalBox = () => doc.querySelector('#modalRoot .sjda-sheetbox');
const pickRel = (btnKey) => {
  const b = Array.from(doc.querySelectorAll('[data-d-reladdk="' + btnKey + '"]'));
  if (!b.length) throw new Error('no relation add button: ' + btnKey);
  click(b[0]);
};
const finishRel = (text, labels) => {
  const box = modalBox();
  if (!box) throw new Error('no relation modal');
  const sel = box.querySelector('[data-d-rl-target]');
  const opt = Array.from(sel.options).find((o) => o.textContent.trim() === text);
  if (!opt) throw new Error('no option 「' + text + '」 in: ' + Array.from(sel.options).map((o) => o.textContent.trim()).join(' | '));
  sel.value = opt.value;
  fire(sel, 'change');
  if (labels) {
    if (labels.one != null) setVal(box.querySelector('[data-d-rl-one]'), labels.one);
    if (labels.my != null) setVal(box.querySelector('[data-d-rl-my]'), labels.my);
    if (labels.back != null) setVal(box.querySelector('[data-d-rl-back]'), labels.back);
  }
  click(box.querySelector('[data-d-rladdok]'));
};
const quickAdd = (cat, title, fields, opts) => {
  if (formOpen()) back();
  openAdd(cat);
  if (opts && opts.sub) {
    const s = doc.querySelector('[data-d-f-sub]');
    s.value = opts.sub;
    fire(s, 'change');
  }
  setT(title);
  Object.keys(fields || {}).forEach((k) => setF(k, fields[k]));
  save();
  const got = findIt(cat, title);
  if (!got) throw new Error('quickAdd failed: ' + cat + ' › ' + title + ' — ' + msg());
  return got;
};
const formText = () => (doc.querySelector('.sjda-formpage') || doc.body).textContent;
const tmpJson = (name, obj) => {
  const p = path.join(os.tmpdir(), 'wba-desktop-' + name + '-' + Date.now() + '.json');
  fs.writeFileSync(p, JSON.stringify(obj, null, 2));
  return p;
};
const runCheckWorld = (obj) => {
  const tmp = tmpJson('cw', obj);
  let out = '', code = 0;
  try { out = execFileSync(process.execPath, [path.join(ROOT, '_test', 'check-world.mjs'), tmp, '--quiet'], { encoding: 'utf8' }); }
  catch (e) { code = 1; out = String((e && e.stdout) || (e && e.message) || ''); }
  try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
  return { code, out };
};

console.log('\n=== 1. 旧设定导出（版本 1 便携格式）只读展示 ===');
{
  const oldPortable = {
    版本: 1,
    分类: [
      { 名称: '人物', 条目: [
        { 标题: '林知夏', 内容: '17 岁，学生。', 触发词: ['林知夏'], 粘性: 2, 关系: { 甲: '林知夏', 甲分类: '人物', 乙: '沈砚', 乙分类: '人物', 甲称: '同学', 乙称: '同学' } },
        { 标题: '老陈', 内容: '码头帮的人。', 停用: true },
      ] },
      { 名称: '地理', 条目: [{ 标题: '雾港', 内容: '终年有雾的港口城市。' }] },
    ],
  };
  const r = api.renderOld(oldPortable);
  check('解析成功（2 组 / 3 条 / 1 条旧关系）', r.ok && r.groups === 2 && r.total === 3 && r.rels === 1, JSON.stringify(r));
  const view = doc.getElementById('oldView').textContent;
  const rel = doc.getElementById('relView').textContent;
  check('旧样式展示标题 / 正文 / 触发词 / 粘性 / 停用', /林知夏/.test(view) && /17 岁，学生。/.test(view) && /触发词：林知夏/.test(view) && /粘性 2/.test(view) && /停用/.test(view), view);
  check('关系清单带两端分类与称谓', /林知夏（人物） ↔ 沈砚（人物）/.test(rel) && /甲称：同学/.test(rel), rel);
}

console.log('\n=== 2. 旧模板备份（版本 1 / 版本 2 里的旧模板）只读展示 ===');
{
  const backup = {
    格式: '世界基底-自动-模板备份', 版本: 1,
    基础模板: [{ 名称: '云港', 设定: { 版本: 1, 分类: [{ 名称: '世界规则', 条目: [{ 标题: '灵气', 内容: '人人可感。' }] }] } }],
    条目模板: [],
  };
  const r = api.renderOld(backup);
  check('模板备份 v1 解析成功（1 组 / 1 条）', r.ok && r.groups === 1 && r.total === 1, JSON.stringify(r));
  check('展示带模板名与分类', /\[基础模板\] 云港 · 世界规则/.test(doc.getElementById('oldView').textContent));
  const backup2 = {
    格式: '世界基底-自动-模板备份', 版本: 2,
    基础模板: [{ 名称: '新港', 设定: { 分类: [{ 名称: '器物', 条目: [{ 标题: '断水刀', 字段: { 介绍: '一把刀。' } }] }], 关系: [] } }],
    旧模板备份: [{ 类别: '基础模板', 名称: '旧港', 原对象: { 版本: 1, 分类: [{ 名称: '人物', 条目: [{ 标题: '旧人', 内容: '旧正文。' }] }] } }],
  };
  const r2 = api.renderOld(backup2);
  check('版本 2 备份：也能只读展示旧模板备份', r2.ok && /\[旧模板备份·基础模板\] 旧港 · 人物/.test(doc.getElementById('oldView').textContent) && /旧正文。/.test(doc.getElementById('oldView').textContent), doc.getElementById('oldView').textContent.slice(0, 200));
}

console.log('\n=== 3. Schema 防漂移：桌面编辑器与插件逐项一致 ===');
{
  const pickArr = (name) => {
    const m = PLUGIN_SRC.match(new RegExp('const\\s+' + name + '\\s*=\\s*(\\[[\\s\\S]*?\\n  \\]);'));
    if (!m) throw new Error('插件找不到 ' + name);
    return new Function('return ' + m[1])();
  };
  const pickObj = (name) => {
    const m = PLUGIN_SRC.match(new RegExp('const\\s+' + name + '\\s*=\\s*(\\{[\\s\\S]*?\\n  \\});'));
    if (!m) throw new Error('插件找不到 ' + name);
    return new Function('return ' + m[1])();
  };
  const pCats = pickArr('CAT_DEFS');
  const pRels = pickObj('REL_DEFS');
  const pFrel = pickObj('FIELD_REL');
  const pSpec = pickObj('REL_PICK_SPEC');
  check('CAT_DEFS（8 类字段 / 二级 / 必填 / 关系字段）完全一致', JSON.stringify(pCats) === JSON.stringify(api.schema.CAT_DEFS),
    '\n插件=' + JSON.stringify(pCats) + '\n桌面=' + JSON.stringify(api.schema.CAT_DEFS));
  check('REL_DEFS（R1–R7 端点 / 基数 / 称谓模式）完全一致', JSON.stringify(pRels) === JSON.stringify(api.schema.REL_DEFS),
    '\n插件=' + JSON.stringify(pRels) + '\n桌面=' + JSON.stringify(api.schema.REL_DEFS));
  check('FIELD_REL（关系型字段 → 关系）完全一致', JSON.stringify(pFrel) === JSON.stringify(api.schema.FIELD_REL));
  check('REL_PICK_SPEC（关系添加规格 / 候选分类）完全一致', JSON.stringify(pSpec) === JSON.stringify(api.schema.REL_PICK_SPEC),
    '\n插件=' + JSON.stringify(Object.keys(pSpec)) + '\n桌面=' + JSON.stringify(Object.keys(api.schema.REL_PICK_SPEC)));
}

console.log('\n=== 4. 新样式编辑器：8 类总览 + Schema 表单 + 必填 / 重名 / 开关 / 排序 ===');
{
  const rows = Array.from(doc.querySelectorAll('.sjda-catrow'));
  check('初始渲染固定 8 类（顺序锁死）', rows.map((c) => c.querySelector('.sjda-cardname').textContent).join('|') === '世界规则|地理环境|律法制度|势力组织|角色|器物|历史|力量体系',
    rows.map((c) => c.querySelector('.sjda-cardname').textContent).join('|'));
  check('右侧新模板初始为空（统计 0 条 / 0 关系）', /共 0 条 · 关系 0 条/.test(doc.getElementById('editorStats').textContent), doc.getElementById('editorStats').textContent);

  openAdd('世界规则');
  const fieldKeys = Array.from(doc.querySelectorAll('.sjda-field[data-d-field]')).map((x) => x.getAttribute('data-d-field'));
  check('新表单字段顺序：二级? / 标题 / Schema 字段（世界规则：适用范围、规则内容）', fieldKeys.join('|') === '标题|适用范围|规则内容', fieldKeys.join('|'));
  check('字段标签在输入框上方（.sjda-flabel 独立标签，placeholder 为空不冒充字段名）', doc.querySelectorAll('.sjda-flabel').length >= 3 && doc.querySelector('[data-d-f="适用范围"]').getAttribute('placeholder') == null);
  check('必填字段带 * 号（适用范围 / 规则内容 各 1 个）', Array.from(doc.querySelectorAll('.sjda-field[data-d-field="适用范围"] .sjda-freq, .sjda-field[data-d-field="规则内容"] .sjda-freq')).length === 2);

  save();
  check('标题空 → 不保存并提示「标题不能为空」', /标题不能为空/.test(msg()) && itemsOf('世界规则').length === 0, msg());
  setT('宵禁');
  save();
  check('缺必填 → 提示缺「适用范围、规则内容」且不保存', /缺必填字段：适用范围、规则内容/.test(msg()) && itemsOf('世界规则').length === 0, msg());
  check('缺必填字段标红（sjda-field-miss）', doc.querySelectorAll('.sjda-field-miss').length === 2);
  setF('适用范围', '全城'); setF('规则内容', '入夜后不得上街。');
  save();
  check('填全 → 保存成功并回到总览（分类已展开）', /已添加设定。/.test(msg()) && itemsOf('世界规则').length === 1 && !formOpen() && !!catRow('世界规则').querySelector('.sjda-item'), msg());
  const item1 = findIt('世界规则', '宵禁');
  check('数据落库（字段 / 无 body / sub 空）', item1 && item1.fields['适用范围'] === '全城' && item1.fields['规则内容'] === '入夜后不得上街。' && !('body' in item1) && item1.sub === '', JSON.stringify(item1));

  // 顺手建第二条（临时，用于排序与删除）
  quickAdd('世界规则', '夜巡', { 适用范围: '全城', 规则内容: '三更巡街。' });
  openCat('世界规则');
  {
    const arr = itemsOf('世界规则');
    check('列表按分类内顺序显示两条', arr.map((x) => x.title).join('|') === '宵禁|夜巡', arr.map((x) => x.title).join('|'));
    const cards = Array.from(catRow('世界规则').querySelectorAll('.sjda-item'));
    const card2 = cards.find((c) => c.querySelector('.sjda-itemtitle').textContent === '夜巡');
    click(card2.querySelector('[data-d-openitem]'));
    const openCard = Array.from(catRow('世界规则').querySelectorAll('.sjda-item')).find((c) => c.querySelector('.sjda-itemtitle').textContent === '夜巡');
    check('点「⋯」展开显示全部字段与控制按钮', /三更巡街。/.test(openCard.textContent) && !!openCard.querySelector('[data-d-edititem]') && !!openCard.querySelector('[data-d-delitem]') && /2 字/.test(openCard.textContent) === false && /\d+ 字/.test(openCard.textContent), openCard.textContent.slice(0, 120));
    click(openCard.querySelector('[data-d-toggleitem]'));
    check('点「开/关」停用该条（off=true，列表标记已停用）', findIt('世界规则', '夜巡').off === true && /已停用/.test(catRow('世界规则').textContent));
    const card2b = Array.from(catRow('世界规则').querySelectorAll('.sjda-item')).find((c) => c.querySelector('.sjda-itemtitle').textContent === '夜巡');
    click(card2b.querySelector('[data-d-toggleitem]'));
    check('再点恢复启用', !findIt('世界规则', '夜巡').off);
    const card2c = Array.from(catRow('世界规则').querySelectorAll('.sjda-item')).find((c) => c.querySelector('.sjda-itemtitle').textContent === '夜巡');
    click(card2c.querySelector('[data-d-itemup]'));
    check('上移：顺序变为 夜巡 → 宵禁', itemsOf('世界规则').map((x) => x.title).join('|') === '夜巡|宵禁', itemsOf('世界规则').map((x) => x.title).join('|'));
    const cardYx = Array.from(catRow('世界规则').querySelectorAll('.sjda-item')).find((c) => c.querySelector('.sjda-itemtitle').textContent === '夜巡');
    click(cardYx.querySelector('[data-d-itemdown]'));
    check('下移：恢复 宵禁 → 夜巡', itemsOf('世界规则').map((x) => x.title).join('|') === '宵禁|夜巡', itemsOf('世界规则').map((x) => x.title).join('|'));
  }
  // 重名拦截
  openAdd('世界规则');
  setT('宵禁'); setF('适用范围', '全城'); setF('规则内容', '另一份。');
  save();
  check('同分类同名 → 拦下并提示已有同名', /已有同名「宵禁」/.test(msg()) && itemsOf('世界规则').length === 2, msg());
  back();
  // 停用 / 触发的旧项保留兼容（用导出校对，见 §9）
}

console.log('\n=== 5. 角色二级与模板切换（人物 / 动物 / 势力组织） ===');
{
  openAdd('角色');
  const subOpts = Array.from(doc.querySelector('[data-d-f-sub]').options).map((o) => o.textContent);
  check('角色二级固定：人物 / 动物（默认人物）', subOpts.join('|') === '人物|动物' && doc.querySelector('[data-d-f-sub]').value === '人物', subOpts.join('|'));
  const keys = Array.from(doc.querySelectorAll('.sjda-field[data-d-field]')).map((x) => x.getAttribute('data-d-field'));
  check('人物字段分区：直填在上（性别…外貌、衣装、技能、爱好、习惯、性癖、补充、当前动作、内心想法、长期规划、规划进展）→ 关系在下（所属势力组织、器物、宠物、常住地址、关系）', keys.join('|') === '二级|标题|性别|年龄|性格|种族|外貌|衣装|技能|爱好|习惯|性癖|补充|当前动作|内心想法|长期规划|规划进展|所属势力组织|器物|宠物|常住地址|关系', keys.join('|'));
  check('「习惯 / 性癖」可空（无必填 *），排在「爱好」之后、「补充」之前（v6.1.0）',
    ['习惯', '性癖'].every((k, i) => !!doc.querySelector('.sjda-field[data-d-field="' + k + '"]') && !doc.querySelector('.sjda-field[data-d-field="' + k + '"] .sjda-freq')
      && keys.indexOf(k) === keys.indexOf('爱好') + 1 + i && keys.indexOf(k) < keys.indexOf('补充')));
  check('人物 5 个必填栏位（性别/年龄/性格/种族/外貌）都带 *', ['性别', '年龄', '性格', '种族', '外貌'].every((k) => doc.querySelector('.sjda-field[data-d-field="' + k + '"] .sjda-freq')));
  check('「补充」字段可空（无必填 *）且排在关系字段上方', !!doc.querySelector('.sjda-field[data-d-field="补充"]') && !doc.querySelector('.sjda-field[data-d-field="补充"] .sjda-freq') && keys.indexOf('补充') < keys.indexOf('所属势力组织'));
  check('「当前动作 / 内心想法」字段可空（无必填 *），紧跟「补充」之后、关系字段上方（v6.0.0 状态页两格）',
    ['当前动作', '内心想法'].every((k, i) => !!doc.querySelector('.sjda-field[data-d-field="' + k + '"]') && !doc.querySelector('.sjda-field[data-d-field="' + k + '"] .sjda-freq')
      && keys.indexOf(k) === keys.indexOf('补充') + 1 + i && keys.indexOf(k) < keys.indexOf('所属势力组织')));
  check('「衣装」字段可空（无必填 *），排在「外貌」之后、关系字段上方', !!doc.querySelector('.sjda-field[data-d-field="衣装"]') && !doc.querySelector('.sjda-field[data-d-field="衣装"] .sjda-freq') && keys.indexOf('衣装') === keys.indexOf('外貌') + 1 && keys.indexOf('衣装') < keys.indexOf('所属势力组织'));
  const s = doc.querySelector('[data-d-f-sub]');
  s.value = '动物'; fire(s, 'change');
  const keysA = Array.from(doc.querySelectorAll('.sjda-field[data-d-field]')).map((x) => x.getAttribute('data-d-field'));
  check('切到动物：字段换成 性别|年龄|性格|种族|外貌|衣装|习惯|补充|当前动作|内心想法|主人（直填在上、主人关系在下；有习惯、无性癖；无 所属势力组织 / 宠物 / 常住地址 / 关系）', keysA.join('|') === '二级|标题|性别|年龄|性格|种族|外貌|衣装|习惯|补充|当前动作|内心想法|主人' && keysA.indexOf('性癖') < 0, keysA.join('|'));
  setT('旺财'); setF('性别', '雄'); setF('种族', '犬');
  save();
  const pet = findIt('角色', '旺财');
  check('动物保存成功（sub=动物，只存已填字段，未填可空字段省略）', pet && pet.sub === '动物' && pet.fields['性别'] === '雄' && pet.fields['种族'] === '犬' && !('年龄' in pet.fields || '性格' in pet.fields), JSON.stringify(pet));

  quickAdd('角色', '林知夏', { 性别: '女', 年龄: '17', 性格: '沉静', 种族: '人类', 外貌: '短发', 爱好: '读书' });
  editItem('角色', '林知夏');
  setF('补充', '左眼角有颗泪痣。');
  setF('当前动作', '在图书馆查档案。');
  setF('内心想法', '这些档案里一定有线索。');
  setF('衣装', '黑色风衣。');
  save();
  check('角色「衣装」「补充」「当前动作」「内心想法」字段可填写并落库（衣装在外貌后、两格在补充后；无下一步计划）', !!findIt('角色', '林知夏') && findIt('角色', '林知夏').fields['衣装'] === '黑色风衣。' && findIt('角色', '林知夏').fields['补充'] === '左眼角有颗泪痣。' && findIt('角色', '林知夏').fields['当前动作'] === '在图书馆查档案。' && findIt('角色', '林知夏').fields['内心想法'] === '这些档案里一定有线索。' && !('下一步计划' in findIt('角色', '林知夏').fields), JSON.stringify(findIt('角色', '林知夏') && findIt('角色', '林知夏').fields));

  openAdd('势力组织');
  const orgSubs = Array.from(doc.querySelector('[data-d-f-sub]').options).map((o) => o.textContent);
  check('势力组织二级固定 13 项（国家 / 政府机构 / 军队 / 协会 / 宗门帮派 / 教会 / 家族 / 公司 / 学校 / 医院 / 基金会 / 俱乐部 / 其他），默认「其他」',
    orgSubs.join('|') === '国家|政府机构|军队|协会|宗门帮派|教会|家族|公司|学校|医院|基金会|俱乐部|其他' && doc.querySelector('[data-d-f-sub]').value === '其他', orgSubs.join('|'));
  const orgKeys = Array.from(doc.querySelectorAll('.sjda-field[data-d-field]')).map((x) => x.getAttribute('data-d-field'));
  check('势力组织字段：类型 / 标题 / 介绍 / 位置（关系型）/ 主要成员（关系型）/ 势力关系（关系区）', orgKeys.join('|') === '二级|标题|介绍|位置|主要成员|势力关系', orgKeys.join('|'));
  setT('青龙会'); setF('介绍', '盘踞城东的帮会。');
  const s2 = doc.querySelector('[data-d-f-sub]'); s2.value = '宗门帮派'; fire(s2, 'change');
  save();
  check('势力组织保存成功（二级=宗门帮派）', findIt('势力组织', '青龙会') && findIt('势力组织', '青龙会').sub === '宗门帮派');
}

console.log('\n=== 6. 地理环境：条目树 / 上级下拉 / 默认触发词 / 级联删除 ===');
{
  quickAdd('地理环境', '中国', { 位置: '亚洲东部', 介绍: '东方大国。' });
  openCat('地理环境');
  check('新顶级地理条目：无默认触发词（常驻）', !findIt('地理环境', '中国').trigger);
  const rowChina = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow')).find((r) => r.querySelector('.sjda-geotitle').textContent === '中国');
  click(rowChina.querySelector('[data-d-addchild]'));
  check('点「＋子」：新建表单上级预选「中国」', doc.querySelector('[data-d-f-parent]').value === findIt('地理环境', '中国').id && /新建条目/.test(doc.querySelector('.sjda-detailname').textContent));
  setT('北京'); setF('位置', '华北'); setF('介绍', '首府。');
  save();
  const bj = findIt('地理环境', '北京');
  check('子条目挂到 中国 下，且默认触发词 = 标题', bj && bj.parent === findIt('地理环境', '中国').id && JSON.stringify(bj.trigger) === '["北京"]', JSON.stringify(bj));
  {
    const r2 = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow')).find((r) => r.querySelector('.sjda-geotitle').textContent === '北京');
    click(r2.querySelector('[data-d-addchild]'));
    setT('海淀区'); setF('位置', '北京西北部'); setF('介绍', '科教区。');
    save();
  }
  quickAdd('地理环境', '上海', { 位置: '华东', 介绍: '港口城市。' });
  // 把 上海 挂到 中国 下（用编辑表单改上级）
  editItem('地理环境', '上海');
  {
    const sel = doc.querySelector('[data-d-f-parent]');
    const optChina = Array.from(sel.options).find((o) => o.textContent.trim() === '中国');
    const rawOpts = Array.from(sel.options).map((o) => o.textContent);
    check('编辑表单上级下拉只列合法候选（顶级 / 树缩进；排除自己）', !!optChina && rawOpts.join('|') === '（顶级）|　中国|　　北京|　　　海淀区', rawOpts.join('|'));
    sel.value = optChina.value; fire(sel, 'change');
    save();
    check('改上级：上海 移到 中国 下', findIt('地理环境', '上海').parent === findIt('地理环境', '中国').id);
  }
  // 树缩进与顺序
  {
    const rows = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow'));
    const info = rows.map((r) => [r.querySelector('.sjda-geotitle').textContent, r.style.paddingLeft]);
    check('地理树渲染：中国(0) → 北京(16) → 海淀区(32) → 上海(16)', info.map((x) => x[0] + ':' + x[1]).join(' | ') === '中国:0px | 北京:16px | 海淀区:32px | 上海:16px', info.map((x) => x[0] + ':' + x[1]).join(' | '));
  }
  // 编辑 中国 / 北京 时的上级候选（排除自己与后代）
  editItem('地理环境', '中国');
  check('编辑 中国：上级候选只有「（顶级）」（排除自己与后代）', Array.from(doc.querySelector('[data-d-f-parent]').options).map((o) => o.textContent).join('|') === '（顶级）');
  back();
  editItem('地理环境', '北京');
  check('编辑 北京：上级候选 顶级/中国/上海（排除自己与下级 海淀区）', Array.from(doc.querySelector('[data-d-f-parent]').options).map((o) => o.textContent).join('|') === '（顶级）|　中国|　　上海', Array.from(doc.querySelector('[data-d-f-parent]').options).map((o) => o.textContent).join('|'));
  back();
  // 同一上级下重名拦截
  openCat('地理环境');
  {
    const rChina = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow')).find((r) => r.querySelector('.sjda-geotitle').textContent === '中国');
    click(rChina.querySelector('[data-d-addchild]'));
    setT('北京'); setF('位置', 'x'); setF('介绍', 'y');
    save();
    check('同一上级下重名 → 拦下', /同一上级下已有同名「北京」/.test(msg()) && itemsOf('地理环境').filter((x) => x.title === '北京').length === 1, msg());
    back();
  }
  // v4.0.15：地理位置可空（只填介绍可建；建完删掉，不影响后续关系用例的候选列表）
  {
    const rC = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow')).find((r) => r.querySelector('.sjda-geotitle').textContent === '中国');
    click(rC.querySelector('[data-d-addchild]'));
    const posFld = doc.querySelector('.sjda-field[data-d-field="位置"]');
    const introFld = doc.querySelector('.sjda-field[data-d-field="介绍"]');
    check('地理表单：「位置」无必填 *，「介绍」保留必填 *', !!posFld && !!introFld && !posFld.querySelector('.sjda-freq') && !!introFld.querySelector('.sjda-freq'));
    setT('天津'); setF('介绍', '港口城市。');
    save();
    const tj = findIt('地理环境', '天津');
    check('只填 介绍（不填 位置）可保存地理子条目', !!tj && tj.parent === findIt('地理环境', '中国').id && tj.fields['介绍'] === '港口城市。' && !tj.fields['位置'], JSON.stringify(tj));
    openCat('地理环境');
    const rTj = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow')).find((r) => r.querySelector('.sjda-geotitle').textContent === '天津');
    click(rTj.querySelector('[data-d-delitem]'));
    check('（清理）删除临时地理条目 天津', !findIt('地理环境', '天津'));
  }
  // v5.0.0 修：无关系分类（世界规则/律法制度/力量体系）不显示「跟随关系」；地理保留
  {
    editItem('地理环境', '中国');
    const advGeo = doc.querySelector('.sjda-adv');
    check('地理表单仍保留「跟随关系」（参与 R2/R7/R8）', !!advGeo && !!advGeo.querySelector('[data-d-f-follow]') && /跟随关系/.test(advGeo.querySelector('summary').textContent));
    back();
    quickAdd('世界规则', '宵禁', { 适用范围: '全城', 规则内容: '入夜后不得上街。' });
    editItem('世界规则', '宵禁');
    const advW = doc.querySelector('.sjda-adv');
    check('世界规则表单：无「跟随关系」勾选、标题不含跟随关系，触发词/粘性/锁定保留', !!advW && !advW.querySelector('[data-d-f-follow]') && !/跟随关系/.test(advW.querySelector('summary').textContent) && !!advW.querySelector('[data-d-f-trigger]') && !!advW.querySelector('[data-d-f-sticky]') && !!advW.querySelector('[data-d-f-lock]'));
    check('世界规则表单：无「跟随关系」提示条', !doc.querySelector('.sjda-relfollowhint'));
    back();
  }
  // 级联删除（临时子树：火星 → 奥林帕斯）
  quickAdd('地理环境', '火星', { 位置: '太阳系', 介绍: '红色星球。' });
  openCat('地理环境');
  {
    const rMars = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow')).find((r) => r.querySelector('.sjda-geotitle').textContent === '火星');
    click(rMars.querySelector('[data-d-addchild]'));
    setT('奥林帕斯'); setF('位置', '火星北半球'); setF('介绍', '火山。');
    save();
    const rMars2 = Array.from(catRow('地理环境').querySelectorAll('.sjda-georow')).find((r) => r.querySelector('.sjda-geotitle').textContent === '火星');
    click(rMars2.querySelector('[data-d-delitem]'));
    check('删除父节点 → 子树级联删除（火星 + 奥林帕斯）', !findIt('地理环境', '火星') && !findIt('地理环境', '奥林帕斯') && /已删除「火星」/.test(msg()), msg());
  }
}

console.log('\n=== 7. 固定关系（R1–R7）：选条目 / 双栏称谓 / 改 / 删 / 两端显示 ===');
{
  quickAdd('角色', '沈砚', { 性别: '男', 年龄: '18', 性格: '寡言', 种族: '人类', 外貌: '高个' });
  quickAdd('器物', '青锋剑', { 介绍: '一柄长剑。', 特殊功能: '剑身泛青' });
  quickAdd('势力组织', '赤焰教', { 介绍: '信奉烈火的教团。' }, { sub: '教会' });
  quickAdd('历史', '三年前的大火', { 历史内容: '烧了半座城。' });
  const idOf = (cat, title) => findIt(cat, title).id;

  /* R1 角色关系 */
  editItem('角色', '林知夏');
  pickRel('role');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('角色关系弹框：只列「角色·人物」里已有的条目（不含自己、不含动物）', opts.join('|') === '（从下面选一个）|沈砚', opts.join('|'));
    setVal(box.querySelector('[data-d-rl-my]'), '同学');
    click(box.querySelector('[data-d-rlsame]'));
    check('「同词」一键把第一栏抄进第二栏', box.querySelector('[data-d-rl-back]').value === '同学');
    setVal(box.querySelector('[data-d-rl-back]'), '同桌');
    finishRel('沈砚', { my: '同学', back: '同桌' });
  }
  {
    const e = st().rels.find((x) => x.kind === 'role');
    check('角色关系落库（a=沈砚 b=林知夏，ab=同学 / ba=同桌）', !!e && e.a === idOf('角色', '沈砚') && e.b === idOf('角色', '林知夏') && e.ab === '同学' && e.ba === '同桌', JSON.stringify(e));
    check('本端显示「沈砚（同学）」', /沈砚（同学）/.test(formText()), formText().slice(0, 200));
  }
  editItem('角色', '沈砚');
  check('对方条目也显示「林知夏（同桌）」（两端各用本端方向称谓）', /林知夏（同桌）/.test(formText()), formText().slice(0, 200));
  {
    const btn = Array.from(doc.querySelectorAll('[data-d-reledge]')).find((b) => b.getAttribute('data-d-reledge').startsWith('role|'));
    click(btn);
    const box = modalBox();
    check('关系「改」：双栏预填当前称谓（同桌 / 同学）', box.querySelector('[data-d-lm-my]').value === '同桌' && box.querySelector('[data-d-lm-back]').value === '同学');
    setVal(box.querySelector('[data-d-lm-back]'), '朋友');
    click(box.querySelector('[data-d-rlok]'));
    const e2 = st().rels.find((x) => x.kind === 'role');
    check('改称谓后：沈砚端「林知夏（同桌）」，林知夏端变为「沈砚（朋友）」', e2.ab === '朋友' && e2.ba === '同桌' && /林知夏（同桌）/.test(formText()), JSON.stringify(e2));
  }
  back();
  editItem('角色', '林知夏');
  check('另一端同步显示「沈砚（朋友）」', /沈砚（朋友）/.test(formText()));

  /* R4 隶属（所属势力组织 / 主要成员） */
  pickRel('affil');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('所属势力弹框：只列「势力组织」（青龙会 / 赤焰教）', opts.join('|') === '（从下面选一个）|青龙会|赤焰教', opts.join('|'));
    finishRel('青龙会', {});
    check('身份/职位为空 → 弹框内报错且不保存不关闭', /身份 \/ 职位」必填/.test(box.querySelector('[data-d-rlerr]').textContent) && !!modalBox() && !st().rels.some((x) => x.kind === 'affil'), box.querySelector('[data-d-rlerr]').textContent);
    finishRel('青龙会', { one: '学生' });
  }
  check('隶属落库（a=林知夏 b=青龙会 ab=学生）', (() => { const e = st().rels.find((x) => x.kind === 'affil'); return e && e.a === idOf('角色', '林知夏') && e.b === idOf('势力组织', '青龙会') && e.ab === '学生'; })());
  check('人物端显示「青龙会（学生）」', /青龙会（学生）/.test(formText()));

  /* R3 器物（角色端 器物 / 器物端 属于） */
  pickRel('own');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('器物弹框：只列「器物」（青锋剑）', opts.join('|') === '（从下面选一个）|青锋剑', opts.join('|'));
    finishRel('青锋剑', {});
  }
  check('人物端显示器物「青锋剑」', /青锋剑/.test(formText()) && st().rels.some((x) => x.kind === 'own'));

  /* R6 主人 / 宠物 */
  pickRel('pet');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('宠物弹框：只列「角色·动物」（旺财）', opts.join('|') === '（从下面选一个）|旺财', opts.join('|'));
    finishRel('旺财', {});
  }
  check('人物端显示宠物「旺财」', /旺财/.test(formText()) && st().rels.some((x) => x.kind === 'master'));

  /* R2 常住地址（角色端，单选） */
  pickRel('addr');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('常住地址弹框：只列「地理环境」并带路径标签', opts.join('|') === '（从下面选一个）|中国|中国 > 北京|中国 > 北京 > 海淀区|中国 > 上海', opts.join('|'));
    finishRel('中国 > 北京', {});
  }
  check('常住地址落库（a=林知夏 b=北京）', (() => { const e = st().rels.find((x) => x.kind === 'addr'); return e && e.a === idOf('角色', '林知夏') && e.b === idOf('地理环境', '北京'); })());
  check('人物端显示「中国 > 北京」，且单槽位已满不再显示「＋ 选择常住地址」', /中国 > 北京/.test(formText()) && !Array.from(doc.querySelectorAll('[data-d-reladdk="addr"]')).length);

  /* 器物页：属于 / 改（换对象）/ 单槽位 */
  editItem('器物', '青锋剑');
  check('器物端显示「属于」：林知夏', /属于[\s\S]*林知夏/.test(formText()) && /林知夏/.test(doc.querySelector('.sjda-field[data-d-field="属于"]').textContent));
  check('单槽位已满：器物页不再显示「＋ 选择角色」', !doc.querySelector('[data-d-reladdk="owner"]'));
  /* v5.3.1：跟随文案（最多 7 条 + 器物归属自动跟随）+ 器物卡隐式跟随徽标 */
  {
    const advC = doc.querySelector('.sjda-adv');
    check('器物表单跟随文案：最多 7 条 + 器物与普通人物有「归属」关系时自动跟随（归属玩家不自动跟随）',
      !!advC && /最多 7 条/.test(advC.textContent) && /器物与普通人物有「归属」关系时会自动跟随/.test(advC.textContent) && /归属玩家不自动跟随/.test(advC.textContent) && /器物<\/b>有归属人物关系时会<b>自动跟随<\/b>/.test((doc.querySelector('.sjda-relfollowhint') || {}).innerHTML || ''));
    setVal(doc.querySelector('[data-d-f-trigger]'), '青锋剑');
    save();
    const cardK = doc.querySelector('.sjda-item[data-d-item="' + idOf('器物', '青锋剑') + '"]');
    const fb = cardK ? Array.from(cardK.querySelectorAll('.sjda-kind')).find((x) => x.textContent.trim() === '跟随') : null;
    check('器物卡：有归属关系 + 有触发词（未勾跟随）显示「跟随」徽标（title 注明器物归属自动跟随）', !!fb && /器物归属自动跟随/.test(fb.getAttribute('title') || ''), cardK ? cardK.textContent.slice(0, 120) : 'no card');
    editItem('器物', '青锋剑');
  }
  {
    const btn = Array.from(doc.querySelectorAll('[data-d-reledge]')).find((b) => b.getAttribute('data-d-reledge').startsWith('owner|'));
    click(btn);
    const box = modalBox();
    check('器物「改」：子弹框标题「更换归属角色」且预选当前 林知夏', box.querySelector('.sjda-sheettitle').textContent === '更换归属角色' && box.querySelector('[data-d-rl-target]').selectedOptions[0].textContent.trim() === '林知夏');
    finishRel('沈砚', {});
    const e = st().rels.find((x) => x.kind === 'own');
    check('换对象：先删旧边再建新边（青锋剑 → 沈砚）', !!e && e.a === idOf('器物', '青锋剑') && e.b === idOf('角色', '沈砚') && /沈砚/.test(doc.querySelector('.sjda-field[data-d-field="属于"]').textContent), JSON.stringify(e));
    // 仍在器物编辑页：再改回 林知夏
    click(Array.from(doc.querySelectorAll('[data-d-reledge]')).find((b) => b.getAttribute('data-d-reledge').startsWith('owner|')));
    const box2 = modalBox();
    finishRel('林知夏', {});
    const e2 = st().rels.find((x) => x.kind === 'own');
    check('再改回 林知夏（旧边已被替换）', e2 && e2.b === idOf('角色', '林知夏') && st().rels.filter((x) => x.kind === 'own').length === 1);
  }
  back();

  /* 势力页：主要成员显示 + 改身份 / 职位 */
  editItem('势力组织', '青龙会');
  check('势力端显示主要成员「林知夏（学生）」', /林知夏（学生）/.test(doc.querySelector('.sjda-field[data-d-field="主要成员"]').textContent));
  {
    const btn = Array.from(doc.querySelectorAll('[data-d-reledge]')).find((b) => b.getAttribute('data-d-reledge').startsWith('affil|'));
    click(btn);
    const box = modalBox();
    check('主要成员「改」：弹出身份/职位编辑（预填 学生）', box.querySelector('[data-d-lm-one]').value === '学生');
    setVal(box.querySelector('[data-d-lm-one]'), '班长');
    click(box.querySelector('[data-d-rlok]'));
    check('改身份后：两边同步（林知夏（班长））', st().rels.find((x) => x.kind === 'affil').ab === '班长' && /林知夏（班长）/.test(doc.querySelector('.sjda-field[data-d-field="主要成员"]').textContent));
  }
  /* R5 势力关系（双栏称谓） */
  pickRel('orgrel');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('势力关系弹框：只列其他势力（赤焰教）', opts.join('|') === '（从下面选一个）|赤焰教', opts.join('|'));
    finishRel('赤焰教', { my: '盟友', back: '死敌' });
  }
  check('势力关系落库（青龙会 ab=盟友 / 赤焰教 ba=死敌）', (() => {
    const e = st().rels.find((x) => x.kind === 'orgrel');
    return e && e.a === idOf('势力组织', '赤焰教') && e.b === idOf('势力组织', '青龙会') && e.ab === '盟友' && e.ba === '死敌';
  })() && /赤焰教（盟友）/.test(formText()), formText().slice(0, 200));
  editItem('势力组织', '赤焰教');
  check('势力关系对端显示「青龙会（死敌）」', /青龙会（死敌）/.test(formText()), formText().slice(0, 200));
  back();

  /* 历史：关联人物 / 关联势力 / 关联地理环境（候选各自只看对应分类） */
  editItem('历史', '三年前的大火');
  pickRel('aboutRole');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('关联人物弹框：只列「角色·人物」（林知夏 / 沈砚，不含动物）', opts.join('|') === '（从下面选一个）|林知夏|沈砚', opts.join('|'));
    finishRel('林知夏', {});
  }
  pickRel('aboutOrg');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('关联势力弹框：只列「势力组织」', opts.join('|') === '（从下面选一个）|青龙会|赤焰教', opts.join('|'));
    finishRel('青龙会', {});
  }
  pickRel('aboutGeo');
  {
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('关联地理环境弹框：只列「地理环境」并带路径标签', opts.join('|') === '（从下面选一个）|中国|中国 > 北京|中国 > 北京 > 海淀区|中国 > 上海', opts.join('|'));
    finishRel('中国 > 北京', {});
  }
  check('三项关联都落库并显示', st().rels.filter((x) => x.kind === 'about').length === 3
    && /林知夏/.test(doc.querySelector('.sjda-field[data-d-field="关联人物"]').textContent)
    && /青龙会/.test(doc.querySelector('.sjda-field[data-d-field="关联势力"]').textContent)
    && /中国 > 北京/.test(doc.querySelector('.sjda-field[data-d-field="关联地理环境"]').textContent));
  // 删一条关系（历史·关联势力）
  {
    const delBtn = doc.querySelector('.sjda-field[data-d-field="关联势力"] [data-d-reldel]');
    click(delBtn);
    check('点「删」解除关系（关联势力清空，其余保留）', st().rels.filter((x) => x.kind === 'about').length === 2 && /空着也行/.test(doc.querySelector('.sjda-field[data-d-field="关联势力"]').textContent));
  }
  back();

  /* R8 位置：势力 → 地理（可多个地点 + 标签可空） */
  editItem('势力组织', '青龙会');
  {
    pickRel('place');
    const box = modalBox();
    const opts = Array.from(box.querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('位置弹框：只列「地理环境」并带路径标签（不含势力）', opts.join('|') === '（从下面选一个）|中国|中国 > 北京|中国 > 北京 > 海淀区|中国 > 上海', opts.join('|'));
    check('位置弹框：标签可留空（无必填 *）', (() => { const inp = box.querySelector('[data-d-rl-one]'); const f = inp && inp.closest('.sjda-field'); return !!inp && !!f && !f.querySelector('.sjda-freq'); })());
    finishRel('中国 > 北京', { one: '主校区' });
  }
  check('位置落库（青龙会 → 北京，主校区）', st().rels.some((e) => e.kind === 'place' && e.a === idOf('势力组织', '青龙会') && e.b === idOf('地理环境', '北京') && e.ab === '主校区'), JSON.stringify(st().rels.filter((e) => e.kind === 'place')));
  check('势力页显示「北京（主校区）」', /北京（主校区）/.test(doc.querySelector('.sjda-field[data-d-field="位置"]').textContent));
  pickRel('place');
  { finishRel('中国 > 上海', {}); }
  check('位置可多地点：北京（主校区）+ 上海（无标签），共 2 条', st().rels.filter((e) => e.kind === 'place').length === 2
    && /北京（主校区）/.test(doc.querySelector('.sjda-field[data-d-field="位置"]').textContent)
    && /上海/.test(doc.querySelector('.sjda-field[data-d-field="位置"]').textContent)
    && !/上海（/.test(doc.querySelector('.sjda-field[data-d-field="位置"]').textContent));
  {
    const editBtns = Array.from(doc.querySelectorAll('.sjda-field[data-d-field="位置"] [data-d-reledge]'));
    click(editBtns.find((b) => String(b.getAttribute('data-d-reledge') || '').includes('place|')));
    const box = modalBox();
    check('位置「改」：预选当前地点并预填标签（主校区）', !!box && box.querySelector('[data-d-rl-target]').selectedOptions[0].textContent.trim() === '中国 > 北京' && box.querySelector('[data-d-rl-one]').value === '主校区');
    box.querySelector('[data-d-rl-one]').value = '本部';
    click(box.querySelector('[data-d-rladdok]'));
    check('位置改标签（同一地点）：主校区 → 本部，仍 2 条', st().rels.filter((e) => e.kind === 'place').length === 2 && st().rels.some((e) => e.kind === 'place' && e.ab === '本部'), JSON.stringify(st().rels.filter((e) => e.kind === 'place')));
  }
  back();
}

console.log('\n=== 8. 新建条目时直接加关系（方案 A：先校验落盘 → 再弹关系框） ===');
{
  if (formOpen()) back();
  openAdd('角色');
  setT('刘老师'); setF('性别', '女'); setF('年龄', '35'); setF('性格', '温和'); setF('种族', '人类'); setF('外貌', '戴眼镜');
  pickRel('affil');
  check('点「＋ 添加势力」→ 自动保存条目并弹出关系框', !!findIt('角色', '刘老师') && !!modalBox() && formOpen());
  {
    const opts = Array.from(modalBox().querySelectorAll('[data-d-rl-target] option')).map((o) => o.textContent.trim());
    check('弹框候选只列势力组织（不含自己）', opts.join('|') === '（从下面选一个）|青龙会|赤焰教', opts.join('|'));
    finishRel('青龙会', { one: '教师' });
  }
  check('关系保存后仍停在编辑页（标题=刘老师），关系区显示「青龙会（教师）」', formOpen() && doc.querySelector('.sjda-detailname').textContent === '刘老师' && /青龙会（教师）/.test(formText()));
  const lls = findIt('角色', '刘老师');
  check('关系边归属正确（a=刘老师 b=青龙会 ab=教师）', (() => { const e = st().rels.find((x) => x.kind === 'affil' && x.a === lls.id); return e && e.b === findIt('势力组织', '青龙会').id && e.ab === '教师'; })());

  // 不满足必填时点关系按钮：不落盘、不弹框、提示缺必填
  back();
  const before = totalItems();
  openAdd('角色');
  setT('无字段人物');
  const b = doc.querySelector('[data-d-reladdk="affil"]');
  click(b);
  check('缺必填时点关系按钮 → 不保存、不弹框、提示缺必填字段', totalItems() === before && !modalBox() && /缺必填字段：性别、年龄、性格、种族、外貌/.test(msg()), msg());
  back();
}

console.log('\n=== 9. 导出 / 校验 / 导入（版本 2） ===');
let exportedTemplateText = '';
let exportedPortable = null;
{
  const port0 = api.portableOfState(st());
  const pr = api.parsePortable(port0);
  check('状态页两字段（当前动作 / 内心想法）→ 便携结构 → 再解析通过', pr.ok, JSON.stringify(pr.errors || []).slice(0, 200));
  check('往返一致（portable → parse → portable 全等）', JSON.stringify(api.portableOfState(pr.state)) === JSON.stringify(port0));
  check('便携结构：版本 2 / 固定 8 类 / 关系条目齐全', port0['版本'] === 2 && port0['分类'].length === 8 && port0['关系'].length >= 8, JSON.stringify({ v: port0['版本'], cats: port0['分类'].length, rels: port0['关系'].length }));

  // 导出新模板（模板备份格式）
  click(doc.getElementById('exportBtn'));
  check('导出新模板：输出区显示 + 模板备份结构（格式 / 版本 2 / 基础模板[0] 名称与设定）', doc.getElementById('outWrap').style.display !== 'none' && (() => {
    exportedTemplateText = doc.getElementById('outArea').value;
    const out = JSON.parse(exportedTemplateText);
    const s = out['基础模板'] && out['基础模板'][0] && out['基础模板'][0]['设定'];
    return out['格式'] === '世界基底-自动-模板备份' && out['版本'] === 2 && out['基础模板'][0]['名称'] === '迁移模板'
      && Array.isArray(out['基础模板']) && s && Array.isArray(s['分类']) && Array.isArray(s['关系']) && !('版本' in s);
  })(), doc.getElementById('outArea').value.slice(0, 160));
  {
    const out = JSON.parse(exportedTemplateText);
    const inner = Object.assign({ 版本: 2 }, out['基础模板'][0]['设定']);
    const cw = runCheckWorld(inner);
    check('导出模板内层设定通过 check-world（0 错误）', cw.code === 0, cw.out);
    const geoCat = out['基础模板'][0]['设定']['分类'].find((c) => c['名称'] === '地理环境');
    const haidian = geoCat['条目'].find((x) => x['标题'] === '海淀区');
    check('导出地理上级为路径（海淀区 上级=中国/北京）', haidian && haidian['上级'] === '中国/北京', JSON.stringify(haidian));
  }

  // 导出便携设定
  click(doc.getElementById('exportPortableBtn'));
  {
    exportedPortable = JSON.parse(doc.getElementById('outArea').value);
    check('导出便携设定：版本 2 + 8 类 + 关系', exportedPortable['版本'] === 2 && exportedPortable['分类'].length === 8 && Array.isArray(exportedPortable['关系']));
    const cw = runCheckWorld(exportedPortable);
    check('导出便携设定通过 check-world（0 错误）', cw.code === 0, cw.out);
    const relTypes = exportedPortable['关系'].map((r) => r['类型']);
    check('八种关系类型导出齐全（角色关系/常住地址/归属/隶属/位置/势力关系/主人/关联）', ['角色关系', '常住地址', '归属', '隶属', '位置', '势力关系', '主人', '关联'].every((t) => relTypes.includes(t)), relTypes.join('|'));
  }

  // 清空 → 用「导入新格式」载入导出的模板备份
  const beforeTotal = totalItems(), beforeRels = st().rels.length;
  click(doc.getElementById('newClearBtn'));
  check('清空新模板：状态归零并回到空总览', totalItems() === 0 && st().rels.length === 0 && catRow('世界规则') && doc.getElementById('outWrap').style.display === 'none');
  click(doc.getElementById('importNewBtn'));
  {
    const box = modalBox();
    check('导入新格式弹框（粘贴区 + 载入按钮）', !!box && !!box.querySelector('[data-d-importtext]') && !!box.querySelector('[data-d-importok]'));
    box.querySelector('[data-d-importtext]').value = exportedTemplateText;
    click(box.querySelector('[data-d-importok]'));
  }
  check('导入模板备份成功：条目与关系数恢复，弹框关闭', totalItems() === beforeTotal && st().rels.length === beforeRels && !modalBox() && /已载入新格式/.test(msg()), 'items=' + totalItems() + '/' + beforeTotal + ' rels=' + st().rels.length + '/' + beforeRels + ' msg=' + msg());
  check('导入后关系端点 / 地理树仍正确（海淀区 上级=北京）', (() => { const bj = findIt('地理环境', '北京'), hd = findIt('地理环境', '海淀区'); return bj && hd && hd.parent === bj.id && bj.parent === findIt('地理环境', '中国').id; })());
  check('导入后再导出便携与首次一致（幂等）', JSON.stringify(api.portableOfState(st())) === JSON.stringify(exportedPortable));

  // 导入错误：版本 1 → 拒绝且弹框保留
  click(doc.getElementById('importNewBtn'));
  {
    const box = modalBox();
    box.querySelector('[data-d-importtext]').value = JSON.stringify({ 版本: 1, 分类: [] });
    click(box.querySelector('[data-d-importok]'));
    check('导入版本 1 → 弹框内报「只收版本 2」，不覆盖现有内容', /只收版本 2/.test(box.querySelector('[data-d-rlerr]').textContent) && !!modalBox() && totalItems() === beforeTotal, box.querySelector('[data-d-rlerr]').textContent);
    click(box.querySelector('[data-d-modalclose]'));
    check('取消关闭弹框', !modalBox());
  }
}

console.log('\n=== 9b. 位置按地理树归并（v4.0.14）：写时归一 / 折叠显示 / 导出不重复 / 地理改上级 ===');
{
  const mkPortable = () => ({
    版本: 2,
    分类: [
      { 名称: '势力组织', 条目: [{ 标题: '青藤中学', 二级: '学校', 字段: { 介绍: '市重点中学' } }] },
      { 名称: '地理环境', 条目: [
        { 标题: '中国', 字段: { 位置: '亚洲东部', 介绍: '东方大国' } },
        { 标题: '北京', 上级: '中国', 字段: { 位置: '华北', 介绍: '首府' } },
        { 标题: '海淀区', 上级: '中国/北京', 字段: { 位置: '北京西北部', 介绍: '科教区' } },
        { 标题: '上海', 上级: '中国', 字段: { 位置: '华东', 介绍: '港口' } },
      ] },
    ],
    关系: [],
  });
  const importPortable = (port) => {
    if (formOpen()) back();
    click(doc.getElementById('importNewBtn'));
    const box = modalBox();
    box.querySelector('[data-d-importtext]').value = (typeof port === 'string') ? port : JSON.stringify(port);
    click(box.querySelector('[data-d-importok]'));
  };
  importPortable(mkPortable());
  check('（准备）载入归并测试设定', !!findIt('势力组织', '青藤中学') && !!findIt('地理环境', '海淀区'), msg());

  editItem('势力组织', '青藤中学');
  pickRel('place');
  finishRel('中国 > 北京', { one: '主校区' });
  check('前置：位置 北京（主校区）', st().rels.some((e) => e.kind === 'place' && e.ab === '主校区' && e.b === findIt('地理环境', '北京').id));
  pickRel('place');
  finishRel('中国 > 北京 > 海淀区', {});
  {
    const es = st().rels.filter((e) => e.kind === 'place');
    check('桌面加更具体地点 海淀区 → 吸收 北京，只留 1 条且继承「主校区」', es.length === 1 && es[0].b === findIt('地理环境', '海淀区').id && es[0].ab === '主校区', JSON.stringify(es));
    check('提示已合并（消息含 北京 → 海淀区）', /合并/.test(msg()) && /北京 → 海淀区/.test(msg()), msg());
    const f = doc.querySelector('.sjda-field[data-d-field="位置"]');
    check('势力页只显示「海淀区（主校区）」', /海淀区（主校区）/.test(f.textContent) && !/北京（主校区）/.test(f.textContent), f.textContent);
  }
  pickRel('place');
  finishRel('中国 > 上海', { one: '分校区' });
  check('多校区（上海无祖先关系）→ 海淀区（主校区）+ 上海（分校区）都保留', st().rels.filter((e) => e.kind === 'place').length === 2 && /上海（分校区）/.test(doc.querySelector('.sjda-field[data-d-field="位置"]').textContent));
  back();
  {
    const port = api.portableOfState(st());
    const ps = port['关系'].filter((r) => r['类型'] === '位置');
    check('导出：位置关系 2 条（海淀区 称谓=主校区、上海 称谓=分校区）', ps.length === 2 && ps.some((r) => r['地点'] === '海淀区' && r['称谓'] === '主校区') && ps.some((r) => r['地点'] === '上海' && r['称谓'] === '分校区'), JSON.stringify(ps));
  }

  /* 旧数据冗余边（便携里同时含 北京 + 海淀区，同标签）→ 导入时归一 */
  {
    const port = mkPortable();
    port['关系'] = [
      { 类型: '位置', 势力: '青藤中学', 地点: '北京', 称谓: '主校区' },
      { 类型: '位置', 势力: '青藤中学', 地点: '海淀区', 称谓: '主校区' },
    ];
    importPortable(port);
    const es = st().rels.filter((e) => e.kind === 'place');
    check('导入旧数据冗余位置边（北京 + 海淀区，同标签）→ 自动归一为 海淀区（主校区）', es.length === 1 && es[0].b === findIt('地理环境', '海淀区').id && es[0].ab === '主校区', JSON.stringify(es));
    editItem('势力组织', '青藤中学');
    const f = doc.querySelector('.sjda-field[data-d-field="位置"]');
    check('导入归一后势力页只显示「海淀区（主校区）」', /海淀区（主校区）/.test(f.textContent) && !/北京（主校区）/.test(f.textContent), f.textContent);
    back();
  }

  /* 地理改上级（海淀区从顶级挂到 北京 下）→ 保存触发归一 */
  {
    const port = mkPortable();
    port['分类'][1]['条目'] = [
      { 标题: '北京', 字段: { 位置: '华北', 介绍: '首府' } },
      { 标题: '海淀区', 字段: { 位置: '北京西北部', 介绍: '科教区' } },
    ];
    port['关系'] = [
      { 类型: '位置', 势力: '青藤中学', 地点: '北京', 称谓: '主校区' },
      { 类型: '位置', 势力: '青藤中学', 地点: '海淀区', 称谓: '主校区' },
    ];
    importPortable(port);
    check('（准备）顶级海淀区 + 两条同链同标签位置边并存（尚无祖先关系，不归一）', st().rels.filter((e) => e.kind === 'place').length === 2, JSON.stringify(st().rels.filter((e) => e.kind === 'place')));
    editItem('地理环境', '海淀区');
    const ps = doc.querySelector('[data-d-f-parent]');
    setVal(ps, findIt('地理环境', '北京').id);
    save();
    const es = st().rels.filter((e) => e.kind === 'place');
    check('地理编辑页改上级（海淀区→北京）→ 保存后归一：只留 海淀区（主校区）', es.length === 1 && es[0].b === findIt('地理环境', '海淀区').id && es[0].ab === '主校区', JSON.stringify(es));
  }

  /* 归并测试换过状态 → 恢复 §9 导出的模板备份，后续 §10/§11 仍用原设定 */
  if (typeof exportedTemplateText === 'string' && exportedTemplateText) importPortable(exportedTemplateText);
  check('（收尾）恢复原设定（林知夏 / 青龙会 / 青锋剑 在场）', !!findIt('角色', '林知夏') && !!findIt('势力组织', '青龙会') && !!findIt('器物', '青锋剑'), msg());
}

console.log('\n=== 9c. 玩家页（v5.0.0）：页签 / 身份 / 关系 / 金钱 / 物品 / 导出导入 ===');
{
  if (formOpen()) back();
  click(doc.getElementById('newClearBtn'));
  quickAdd('势力组织', '青藤中学', { 介绍: '市重点' }, { sub: '学校' });
  quickAdd('地理环境', '北京', { 位置: '华北', 介绍: '首府' });
  quickAdd('角色', '沈砚', { 性别: '男', 年龄: '20', 性格: '冷', 种族: '人类', 外貌: '高' });
  quickAdd('角色', '旺财', { 性别: '雄', 种族: '犬' }, { sub: '动物' });
  quickAdd('器物', '青锋剑', { 介绍: '一把剑' });
  const tabBtn = doc.querySelector('[data-d-tab="player"]');
  check('桌面编辑器顶部有「玩家｜设定」两个页签', !!tabBtn && !!doc.querySelector('[data-d-tab="set"]') && tabBtn.textContent === '玩家' && doc.querySelector('[data-d-tab="set"]').textContent === '设定');
  click(tabBtn);
  const plOf = () => (st().cats['角色'] || []).filter((x) => x && x.player)[0] || null;
  check('切到玩家页：自动创建玩家条目（id=player、player:true、默认名 <user> 宏）', !!plOf() && plOf().id === 'player' && plOf().title === '<user>' && doc.querySelector('[data-d-pf="名称"]').value === '<user>' && !!doc.querySelector('[data-d-player]'));
  const pf = (k, v) => { const el = doc.querySelector('[data-d-pf="' + k + '"]'); el.value = v; fire(el, 'input'); };
  pf('名称', '林知夏'); pf('性别', '女'); pf('年龄', '17'); pf('种族', '人类'); pf('外貌', '短发'); pf('衣装', '校服'); pf('爱好', '看书'); pf('习惯', '睡前爱听歌'); pf('性癖', '喜欢拥抱'); pf('当前动作', '在车站等人');
  click(doc.querySelector('[data-d-psave]'));
  check('保存玩家资料（名称 + 衣装 + 性别 / 年龄 / 种族 / 外貌 / 爱好 / 习惯 / 性癖 + 当前动作并入编辑表单）', plOf().title === '林知夏' && plOf().fields['衣装'] === '校服' && plOf().fields['性别'] === '女' && plOf().fields['年龄'] === '17' && plOf().fields['爱好'] === '看书' && plOf().fields['习惯'] === '睡前爱听歌' && plOf().fields['性癖'] === '喜欢拥抱' && plOf().fields['当前动作'] === '在车站等人' && !doc.querySelector('[data-d-pf="下一步计划"]'), JSON.stringify(plOf().fields));
  /* 关系：复用选条目 + 双栏称谓 / 单栏 */
  pickRel('affil');
  finishRel('青藤中学', { one: '学生' });
  check('玩家 · 所属势力（R4）：青藤中学（学生）', st().rels.some((e) => e.kind === 'affil' && e.a === 'player' && e.ab === '学生') && /青藤中学（学生）/.test(doc.querySelector('[data-d-pfield="所属势力"]').textContent));
  pickRel('role');
  finishRel('沈砚', { my: '同学', back: '同学' });
  check('玩家 · 角色关系（R1）：沈砚（同学）', st().rels.some((e) => e.kind === 'role' && ((e.a === 'player' && e.b === findIt('角色', '沈砚').id) || (e.b === 'player' && e.a === findIt('角色', '沈砚').id))) && /沈砚（同学）/.test(doc.querySelector('[data-d-pfield="角色关系"]').textContent));
  pickRel('pet');
  finishRel('旺财', {});
  check('玩家 · 宠物（R6 主人 = 玩家）：旺财', st().rels.some((e) => e.kind === 'master' && e.a === findIt('角色', '旺财').id && e.b === 'player') && /旺财/.test(doc.querySelector('[data-d-pfield="宠物"]').textContent));
  /* 金钱：币种 → 账户 → 负债 */
  click(doc.querySelector('[data-d-pcutnew]'));
  {
    const box = modalBox();
    box.querySelector('[data-d-pc-name]').value = '人民币';
    box.querySelector('[data-d-pc-units]').value = '元,角:10,分:10';
    click(box.querySelector('[data-d-pcurok]'));
  }
  click(doc.querySelector('[data-d-pcutnew]'));
  {
    const box = modalBox();
    box.querySelector('[data-d-pc-name]').value = '美元';
    box.querySelector('[data-d-pc-units]').value = '美元,美分:100';
    box.querySelector('[data-d-pc-rate]').value = '7.2';
    click(box.querySelector('[data-d-pcurok]'));
  }
  {
    const m = plOf().playerExt.money;
    check('币种落库：人民币（基准）+ 美元（汇率 7.2、单位链 美元/美分）', m.currencies.length === 2 && m.base === m.currencies[0].id && m.currencies[1].rate === 7.2 && m.currencies[1].units[1].step === 100, JSON.stringify(m.currencies));
  }
  click(doc.querySelector('[data-d-pacctnew]'));
  {
    const box = modalBox();
    box.querySelector('[data-d-pa-name]').value = '现金';
    box.querySelector('[data-d-pa-bal]').value = '320元';
    click(box.querySelector('[data-d-pacctok]'));
  }
  click(doc.querySelector('[data-d-pacctnew]'));
  {
    const box = modalBox();
    const c2 = plOf().playerExt.money.currencies[1].id;
    box.querySelector('[data-d-pa-name]').value = '银行卡';
    box.querySelector('[data-d-pa-cur]').value = c2;
    box.querySelector('[data-d-pa-bal]').value = '100美元';
    click(box.querySelector('[data-d-pacctok]'));
  }
  check('账户落库 + 资产合计折算 1040.00元', plOf().playerExt.money.accounts.length === 2 && plOf().playerExt.money.accounts[0].balance === 32000 && plOf().playerExt.money.accounts[1].balance === 10000 && /资产合计\s*1040\.00元/.test(doc.querySelector('[data-d-pfield="金钱"]').textContent), doc.querySelector('[data-d-pfield="金钱"]').textContent.slice(0, 120));
  click(doc.querySelector('[data-d-pdbtnew]'));
  {
    const box = modalBox();
    const c2 = plOf().playerExt.money.currencies[1].id;
    box.querySelector('[data-d-pd-cred]').value = '房东';
    box.querySelector('[data-d-pd-amt]').value = '50美元';
    box.querySelector('[data-d-pd-cur]').value = c2;
    box.querySelector('[data-d-pd-note]').value = '房租';
    click(box.querySelector('[data-d-pdbtok]'));
  }
  check('负债落库（房东 50.00美元 · 房租）+ 负债合计 360.00元 / 净资产 680.00元', plOf().playerExt.money.debts.length === 1 && plOf().playerExt.money.debts[0].amount === 5000 && /负债合计\s*360\.00元/.test(doc.querySelector('[data-d-pfield="金钱"]').textContent) && /净资产\s*680\.00元/.test(doc.querySelector('[data-d-pfield="金钱"]').textContent), doc.querySelector('[data-d-pfield="金钱"]').textContent.slice(0, 140));
  /* 物品 */
  click(doc.querySelector('[data-d-pitemnew]'));
  {
    const box = modalBox();
    box.querySelector('[data-d-pi-name]').value = '钥匙';
    box.querySelector('[data-d-pi-qty]').value = '2';
    click(box.querySelector('[data-d-pitemok]'));
  }
  click(doc.querySelector('[data-d-pitemnew]'));
  {
    const box = modalBox();
    box.querySelector('[data-d-pi-name]').value = '旧日记';
    box.querySelector('[data-d-pi-qty]').value = '1';
    box.querySelector('[data-d-pi-loc]').value = '家中';
    click(box.querySelector('[data-d-pitemok]'));
  }
  click(doc.querySelector('[data-d-pitemnew]'));
  {
    const box = modalBox();
    box.querySelector('[data-d-pi-name]').value = '青锋剑';
    box.querySelector('[data-d-pi-qty]').value = '1';
    box.querySelector('[data-d-pi-relic]').value = findIt('器物', '青锋剑').id;
    click(box.querySelector('[data-d-pitemok]'));
  }
  {
    const its = plOf().playerExt.items;
    const t = doc.querySelector('[data-d-pfield="物品"]').textContent;
    check('物品落库：钥匙 ×2（随身）/ 旧日记（家中）/ 青锋剑（关联器物）', its.length === 3 && its.find((x) => x.name === '钥匙').qty === 2 && its.find((x) => x.name === '旧日记').loc === '家中' && its.find((x) => x.name === '青锋剑').relic === findIt('器物', '青锋剑').id && /钥匙 ×2/.test(t) && /旧日记 · 位置：家中/.test(t) && /关联器物：青锋剑/.test(t), t);
  }
  /* 导出便携 / 模板：带 玩家；分类不含玩家条目 */
  click(doc.getElementById('exportPortableBtn'));
  let portPlayer = null;
  {
    const port = JSON.parse(doc.getElementById('outArea').value);
    portPlayer = port;
    const roleCat = port['分类'].find((c) => c['名称'] === '角色');
    check('导出便携：顶层含「玩家」（名称 / 衣装 / 习惯 / 性癖 / 当前动作 / 金钱 / 物品），分类里不含玩家条目', !!port['玩家'] && port['玩家']['名称'] === '林知夏' && port['玩家']['衣装'] === '校服' && port['玩家']['习惯'] === '睡前爱听歌' && port['玩家']['性癖'] === '喜欢拥抱' && port['玩家']['当前动作'] === '在车站等人' && !('下一步计划' in port['玩家']) && port['玩家']['内心想法'] === undefined && port['玩家']['金钱']['账户'].length === 2 && port['玩家']['物品'].length === 3 && port['玩家']['金钱']['负债'][0]['债主'] === '房东' && !(roleCat['条目'] || []).some((x) => x['标题'] === '林知夏'), JSON.stringify(port['玩家']).slice(0, 260));
    const cw = runCheckWorld(port);
    check('导出便携（含玩家）通过 check-world（0 错误）', cw.code === 0, cw.out);
    check('模板备份导出：inner 设定带 玩家', (() => { click(doc.getElementById('exportBtn')); const out = JSON.parse(doc.getElementById('outArea').value); const s = out['基础模板'][0]['设定']; return !!s['玩家'] && s['玩家']['名称'] === '林知夏' && !s['分类'].some((c) => (c['条目'] || []).some((x) => x['标题'] === '林知夏' && c['名称'] === '角色')); })());
  }
  /* 清空 → 导入便携 → 玩家还原 */
  click(doc.getElementById('newClearBtn'));
  check('清空：玩家与设定一起归零', totalItems() === 0 && !plOf());
  click(doc.getElementById('importNewBtn'));
  {
    const box = modalBox();
    box.querySelector('[data-d-importtext]').value = JSON.stringify(portPlayer);
    click(box.querySelector('[data-d-importok]'));
  }
  {
    const pl = plOf();
    check('导入含玩家的便携：玩家还原（名称 / 衣装 / 习惯 / 性癖 / 当前动作 / 2 账户 / 1 负债 / 3 物品）+ 关系重绑', !!pl && pl.title === '林知夏' && pl.fields['衣装'] === '校服' && pl.fields['习惯'] === '睡前爱听歌' && pl.fields['性癖'] === '喜欢拥抱' && pl.fields['当前动作'] === '在车站等人' && !('下一步计划' in pl.fields) && pl.playerExt.money.accounts.length === 2 && pl.playerExt.money.debts.length === 1 && pl.playerExt.items.length === 3 && st().rels.some((e) => e.kind === 'affil' && e.a === 'player' && e.ab === '学生'), JSON.stringify(pl && pl.playerExt && pl.playerExt.money));
    click(doc.querySelector('[data-d-tab="player"]'));
    check('导入后玩家页显示：衣装 / 资产合计 / 物品', /衣装/.test(doc.querySelector('[data-d-player]').textContent) && /资产合计\s*1040\.00元/.test(doc.querySelector('[data-d-pfield="金钱"]').textContent) && /钥匙 ×2/.test(doc.querySelector('[data-d-pfield="物品"]').textContent));
  }
  /* 金钱从零配置（v5.0.0 修）：无币种点「＋ 账户」→ 先弹币种（预设一键填）→ 保存后自动接着弹账户 */
  {
    click(doc.getElementById('newClearBtn'));
    click(doc.querySelector('[data-d-tab="player"]'));
    check('新玩家（无币种）：币种区常显（＋ 币种 不藏折叠）', !!doc.querySelector('[data-d-pcutnew]') && !!doc.querySelector('[data-d-player]') && !doc.querySelector('[data-d-player] details'));
    click(doc.querySelector('[data-d-pacctnew]'));
    {
      const box = modalBox();
      check('无币种点「＋ 账户」→ 弹添加币种并提示续接「添加账户」', !!box && /接着弹出「添加账户」/.test(box.textContent), box ? box.textContent.slice(0, 120) : 'no modal');
      click(box.querySelector('[data-d-pcpreset="cny"]'));
      check('币种预设「人民币」一键填 名称 / 符号 / 单位链', box.querySelector('[data-d-pc-name]').value === '人民币' && box.querySelector('[data-d-pc-units]').value === '元,角:10,分:10', box.querySelector('[data-d-pc-units]').value);
      click(box.querySelector('[data-d-pcurok]'));
    }
    {
      const box = modalBox();
      check('币种保存后自动弹出「添加账户」', !!box && !!box.querySelector('[data-d-pa-name]'));
      box.querySelector('[data-d-pa-name]').value = '现金';
      box.querySelector('[data-d-pa-bal]').value = '100元';
      click(box.querySelector('[data-d-pacctok]'));
    }
    check('零配置完成：人民币 + 现金 100.00元（10000 分）', (() => { const m = plOf() && plOf().playerExt.money; return !!m && m.currencies.length === 1 && m.currencies[0].name === '人民币' && m.accounts.length === 1 && m.accounts[0].name === '现金' && m.accounts[0].balance === 10000; })());
  }
  /* 玩家名 <user> 的便携：关系端点 <user> 不被当地理路径（v5.0.0 修） */
  {
    const portMacro = {
      版本: 2,
      分类: [
        { 名称: '角色', 条目: [{ 标题: '沈砚', 二级: '人物', 字段: { 性别: '男', 年龄: '20', 性格: '冷', 种族: '人类', 外貌: '高' } }] },
        { 名称: '势力组织', 条目: [{ 标题: '青藤中学', 二级: '学校', 字段: { 介绍: '市重点' } }] },
      ],
      关系: [
        { 类型: '隶属', 角色: '<user>', 势力: '青藤中学', 称谓: '学生' },
        { 类型: '角色关系', 甲: '<user>', 乙: '沈砚', 甲称: '同学', 乙称: '同学' },
      ],
      玩家: { 名称: '<user>', 性别: '女', 年龄: '17', 种族: '人类' },
    };
    click(doc.getElementById('importNewBtn'));
    {
      const box = modalBox();
      box.querySelector('[data-d-importtext]').value = JSON.stringify(portMacro);
      click(box.querySelector('[data-d-importok]'));
    }
    const relsNow = st().rels || [];
    check('导入 玩家名=<user> 的便携：关系端点 <user> 正确绑定到玩家（不报地理路径）', !!plOf() && plOf().title === '<user>' && relsNow.some((e) => e.kind === 'affil' && e.a === 'player' && e.ab === '学生') && relsNow.some((e) => e.kind === 'role' && (e.a === 'player' || e.b === 'player')), JSON.stringify({ rels: relsNow, n: relsNow.length }));
    const cw = runCheckWorld(portMacro);
    check('check-world 校验含 <user> 关系端点的便携：0 错误', cw.code === 0, cw.out);
    click(doc.getElementById('exportPortableBtn'));
    {
      const outP = JSON.parse(doc.getElementById('outArea').value);
      check('桌面导出便携：玩家名 <user> 保留，关系端点写 <user>', outP['玩家']['名称'] === '<user>' && (outP['关系'] || []).some((r) => r['角色'] === '<user>' || r['甲'] === '<user>'), JSON.stringify(outP['关系'] || []).slice(0, 160));
    }
  }
  /* 改条目名：关系按 id 关联 → 两端显示 / 导出名称跟着变；触发词等于旧名的跟着改（v5.0.0 回归） */
  {
    click(doc.getElementById('newClearBtn'));
    click(doc.querySelector('[data-d-tab="set"]'));
    quickAdd('角色', '陈墨', { 性别: '女', 年龄: '18', 性格: '静', 种族: '人类', 外貌: '黑发' });
    quickAdd('角色', '沈砚', { 性别: '男', 年龄: '20', 性格: '冷', 种族: '人类', 外貌: '高' });
    quickAdd('势力组织', '青龙会', { 介绍: '帮会' }, { sub: '宗门帮派' });
    const idBefore = findIt('角色', '陈墨').id;
    editItem('角色', '陈墨');
    setVal(doc.querySelector('[data-d-f-trigger]'), '陈墨,墨哥');
    save();
    editItem('角色', '陈墨');
    pickRel('role');
    finishRel('沈砚', { my: '同学', back: '朋友' });
    pickRel('affil');
    finishRel('青龙会', { one: '成员' });
    check('桌面改名之前：陈墨表单关系显示「沈砚（同学）」', /沈砚（同学）/.test(formText()), formText().slice(0, 160));
    setT('陈默');
    save();
    {
      const it = findIt('角色', '陈默');
      const e = (st().rels || []).find((x) => x.kind === 'role');
      check('桌面改条目名 陈墨→陈默：标题更新、id 不变、关系边仍指向同一 id', !!it && it.id === idBefore && !findIt('角色', '陈墨') && !!e && (e.a === idBefore || e.b === idBefore), JSON.stringify({ e, titles: itemsOf('角色').map((x) => [x.id, x.title]) }));
      check('桌面改名：触发词里等于旧名的词跟着改（陈默 / 墨哥 保留）', JSON.stringify(it.trigger) === JSON.stringify(['陈默', '墨哥']), JSON.stringify(it.trigger));
    }
    editItem('角色', '沈砚');
    check('桌面改名后：对方条目关系显示「陈默（朋友）」', /陈默（朋友）/.test(formText()), formText().slice(0, 160));
    back();
    editItem('势力组织', '青龙会');
    check('桌面改名后：势力端 主要成员显示「陈默（成员）」', /陈默（成员）/.test(formText()), formText().slice(0, 200));
    back();
    click(doc.getElementById('exportPortableBtn'));
    {
      const outP = JSON.parse(doc.getElementById('outArea').value);
      const relRole = (outP['关系'] || []).find((r) => r['类型'] === '角色关系');
      check('桌面改名后导出便携：关系端点写新名（陈默）', !!relRole && (relRole['甲'] === '陈默' || relRole['乙'] === '陈默') && (relRole['甲'] === '沈砚' || relRole['乙'] === '沈砚'), JSON.stringify(relRole));
    }
  }
  /* 恢复 §9 的模板备份，后续 §10/§11 仍用原设定 */
  if (typeof exportedTemplateText === 'string' && exportedTemplateText) {
    if (doc.querySelector('[data-d-formback]')) back();
    click(doc.querySelector('[data-d-tab="set"]'));
    click(doc.getElementById('importNewBtn'));
    const box = modalBox();
    box.querySelector('[data-d-importtext]').value = exportedTemplateText;
    click(box.querySelector('[data-d-importok]'));
  }
  check('（收尾）恢复原设定（林知夏 / 青龙会 / 青锋剑 在场，无玩家）', !!findIt('角色', '林知夏') && !!findIt('器物', '青锋剑') && !plOf(), msg());
}

console.log('\n=== 10. 校验器（validate / parsePortable）边界 ===');
{
  const base = () => ({
    版本: 2,
    分类: [
      { 名称: '角色', 条目: [{ 标题: '甲', 二级: '人物', 字段: { 性别: '男', 年龄: '20', 性格: '刚', 种族: '人', 外貌: '高' } }] },
      { 名称: '地理环境', 条目: [{ 标题: '省', 字段: { 位置: 'x', 介绍: 'x' } }, { 标题: '市', 上级: '省', 字段: { 位置: 'x', 介绍: 'x' } }] },
      { 名称: '势力组织', 条目: [{ 标题: '会', 二级: '其他', 字段: { 介绍: 'x' } }] },
    ],
    关系: [],
  });
  const V = (o) => api.validate(JSON.stringify(o, null, 2));
  check('合法便携结构 → 校验通过', V(base()).ok, JSON.stringify(V(base()).errors || []));
  check('JSON 语法错误 → 报错带行号', (() => { const r = api.validate('{\n  "分类": [\n    {oops}\n  ]\n}'); return !r.ok && r.errors.some((x) => /第 \d+ 行/.test(x)); })());
  {
    const o = base(); o['分类'][0]['名称'] = '服装';
    const r = V(o);
    check('未知分类 → 报错（8 类固定）', !r.ok && r.errors.some((x) => /服装/.test(x) && /8 类/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][0]['条目'][0]['二级'] = '武士';
    const r = V(o);
    check('非法二级 → 报错列合法值', !r.ok && r.errors.some((x) => /二级「武士」不合法/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); delete o['分类'][0]['条目'][0]['字段']['外貌'];
    const r = V(o);
    check('缺必填字段 → 报错写明字段', !r.ok && r.errors.some((x) => /缺必填字段/.test(x) && /外貌/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][0]['条目'][0]['字段']['尾巴'] = '有';
    const r = V(o);
    check('未知字段 → 报错', !r.ok && r.errors.some((x) => /字段「尾巴」不在模板里/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][0]['条目'][0]['字段']['所属势力组织'] = '会';
    const r = V(o);
    check('关系型字段写进「字段」→ 报错（应写进「关系」）', !r.ok && r.errors.some((x) => /「所属势力组织」是关系型字段，请写在「关系」里/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][1]['条目'][1]['上级'] = '火星';
    const r = V(o);
    check('上级路径不存在 → 报错', !r.ok && r.errors.some((x) => /上级「火星」不存在/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][1]['条目'][0]['上级'] = '市';
    const r = V(o);
    check('地理上级成环 → 报错', !r.ok && r.errors.some((x) => /成环|不存在/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][0]['条目'].push({ 标题: '甲', 二级: '人物', 字段: { 性别: '女', 年龄: '20', 性格: 'x', 种族: '人', 外貌: 'x' } });
    const r = V(o);
    check('同分类同二级同名 → 报错重复', !r.ok && r.errors.some((x) => /同名条目重复/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][1]['条目'].push({ 标题: '市', 字段: { 位置: 'y', 介绍: 'y' } });
    const r = V(o);
    check('地理不同上级下允许同名（无重复错误）', r.ok, JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][1]['条目'][0]['字段'] = { 介绍: '山城' };
    const r = V(o);
    check('地理「位置」可空（v4.0.15）：只填 介绍 → 校验通过', r.ok, JSON.stringify(r.errors));
    const cw = runCheckWorld(o);
    check('check-world 同步：地理位置可空（0 错误）', cw.code === 0, cw.out);
  }
  {
    const o = base(); delete o['分类'][1]['条目'][0]['字段']['介绍'];
    const r = V(o);
    check('地理缺「介绍」仍报错（介绍必填）', !r.ok && r.errors.some((x) => /缺必填字段/.test(x) && /介绍/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['关系'] = [{ 类型: '朋友', 甲: '甲', 乙: '会' }];
    const r = V(o);
    check('未知关系类型 → 报错', !r.ok && r.errors.some((x) => /不认的关系类型「朋友」/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['关系'] = [{ 类型: '归属', 器物: '甲', 角色: '会' }];
    const r = V(o);
    check('关系端点类别不符 → 报错（不允许「归属」关系）', !r.ok && r.errors.some((x) => /不允许「归属」关系/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['关系'] = [{ 类型: '隶属', 角色: '甲', 势力: '会' }];
    const r = V(o);
    check('隶属缺身份/职位 → 报错', !r.ok && r.errors.some((x) => /身份\/职位必填/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['关系'] = [{ 类型: '角色关系', 甲: '甲', 乙: '甲' }];
    const r = V(o);
    check('关系两端相同 → 报错', !r.ok && r.errors.some((x) => /关系两端不能是同一条|称谓必填/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['分类'][1]['条目'].push({ 标题: '村', 字段: { 位置: 'z', 介绍: 'z' } });
    o['关系'] = [{ 类型: '常住地址', 角色: '甲', 地点: '市' }, { 类型: '常住地址', 角色: '甲', 地点: '村' }];
    const r = V(o);
    check('同一角色两个常住地址 → 报错（每角色 1 个）', !r.ok && r.errors.some((x) => /已有「常住地址」/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['关系'] = [{ 类型: '隶属', 角色: '甲', 势力: '会', 称谓: '学生' }, { 类型: '隶属', 角色: '甲', 势力: '会', 称谓: '成员' }];
    const r = V(o);
    check('同一对隶属重复 → 报错', !r.ok && r.errors.some((x) => /「隶属」重复/.test(x)), JSON.stringify(r.errors));
  }
  {
    const o = base(); o['关系'] = [{ 类型: '角色关系', 甲: '甲', 乙: '甲' }];
    // 自关系
    const r = V(o);
    check('自指关系被挡', !r.ok, JSON.stringify(r.errors));
  }
  const backupStr = JSON.stringify({ 格式: '世界基底-自动-模板备份', 版本: 2, 基础模板: [{ 名称: 'x', 设定: { 分类: base()['分类'], 关系: [] } }] });
  check('validate 也接受模板备份（取第一套基础模板）', api.validate(backupStr).ok);
  check('loadFromText 拒绝版本 1', !api.loadFromText(JSON.stringify({ 版本: 1, 分类: [] })).ok);
  check('loadFromText 拒绝缺「分类」', !api.loadFromText(JSON.stringify({ 版本: 2 })).ok);
}

console.log('\n=== 11. 删除与联级（删角色 → 所有相关边一起清掉）；EJS 提示 ===');
{
  // 删除 林知夏：角色关系 / 常住地址 / 隶属 / 器物归属（b=林知夏）/ 宠物主人（b=林知夏）/ 历史关联 都要清掉
  if (formOpen()) back();
  openCat('角色');
  const card = Array.from(catRow('角色').querySelectorAll('[data-d-item]')).find((c) => {
    const t = c.querySelector('.sjda-itemtitle'); return t && t.textContent === '林知夏';
  });
  const lid = findIt('角色', '林知夏').id;
  const beforeEdges = st().rels.filter((e) => e.a === lid || e.b === lid).length;
  click(card.querySelector('[data-d-delitem]'));
  check('删角色「林知夏」：条目删除，且与其相关的边全部清理（' + beforeEdges + ' 条）', !findIt('角色', '林知夏') && beforeEdges > 0 && st().rels.every((e) => e.a !== lid && e.b !== lid), 'left=' + st().rels.filter((e) => e.a === lid || e.b === lid).length + ' before=' + beforeEdges);
  check('仍存在的条目与关系保持完整（旺财 / 青龙会等仍在）', !!findIt('角色', '旺财') && !!findIt('势力组织', '青龙会') && !!findIt('器物', '青锋剑'));

  // EJS 风险提示（不静默改原文，只提示）
  openAdd('世界规则');
  setT('符咒测试'); setF('适用范围', '全城'); setF('规则内容', '含模板语法的文字 <% 1 %>');
  save();
  check('含「<%」→ 保存成功并给出 Prompt Template 风险提示', /<%/.test(msg()) && /Prompt Template/.test(msg()) && !!findIt('世界规则', '符咒测试'), msg());
}

console.log('\n=== 12. 「禁止整理」orgLock（v5.1.0）：表单勾选 / 徽标 / 导出便携 / 导入还原 / check-world ===');
{
  if (formOpen()) back();
  click(doc.querySelector('[data-d-tab="set"]'));
  openCat('角色');
  editItem('角色', '旺财');
  {
    const cb = doc.querySelector('[data-d-f-orglock]');
    check('编辑页高级区有「禁止整理」勾选（默认未勾，与锁定并存）', !!cb && cb.checked === false && !!doc.querySelector('[data-d-f-lock]'));
    cb.checked = true;
    fire(cb, 'change');
    save();
  }
  check('保存后条目 orgLock=true（lock 仍空）', findIt('角色', '旺财').orgLock === true && !findIt('角色', '旺财').lock, JSON.stringify(findIt('角色', '旺财')));
  {
    openCat('角色');
    const card = Array.from(catRow('角色').querySelectorAll('[data-d-item]')).find((c) => { const t = c.querySelector('.sjda-itemtitle'); return t && t.textContent === '旺财'; });
    check('条目卡出现「禁整」徽标', !!card && /禁整/.test(card.textContent), card && card.textContent.slice(0, 120));
  }
  editItem('角色', '旺财');
  {
    const cb = doc.querySelector('[data-d-f-orglock]');
    const adv = doc.querySelector('details.sjda-adv');
    check('重新打开编辑页：高级区自动展开、勾选回显', !!cb && cb.checked === true && !!adv && adv.open === true);
    back();
  }
  click(doc.getElementById('exportPortableBtn'));
  let portOrg = null;
  {
    portOrg = JSON.parse(doc.getElementById('outArea').value);
    const roleCat = portOrg['分类'].find((c) => c['名称'] === '角色');
    check('导出便携：条目带 禁整:true（未勾的条目不带）', roleCat['条目'].some((x) => x['标题'] === '旺财' && x['禁整'] === true) && !roleCat['条目'].some((x) => x['标题'] !== '旺财' && x['禁整'] === true), JSON.stringify(roleCat['条目'].filter((x) => x['禁整'])));
    const cw = runCheckWorld(portOrg);
    check('check-world 校验含 禁整 的便携：0 错误', cw.code === 0, cw.out);
  }
  /* 导入还原 */
  click(doc.getElementById('newClearBtn'));
  click(doc.getElementById('importNewBtn'));
  {
    const box = modalBox();
    box.querySelector('[data-d-importtext]').value = JSON.stringify(portOrg);
    click(box.querySelector('[data-d-importok]'));
  }
  check('导入含 禁整 的便携：条目 orgLock 还原', !!findIt('角色', '旺财') && findIt('角色', '旺财').orgLock === true, JSON.stringify(findIt('角色', '旺财') && findIt('角色', '旺财').orgLock));
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
