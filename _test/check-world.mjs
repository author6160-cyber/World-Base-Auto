#!/usr/bin/env node
/**
 * 世界基底（自动） · 设定体检器（零依赖）
 *
 * 用法：
 *   node _test/check-world.mjs <世界.json>
 *   node _test/check-world.mjs <世界.json> --quiet   # 只报错误与警告，不打印统计
 *
 * 为什么需要它：
 *   桌面编辑器与手机端导入时都走 normBase / normItem 清洗 —— 非法字段被**静默丢弃**，
 *   用户以为导入成功了，实际少了东西。这个脚本在导入前把会丢的东西找出来。
 *
 * 它只读不写。发现的错误要人自己改（改设定是作者权，脚本不代笔）。
 *
 * 支持的输入：
 *   ① 便携格式 {版本:1, 分类:[{名称,条目:[...]}], 心气:[...]}  ← 生成器产出
 *   ② 内部格式 {v:1, cats:[{name,items:[...],hearts}], hearts:{list:[...]}}  ← 编辑器保存的
 *
 * 退出码：有严重错误 → 1；只有警告 → 0。
 */

import fs from 'node:fs';
import path from 'node:path';

/* 与 桌面编辑器.html / 手机端脚本 同一套默认分类（名字必须一致） */
const CAT_NAMES = ['世界规则', '力量体系', '地理环境', '律法制度', '势力组织', '角色', '器物', '历史'];
const REL_CAT = '人物关系';

/* 预算与阈值（见 _docs/生成协议-世界观.md §7） */
const LIMIT = {
  constantEntries: 3,      // 「世界规则」以外的常驻条目：0 容忍；世界规则本身 ≤ 3
  constantChars: 400,      // 常驻总字数
  ruleItemChars: 80,       // 世界规则单条
  itemChars: 300,          // 任意条目单条
  triggers: 6,             // 触发词个数上限
  people: 12,
  factions: 5,
  totalChars: 6000,
  budgetToken: 2048,
};

/* 人物条目的固定六维模板（生成协议 §4.1）。
 * 缺任何一维 = 错误（半成品不许交付）；顺序乱 = 警告（不影响注入，但草案不统一）。 */
const PERSON_FIELDS = ['性别', '年龄', '外貌', '性格', '工作', '爱好'];

/* 两边称谓相同才合法的对等关系。亲缘 / 层级关系（父子、师徒、上下级）两边必须不同，
 * 相同就说明写反了 —— 这是关系网错位最常见的原因。 */
const PEER_ROLES = ['夫妻', '同事', '同学', '工友', '队友', '搭档', '战友', '邻居', '同乡', '老乡', '朋友', '好友', '对头', '对手', '恋人', '情人', '兄弟', '姐妹', '亲戚', '熟人', '旧识', '发小'];

/* 中文里这些单字是**日常叫法**，不是误命中源。现实对话就是叫「爸」「妈」，
 * 逼用户改成「爸爸」反而让触发变窄。真正危险的是「刀」「门」这种实词。 */
const ALLOW_SINGLE_TRIGGER = ['爸', '妈', '姐', '哥', '弟', '妹', '爷', '奶', '叔', '姨', '舅', '婶', '嫂', '爹', '娘', '伯', '姑'];

/* ---------------- 输出 ---------------- */
const C = process.stdout.isTTY
  ? { r: '\x1b[31m', y: '\x1b[33m', g: '\x1b[32m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' }
  : { r: '', y: '', g: '', d: '', b: '', x: '' };

const errors = [];
const warns = [];
const infos = [];
const E = (where, msg, why) => errors.push({ where, msg, why });
const W = (where, msg, why) => warns.push({ where, msg, why });
const I = (msg) => infos.push(msg);

/* ---------------- 归一化（与 normItem 同一套判定） ---------------- */
const txt = (v) => String(v == null ? '' : v).trim();
const chars = (s) => [...String(s == null ? '' : s)].length;

function normTriggers(v) {
  const raw = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,，、]/) : []);
  const out = [];
  for (const x of raw) {
    const t = txt(x);
    if (t && out.indexOf(t) < 0) out.push(t);
  }
  return out;
}

/** 粘性：只认 0–9 的整数，其余视作"没设"（与 normItem 一致） */
function normSticky(v) {
  if (v == null || v === '') return null;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(n, 9);
}

