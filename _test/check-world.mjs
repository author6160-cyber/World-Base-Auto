#!/usr/bin/env node
/**
 * 世界基底（自动） · 设定体检器（v4.0.0 · 版本 2 便携格式，零依赖）
 *
 * 用法：
 *   node _test/check-world.mjs <世界.json>
 *   node _test/check-world.mjs <世界.json> --quiet   # 只报错误与警告，不打印统计
 *
 * 为什么需要它：
 *   导入时插件会按 Schema 校验并把错误一并列出（全有或全无）。这个脚本在导入前
 *   离线体检：分类 / 二级 / 字段 / 必填 / 地理上级与成环 / 重名 / 固定关系（R1–R8）。
 *   规则与插件同源（固定 8 类见 CAT_NAMES —— test-drift 守着两处一致）。
 *
 * 支持的输入：
 *   ① 便携格式 {版本:2, 分类:[{名称, 条目:[{标题, 二级?, 上级?, 字段{…}, 触发词?, 粘性?, 跟随?, 停用?, 锁定?}]}], 关系:[…]}
 *   ② 内部格式 {v:2, cats:[…]}
 *   旧格式（版本 1）→ 报错并提示「请用桌面编辑器迁移成版本 2 后再导入」。
 *
 * 退出码：有严重错误 → 1；只有警告 → 0。
 */
import fs from 'node:fs';

/* 固定 8 类（与 script/编辑器.src.js 的 CAT_DEFS 保持一致 —— _test/test-drift.mjs 守着） */
const CAT_NAMES = ['世界规则', '地理环境', '律法制度', '势力组织', '角色', '器物', '历史', '力量体系'];
const REL_CAT = '人物关系';

/* 固定 8 类字段模板（与编辑器 CAT_DEFS 同构：k 键 / req 必填 / rel 关系型） */
const FIELDS = {
  '世界规则': [ { k: '适用范围', req: true }, { k: '规则内容', req: true } ],
  '力量体系': [ { k: '体系内容', req: true }, { k: '适用范围', req: true } ],
  '地理环境': [ { k: '位置' }, { k: '介绍', req: true } ],
  '律法制度': [ { k: '内容', req: true }, { k: '适用范围', req: true } ],
  '势力组织': [ { k: '介绍', req: true }, { k: '位置', rel: 'place' }, { k: '主要成员', rel: 'member' } ],
  '角色': {
    '人物': [ { k: '性别', req: true }, { k: '年龄', req: true }, { k: '生日' }, { k: '性格', req: true }, { k: '种族', req: true }, { k: '外貌', req: true },
      { k: '衣装' }, { k: '技能' }, { k: '所属势力组织', rel: 'affil' }, { k: '器物', rel: 'own' }, { k: '爱好' }, { k: '习惯' }, { k: '性癖' }, { k: '宠物', rel: 'pet' }, { k: '长期规划' }, { k: '规划进展' }, { k: '补充' }, { k: '当前动作' }, { k: '内心想法' } ],
    '动物': [ { k: '性别', req: true }, { k: '年龄' }, { k: '性格' }, { k: '种族', req: true }, { k: '外貌' }, { k: '衣装' }, { k: '习惯' }, { k: '主人', rel: 'master' }, { k: '补充' }, { k: '当前动作' }, { k: '内心想法' } ],
  },
  '器物': [ { k: '介绍', req: true }, { k: '特殊功能' }, { k: '属于', rel: 'owner' } ],
  '历史': [ { k: '历史内容', req: true }, { k: '关联人物', rel: 'aboutRole' }, { k: '关联势力', rel: 'aboutOrg' }, { k: '关联地理环境', rel: 'aboutGeo' } ],
};
const SUBS = { '势力组织': ['国家', '政府机构', '军队', '协会', '宗门帮派', '教会', '家族', '公司', '学校', '医院', '基金会', '俱乐部', '其他'], '角色': ['人物', '动物'] };
const DEFAULT_SUB = { '势力组织': '其他', '角色': '人物' };

