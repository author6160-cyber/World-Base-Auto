/* ============================================================
 * 世界基底（自动） · v2 测试夹具（单一入口）
 * ------------------------------------------------------------
 * 测试里不要再手写 v1 的 `{v:1,cats:[{name,items:[{body}]}]}` 夹具 ——
 * 那是旧结构（只读 legacy）。这里给出 v2（固定 8 类 + 字段 + 二级 + 地理上级 + 关系）的构造器。
 * 跑法：被各 _test/test-*.mjs 引用，不单独运行。
 * ============================================================ */
export const CAT_NAMES = ['世界规则', '地理环境', '律法制度', '势力组织', '角色', '器物', '历史', '力量体系'];

/* 旧分类名（v1 测试夹具里常见的叫法）→ v2（分类 / 二级） */
const CAT_ALIAS = {
  '人物': ['角色', '人物'], '角色': ['角色', '人物'],
  '动物': ['角色', '动物'],
  '地理': ['地理环境'], '地理环境': ['地理环境'],
  '势力': ['势力组织'], '势力组织': ['势力组织'],
  '器物': ['器物'], '物品': ['器物'],
  '历史': ['历史'], '世界规则': ['世界规则'], '力量体系': ['力量体系'], '律法制度': ['律法制度'], '法律': ['律法制度'],
};

/* 用 `body` 写旧式夹具时，自动把正文灌进该类的「主文本字段」，并补必填默认值（省得每条都写全 9 栏） */
const BODY_DEFAULTS = {
  '世界规则': { '适用范围': '全境' },
  '力量体系': { '适用范围': '全境' },
  '地理环境': { '位置': '城中' },
  '律法制度': { '适用范围': '全境' },
  '势力组织': {},
  '角色|人物': { '性别': '女', '年龄': '18', '性格': '沉稳', '种族': '人类' },
  '角色|动物': { '性别': '雄', '年龄': '2', '性格': '温顺', '种族': '犬' },
  '器物': {},
  '历史': {},
};
export const BODY_FIELD = {
  '世界规则': '规则内容', '力量体系': '体系内容', '地理环境': '介绍', '律法制度': '内容',
  '势力组织': '介绍', '角色|人物': '外貌', '角色|动物': '年龄', '器物': '介绍', '历史': '历史内容',
};

function normCatSpec(spec) {
  const name = String(spec && spec.name != null ? spec.name : (spec && spec.名称) || '').trim();
  const al = CAT_ALIAS[name];
  if (!al) return null;
  return { cat: al[0], sub: al[1] || '', rawName: name };
}

function fieldsFromBody(cat, sub, body) {
  const key = cat === '角色' ? ('角色|' + (sub || '人物')) : cat;
  const out = Object.assign({}, BODY_DEFAULTS[key] || {});
  const k = BODY_FIELD[key];
  if (k && body != null && String(body) !== '') out[k] = String(body);
  return out;
}

/* 把宽松的条目规格 → v2 条目对象（不填 id；由调用方 / normBase 决定） */
function mkItemSpec(cat, sub, it) {
  if (!it || typeof it !== 'object') return null;
  if (it.rel) {
    return { id: it.id, title: it.title || '', rel: { kind: it.rel.kind, a: it.rel.a, b: it.rel.b, ab: it.rel.ab, ba: it.rel.ba } };
  }
  const title = String(it.title != null ? it.title : '').trim();
  const o = { id: it.id, title: title };
  let s = String(it.sub || sub || '').trim();
  if (cat === '角色') s = s || '人物';
  if (cat === '势力组织') s = s || '其他';
  if (s) o.sub = s;
  let fields = {};
  if (it.fields && typeof it.fields === 'object') fields = Object.assign({}, it.fields);
  else fields = fieldsFromBody(cat, s, it.body);
  if (it.body != null && it.fields && BODY_FIELD[cat === '角色' ? cat + '|' + s : cat] && !(BODY_FIELD[cat === '角色' ? cat + '|' + s : cat] in fields)) {
    fields[BODY_FIELD[cat === '角色' ? cat + '|' + s : cat]] = String(it.body);
  }
  o.fields = fields;
  /* v5.0.0：玩家条目（隐藏角色·人物）——保留 player 标记与 playerExt（金钱 / 物品） */
  if (it.player === true) {
    o.sub = '人物';
    o.player = true;
    if (it.playerExt && typeof it.playerExt === 'object') o.playerExt = it.playerExt;
  }
  if (it.parent) o.parent = it.parent;
  if (it.trigger != null) o.trigger = it.trigger;
  if (it.sticky != null) o.sticky = it.sticky;
  if (it.follow === true) o.follow = true;
  if (it.lock === true) o.lock = true;
  if (it.orgLock === true) o.orgLock = true;
  if (it.on === false) o.on = false;
  return o;
}