/** 心气三栏：数组或单字符串都收 */
function normLines(v) {
  if (Array.isArray(v)) return v.map(txt).filter(Boolean);
  const s = txt(v);
  return s ? [s] : [];
}

/* ---------------- 解析 ---------------- */
function stripBom(s) {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

/**
 * 统一成内部结构：
 *   { cats:[{name, items:[{title, body, trigger[], sticky, off, follow, rel|null, raw}]}],
 *     hearts:[{who, cat, long[], short[], thorn, open[]}] }
 * rel 统一成**按名字**表示（便携格式原生如此；内部格式先用 id 反查名字）。
 */
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '顶层不是对象。期望 {"版本":1,"分类":[...]}' };
  }
  if (Array.isArray(raw.基础模板) || Array.isArray(raw.条目模板)) {
    return { ok: false, error: '这是一份**模板备份**，不是单份设定。请把其中某一套的「设定」单独拿出来体检。' };
  }

  const ver = raw.版本 != null ? raw.版本 : raw.v;
  if (ver != null && Number(ver) !== 1) {
    return { ok: false, error: `格式版本是「${ver}」，本工具只认 1。` };
  }

  const isPortable = Array.isArray(raw.分类);
  const isInternal = Array.isArray(raw.cats);
  if (!isPortable && !isInternal) {
    return { ok: false, error: '既没有「分类」数组（便携格式），也没有「cats」数组（内部格式）。' };
  }

  const cats = [];
  const catSrc = isPortable ? raw.分类 : raw.cats;

  // 第一遍：建条目表，内部格式顺手建 id → {cat,title} 索引
  const idIndex = new Map();
  for (const c of catSrc) {
    if (!c || typeof c !== 'object') continue;
    const name = txt(isPortable ? c.名称 : c.name);
    const itemsSrc = Array.isArray(isPortable ? c.条目 : c.items) ? (isPortable ? c.条目 : c.items) : [];
    const items = [];
    for (const it of itemsSrc) {
      if (!it || typeof it !== 'object') continue;
      const title = txt(stripRefs(isPortable ? it.标题 : it.title));
      const body = String(stripRefs(isPortable ? it.内容 : it.body) == null ? '' : stripRefs(isPortable ? it.内容 : it.body));
      const trigger = normTriggers(isPortable ? it.触发词 : it.trigger);
      const stickyRaw = isPortable ? it.粘性 : it.sticky;
      const sticky = normSticky(stickyRaw);
      const off = isPortable
        ? (it.停用 === true || it.停用 === 'true' || it.on === false)
        : it.on === false;
      const follow = isPortable
        ? (it.跟随 === true || it.跟随 === 'true' || it.follow === true)
        : it.follow === true;

      // 关系：便携格式按名字，内部格式按 id（先存原始，第二遍再解析）
      let relRaw = null;
      if (isPortable && it.关系 && typeof it.关系 === 'object') {
        relRaw = { a: txt(it.关系.甲), ac: txt(it.关系.甲分类), b: txt(it.关系.乙), bc: txt(it.关系.乙分类), ab: txt(it.关系.甲称), ba: txt(it.关系.乙称) };
      } else if (!isPortable && it.rel && typeof it.rel === 'object') {
        relRaw = { ida: txt(it.rel.a), idb: txt(it.rel.b), ab: txt(it.rel.ab), ba: txt(it.rel.ba) };
      }

      const rec = {
        title, body, trigger, sticky, off, follow,
        rel: null, relRaw,
        stickyRaw,                              // 保留原值，用于报"非法粘性"
        src: txt(it.来源 || it.source),         // 溯源标注（可选，导入时会被丢弃）
        id: txt(it.id),
      };
      items.push(rec);
      if (rec.id) idIndex.set(rec.id, { cat: name, title });
    }
    cats.push({ name, items });
  }

  // 第二遍：内部格式的 rel 用 id 反查名字
  for (const c of cats) {
    for (const it of c.items) {
      if (!it.relRaw) continue;
      if (it.relRaw.ida) {
        const A = idIndex.get(it.relRaw.ida);
        const B = idIndex.get(it.relRaw.idb);
        it.rel = {
          a: A ? A.title : '', ac: A ? A.cat : '',
          b: B ? B.title : '', bc: B ? B.cat : '',
          ab: txt(it.relRaw.ab), ba: txt(it.relRaw.ba),
          broken: !A || !B,
        };
      } else {
        it.rel = { ...it.relRaw, broken: false };
      }
    }
  }

  // 心气：便携格式是数组；内部格式是 {list:[...]}
  const hearts = [];
  const hSrc = Array.isArray(raw.心气) ? raw.心气
    : (raw.hearts && Array.isArray(raw.hearts.list) ? raw.hearts.list : []);
  for (const h of hSrc) {
    if (!h || typeof h !== 'object') continue;
    if (Array.isArray(raw.心气)) {
      hearts.push({
        who: txt(h.人物), cat: txt(h.人物分类),
        long: normLines(h.长期目标 != null ? h.长期目标 : h.长期渴望),
        short: normLines(h.短期目标 != null ? h.短期目标 : h.短期渴望),
        thorn: txt(h.逆鳞),
        open: Array.isArray(h.可承认) ? h.可承认.map(txt) : (txt(h.可承认) ? [txt(h.可承认)] : []),
      });
    } else {
      const open = [];
      if (h.openLong) open.push('长期目标');
      if (h.openShort) open.push('短期目标');
      if (h.openThorn) open.push('逆鳞');
      hearts.push({ who: txt(h.who), cat: txt(h.cat), long: normLines(h.long), short: normLines(h.short), thorn: txt(h.thorn), open });
    }
  }

  return { ok: true, cats, hearts, format: isPortable ? '便携格式' : '内部格式' };
}