/* 固定关系 R1–R8（与编辑器 REL_DEFS 同构） */
const RELS = {
  '角色关系': { kind: 'role', a: { cat: '角色', sub: '人物' }, b: { cat: '角色', sub: '人物' }, label: 'ab' },
  '常住地址': { kind: 'addr', a: { cat: '角色', sub: '人物' }, b: { cat: '地理环境' }, perA: 1 },
  '归属': { kind: 'own', a: { cat: '器物' }, b: { cat: '角色', sub: '人物' }, perA: 1 },
  '属于': { kind: 'own', a: { cat: '器物' }, b: { cat: '角色', sub: '人物' }, perA: 1 },
  '隶属': { kind: 'affil', a: { cat: '角色', sub: '人物' }, b: { cat: '势力组织' }, label: 'a', perPair: 1 },
  '位置': { kind: 'place', a: { cat: '势力组织' }, b: { cat: '地理环境' }, label: 'a?', perPair: 1 },
  '所在地': { kind: 'place', a: { cat: '势力组织' }, b: { cat: '地理环境' }, label: 'a?', perPair: 1 },
  '势力关系': { kind: 'orgrel', a: { cat: '势力组织' }, b: { cat: '势力组织' }, label: 'ab' },
  '主人': { kind: 'master', a: { cat: '角色', sub: '动物' }, b: { cat: '角色', sub: '人物' }, perA: 1 },
  '关联': { kind: 'about', a: { cat: '历史' }, bAny: [{ cat: '地理环境' }, { cat: '角色', sub: '人物' }, { cat: '势力组织' }] },
  '有关': { kind: 'about', a: { cat: '历史' }, bAny: [{ cat: '地理环境' }, { cat: '角色', sub: '人物' }, { cat: '势力组织' }] },
};

const LIMIT = { itemChars: 300, triggers: 6, totalChars: 6000 };

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const quiet = args.includes('--quiet');
if (!file) { console.error('用法: node _test/check-world.mjs <世界.json> [--quiet]'); process.exit(1); }

const errors = [], warns = [], infos = [];
const E = (m) => errors.push(m);
const W = (m) => warns.push(m);

const fieldsOf = (cat, sub) => {
  if (cat === '角色') return FIELDS['角色'][sub || '人物'] || FIELDS['角色']['人物'];
  return FIELDS[cat] || [];
};

let raw;
try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
catch (e) { console.error('读取失败：' + String((e && e.message) || e)); process.exit(1); }

if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { console.error('顶层不是对象。'); process.exit(1); }
if (Array.isArray(raw.基础模板) || Array.isArray(raw.条目模板)) {
  console.error('这是一份模板备份，不是单份设定 —— 请到插件「设置 → 模板备份」导入。');
  process.exit(1);
}
const ver = (raw.版本 != null) ? raw.版本 : raw.v;
if (Number(ver) !== 2) {
  console.error('不支持的版本：' + (ver == null ? '(无版本号)' : ver) + '。本工具只体检「版本 2」的设定文件。');
  console.error('旧格式（版本 1）请在插件里导出，用桌面编辑器迁移成版本 2 后再体检 / 导入。');
  process.exit(1);
}