/* 构造 v2 base 对象（固定 8 类，按 CAT_NAMES 顺序）。
 * spec: [{name, items:[...]}] 或 {cats:[...]}；也接受 v1 风格 {v:1,cats}（用于旧测试夹具的机械迁移）。
 * items: [{title, body? | fields?, sub?, parent?, trigger?, sticky?, follow?, lock?, on?, rel?}]
 * 关系条目放在 spec 的 {name:'人物关系', items:[{rel:{kind,a,b,ab,ba}, title?}]}。 */
export function mkBase(spec) {
  const src = Array.isArray(spec) ? spec : ((spec && Array.isArray(spec.cats)) ? spec.cats : []);
  const byCat = {};
  for (const c of src) {
    if (!c || typeof c !== 'object') continue;
    const nm = String(c.name != null ? c.name : '').trim();
    if (nm === '人物关系') { byCat['人物关系'] = c.items || []; continue; }
    const ns = normCatSpec(c);
    if (!ns) continue;
    const key = ns.cat + '|' + ns.sub;
    const bucket = byCat[key] || (byCat[key] = []);
    for (const it of (Array.isArray(c.items) ? c.items : [])) {
      const mi = mkItemSpec(ns.cat, ns.sub, it);
      if (mi) bucket.push(mi);
    }
  }
  const cats = CAT_NAMES.map((name) => {
    const keys = Object.keys(byCat).filter((k) => k === name || k.indexOf(name + '|') === 0);
    const items = [];
    /* 按二级枚举顺序输出（人物在动物前 / 势力按定义顺序） */
    const order = { '角色|人物': 0, '角色|动物': 1 };
    keys.sort((a, b) => (order[a] == null ? 0 : order[a]) - (order[b] == null ? 0 : order[b]));
    for (const k of keys) for (const it of byCat[k]) items.push(it);
    return { name: name, items: items };
  });
  if (byCat['人物关系'] && byCat['人物关系'].length) {
    cats.push({ name: '人物关系', items: byCat['人物关系'].map((it) => ({ id: it.id, title: it.title || '', rel: it.rel })) });
  }
  return { v: 2, cats: cats };
}

/* 构造并直接 JSON.stringify（塞进 meta.sjda_base 用） */
export function v2Seed(spec) {
  return JSON.stringify(mkBase(spec));
}

/* 简单角色（人物）夹具：只写标题 + 少量字段，其余必填补默认值 */
export function roleSpec(title, fields, extra) {
  const base = { '性别': '女', '年龄': '18', '性格': '沉稳', '种族': '人类', '外貌': '黑发' };
  return Object.assign({ title: title, sub: '人物', fields: Object.assign(base, fields || {}) }, extra || {});
}
export function animalSpec(title, fields, extra) {
  const base = { '性别': '雄', '年龄': '2', '性格': '温顺', '种族': '犬' };
  return Object.assign({ title: title, sub: '动物', fields: Object.assign(base, fields || {}) }, extra || {});
}
export function geoSpec(title, fields, extra) {
  const base = { '位置': '城中', '介绍': title + '的介绍' };
  return Object.assign({ title: title, fields: Object.assign(base, fields || {}) }, extra || {});
}
export function orgSpec(title, sub, fields, extra) {
  const base = { '介绍': title + '的介绍' };
  return Object.assign({ title: title, sub: sub || '其他', fields: Object.assign(base, fields || {}) }, extra || {});
}