/** 与 normItem 一致：读入时把 [[名字]] 剥成纯文字 */
function stripRefs(s) {
  return String(s == null ? '' : s).replace(/\[\[([^\]]*)\]\]/g, '$1');
}

/** 解析「标签：值」清单，保留出现顺序。人物六维检查用。 */
function bodyFields(body) {
  const out = [];
  const seen = new Set();
  for (const line of String(body == null ? '' : body).split(/\r?\n/)) {
    const i = line.indexOf('：');
    if (i <= 0) continue;
    const k = txt(line.slice(0, i));
    const v = txt(line.slice(i + 1));
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ k, v });
  }
  return out;
}

/* ---------------- 检查 ---------------- */
function check(model) {
  const { cats, hearts } = model;

  /* --- 结构 --- */
  if (!cats.length) E('结构', '一个分类都没有', '导入后是空设定');
  const seenCat = new Map();
  for (const c of cats) {
    if (!c.name) { E('结构', '有分类没有名称', 'normBase 不认无名分类，里面的条目会整块丢掉'); continue; }
    if (seenCat.has(c.name)) {
      E('结构', `分类「${c.name}」出现了两次`, '同名分类不会合并，第二条容易在编辑器里被忽略');
    }
    seenCat.set(c.name, 1);

    const seenTitle = new Map();
    for (const it of c.items) {
      const at = `「${it.title || '(无标题)'}」@${c.name}`;
      if (!it.title && !txt(it.body)) {
        E('结构', `${at} 标题与内容都是空`, 'normItem 会直接丢弃这条');
        continue;
      }
      if (!it.title) {
        E('结构', `${at} 没有标题`, '关系按「分类+标题」找两端，无标题的条目接不上关系');
      }
      if (it.title) {
        if (seenTitle.has(it.title)) {
          E('结构', `${at} 与同分类另一条重名`, '关系回填取「第一个未被占用的」，会绑错人');
        }
        seenTitle.set(it.title, 1);
      }
      if (it.stickyRaw != null && it.stickyRaw !== '' && it.sticky === null) {
        E('结构', `${at} 的粘性「${it.stickyRaw}」非法`, '只认 0–9 的整数，非法值会被当成没设');
      }
    }
  }

  /* 缺分类：只对"没有它这套就不成立"的报警告，其余记一行信息。
   * 生成器产出六七个分类是常态，逐个报会淹掉真正要看的警告。 */
  const missing = CAT_NAMES.filter((n) => !cats.some((c) => c.name === n));
  if (!cats.some((c) => c.name === '人物')) {
    W('结构', '没有「人物」分类', '关系与心气都按「人物」分类找人，缺了会全线对不上');
  }
  if (!cats.some((c) => c.name === REL_CAT || cats.some((x) => x.items.some((i) => i.rel)))) {
    W('结构', `没有「${REL_CAT}」分类，也没有任何关系条目`, '单人世界可以忽略；多人世界缺关系会让人物悬空');
  }
  if (missing.length) {
    I(`未使用的默认分类：${missing.join('、')}（不是错误，编辑器里有「补齐默认分类」）`);
  }
  for (const c of cats) {
    if (c.name && !CAT_NAMES.includes(c.name) && c.name !== REL_CAT) {
      W('结构', `分类「${c.name}」不在默认分类里`, '确认这是故意的；否则条目该归到 7 个默认分类之一');
    }
  }

  /* --- 注入体量 --- */
  /* ⚠️ 关系条目**不算常驻**：renderText 里 `if (it.rel) continue`，它折进端点条目，
   *    不单独占一行。把它算进"无触发词 = 每轮注入"会造成满屏假警告。 */
  const allItems = [];
  for (const c of cats) for (const it of c.items) allItems.push({ cat: c.name, it });
  const plain = allItems.filter((x) => !x.it.rel);
  const relOnly = allItems.filter((x) => x.it.rel);

  const constants = plain.filter((x) => !x.it.off && !x.it.trigger.length);
  const nonRuleConstants = constants.filter((x) => x.cat !== '世界规则');
  if (nonRuleConstants.length) {
    const names = nonRuleConstants.slice(0, 6).map((x) => `「${x.it.title}」@${x.cat}`).join('、');
    W('注入', `${nonRuleConstants.length} 条常驻条目不在「世界规则」分类：${names}${nonRuleConstants.length > 6 ? ' …' : ''}`,
      '无触发词 = 每轮都注入（isEntryActive 直接 return true）。除世界规则以外，其余条目应给触发词');
    if (nonRuleConstants.length > 10) {
      E('注入', `非规则类常驻条目多达 ${nonRuleConstants.length} 条`, '预算会当场爆掉，必须改成触发式');
    }
  }
  const ruleCount = constants.filter((x) => x.cat === '世界规则').length;
  if (ruleCount > LIMIT.constantEntries) {
    W('注入', `「世界规则」有 ${ruleCount} 条常驻`, `上限 ${LIMIT.constantEntries} 条。规则越多，每条越没人在意`);
  }
  const constChars = constants.reduce((s, x) => s + chars(x.it.body) + chars(x.it.title), 0);
  if (constChars > LIMIT.constantChars) {
    W('注入', `常驻总字数 ${constChars}`, `建议 ≤ ${LIMIT.constantChars}。这段每轮都发，且与角色卡抢位置`);
  }

  for (const { cat, it } of plain) {
    const n = chars(it.body);
    const at = `「${it.title}」@${cat}`;
    if (n > LIMIT.itemChars) W('注入', `${at} 正文 ${n} 字`, `建议 ≤ ${LIMIT.itemChars}；超了拆条，不要压`);
    if (cat === '世界规则' && n > LIMIT.ruleItemChars) W('注入', `${at} 是世界规则但 ${n} 字`, `建议 ≤ ${LIMIT.ruleItemChars}：规则要短到能记住`);
    if (it.trigger.length > LIMIT.triggers) W('触发', `${at} 有 ${it.trigger.length} 个触发词`, `建议 2–5，超过 ${LIMIT.triggers} 会误命中`);
    /* 单字触发词：中文里亲缘/称呼类的单字是**日常叫法**，不能当误命中处理。
     * 真正危险的是「刀」「门」这种会出现在任意句子里的单字。 */
    const single = it.trigger.filter((t) => chars(t) === 1 && !ALLOW_SINGLE_TRIGGER.includes(t));
    if (single.length) W('触发', `${at} 有单字触发词：${single.join('、')}`, '单字会到处误命中，换成两字以上的词（亲缘称呼除外）');
    if (cat === '人物' && it.title && it.trigger.length && !it.trigger.some((t) => txt(t) === it.title)) {
      W('触发', `${at} 的触发词里没有姓名本身`, '只靠称谓（爸/姐）容易跟别人撞车');
    }
    if (it.follow && cat === '人物') {
      W('跟随', `${at} 勾了「跟随」`, '跟随是给家庭/组织这类整体条目的；人物应靠自己的触发词');
    }
  }

  // 触发词撞车
  const trigMap = new Map();
  for (const { cat, it } of allItems) {
    for (const t of it.trigger) {
      if (!trigMap.has(t)) trigMap.set(t, []);
      trigMap.get(t).push(`「${it.title}」@${cat}`);
    }
  }
  for (const [t, owners] of trigMap) {
    if (owners.length > 1) {
      W('触发', `触发词「${t}」被多条共用：${owners.join('、')}`, '一条消息会同时唤醒多条，互相挤占注入体量');
    }
  }

  /* --- 关系 --- */
  const byCatTitle = new Map();      // "分类|标题" → item
  const byTitle = new Map();         // "标题" → [item...]
  for (const { cat, it } of allItems) {
    if (it.rel) continue;            // 关系条目本身不当端点
    byCatTitle.set(`${cat}|${it.title}`, it);
    if (!byTitle.has(it.title)) byTitle.set(it.title, []);
    byTitle.get(it.title).push({ cat, it });
  }

  const relPairs = [];
  for (const { cat, it } of allItems) {
    if (!it.rel) continue;
    const at = `「${it.title}」`;
    const r = it.rel;
    if (r.broken) { E('关系', `${at} 的两端 id 已失效`, '条目被删后关系没级联清理，导入后会降级成普通条目'); continue; }
    if (!r.a || !r.b) { E('关系', `${at} 缺甲或乙`, '两端都得写'); continue; }
    if (r.a === r.b) { E('关系', `${at} 甲乙是同一个人`, '关系必须有两端不同的人'); continue; }
    if (!r.ab && !r.ba) { E('关系', `${at} 甲称与乙称都是空`, '没有称谓的关系导入后会被丢弃（normItem 要求 ab||ba）'); }
    if (cat !== REL_CAT) W('关系', `${at} 在「${cat}」分类里`, `关系条目建议统一放「${REL_CAT}」`);
    if (it.title && (!it.title.includes(r.a) || !it.title.includes(r.b))) {
      W('关系', `${at} 标题与两端名字对不上（甲=${r.a} 乙=${r.b}）`, '标题只是显示用，但人会靠它认条目');
    }
    if (!r.ab && r.ba) W('关系', `${at} 只有单向称谓（甲称空）`, '互称要成对写，单向会让模型搞错谁是谁的谁');
    if (r.ab && !r.ba) W('关系', `${at} 只有单向称谓（乙称空）`, '互称要成对写');
    if (r.ab && r.ab === r.ba && !PEER_ROLES.includes(r.ab)) {
      W('关系', `${at} 两边称谓相同（都是「${r.ab}」）`, '父子/师徒/上下级这类互称必须不同；只有夫妻、同事、同学这类对等关系才相同');
    }

    // 端点存在性：先按「分类+标题」，找不到再按标题全局找
    const find = (nm, cn) => {
      if (cn && byCatTitle.has(`${cn}|${nm}`)) return { ok: true, exact: true };
      if (byTitle.has(nm)) {
        const hits = byTitle.get(nm);
        return { ok: true, exact: false, cats: hits.map((h) => h.cat) };
      }
      return { ok: false };
    };
    for (const [nm, cn, label] of [[r.a, r.ac, '甲'], [r.b, r.bc, '乙']]) {
      if (!nm) continue;
      const f = find(nm, cn);
      if (!f.ok) {
        E('关系', `${at} 的${label}「${nm}」找不到`, `在「${cn || '任意'}」分类里没有这个标题。写错一个字，关系会静默降级成普通条目`);
      } else if (!f.exact) {
        W('关系', `${at} 的${label}「${nm}」不在「${cn}」分类里（实际在：${f.cats.join('、')}）`, '导入按「分类+标题」找，分类不符会找不到');
      }
    }
    relPairs.push({ a: r.a, b: r.b, title: it.title, off: it.off });
  }

  // 孤立人物（只算「人物」分类里、没有出现在任何关系里的）
  const inRel = new Set();
  for (const p of relPairs) { inRel.add(p.a); inRel.add(p.b); }
  const people = allItems.filter((x) => x.cat === '人物' && !x.it.rel);

  /* 人物固定六维：性别 → 年龄 → 外貌 → 性格 → 工作 → 爱好。
   * 这是生成协议对「所有人物」的硬要求，不是风格建议。
   * 缺项 = 错误（半成品）；顺序乱 = 警告（不影响注入，只影响草案一致性）。 */
  let sixDimOk = 0;
  for (const x of people) {
    const at = `「${x.it.title || '(无标题)'}」`;
    const fields = bodyFields(x.it.body);
    const map = new Map(fields.map((f) => [f.k, f.v]));
    const miss = PERSON_FIELDS.filter((k) => !map.get(k));
    if (miss.length) {
      E('人物', `${at} 缺六维字段：${miss.join('、')}`,
        `所有人物按 ${PERSON_FIELDS.join('/')} 设计；补齐再导入，真不知道就写「未定」`);
      continue;
    }
    sixDimOk++;
    const order = fields.filter((f) => PERSON_FIELDS.includes(f.k)).map((f) => f.k);
    const want = PERSON_FIELDS.filter((k) => order.includes(k));
    if (order.join('|') !== want.join('|')) {
      W('人物', `${at} 六维顺序是「${order.join('→')}」`,
        `协议固定为 ${PERSON_FIELDS.join('→')}；顺序不影响注入，但统一后草案好审`);
    }
  }

  if (people.length > LIMIT.people) {
    W('体量', `人物 ${people.length} 人`, `首版建议 ≤ ${LIMIT.people}；超过就分主次，次要的粘性降到 2`);
  }
  const factions = allItems.filter((x) => x.cat === '势力组织');
  if (factions.length > LIMIT.factions) {
    W('体量', `势力 ${factions.length} 个`, `首版建议 ≤ ${LIMIT.factions}；没人物挂靠的势力删掉`);
  }
  const lonely = people.filter((x) => !inRel.has(x.it.title)).map((x) => x.it.title || '(无标题)');
  if (lonely.length) {
    W('关系', `孤立人物（没有任何关系）：${lonely.join('、')}`, '演起来会悬空——模型不知道该拿他怎么办');
  }

  // 停用的条目被关系引用
  for (const p of relPairs) {
    if (!p.off) continue;
    const a = byTitle.get(p.a) || [], b = byTitle.get(p.b) || [];
    const anyOff = [].concat(a, b).some((x) => x.it.off);
    if (anyOff) W('关系', `关系「${p.title}」里有停用的端点`, '端点停用后关系仍在，注入时会指向一个不存在的人');
  }

  /* --- 心气 --- */
  for (const h of hearts) {
    const at = `心气「${h.who || '(空)'}」`;
    if (!h.who) { E('心气', '有一条心气没有「人物」', 'normHeartSpecs 直接跳过，整条丢弃'); continue; }
    if (!h.long.length && !h.short.length && !h.thorn) {
      E('心气', `${at} 三栏全空`, '空的心气会被丢弃；不想写就整条删掉');
    }
    const f = h.cat && byCatTitle.has(`${h.cat}|${h.who}`)
      ? { ok: true, exact: true }
      : (byTitle.has(h.who) ? { ok: true, exact: false, cats: byTitle.get(h.who).map((x) => x.cat) } : { ok: false });
    if (!f.ok) {
      E('心气', `${at} 找不到对应人物`, 'heartsForExport 会跳过找不到的人 —— 导出时静默消失');
    } else if (!f.exact) {
      W('心气', `${at} 不在「${h.cat || '未指定'}」分类（实际在：${f.cats.join('、')}）`, '心气按「分类+标题」绑人');
    }
    const legal = ['长期目标', '短期目标', '逆鳞', '长期', '短期'];
    const bad = h.open.filter((x) => !legal.includes(x));
    if (bad.length) E('心气', `${at} 的「可承认」有非法值：${bad.join('、')}`, `只认 ${legal.join(' / ')}；非法值等于没写 = 该栏保密`);
  }

  /* --- 溯源 --- */
  const src = { '用户给的': 0, 'AI补的': 0, 'AI推的': 0, other: 0 };
  let hasSrc = false;
  for (const { it } of allItems) {
    if (!it.src) continue;
    hasSrc = true;
    if (src[it.src] != null) src[it.src]++; else src.other++;
  }

  /* --- 统计 --- */
  const totalChars = plain.reduce((s, x) => s + chars(x.it.body), 0);
  if (totalChars > LIMIT.totalChars) {
    W('体量', `全库正文 ${totalChars} 字`, `建议 ≤ ${LIMIT.totalChars}；靠触发分流，不会同时注入，但设定越厚越容易互相矛盾`);
  }

  return {
    stats: {
      cats: cats.length,
      items: plain.length,
      constants: constants.length,
      triggered: plain.length - constants.length,
      relItems: relOnly.length,
      totalChars,
      constChars,
      people: people.length,
      sixDimOk,
      factions: factions.length,
      rels: relPairs.length,
      hearts: hearts.length,
      src: hasSrc ? src : null,
    },
  };
}