/* 内部 v2 → 便携 v2（简化：不做路径字符串反向转换之外的推断） */
let port = raw;
if (Array.isArray(raw.cats) && !Array.isArray(raw.分类)) {
  const nameOf = (id) => { for (const c of raw.cats) for (const it of (c.items || [])) if (it && it.id === id) return it.title; return ''; };
  const pathOf = (it) => {
    const parts = [String(it.title || '')];
    let cur = it, guard = 0;
    while (cur && cur.parent && guard++ < 64) {
      let p = null;
      for (const c of raw.cats) for (const x of (c.items || [])) if (x && x.id === cur.parent) p = x;
      if (!p) break;
      parts.unshift(String(p.title || ''));
      cur = p;
    }
    return parts;
  };
  port = {
    版本: 2,
    分类: raw.cats.filter((c) => c.name !== REL_CAT).map((c) => ({
      名称: c.name,
      条目: (c.items || []).filter((x) => x && !x.rel && x.player !== true).map((it) => {
        const o = { 标题: it.title, 字段: it.fields || {} };
        if (SUBS[c.name]) o.二级 = it.sub;
        if (c.name === '地理环境' && it.parent) { const p = pathOf(it); p.pop(); o.上级 = p.join('/'); }
        if (it.trigger && it.trigger.length) o.触发词 = it.trigger;
        if (it.sticky != null) o.粘性 = it.sticky;
        if (it.follow === true) o.跟随 = true;
        if (it.lock === true) o.锁定 = true;
        if (it.orgLock === true) o.禁整 = true;
        if (it.on === false) o.停用 = true;
        return o;
      }),
    })),
    关系: [],
  };
  const rc = raw.cats.find((c) => c.name === REL_CAT);
  const lk = { role: '角色关系', addr: '常住地址', own: '归属', affil: '隶属', place: '位置', orgrel: '势力关系', master: '主人', about: '关联' };
  for (const e of ((rc && rc.items) || [])) {
    if (!e || !e.rel) continue;
    const k = lk[e.rel.kind] || '角色关系';
    const a = nameOf(e.rel.a), b = nameOf(e.rel.b);
    if (e.rel.kind === 'role') port.关系.push({ 类型: k, 甲: a, 乙: b, 甲称: e.rel.ab || '', 乙称: e.rel.ba || '' });
    else if (e.rel.kind === 'addr') port.关系.push({ 类型: k, 角色: a, 地点: b });
    else if (e.rel.kind === 'own') port.关系.push({ 类型: k, 器物: a, 角色: b });
    else if (e.rel.kind === 'affil') port.关系.push({ 类型: k, 角色: a, 势力: b, 称谓: e.rel.ab || '' });
    else if (e.rel.kind === 'place') port.关系.push({ 类型: k, 势力: a, 地点: b, 称谓: e.rel.ab || '' });
    else if (e.rel.kind === 'orgrel') port.关系.push({ 类型: k, 甲: a, 乙: b, 甲称: e.rel.ab || '', 乙称: e.rel.ba || '' });
    else if (e.rel.kind === 'master') port.关系.push({ 类型: k, 动物: a, 角色: b });
    else if (e.rel.kind === 'about') port.关系.push({ 类型: k, 历史: a, 对象: b });
  }
  /* v5.0.0：内部结构里的玩家条目 → 便携 `玩家`（简化：名称 + 字段 + 物品；金钱不反向转换） */
  for (const c of raw.cats) for (const it of (c.items || [])) {
    if (!it || it.player !== true) continue;
    const pw = Object.assign({ 名称: String(it.title || '').trim() || '玩家' }, it.fields || {});
    const ext = (it.playerExt && typeof it.playerExt === 'object') ? it.playerExt : {};
    if (Array.isArray(ext.items) && ext.items.length) {
      pw.物品 = ext.items.map((x) => { const o = { 名称: x.name, 数量: x.qty || 1 }; if (x.loc) o.位置 = x.loc; if (x.note) o.说明 = x.note; return o; });
    }
    port.玩家 = pw;
  }
}

if (!Array.isArray(port.分类)) { console.error('结构不对：缺少「分类」数组。'); process.exit(1); }

/* ---------- 玩家（可选，v5.0.0）：顶层 `玩家` 对象 ---------- */
if (port.玩家 != null) {
  const pw = port.玩家;
  if (!pw || typeof pw !== 'object' || Array.isArray(pw)) E('玩家: 必须是对象');
  else {
    if (!String(pw.名称 || '').trim()) E('玩家: 缺必填「名称」');
    const allowF = ['名称', '金钱', '物品', '性别', '年龄', '性格', '种族', '外貌', '衣装', '技能', '爱好', '习惯', '性癖', '长期规划', '规划进展', '触发词', '粘性', '补充', '当前动作', '内心想法', '秘密'];   // 玩家无「内心想法」；v6.1.0 加 习惯/性癖；v6.10.0 加 长期规划/规划进展/触发词/粘性；v6.13.0 加 技能/秘密
    for (const k of Object.keys(pw)) if (allowF.indexOf(k) < 0) W('玩家: 未知字段「' + k + '」（请检查是不是写错键名）');
    if (pw.金钱 != null) {
      if (!pw.金钱 || typeof pw.金钱 !== 'object' || Array.isArray(pw.金钱)) E('玩家·金钱: 必须是对象');
      else {
        const names = {};
        for (const c of (Array.isArray(pw.金钱.币种) ? pw.金钱.币种 : [])) {
          const n = String((c && c.名称) || '').trim();
          if (!n) { E('玩家·金钱: 币种缺「名称」'); continue; }
          names[n] = 1;
        }
        for (const a of (Array.isArray(pw.金钱.账户) ? pw.金钱.账户 : [])) {
          const an = String((a && a.名称) || '').trim();
          if (!an) { E('玩家·金钱: 账户缺「名称」'); continue; }
          if (!names[String((a && a.币种) || '').trim()]) E('玩家·金钱 › ' + an + ': 币种「' + ((a && a.币种) || '(空)') + '」未在「币种」里定义');
          if (String((a && a.余额) == null ? '' : a.余额).trim() === '') E('玩家·金钱 › ' + an + ': 缺「余额」');
        }
        for (const d of (Array.isArray(pw.金钱.负债) ? pw.金钱.负债 : [])) {
          const cr = String((d && d.债主) || '').trim();
          if (!cr) E('玩家·金钱: 负债缺「债主」');
          if (String((d && d.金额) == null ? '' : d.金额).trim() === '') E('玩家·金钱 › 负债 ' + (cr || '(空)') + ': 缺「金额」');
        }
      }
    }
    for (const x of (Array.isArray(pw.物品) ? pw.物品 : [])) {
      const nm = String((x && x.名称) || '').trim();
      if (!nm) { E('玩家·物品: 有物品缺「名称」'); continue; }
      if (x && x.数量 != null) { const q = Number(x.数量); if (!Number.isFinite(q) || q < 1 || Math.floor(q) !== q) E('玩家·物品 › ' + nm + ': 数量要是正整数'); }
    }
  }
}