/* ---------------- 打印 ---------------- */
function group(list, key) {
  const m = new Map();
  for (const x of list) {
    if (!m.has(x[key])) m.set(x[key], []);
    m.get(x[key]).push(x);
  }
  return m;
}

function printReport(file, model, stats) {
  const rel = path.relative(process.cwd(), file) || file;
  console.log('');
  console.log(`${C.b}世界基底（自动） · 设定体检${C.x}`);
  console.log(`${C.d}${rel}${C.x}  ${C.d}(${model.format})${C.x}`);
  console.log('─'.repeat(64));

  if (errors.length) {
    console.log(`${C.r}${C.b}严重错误 ${errors.length}${C.x}  ${C.d}必须修，否则导入会静默丢东西${C.x}`);
    for (const [k, arr] of group(errors, 'where')) {
      console.log(`  ${C.b}[${k}]${C.x}`);
      for (const e of arr) {
        console.log(`    ${C.r}✗${C.x} ${e.msg}`);
        if (e.why) console.log(`      ${C.d}${e.why}${C.x}`);
      }
    }
    console.log('');
  }

  if (warns.length) {
    console.log(`${C.y}${C.b}警告 ${warns.length}${C.x}  ${C.d}可以不管，但要知道为什么${C.x}`);
    for (const [k, arr] of group(warns, 'where')) {
      console.log(`  ${C.b}[${k}]${C.x}`);
      for (const w of arr) {
        console.log(`    ${C.y}!${C.x} ${w.msg}`);
        if (w.why) console.log(`      ${C.d}${w.why}${C.x}`);
      }
    }
    console.log('');
  }

  if (!errors.length && !warns.length) {
    console.log(`${C.g}✓ 没有发现问题。${C.x}\n`);
  }

  const s = stats;
  console.log(`${C.b}统计${C.x}`);
  console.log(`  分类 ${s.cats} · 条目 ${s.items}（常驻 ${s.constants} / 触发 ${s.triggered}）+ 关系 ${s.relItems} · 心气 ${s.hearts}`);
  console.log(`  人物 ${s.people}（六维齐全 ${s.sixDimOk}）· 势力 ${s.factions} · 正文 ${s.totalChars} 字`);
  const lo = Math.round(s.constChars * 0.7);
  const hi = Math.round(s.constChars * 1.2);
  const pct = Math.round((lo / LIMIT.budgetToken) * 100);
  const tone = pct > 100 ? C.r : (pct > 70 ? C.y : C.g);
  console.log(`  常驻 ${s.constChars} 字 ≈ ${tone}${lo}–${hi} token${C.x}（世界书预算 ${LIMIT.budgetToken}，约 ${tone}${pct}%${C.x}）`);
  if (s.src) {
    console.log(`  溯源：用户给的 ${s.src['用户给的']} · AI补的 ${s.src['AI补的']} · AI推的 ${s.src['AI推的']}${s.src.other ? ' · 其他 ' + s.src.other : ''}`);
    console.log(`  ${C.d}审查时优先看「AI补的 / AI推的」这两类${C.x}`);
  }
  for (const i of infos) console.log(`  ${C.d}${i}${C.x}`);
  console.log('');
}