/* ---------- 分类 / 条目 / 字段 ---------- */
const items = [];   // { cat, sub, title, item, fields }
const seenCat = {};
for (const c of port.分类) {
  const cname = String(c && c.名称 != null ? c.名称 : '').trim();
  if (!CAT_NAMES.includes(cname)) { E('分类「' + (cname || '(空)') + '」不在固定 8 类里（' + CAT_NAMES.join(' / ') + '）'); continue; }
  if (seenCat[cname]) { E('分类「' + cname + '」出现多次'); continue; }
  seenCat[cname] = 1;
  const list = Array.isArray(c.条目) ? c.条目 : [];
  for (const it of list) {
    const title = String(it && it.标题 != null ? it.标题 : '').trim();
    const where = cname + ' › ' + (title || '(无标题)');
    if (!title) { E('[' + cname + '] 有条目缺「标题」'); continue; }
    let sub = '';
    if (SUBS[cname]) {
      sub = DEFAULT_SUB[cname];
      if (it.二级 != null && String(it.二级).trim() !== '') {
        sub = String(it.二级).trim();
        if (!SUBS[cname].includes(sub)) { E('[' + where + '] 二级「' + sub + '」不合法（只能是：' + SUBS[cname].join(' / ') + '）'); continue; }
      }
    }
    const fieldsIn = (it.字段 && typeof it.字段 === 'object') ? it.字段 : {};
    const fields = {};
    const fs0 = fieldsOf(cname, sub);
    for (const k of Object.keys(fieldsIn)) {
      const fd = fs0.find((f) => f.k === k);
      if (!fd) {
        if (fs0.some((f) => f.rel && f.k === k)) E('[' + where + '] 「' + k + '」是关系型字段，请写在「关系」数组里');
        else E('[' + where + '] 字段「' + k + '」不在模板里');
        continue;
      }
      if (fd.rel) { E('[' + where + '] 「' + k + '」是关系型字段，请写在「关系」数组里'); continue; }
      const v = fieldsIn[k];
      if (v != null && String(v) !== '') fields[k] = String(v);
    }
    for (const fd of fs0) {
      if (!fd.req) continue;
      if (!fields[fd.k] || !String(fields[fd.k]).trim()) E('[' + where + '] 缺必填字段：' + fd.k);
    }
    if (it.触发词 != null) {
      const tr = Array.isArray(it.触发词) ? it.触发词 : String(it.触发词).split(/[,，、]/);
      const clean = tr.map((x) => String(x).trim()).filter(Boolean);
      if (clean.length > LIMIT.triggers) W('[' + where + '] 触发词有 ' + clean.length + ' 个（建议 ≤ ' + LIMIT.triggers + '）');
    }
    if (it.禁整 != null && it.禁整 !== true && it.禁整 !== false) W('[' + where + '] 「禁整」应为 true / false');
    const chars = title.length + Object.values(fields).reduce((n, v) => n + String(v).length, 0);
    if (chars > LIMIT.itemChars) W('[' + where + '] 单条 ' + chars + ' 字（建议 ≤ ' + LIMIT.itemChars + '；优先拆成子条目或加触发词）');
    items.push({ cat: cname, sub, title, it, fields });
  }
}

/* 地理上级解析（多轮） + 环检测 */
const geo = items.filter((x) => x.cat === '地理环境');
const geoByPath = new Map();
const pathOfGeo = (x) => { const p = []; let cur = x; let guard = 0; while (cur && cur.parentRef && guard++ < 200) { p.unshift(cur.title); cur = cur.parentRef; } p.unshift(cur ? cur.title : x.title); return p.join('/'); };
let pending = geo.map((x) => {
  const up = x.it.上级 != null ? String(x.it.上级).trim() : '';
  x._up = up;
  return x;
});
let guard = 0;
while (guard++ <= geo.length + 1) {
  let moved = false;
  for (const x of pending) {
    if (x._resolved) continue;
    if (!x._up) { x._resolved = true; x.parentRef = null; continue; }
    const segs = x._up.split(/\s*[\/／>＞›]\s*/).map((s) => s.trim());
    if (segs.some((s) => !s)) { E('[地理环境 › ' + x.title + '] 上级路径有空段：' + x._up); x._resolved = true; x._badUp = true; continue; }
    let cur = null, ok = true;
    for (let i = 0; i < segs.length; i++) {
      const cand = geo.filter((g) => g.title === segs[i]
        && (i === 0 ? !g.parentRef && (!g._up || g._resolved) : (cur && g.parentRef === cur)));
      if (cand.length !== 1) { ok = false; break; }
      cur = cand[0];
    }
    if (ok) { x.parentRef = cur; x._resolved = true; moved = true; }
  }
  if (!moved) break;
}
for (const x of pending) {
  if (!x._resolved && x._up) E('[地理环境 › ' + x.title + '] 上级「' + x._up + '」不存在（或同级重名，请写全路径）');
}
for (const x of geo) {
  let cur = x, n = 0, cyc = false;
  while (cur && cur.parentRef && n++ <= geo.length) { if (cur.parentRef === x) { cyc = true; break; } cur = cur.parentRef; }
  if (cyc) E('[地理环境 › ' + x.title + '] 上级成环');
}

/* 重名（同级 / 同二级） */
const seenKey = {};
for (const x of items) {
  const key = x.cat === '地理环境'
    ? 'geo|' + (x.parentRef ? pathOfGeo(x.parentRef) : '') + '|' + x.title
    : x.cat + '|' + (SUBS[x.cat] ? x.sub : '') + '|' + x.title;
  if (seenKey[key]) E('[' + x.cat + ' › ' + x.title + '] 同名条目重复（同一级 / 同一二级下标题只能有一个；地理不同上级下可同名）');
  seenKey[key] = 1;
}

/* v5.0.0：便携「玩家」也是关系端点（角色·人物），按名称参与关系绑定 */
if (port.玩家 && typeof port.玩家 === 'object' && String(port.玩家.名称 || '').trim()) {
  const nmP = String(port.玩家.名称).trim();
  if (items.some((x) => x.cat === '角色' && x.sub === '人物' && x.title === nmP)) W('玩家: 与角色「' + nmP + '」同名（插件导入时会被判重名）');
  items.push({ cat: '角色', sub: '人物', title: nmP, it: port.玩家, fields: port.玩家 });
}
/* ---------- 关系 ---------- */
const byTitle = new Map();
for (const x of items) {
  const arr = byTitle.get(x.title) || [];
  arr.push(x); byTitle.set(x.title, arr);
}
const matchEnd = (def, x) => {
  if (!def || !x) return false;
  if (def.cat !== x.cat) return false;
  if (def.sub && (x.sub || '') !== def.sub) return false;
  return true;
};
const findOne = (name, where) => {
  const n0 = String(name == null ? '' : name).trim();
  if (!n0) { E('[' + where + '] 缺条目名'); return null; }
  /* v5.0.0 修：玩家名可能是 `<user>` 宏（带 `>`，别当地理路径） */
  const isMacro = /^<\s*user\s*>$/i.test(n0) || /^\{\{\s*user\s*\}\}$/i.test(n0);
  if (/[\/／>＞›]/.test(n0) && !isMacro) {
    const segs = n0.split(/\s*[\/／>＞›]\s*/);
    const hit = geo.filter((g) => pathOfGeo(g) === segs.join('/'));
    if (hit.length === 1) return hit[0];
    E('[' + where + '] 找不到地理路径「' + n0 + '」');
    return null;
  }
  let arr = byTitle.get(n0) || [];
  if (!arr.length && (isMacro || n0 === '玩家')) {
    /* 玩家名是宏时，关系端点写「玩家」别名也认 */
    const pTitle = port.玩家 && typeof port.玩家 === 'object' ? String(port.玩家.名称 || '').trim() : '';
    if (pTitle && (/^<\s*user\s*>$/i.test(pTitle) || /^\{\{\s*user\s*\}\}$/i.test(pTitle))) arr = byTitle.get(pTitle) || [];
  }
  if (arr.length === 1) return arr[0];
  if (!arr.length) E('[' + where + '] 找不到「' + n0 + '」');
  else E('[' + where + '] 「' + n0 + '」重名（' + arr.map((x) => x.cat + (x.sub ? '·' + x.sub : '')).join('、') + '），无法按名字绑定');
  return null;
};
const rels = Array.isArray(port.关系) ? port.关系 : [];
const seenRel = {};
const perA = {};
for (let i = 0; i < rels.length; i++) {
  const r = rels[i];
  const where = '关系#' + (i + 1);
  if (!r || typeof r !== 'object') { E('[' + where + '] 不是对象'); continue; }
  const tw = String(r.类型 || '').trim();
  const def = RELS[tw];
  if (!def) { E('[' + where + '] 不认的关系类型「' + (tw || '(空)') + '」（可用：角色关系 / 常住地址 / 归属 / 隶属 / 位置 / 势力关系 / 主人 / 关联）'); continue; }
  let aN = '', bN = '', ab = '', ba = '';
  if (def.kind === 'role' || def.kind === 'orgrel') { aN = r.甲; bN = r.乙; ab = String(r.甲称 || '').trim(); ba = String(r.乙称 || '').trim(); }
  else if (def.kind === 'addr') { aN = r.角色; bN = r.地点 != null ? r.地点 : r.目标; }
  else if (def.kind === 'own') { aN = r.器物; bN = r.角色; }
  else if (def.kind === 'affil') { aN = r.角色; bN = r.势力; ab = String(r.称谓 != null ? r.称谓 : (r.甲称 || '')).trim(); }
  else if (def.kind === 'place') { aN = r.势力; bN = r.地点; ab = String(r.称谓 != null ? r.称谓 : (r.甲称 || '')).trim(); }
  else if (def.kind === 'master') { aN = r.动物; bN = r.角色; }
  else if (def.kind === 'about') { aN = r.历史; }
  const A = findOne(aN, where);
  if (!A) continue;
  const targets = def.kind === 'about'
    ? (Array.isArray(r.对象) ? r.对象 : (r.对象 != null ? [r.对象] : (r.目标 != null ? [r.目标] : [])))
    : [bN];
  if (!targets.length) { E('[' + where + '] 关联缺「对象」'); continue; }
  for (const tn of targets) {
    const B = findOne(tn, where);
    if (!B) continue;
    if (A === B) { E('[' + where + '] 关系两端不能是同一条'); continue; }
    if (!matchEnd(def.a, A)) { E('[' + where + '] 「' + tw + '」的主语端不能是「' + A.cat + (A.sub ? '·' + A.sub : '') + ' › ' + A.title + '」'); continue; }
    const bOk = def.bAny ? def.bAny.some((d) => matchEnd(d, B)) : matchEnd(def.b, B);
    if (!bOk) { E('[' + where + '] 「' + tw + '」的宾语端不能是「' + B.cat + (B.sub ? '·' + B.sub : '') + ' › ' + B.title + '」'); continue; }
    if (def.label === 'a' && !ab) { E('[' + where + '] 「' + tw + '」缺身份/职位（称谓）'); continue; }
    if (def.label === 'ab' && !ab && !ba) { E('[' + where + '] 「' + tw + '」缺称谓（甲称 / 乙称至少一个）'); continue; }
    if (def.perA) {
      const k = def.kind + '|' + A.title;
      if (perA[k]) { E('[' + where + '] 「' + A.title + '」已有「' + tw + '」（每个角色 1 个地址 / 每件器物 1 个主人 / 每只动物 1 个主人）'); continue; }
      perA[k] = 1;
    }
    if (def.perPair) {
      const k = def.kind + '|' + A.title + '|' + B.title;
      if (seenRel[k]) { E('[' + where + '] 「' + A.title + '」与「' + B.title + '」的「' + tw + '」重复'); continue; }
      seenRel[k] = 1;
    }
    if (def.kind === 'role' || def.kind === 'orgrel') {
      const k = def.kind + '|' + A.title + '|' + B.title + '|' + ab + '|' + ba;
      const k2 = def.kind + '|' + B.title + '|' + A.title + '|' + ba + '|' + ab;
      if (seenRel[k] || seenRel[k2]) W('[' + where + '] 同一对条目有完全相同的「' + tw + '」，会被去重');
      seenRel[k] = 1;
    }
  }
}

/* ---------- 统计 ---------- */
const totalChars = JSON.stringify(port).length;
if (totalChars > LIMIT.totalChars) W('设定总体积约 ' + totalChars + ' 字符（建议 ≤ ' + LIMIT.totalChars + '）');
for (const c of CAT_NAMES) {
  const n = items.filter((x) => x.cat === c).length;
  infos.push(c + '：' + n + ' 条');
}

if (!quiet) {
  console.log('体检：' + file + '（版本 2）');
  console.log(infos.join(' ｜ '));
  console.log('关系：' + rels.length + ' 条');
}
for (const w of warns) console.log((quiet ? '' : '⚠ ') + w);
for (const e of errors) console.log((quiet ? '' : '✗ ') + e);
if (!quiet) console.log('结果：' + errors.length + ' 个错误 / ' + warns.length + ' 个提醒');
process.exit(errors.length ? 1 : 0);