/* ---------------- main ---------------- */
function main() {
  const argv = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const file = argv[0];
  if (!file) {
    console.error('用法: node _test/check-world.mjs <世界.json>');
    console.error('  体检一份设定文件，导入编辑器 / 手机端之前跑一遍。');
    process.exit(2);
  }
  const abs = path.resolve(file);
  if (!fs.existsSync(abs)) {
    console.error(`找不到文件：${abs}`);
    process.exit(2);
  }

  let raw;
  try {
    raw = JSON.parse(stripBom(fs.readFileSync(abs, 'utf8')));
  } catch (e) {
    console.error(`${C.r}JSON 解析失败${C.x}：${e.message}`);
    console.error(`${C.d}常见原因：内容里用了裸换行（应为 \\n）、引号被中文引号替换、粘贴时被截断、末尾多了逗号${C.x}`);
    process.exit(1);
  }

  const model = normalize(raw);
  if (!model.ok) {
    console.error(`${C.r}格式不对${C.x}：${model.error}`);
    process.exit(1);
  }

  const { stats } = check(model);
  printReport(abs, model, stats);

  if (errors.length) {
    console.log(`${C.r}结论：${errors.length} 个错误，先修再导入。${C.x}\n`);
    process.exit(1);
  }
  console.log(`${C.g}结论：可以导入。${C.x}${warns.length ? ` 另有 ${warns.length} 条警告，建议扫一眼。` : ''}\n`);
  process.exit(0);
}

main();
