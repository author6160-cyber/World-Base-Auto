  /* ---------- 1. 数据模型 ----------
   * chatMetadata[KEY] 里存一个 JSON 字符串，结构：
   *   { v:1, cats:[{id,name,items:[{id,title,body}]}] }
   * 解析失败 / 为空 → 返回空结构（不抛异常）。
   */
  let uidSeq = 0;
  /* id 生成（v1.9.0 增加确定性分支）。
   *
   * 为什么需要：设定现在可以从"基线 + 每层补丁"重放出来。`+` 若每次都用
   * 时间戳+序号生成 id，同一份设定重放两次会得到两组不同的 id ——
   * 轻则外部写入守卫误判"内容变了"，重则**回收站（按 id 恢复）与关系端点
   * 全部失联**。所以凡是"由记录重放而来"的条目，id 必须由内容决定：
   * 同一条记录无论重放多少次都是同一个 id。
   * 用户手动新建（seed 为空）仍走随机路径 —— 它不参与重放，没必要确定。 */
  const newId = (seed) => {
    if (seed != null && String(seed) !== '') {
      const s0 = String(seed);
      let h = 0;
      for (let i = 0; i < s0.length; i++) h = ((h * 31) + s0.charCodeAt(i)) | 0;
      return 'k' + Math.abs(h).toString(36) + 'x' + s0.length.toString(36);
    }
    return 'i' + (Date.now().toString(36)) + (uidSeq++).toString(36);
  };

  function emptyBase() {
    return { v: 2, cats: CAT_DEFS.map((c) => ({ id: newId('cat|' + c.name), name: c.name, items: [] })) };
  }

  /* ---------- v1.9.0：名词库与 [[ ]] 引用一起下线 ----------
   * 理由：AI 本来就不写引用，<user> 也很少自己改；留着它只换来"改条目名 vs 改名词"两套概念，
   * 以及一堆永远用不上的界面。
   * 老数据里残留的 `[[名字]]` 在**读取时原地剥成纯文字**：不丢内容，只是不再联动。 */
  function stripRefs(s) {
    return String(s == null ? '' : s).replace(/\[\[([^\[\]]{1,200})\]\]/g, '$1');
  }

  function normTriggerList(v) {
    const rawTr = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,，、]/) : []);
    const tr = [];
    for (const x of rawTr) {
      const t = String(x == null ? '' : x).trim();
      if (t && tr.indexOf(t) < 0) tr.push(t);
    }
    return tr;
  }

  /* 关系条目（隐藏分类 人物关系）：{ id, title, rel:{ kind, a, b, ab?, ba? } }。
   * 端点是否还在由使用方（渲染 / 索引）判断 —— 读时不删存储字段。 */
  function normRelItem(it) {
    if (!it || typeof it !== 'object') return null;
    const r = it.rel;
    if (!r || typeof r !== 'object') return null;
    const kind = String(r.kind || '').trim();
    const a = String(r.a == null ? '' : r.a).trim();
    const b = String(r.b == null ? '' : r.b).trim();
    if (!a || !b || a === b) return null;
    const out = { id: it.id || newId(), title: stripRefs(it.title), rel: { kind: REL_DEFS[kind] ? kind : 'role', a, b } };
    const ab = String(r.ab == null ? '' : r.ab).trim();
    const ba = String(r.ba == null ? '' : r.ba).trim();
    if (ab) out.rel.ab = ab;
    if (ba) out.rel.ba = ba;
    if (it.on === false) out.on = false;
    return out;
  }

  /* ---------- v6.13.0：结构化秘密（仅限 角色·人物 与 玩家；非破坏性归一） ----------
   * 每条：{ id, text, knowIds, knowNote }。
   * 绝不因知晓人暂不在当前 base 中而读时删 ID（渲染层忽略已删/停用对象）。 */
  const SECRET_MAX_PER_ITEM = 15;
  const SECRET_TEXT_MAX = 200;
  const SECRET_NOTE_MAX = 60;
  function normSecretTextKey(s) {
    return stripRefs(s).replace(/\s+/g, ' ').trim();
  }
  function normSecretNote(s) {
    const raw = String(s == null ? '' : s).split(/[,，、;；]/).map((x) => x.trim()).filter(Boolean);
    const out = [];
    for (const x of raw) if (out.indexOf(x) < 0) out.push(x);
    return out.join('、').slice(0, SECRET_NOTE_MAX);
  }
  function normSecrets(raw, selfId) {
    if (!Array.isArray(raw) || !raw.length) return [];
    const self = String(selfId || '').trim();
    const out = [];
    const byKey = {};
    for (const s0 of raw) {
      if (!s0 || typeof s0 !== 'object') continue;
      const text = stripRefs(s0.text != null ? s0.text : s0['内容']).replace(/\r\n?/g, ' ').replace(/\n+/g, ' ').trim().slice(0, SECRET_TEXT_MAX);
      if (!text) continue;
      const key = normSecretTextKey(text);
      const rawKids = Array.isArray(s0.knowIds) ? s0.knowIds : [];
      const kids = [];
      for (const kid0 of rawKids) {
        const kid = String(kid0 == null ? '' : kid0).trim();
        if (!kid || (self && kid === self) || kids.indexOf(kid) >= 0) continue;
        kids.push(kid);
      }
      const note = normSecretNote(s0.knowNote != null ? s0.knowNote : s0['知晓备注']);
      if (byKey[key]) {
        const prev = byKey[key];
        for (const kid of kids) if (prev.knowIds.indexOf(kid) < 0) prev.knowIds.push(kid);
        if (note) prev.knowNote = normSecretNote((prev.knowNote ? prev.knowNote + '、' : '') + note);
        continue;
      }
      if (out.length >= SECRET_MAX_PER_ITEM) break;
      const id = String(s0.id || '').trim() || newId('sec|' + self + '|' + key);
      const one = { id, text, knowIds: kids, knowNote: note };
      byKey[key] = one;
      out.push(one);
    }
    return out;
  }
  function mergeSecretLists(dstList, srcList, selfId) {
    const base = normSecrets(dstList, selfId);
    const add = normSecrets(srcList, selfId);
    if (!add.length) return { list: base, changed: false };
    let changed = false;
    const byKey = {};
    for (const s of base) byKey[normSecretTextKey(s.text)] = s;
    for (const s of add) {
      const key = normSecretTextKey(s.text);
      const prev = byKey[key];
      if (prev) {
        for (const kid of (s.knowIds || [])) {
          if (kid && kid !== selfId && prev.knowIds.indexOf(kid) < 0) { prev.knowIds.push(kid); changed = true; }
        }
        if (s.knowNote) {
          const nextNote = normSecretNote((prev.knowNote ? prev.knowNote + '、' : '') + s.knowNote);
          if (nextNote !== prev.knowNote) { prev.knowNote = nextNote; changed = true; }
        }
      } else if (base.length < SECRET_MAX_PER_ITEM) {
        const copy = { id: s.id || newId('sec|' + (selfId || '') + '|' + key), text: s.text, knowIds: (s.knowIds || []).slice(), knowNote: s.knowNote || '' };
        base.push(copy);
        byKey[key] = copy;
        changed = true;
      }
    }
    return { list: base, changed };
  }

  /* 条目归一（v2，非破坏性）：只做结构归一 —— 字符串化、二级缺省补齐、
   * 字段只保留模板键。**绝不因 parent 失效 / 关系端点缺失而删存储字段**
   * （渲染与索引层忽略悬空即可；否则「先恢复子条目再恢复父条目」会被读时清空）。 */
  function normItem(it, catName) {
    if (!it || typeof it !== 'object') return null;
    const cat = catName || (it._cat || '');
    const def = catDef(cat);
    if (!def) return null;
    if (it.rel && typeof it.rel === 'object') return normRelItem(it);
    /* v5.0.0：玩家条目走专用归一（保留 player / playerExt / 衣装；id 固定 player） */
    if (cat === '角色' && it.player === true) return normPlayerItem(it);
    const title = stripRefs(it.title);
    if (!title.trim()) return null;                   // v2 硬性要求：任何条目必有标题
    const out = { id: it.id || newId(), title };
    if (def.subs) {
      let sub = String(it.sub == null ? '' : it.sub).trim();
      if (!sub || def.subs.indexOf(sub) < 0) sub = def.defaultSub || def.subs[0];
      out.sub = sub;
    }
    const fs = fieldsOf(cat, out.sub);
    const fields = {};
    const src = (it.fields && typeof it.fields === 'object') ? it.fields : {};
    for (const f of fs) {
      if (f.t === 'rel') continue;
      /* v5.3.0 状态页：旧字段「当前状态」读归一为「当前动作」（存盘点仍是旧键时也不丢内容） */
      let v = src[f.k];
      if ((v == null || v === '') && f.k === '当前动作') v = src['当前状态'];
      if (v == null || v === '') continue;
      fields[f.k] = stripRefs(v);
    }
    out.fields = fields;
    if (def.tree && it.parent != null && String(it.parent).trim() !== '') out.parent = String(it.parent).trim();
    const tr = normTriggerList(it.trigger);
    if (tr.length) out.trigger = tr;
    const stRaw = it.sticky;
    const st = Math.floor(Number(stRaw));
    if (stRaw != null && stRaw !== '' && Number.isFinite(st) && st >= 0) out.sticky = Math.min(st, 9);
    if (it.follow === true) out.follow = true;
    if (it.lock === true) out.lock = true;
    if (it.orgLock === true) out.orgLock = true;   // v5.1.0：禁止自动整理（关系与触发词都不动）
    if (it.on === false) out.on = false;
    if (cat === '角色' && out.sub === '人物') {
      const secs = normSecrets(it.secrets, out.id);
      if (secs.length) out.secrets = secs;
    }
    return out;
  }
  // 条目是否参与注入（缺字段视为启用）
  function isItemOn(it) { return !(it && it.on === false); }
  // 停用的条目数（表头展示用；countItems 仍按"全部条目"算）
  function countDisabled(base) {
    return ((base && base.cats) || []).reduce(
      (n, c) => n + ((c.items || []).filter((it) => it && it.on === false).length), 0);
  }
  /* v2 归一：无论输入如何，输出恒为「固定 8 类（CAT_DEFS 顺序）+ 可选的隐藏关系分类」。
   * 非 8 类的分类在 v2 里不应存在（旧结构走 legacy 只读通道，不经过这里）。 */
  function normBase(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.cats)) return emptyBase();
    const byName = {};
    for (const c of o.cats) {
      if (!c || typeof c !== 'object') continue;
      const nm = String(c.name == null ? '' : c.name).trim();
      if (nm) byName[nm] = c;
    }
    const cats = CAT_DEFS.map((def) => {
      const src = byName[def.name];
      const items = (src && Array.isArray(src.items)) ? src.items.map((it) => normItem(it, def.name)).filter(Boolean) : [];
      return { id: newId('cat|' + def.name), name: def.name, items };
    });
    const relSrc = byName[REL_CAT_NAME];
    if (relSrc && Array.isArray(relSrc.items)) {
      const rels = relSrc.items.map(normRelItem).filter(Boolean);
      if (rels.length) cats.push({ id: newId('cat|' + REL_CAT_NAME), name: REL_CAT_NAME, items: rels });
    }
    return { v: 2, cats };
  }

  // 缺哪几个固定分类（只按"名字"算，不碰任何已有数据）。
  function missingDefaultCats(base) {
    const existing = new Set(((base && base.cats) || []).map((c) => c.name));
    return CAT_NAMES.filter((n) => !existing.has(n));
  }

  /* ---------- 命名引用（v1.9.0 已下线）----------
   * 名词库与 [[ ]] 一起删了：AI 本来不写引用，<user> 也很少自己改，留着只换来
   * "改条目名 vs 改名词"两套概念 + 一堆用不上的界面。
   * 老数据里的 [[X]] 由 normItem → stripRefs 在**读取时**剥成纯文字 X（不丢内容）。
   * 这里留两件东西给渲染/注入兜底：万一有漏网的原始字符串，也只去括号、保留文字，
   * 绝不把 [[ ]] 漏进 prompt（失败方向必须是"不好看"，而不是"坏数据"）。 */
  function resolveRefs(text) { return stripRefs(text); }
  function bodyHtml(text) { return esc(String(text == null ? '' : text)); }

  /* 地理祖先链（从根到父；坏链 / 环 → 截断，不抛异常）。 */
  function geoAncestors(base, it) {
    const out = [];
    const seen = {};
    let cur = it;
    while (cur && cur.parent && !seen[cur.id]) {
      seen[cur.id] = 1;
      const p = findItemById(base, cur.parent);
      if (!p || !p.item || p.cat !== '地理环境') break;
      if (isItemOn(p.item)) out.unshift(p.item);
      cur = p.item;
    }
    return out;
  }
  /* 地理树索引（按 id 查 parent / 条目）+ 祖先判定：只认「地理环境」分类里的父子链。
   * 位置关系 R8 的归并（v4.0.14）全靠它 —— 不看行政级别名，同人 / 原创世界的任意层级都通用。 */
  function geoTreeIndex(base) {
    const c = ((base && base.cats) || []).find((x) => x && x.name === '地理环境');
    const byId = {}, par = {};
    for (const it of ((c && c.items) || [])) {
      if (!it || !it.id) continue;
      byId[it.id] = it;
      par[it.id] = it.parent ? String(it.parent) : '';
    }
    return { byId: byId, par: par };
  }
  /* 祖先 id 列表（从根到父；坏链 / 环 → 截断）。 */
  function geoAncestorIdsIn(g, id) {
    const out = [];
    const seen = {};
    let cur = String(id || ''), n = 0;
    while (cur && g.par[cur] && !seen[cur] && n++ < 500) {
      seen[cur] = 1;
      const p = g.par[cur];
      if (!g.byId[p]) break;
      out.unshift(p);
      cur = p;
    }
    return out;
  }
  function geoIsStrictAncestorIn(g, ancId, descId) {
    if (!ancId || !descId || ancId === descId) return false;
    return geoAncestorIdsIn(g, descId).indexOf(ancId) >= 0;
  }
  /* 位置边折叠（v4.0.14）：同一势力的多条位置边落在同一条地理链上（A 是 B 的祖先）时：
   *   · 标签相同（都空 / 相同）→ 同一处：祖先被后代吸收（保留更具体的地点）；
   *   · 后代无标签、祖先有标签 → 同一处的细化：后代继承祖先标签，祖先被吸收；
   *   · 其余（两边都有标签且不同，或 祖先无标签 + 后代有标签）→ 视为两处，都保留
   *     （如 北京·本部 + 海淀区·分校区；北京（泛指）+ 海淀区·分校区）。
   * 输入 list: [{ edgeId, b, label }]；返回 { keep, dropped }（keep 保持原顺序，label 为归一后的标签）。 */
  function foldPlaceEdges(base, list) {
    const g = geoTreeIndex(base);
    /* v6.5.0：跳过停用子地理（on:false 的地理节点不参与折叠，也不作为继承目标） */
    const work = (list || []).filter((x) => {
      const loc = g.byId[String(x.b || '')];
      return !loc || isItemOn(loc);
    }).map((x) => ({ edgeId: x.edgeId, b: String(x.b || ''), label: String(x.label || '') }));
    const dropped = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < work.length && !changed; i++) {
        for (let j = 0; j < work.length && !changed; j++) {
          if (i === j) continue;
          const A = work[i], B = work[j];
          if (!geoIsStrictAncestorIn(g, A.b, B.b)) continue;
          if (B.label && A.label !== B.label) continue;     // 后代有标签且与祖先不同 → 两处
          if (!B.label && A.label) B.label = A.label;       // 后代无标签、祖先有 → 继承
          dropped.push({ edgeId: A.edgeId, b: A.b, label: A.label, into: B.b });
          work.splice(i, 1);
          changed = true;
        }
      }
    }
    return { keep: work, dropped: dropped };
  }
  /* 写时归一（v4.0.14）：同一势力同一地理链上被吸收的位置边删掉（进回收站，可恢复），
   * 后代边继承祖先标签。opts: { aId?(只处理该势力), dry, noFx }。
   * 返回 { removed, relabeled, names:[{from,to}] }。 */
  function placeNormalize(base, opts) {
    opts = opts || {};
    const out = { removed: 0, relabeled: 0, names: [] };
    const rc = relCatOf(base);
    if (!rc || !(rc.items || []).length) return out;
    const dry = !!(opts.dry || opts.noFx);
    const onlyA = opts.aId ? String(opts.aId) : '';
    const groups = {};
    for (const e of rc.items) {
      if (!e || !e.rel || e.rel.kind !== 'place' || !isItemOn(e)) continue;
      const a = String(e.rel.a || ''), b = String(e.rel.b || '');
      if (!a || !b || (onlyA && a !== onlyA)) continue;
      const la = findItemById(base, a), lb = findItemById(base, b);
      if (!la || !lb || !isItemOn(la.item) || !isItemOn(lb.item)) continue;
      if (!relEndsOk('place', la, lb)) continue;
      (groups[a] = groups[a] || []).push({ edgeId: e.id, b: b, label: String(e.rel.ab || '') });
    }
    const kill = {};
    for (const a of Object.keys(groups)) {
      const list = groups[a];
      if (list.length < 2) continue;
      const fold = foldPlaceEdges(base, list);
      for (const d of (fold.dropped || [])) {
        kill[d.edgeId] = 1;
        out.names.push({ from: titleOf(base, d.b), to: titleOf(base, d.into) });
      }
      for (const k of (fold.keep || [])) {
        const src = list.find((x) => x.edgeId === k.edgeId);
        const e = rc.items.find((x) => x && x.id === k.edgeId);
        if (!src || !e || !e.rel) continue;
        if (String(k.label || '') === String(src.label || '')) continue;
        if (k.label) e.rel.ab = k.label; else delete e.rel.ab;
        e.title = relTitle(titleOf(base, e.rel.a), titleOf(base, e.rel.b), e.rel.ab || '', e.rel.ba || '');
        out.relabeled++;
      }
    }
    const ids = Object.keys(kill);
    if (ids.length) {
      let idx = 0;
      for (const id of ids) {
        const i = rc.items.findIndex((x) => x && x.id === id);
        if (i < 0) continue;
        const rec = { at: Date.now(), kind: 'item', catId: rc.id, catName: rc.name, idx: idx++, item: JSON.parse(JSON.stringify(rc.items[i])) };
        if (!dry) pushTrash(rec);
        rc.items.splice(i, 1);
        out.removed++;
      }
    }
    return out;
  }
  function geoPathTitles(base, it) {
    return geoAncestors(base, it).map((x) => String(x.title || '').trim()).concat([String(it.title || '').trim()]);
  }
  /* 合并 / 模板判重键：地理按路径（中国/北京/海淀区），其余按 (分类, 二级, 标题)。 */
  function itemMatchKey(base, cat, it) {
    if (cat === '地理环境') return 'geo|' + geoPathTitles(base, it).join('/');
    const def = catDef(cat);
    return 'it|' + cat + '|' + (def && def.subs ? String(it.sub || '') : '') + '|' + String(it.title || '').trim();
  }
  function fieldsSig(it) {
    const f = (it && it.fields) || {};
    const keys = Object.keys(f).sort();
    let sig = keys.map((k) => k + '=' + f[k]).join('\u0001');
    if (isPlayerItem(it)) {
      sig += '\u0002' + JSON.stringify(normPlayerExt(it && it.playerExt));
    }
    if (it && Array.isArray(it.secrets) && it.secrets.length) {
      const ss = normSecrets(it.secrets, it.id).map((s) => normSecretTextKey(s.text) + ':' + (s.knowIds || []).slice().sort().join(',') + ':' + (s.knowNote || '')).sort();
      sig += '\u0003' + ss.join('\u0004');
    }
    return sig;
  }

  /* 合并导入：把 src 并进 dst。**不修改 dst**，返回新对象 { base, report }。
   * v2 判重：同 (分类, 二级, 地理路径, 标题) 且字段完全一样 → 跳过；
   * 同键但字段不同 → 两条都留（记为冲突，除非 opts.skipSameTitle=true）；
   * 玩家条目单实例保护（绝不产生第二个 player:true）；关系边对称去重并保留 r.on。 */
  function mergeBase(dst, src, opts) {
    opts = opts || {};
    const out = normBase(JSON.parse(JSON.stringify((dst && Array.isArray(dst.cats)) ? dst : emptyBase())));
    const add = normBase(JSON.parse(JSON.stringify(src || {})));
    const report = { addedCats: [], addedItems: 0, addedRels: 0, skipped: [], conflicts: [] };
    const idMap = {};
    const pendingParent = [];
    const pendingSecretItems = [];
    const pendingPlayerSecrets = [];
    const dstIndex = new Map();
    for (const c of out.cats) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) dstIndex.set(itemMatchKey(out, c.name, it), it);
    }
    const dstPlayer = playerOf(out);
    let dstPlayerMerged = false;
    let dstPlayerSkipIdx = -1;
    for (const sc of add.cats) {
      if (sc.name === REL_CAT_NAME) continue;
      const tgt = out.cats.find((c) => c.name === sc.name);
      if (!tgt) continue;
      for (const sit of (sc.items || [])) {
        if (isPlayerItem(sit)) {
          if (dstPlayer) {
            idMap[sit.id] = dstPlayer.id;
            let merged = false;
            dstPlayer.fields = dstPlayer.fields || {};
            const sf = sit.fields || {};
            for (const fk of Object.keys(sf)) {
              if ((dstPlayer.fields[fk] == null || String(dstPlayer.fields[fk]).trim() === '') && String(sf[fk] || '').trim() !== '') {
                dstPlayer.fields[fk] = sf[fk]; merged = true;
              }
            }
            if (Array.isArray(sit.secrets) && sit.secrets.length) {
              pendingPlayerSecrets.push(sit.secrets);
            }
            if (merged) { report.addedItems++; dstPlayerMerged = true; }
            if (fieldsSig(dstPlayer) === fieldsSig(sit) || !merged) {
              dstPlayerSkipIdx = report.skipped.length;
              report.skipped.push({ kind: 'identical', cat: sc.name, title: sit.title });
            } else {
              report.conflicts.push({ cat: sc.name, title: sit.title });
            }
            continue;
          }
          const copyPl = normPlayerItem(JSON.parse(JSON.stringify(sit)));
          copyPl.id = PLAYER_ID;
          tgt.items.push(copyPl);
          idMap[sit.id] = PLAYER_ID;
          if (Array.isArray(copyPl.secrets) && copyPl.secrets.length) pendingSecretItems.push(copyPl);
          dstIndex.set(itemMatchKey(out, sc.name, copyPl), copyPl);
          report.addedItems++;
          continue;
        }
        const key = itemMatchKey(add, sc.name, sit);
        const hit = dstIndex.get(key);
        if (hit && fieldsSig(hit) === fieldsSig(sit)) {
          idMap[sit.id] = hit.id;
          report.skipped.push({ kind: 'identical', cat: sc.name, title: sit.title });
          continue;
        }
        if (hit && opts.skipSameTitle) {
          idMap[sit.id] = hit.id;
          report.skipped.push({ kind: 'sameTitle', cat: sc.name, title: sit.title });
          report.conflicts.push({ cat: sc.name, title: sit.title });
          continue;
        }
        const copy = JSON.parse(JSON.stringify(sit));
        copy.id = newId();
        const srcParent = copy.parent || '';
        delete copy.parent;
        tgt.items.push(copy);
        idMap[sit.id] = copy.id;
        if (srcParent) pendingParent.push([copy, srcParent]);
        if (Array.isArray(copy.secrets) && copy.secrets.length) pendingSecretItems.push(copy);
        if (hit) report.conflicts.push({ cat: sc.name, title: sit.title });
        report.addedItems++;
      }
    }
    for (const [copy, srcParent] of pendingParent) {
      const pid = idMap[srcParent];
      if (pid) copy.parent = pid;
    }
    for (const copy of pendingSecretItems) {
      const remapped = copy.secrets.map((s) => Object.assign({}, s, {
        knowIds: (s.knowIds || []).map((k) => idMap[k] || k),
      }));
      const secs = normSecrets(remapped, copy.id);
      if (secs.length) copy.secrets = secs;
      else delete copy.secrets;
    }
    if (dstPlayer && pendingPlayerSecrets.length) {
      let secretChanged = false;
      for (const rawSecs of pendingPlayerSecrets) {
        const remapped = normSecrets(rawSecs, '').map((s) => Object.assign({}, s, {
          knowIds: (s.knowIds || []).map((k) => idMap[k] || k),
        }));
        const res = mergeSecretLists(dstPlayer.secrets, remapped, dstPlayer.id);
        if (res.list.length) dstPlayer.secrets = res.list;
        if (res.changed) secretChanged = true;
      }
      if (secretChanged && !dstPlayerMerged) {
        report.addedItems++;
        if (dstPlayerSkipIdx >= 0 && dstPlayerSkipIdx < report.skipped.length) {
          report.skipped.splice(dstPlayerSkipIdx, 1);
        }
      }
    }
    const finalPl = playerOf(out);
    if (finalPl && finalPl.playerExt) {
      const ext = finalPl.playerExt;
      for (const d of ((ext.money && ext.money.debts) || [])) {
        if (d && d.ref && idMap[d.ref]) d.ref = idMap[d.ref];
        else if (d && d.ref && !findItemById(out, d.ref)) delete d.ref;
      }
      for (const pi of (ext.items || [])) {
        if (pi && pi.relic && idMap[pi.relic]) pi.relic = idMap[pi.relic];
        else if (pi && pi.relic && !findItemById(out, pi.relic)) delete pi.relic;
      }
    }
    let relCat = out.cats.find((c) => c.name === REL_CAT_NAME);
    const srcRelCat = add.cats.find((c) => c.name === REL_CAT_NAME);
    if (srcRelCat) {
      const relSig = (rr) => {
        const kd = rr.kind, a = rr.a, b = rr.b, ab = rr.ab || '', ba = rr.ba || '';
        if (kd === 'role' || kd === 'orgrel') {
          const s1 = kd + '|' + a + '|' + b + '|' + ab + '|' + ba;
          const s2 = kd + '|' + b + '|' + a + '|' + ba + '|' + ab;
          return s1 < s2 ? s1 : s2;
        }
        return kd + '|' + a + '|' + b + '|' + ab + '|' + ba;
      };
      for (const r of (srcRelCat.items || [])) {
        if (!r || !r.rel) continue;
        const a = idMap[r.rel.a], b = idMap[r.rel.b];
        if (!a || !b || a === b) continue;
        const probe = Object.assign({}, r.rel, { a, b });
        const sig = relSig(probe);
        const dup = relCat && relCat.items.some((x) => x && x.rel && relSig(x.rel) === sig);
        if (dup) { report.skipped.push({ kind: 'rel', cat: REL_CAT_NAME, title: r.title }); continue; }
        if (r.on !== false && (probe.kind === 'addr' || probe.kind === 'own' || probe.kind === 'master')
            && relCat && relCat.items.some((x) => x && x.rel && x.on !== false && x.rel.kind === probe.kind && x.rel.a === probe.a)) {
          report.skipped.push({ kind: 'rel', cat: REL_CAT_NAME, title: r.title });
          continue;
        }
        if (!relCat) {
          relCat = { id: newId('cat|' + REL_CAT_NAME), name: REL_CAT_NAME, items: [] };
          out.cats.push(relCat);
        }
        const nr = { id: newId(), title: r.title, rel: probe };
        if (r.on === false) nr.on = false;
        relCat.items.push(nr);
        report.addedRels++;
      }
    }
    if (report.addedRels > 0) {
      try { placeNormalize(out, { dry: true }); } catch (e) {}
    }
    return { base: out, report };
  }

  /* ---------- v6.14.0：双条目无损合并（Merge Item） ----------
   * 硬约束：禁玩家条目、禁自合、必须同分类；角色分类必须同二级（禁人物与动物互合）。
   * 迁移范围：字段/触发词/控制项/秘密、R1–R8 关系边（防自环/去重/位置折叠）、
   *           地理子节点（防环重挂）、全局 secrets[].knowIds、玩家 debts/items 引用、scene.present。 */
  function validateMergePair(base, srcId, dstId) {
    const sId = String(srcId || '').trim();
    const dId = String(dstId || '').trim();
    if (!sId || !dId) return { ok: false, why: '请选择源条目与目标条目' };
    if (sId === dId) return { ok: false, why: '源条目与目标条目不能相同' };
    const ls = findItemById(base, sId);
    const ld = findItemById(base, dId);
    if (!ls || !ls.item || ls.item.rel || ls.cat === REL_CAT_NAME) return { ok: false, why: '源条目不存在或不是普通条目' };
    if (!ld || !ld.item || ld.item.rel || ld.cat === REL_CAT_NAME) return { ok: false, why: '目标条目不存在或不是普通条目' };
    if (isPlayerItem(ls.item) || isPlayerItem(ld.item)) return { ok: false, why: '禁止合并玩家条目' };
    if (ls.cat !== ld.cat) return { ok: false, why: '必须同分类才能合并（当前：' + ls.cat + ' ↔ ' + ld.cat + '）' };
    if (ls.cat === '角色') {
      const sSub = String(ls.item.sub || defaultSub('角色'));
      const dSub = String(ld.item.sub || defaultSub('角色'));
      if (sSub !== dSub) return { ok: false, why: '角色合并必须同二级（禁止人物与动物互合）' };
    }
    return { ok: true, cat: ls.cat, src: ls.item, dst: ld.item };
  }
  function mergeItemRelSig(r) {
    const kd = r.kind, a = r.a, b = r.b, ab = r.ab || '', ba = r.ba || '';
    if (kd === 'role' || kd === 'orgrel') {
      const s1 = kd + '|' + a + '|' + b + '|' + ab + '|' + ba;
      const s2 = kd + '|' + b + '|' + a + '|' + ba + '|' + ab;
      return s1 < s2 ? s1 : s2;
    }
    return kd + '|' + a + '|' + b + '|' + ab + '|' + ba;
  }
  function runMergeItemsInPlace(work, srcId, dstId, opts) {
    opts = opts || {};
    const dry = !!opts.dry;
    const appendText = opts.appendText !== false;
    const chk = validateMergePair(work, srcId, dstId);
    if (!chk.ok) return { ok: false, why: chk.why };
    const cat = chk.cat;
    const catObj = (work.cats || []).find((c) => c && c.name === cat);
    if (!catObj || !Array.isArray(catObj.items)) return { ok: false, why: '找不到目标分类' };
    const srcIdx = catObj.items.findIndex((x) => x && x.id === srcId);
    const src = catObj.items[srcIdx];
    const dst = catObj.items.find((x) => x && x.id === dstId);
    if (srcIdx < 0 || !src || !dst) return { ok: false, why: '条目定位失败' };
    const srcSnapshot = JSON.parse(JSON.stringify(src));
    const trashRecs = [];
    const groupId = 'mrg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);

    const summary = {
      ok: true,
      cat: cat,
      src: { id: src.id, title: src.title, sub: src.sub || '' },
      dst: { id: dst.id, title: dst.title, sub: dst.sub || '' },
      filledFields: [],
      appendedFields: [],
      mergedTriggers: [],
      migratedRels: 0,
      droppedRels: 0,
      migratedChildren: 0,
      migratedSecretRefs: 0,
      migratedPlayerRefs: 0,
      migratedPresent: false,
      group: groupId,
    };

    // 1. 字段合并
    dst.fields = dst.fields || {};
    const sf = src.fields || {};
    const appendKeys = ['补充', '技能', '介绍', '规则内容', '体系内容', '内容', '历史内容'];
    for (const fk of Object.keys(sf)) {
      const sv = String(sf[fk] == null ? '' : sf[fk]).trim();
      if (!sv) continue;
      const dv = String(dst.fields[fk] == null ? '' : dst.fields[fk]).trim();
      if (!dv) {
        dst.fields[fk] = sf[fk];
        summary.filledFields.push(fk);
      } else if (appendText && appendKeys.indexOf(fk) >= 0 && dv !== sv && dv.indexOf(sv) < 0 && sv.indexOf(dv) < 0) {
        dst.fields[fk] = dv + '\n' + sv;
        summary.appendedFields.push(fk);
      }
    }

    // 2. 触发词合并（若 dst 有触发词且标题不同，保留 src.title 作触发词）
    const dTr = normTriggerList(dst.trigger);
    const sTr = normTriggerList(src.trigger);
    const mergedTr = dTr.slice();
    for (const t of sTr) if (mergedTr.indexOf(t) < 0) mergedTr.push(t);
    const srcTitle = String(src.title || '').trim();
    const dstTitle = String(dst.title || '').trim();
    if (dTr.length && srcTitle && srcTitle !== dstTitle && mergedTr.indexOf(srcTitle) < 0) {
      mergedTr.push(srcTitle);
    }
    if (mergedTr.length) {
      dst.trigger = mergedTr;
      summary.mergedTriggers = mergedTr.slice();
    }

    // 3. 控制项合并
    if (src.sticky != null) {
      const ds = dst.sticky != null ? Number(dst.sticky) : -1;
      const ss = Number(src.sticky);
      if (Number.isFinite(ss) && ss > ds) dst.sticky = Math.min(9, Math.max(0, Math.floor(ss)));
    }
    if (src.follow === true) dst.follow = true;
    if (src.lock === true) dst.lock = true;
    if (src.orgLock === true) dst.orgLock = true;

    // 4. 秘密合并（同为角色·人物）
    if (cat === '角色' && String(dst.sub || defaultSub('角色')) === '人物' && Array.isArray(src.secrets) && src.secrets.length) {
      const sRes = mergeSecretLists(dst.secrets, src.secrets, dst.id);
      if (sRes.list.length) dst.secrets = sRes.list;
    }

    // 5. 地理树防成环 + 子节点重挂
    if (cat === '地理环境') {
      const gIdx = geoTreeIndex(work);
      if (geoIsStrictAncestorIn(gIdx, srcId, dstId)) {
        if (src.parent && src.parent !== dstId) dst.parent = src.parent;
        else delete dst.parent;
      }
      for (const it of catObj.items) {
        if (it && !it.rel && it.id !== dstId && it.parent === srcId) {
          it.parent = dstId;
          summary.migratedChildren++;
        }
      }
    }

    // 6. R1–R8 关系边迁移（两遍：先登记未触及 src 的 dst 原边，再迁 src 边；防自环、去重、perPair 冲突、刷新标题、place 折叠）
    const relCat = (work.cats || []).find((c) => c && c.name === REL_CAT_NAME);
    if (relCat && Array.isArray(relCat.items) && relCat.items.length) {
      const seenSigs = new Set();
      const singleUsed = new Set();
      const pairUsed = new Set();
      const untouched = [];
      const touchedList = [];
      for (let i = 0; i < relCat.items.length; i++) {
        const e = relCat.items[i];
        if (!e || !e.rel) { untouched.push({ e, i, raw: true }); continue; }
        if (e.rel.a === srcId || e.rel.b === srcId) touchedList.push({ e, i });
        else untouched.push({ e, i, raw: false });
      }
      const keepRels = [];
      let relChanged = false;
      const registerEdge = (e, nr) => {
        seenSigs.add(mergeItemRelSig(nr));
        if (e.on !== false) {
          if (nr.kind === 'addr' || nr.kind === 'own' || nr.kind === 'master') singleUsed.add(nr.kind + '|' + nr.a);
          if (nr.kind === 'affil' || nr.kind === 'about') pairUsed.add(nr.kind + '|' + nr.a + '|' + nr.b);
        }
      };
      // 第一遍：优先保留未触及 srcId 的既有边（确保 dst 原边永远不被 src 边顶掉）
      for (const rec of untouched) {
        if (rec.raw) { keepRels.push(rec.e); continue; }
        registerEdge(rec.e, rec.e.rel);
        keepRels.push(rec.e);
      }
      // 第二遍：迁移触及 srcId 的边（自环 / 重复 / single / perPair 冲突进回收站）
      for (const rec of touchedList) {
        const e = rec.e;
        const nr = Object.assign({}, e.rel, {
          a: e.rel.a === srcId ? dstId : e.rel.a,
          b: e.rel.b === srcId ? dstId : e.rel.b,
        });
        if (nr.a === nr.b) {
          summary.droppedRels++;
          relChanged = true;
          trashRecs.push({ at: Date.now(), kind: 'item', catId: relCat.id, catName: REL_CAT_NAME, idx: rec.i, item: JSON.parse(JSON.stringify(e)), group: groupId });
          continue;
        }
        const sig = mergeItemRelSig(nr);
        const singleKey = (e.on !== false && (nr.kind === 'addr' || nr.kind === 'own' || nr.kind === 'master')) ? (nr.kind + '|' + nr.a) : '';
        const pairKey = (e.on !== false && (nr.kind === 'affil' || nr.kind === 'about')) ? (nr.kind + '|' + nr.a + '|' + nr.b) : '';
        if (seenSigs.has(sig) || (singleKey && singleUsed.has(singleKey)) || (pairKey && pairUsed.has(pairKey))) {
          summary.droppedRels++;
          relChanged = true;
          trashRecs.push({ at: Date.now(), kind: 'item', catId: relCat.id, catName: REL_CAT_NAME, idx: rec.i, item: JSON.parse(JSON.stringify(e)), group: groupId });
          continue;
        }
        registerEdge(e, nr);
        e.rel = nr;
        e.title = relTitle(titleOf(work, nr.a) || '', titleOf(work, nr.b) || '', nr.ab || '', nr.ba || '');
        summary.migratedRels++;
        relChanged = true;
        keepRels.push(e);
      }
      relCat.items = keepRels;
      if (relChanged) {
        try {
          const pn = placeNormalize(work, { aId: dstId, dry: dry });
          if (pn && pn.removed) summary.droppedRels += pn.removed;
        } catch (e) {}
      }
    }

    // 7. 全局所有人物与玩家的 secrets[].knowIds 替换
    const roleCat = (work.cats || []).find((c) => c && c.name === '角色');
    for (const it of ((roleCat && roleCat.items) || [])) {
      if (!it || it.id === srcId || !Array.isArray(it.secrets) || !it.secrets.length) continue;
      let changed = false;
      for (const s of it.secrets) {
        if (!s || !Array.isArray(s.knowIds)) continue;
        const pos = s.knowIds.indexOf(srcId);
        if (pos < 0) continue;
        const next = [];
        for (const kid of s.knowIds) {
          const nid = (kid === srcId) ? dstId : kid;
          if (nid && nid !== it.id && next.indexOf(nid) < 0) next.push(nid);
        }
        s.knowIds = next;
        summary.migratedSecretRefs++;
        changed = true;
      }
      if (changed) {
        const secs = normSecrets(it.secrets, it.id);
        if (secs.length) it.secrets = secs; else delete it.secrets;
      }
    }

    // 8. 玩家 playerExt（debts[].ref / creditorRef 与 items[].relic）引用替换
    const pl = playerOf(work);
    if (pl && pl.playerExt) {
      const ext = pl.playerExt;
      for (const d of ((ext.money && ext.money.debts) || [])) {
        if (!d) continue;
        if (d.ref === srcId) { d.ref = dstId; summary.migratedPlayerRefs++; }
        if (d.creditorRef === srcId) { d.creditorRef = dstId; summary.migratedPlayerRefs++; }
      }
      for (const pi of (ext.items || [])) {
        if (pi && pi.relic === srcId) { pi.relic = dstId; summary.migratedPlayerRefs++; }
      }
    }

    // 9. 移除源条目并加入回收站记录
    catObj.items.splice(srcIdx, 1);
    trashRecs.unshift({ at: Date.now(), kind: 'item', catId: catObj.id, catName: cat, idx: srcIdx, item: srcSnapshot, group: groupId });

    // 10. 检测当前场景在场是否引用 srcId
    try {
      const sc = readStory().scene || {};
      if (Array.isArray(sc.present) && sc.present.indexOf(srcId) >= 0) summary.migratedPresent = true;
    } catch (e) {}

    return { ok: true, base: work, summary, trashRecs };
  }
  function previewMergeItems(base, srcId, dstId, opts) {
    const work = JSON.parse(JSON.stringify(base || readBase()));
    const res = runMergeItemsInPlace(work, srcId, dstId, Object.assign({}, opts, { dry: true }));
    if (!res.ok) return { ok: false, why: res.why };
    return res.summary;
  }
  function mergeItems(base, srcId, dstId, opts) {
    opts = opts || {};
    const targetBase = base ? JSON.parse(JSON.stringify(base)) : JSON.parse(JSON.stringify(readBase()));
    const res = runMergeItemsInPlace(targetBase, srcId, dstId, Object.assign({}, opts, { dry: !!opts.dry }));
    if (!res.ok) return { ok: false, why: res.why };
    if (!opts.dry) {
      for (const rec of res.trashRecs) {
        try { pushTrash(rec); } catch (e) {}
      }
      writeBase(res.base);
      try { if (res.summary.migratedPresent) storyReplacePresentId(srcId, dstId); } catch (e) {}
      try { weMarkBasis(); } catch (e) {}
      try { inject(); } catch (e) {}
      try { diagPushWarn('合并条目：' + res.summary.src.title + ' → ' + res.summary.dst.title); } catch (e) {}
    }
    return { ok: true, base: res.base, summary: res.summary, trashCount: res.trashRecs.length };
  }

  /* 读设定（v2 单一入口）：
   *   { legacy, empty, base, raw } —— legacy=true 表示当前聊天是旧结构（v1）或解析失败，
   *   旧结构**只读、不注入、不解析、不写**（全入口门挡）。 */
  /* v6.5.0：base 读取缓存（按 chatMetadata 引用 + 原始串命中）—— 一次 inject / 面板渲染内
   * 多次 readBase() 不再重复 JSON.parse + normBase（大库时是主要耗时）。写入与切聊天时清空。 */
  let baseInfoCache = { metaRef: null, raw: undefined, info: null, stableSig: null };
  function resetBaseInfoCache() { baseInfoCache = { metaRef: null, raw: undefined, info: null, stableSig: null }; }
  function readBaseInfo() {
    try {
      const m = meta();
      const raw = m[KEY];
      if (baseInfoCache.info && baseInfoCache.metaRef === m && baseInfoCache.raw === raw) return baseInfoCache.info;
      let info;
      if (raw == null || raw === '') info = { legacy: false, empty: true, base: emptyBase(), raw: null };
      else {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (obj && typeof obj === 'object' && obj.v === SCHEMA_VER && Array.isArray(obj.cats)) {
          info = { legacy: false, empty: false, base: normBase(obj), raw: obj };
        } else {
          info = { legacy: true, empty: false, base: emptyBase(), raw: obj };
        }
      }
      baseInfoCache = { metaRef: m, raw: raw, info: info, stableSig: null };
      return info;
    } catch (e) {
      let text = '';
      try { const r = meta()[KEY]; text = typeof r === 'string' ? r : ''; } catch (e2) {}
      return { legacy: true, empty: false, base: emptyBase(), raw: null, rawText: text, broken: true };
    }
  }
  function isLegacyChat() { return readBaseInfo().legacy; }
  function readBase() {
    const info = readBaseInfo();
    return info.legacy ? emptyBase() : info.base;
  }
  /* v6.18.0（2A）：当前 readBase() 的 weStable 签名懒缓存（绑定 metaRef + raw 守卫，外部改写必失效）。 */
  function readBaseStableSig() {
    const info = readBaseInfo();
    if (baseInfoCache.info === info && typeof baseInfoCache.stableSig === 'string') return baseInfoCache.stableSig;
    const b = info.legacy ? emptyBase() : info.base;
    const sig = weStable(b);
    if (baseInfoCache.info === info) baseInfoCache.stableSig = sig;
    return sig;
  }
  /* 旧结构原文（旧版导出 / 快照 / 导入替换前备份用）—— 绝不归一、绝不覆盖 */
  function readRawLegacy() {
    const info = readBaseInfo();
    if (!info.legacy) return null;
    if (info.raw != null) return info.raw;
    if (info.rawText) return { v: 1, cats: [], _raw: String(info.rawText).slice(0, 20000), _broken: true };
    return null;
  }

  // 预置分类：一种**只补不覆盖**的修复（v2：只补缺失的固定分类；旧结构不补、不写）。
  function seedIfEmpty() {
    /* ⚠️ chat 还没载入时绝不写。CHAT_CHANGED 有可能早于聊天数据落位。 */
    if (!chatReady()) return false;
    const info = readBaseInfo();
    if (info.legacy) return false;
    if (info.empty) { writeBase(emptyBase()); return true; }
    const base = info.base;
    const missing = missingDefaultCats(base);
    if (!missing.length) return false;
    for (const name of missing) base.cats.push({ id: newId('cat|' + name), name, items: [] });
    writeBase(base);
    log('已补齐 ' + missing.length + ' 个固定分类：' + missing.join('、'));
    return true;
  }
  /* 回退机制的两个开关（v1.9.0）。WE_AI_WRITING：AI 写入时置位，writeBase 不推进基线；
   * WE_BASIS_READY：opsSlot 尚未定义时为 false（避免 TDZ）。 */
  let WE_AI_WRITING = false;
  let WE_BASIS_READY = false;
  /* v5.1.0：自动整理写入（关系/触发词）。它既不是 AI 楼层写入、也不是"用户外部写入"——
   * 不推进基线（否则每 10 轮清一次楼层回退）；改动记在 ops.org 里，重放时追加应用。 */
  let WE_ORG_WRITING = false;

  function writeBase(base, opts) {
    try {
      if (!(opts && opts.replaceLegacy) && isLegacyChat()) {
        warn('旧结构只读：已拒绝写入（请用桌面编辑器迁移后导入）');
        return false;
      }
      meta()[KEY] = JSON.stringify(normBase(base));
      resetBaseInfoCache();
      if (!WE_AI_WRITING && !WE_ORG_WRITING && WE_BASIS_READY) weMarkBasis();
      schedulePersist();     // 改动即排队自动落盘（1.5s 防抖）
      return true;
    } catch (e) { warn('写设定失败', e); return false; }
  }

  /* ---------- 1.5 误删恢复：最近删除的暂存（2026-10-20 · v1.6.0；v1.6.6 加入整体快照） ----------
   * 为什么必须有：设定整体是**一个**元数据键（sjda_base）。手机上误触一次「删分类」，
   * 一整类设定就永久消失 —— 没有回滚点，只能靠导出过的 JSON 救（而多数人不会每次导出）。
   *
   * 设计取舍（四条都刻意为之）：
   *   ① 局部删除存**增量**（被删的那个分类 / 那一条），不存整份 base：
   *      体积小一个量级，且恢复语义精确 —— 不会把用户之后的其它改动一起回滚掉。
   *   ② 整体覆盖（导入替换 / 套用模板）只能存**全量**：这两种操作是把 base 整个换掉，
   *      没有"增量"可存。所以这类记录用 kind='all'，单独计数（MAX_TRASH_ALL=2）。
   *      ⚠️ 为什么单独计数：局部记录很轻（几条），快照很重（一份就是全部设定）。
   *         共用上限会让"连删 5 次条目"把快照挤掉，或反过来让快照占满额度。
   *   ③ 局部恢复 = **插回原位**（记了 idx）；原分类已经不在了 → 并进同名分类；
   *      连同名分类都没有才新建。**绝不产生两个同名分类。**
   *   ④ 快照恢复 = 整体换回。换之前**先把当前这份也留一份**，所以"换回来"还能再换回去
   *      （否则恢复快照本身就是一次不可逆覆盖 —— 那就等于把问题搬了个位置）。
   *
   * ⚠️ 如实说明代价：每次删除会多存一份被删内容的 JSON。一个大分类（几十条）可能几十 KB；
   *    一份整体快照 ≈ 当前设定的全部体积。两类各留 5 / 2 份，最坏情况约 7 份。
   *    回收站**不进注入、不参与导出**（它是暂存，不是数据）。
   */
  const TRASH_KEY = 'sjda_trash';
  const MAX_TRASH = 5;          // 局部（分类 / 条目）记录上限
  const MAX_TRASH_ALL = 2;      // 整体覆盖快照上限（体积大，只留最近两次）

  function readTrash() {
    try {
      const raw = meta()[TRASH_KEY];
      if (!raw) return [];
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const list = (o && Array.isArray(o.list)) ? o.list : [];
      // 脏数据容错：只认认识的 kind；缺主体内容的记录直接跳过（渲染时才不会炸）
      // ⚠️ 快照必须要求 base.cats 是数组：normBase 对坏数据返回空 base，
      //    若不在这里拦住，"恢复一份坏快照"会把用户**整个设定清空**——比不恢复更糟。
      return list.filter((x) => x && (
        (x.kind === 'cat'  && x.cat  && typeof x.cat === 'object') ||
        (x.kind === 'item' && x.item && typeof x.item === 'object') ||
        (x.kind === 'all'  && x.base && typeof x.base === 'object' && Array.isArray(x.base.cats))));
    } catch (e) { return []; }
  }
  function writeTrash(list) {
    const m = meta();
    /* 两类**分开计数**（越靠前越新，所以溢出时丢的是最旧的）：
     * 局部记录最多 MAX_TRASH 条 —— **按组计**（同一 group 的多条回收记录只占 1 个槽，
     * 地理子树被整棵删掉时不会因为 MAX_TRASH=5 把半棵树挤掉）；整体快照最多 MAX_TRASH_ALL 份。 */
    const l = [];
    let nAll = 0, nPart = 0;
    const seenGroup = {};
    for (const r of (Array.isArray(list) ? list : [])) {
      if (!r) continue;
      if (r.kind === 'all') {
        if (nAll >= MAX_TRASH_ALL) continue;
        nAll++;
        l.push(r);
        continue;
      }
      const g = r.group ? String(r.group) : '';
      if (g) {
        if (!seenGroup[g]) {
          if (nPart >= MAX_TRASH) continue;
          nPart++;
          seenGroup[g] = 1;
        }
        l.push(r);
        continue;
      }
      if (nPart >= MAX_TRASH) continue;
      nPart++;
      l.push(r);
    }
    if (!l.length) { delete m[TRASH_KEY]; schedulePersist(); return; }
    m[TRASH_KEY] = JSON.stringify({ v: 1, list: l });
    schedulePersist();
  }
  function pushTrash(rec) {
    if (!rec) return;
    const list = readTrash();
    list.unshift(rec);
    writeTrash(list);
  }
  /* 整体覆盖前的快照（v1.6.6）：导入替换 / 套用模板 会把 sjda_base 整个换掉，
   * 而这两种操作原先只有一句 confirm —— 点错一次，全部设定没了且**无处可恢复**。
   * 这里在写盘前把当前 base 存一份进回收站（kind='all'）。
   * 返回 true 表示真的存了（空设定没什么可救 → 不占额度，也不要在文案里承诺"已留存"）。 */
  function pushSnapshot(reason) {
    const info = readBaseInfo();
    if (info.legacy) {
      /* 旧结构：存原始 v1 快照（只用于备份 / 导出，不参与恢复 —— 恢复时会被拒）。 */
      const raw = readRawLegacy();
      if (!raw) return false;
      pushTrash({ at: Date.now(), kind: 'all', reason: String(reason || '整体覆盖前'), base: raw, legacy: true });
      return true;
    }
    const cur = info.base;
    if (!countItems(cur) && !playerOf(cur)) return false;      // 空设定没什么可救 → 不占额度
    pushTrash({
      at: Date.now(),
      kind: 'all',
      reason: String(reason || '整体覆盖前'),
      base: JSON.parse(JSON.stringify(cur)),   // 深拷贝：之后写 base 不会改到快照
    });
    return true;
  }
  // 相对时间（只用于展示「多久之前删的」；abs 时间对用户没意义）
  function agoText(ts) {
    const d = Math.max(0, Date.now() - (Number(ts) || 0));
    const mi = Math.floor(d / 60000);
    if (mi < 1) return '刚刚';
    if (mi < 60) return mi + ' 分钟前';
    const h = Math.floor(mi / 60);
    if (h < 24) return h + ' 小时前';
    return Math.floor(h / 24) + ' 天前';
  }
  function clearTrash() {
    writeTrash([]);
  }
  /* 旧结构（v1）的回收站记录：v2 聊天里不恢复（只展示 / 可清空）。 */
  function isV1TrashRec(rec) {
    if (!rec) return false;
    if (rec.kind === 'cat') return true;
    if (rec.kind === 'item' && rec.item) {
      if (Object.prototype.hasOwnProperty.call(rec.item, 'body')) return true;
      if (rec.item.rel && !rec.item.rel.kind) return true;
    }
    if (rec.kind === 'all' && rec.base && rec.base.v !== 2) return true;
    return false;
  }
  /* 恢复一条（组记录 = 恢复整组）。返回 { ok, msg }（msg 是人话结论，toast 与测试都用它）。
   * 同 id 已在目标位置 → 不重复插入（防止"恢复两次变成两条"）。 */
  function restoreTrash(i) {
    if (isLegacyChat()) return { ok: false, msg: '旧结构为只读：回收站记录请先迁移或导出。' };
    const list = readTrash();
    const rec = list[Number(i)];
    if (!rec) return { ok: false, msg: '没有这条删除记录。' };
    if (isV1TrashRec(rec)) return { ok: false, msg: '这是旧结构（v1）的记录，不支持恢复到新结构。' };
    const base = readBase();
    let msg = '';

    /* 整体快照：把当前设定整个换成这一份；换之前先把当前这份也留一份。 */
    if (rec.kind === 'all') {
      if (!Array.isArray(rec.base.cats)) return { ok: false, msg: '这份快照已损坏，无法恢复。' };
      const snap = normBase(JSON.parse(JSON.stringify(rec.base)));
      const cur = base;
      const keep = countItems(cur) || (cur.cats || []).length;
      list.splice(Number(i), 1);
      if (keep) {
        list.unshift({
          at: Date.now(), kind: 'all', reason: '恢复快照前的当前设定',
          base: JSON.parse(JSON.stringify(cur)),
        });
      }
      writeTrash(list);
      UI.catId = null; UI.itemId = null; UI.mode = 'read';
      writeBase(snap);
      tplUsedWrite(null);
      inject(); rerender();
      return {
        ok: true,
        msg: '已整体换回「' + String(rec.reason || '覆盖前') + '」的设定（'
          + (snap.cats || []).length + ' 个分类 / ' + countRenderItems(snap) + ' 条）。'
          + (keep ? '换之前的这份也留了一份，可以再换回来。' : ''),
      };
    }

    if (rec.kind === 'item' && rec.group) {
      /* 组恢复：先父后子 / 先端点后关系 —— 插入顺序按原 idx 升序（parent 的 idx 通常在前）；
       * parent 与 rel.a/b 指向的都是 id，同组条目都在一次恢复里重建，天然重绑。
       * v6.5.0：恢复时逐条归一化（normItem / normRelItem），坏记录跳过。 */
      const gid = rec.group;
      const group = list.filter((x) => x && x.group === gid)
        .slice().sort((a, b) => (Number(a.idx) || 0) - (Number(b.idx) || 0));
      const rest = list.filter((x) => !(x && x.group === gid));
      let added = 0, rels = 0;
      for (const g of group) {
        const it = g.item;
        if (!it) continue;
        let c;
        if (it.rel) {
          const rit = normRelItem(it);
          if (!rit) continue;
          c = ensureRelCat(base);
          c.items = c.items || [];
          if (c.items.some((x) => x && x.id === rit.id)) continue;
          c.items.push(JSON.parse(JSON.stringify(rit)));
          rels++;
          continue;
        }
        c = findCat(base, g.catId) || (base.cats || []).find((x) => x.name === String(g.catName || '').trim());
        if (!c) continue;
        const nit = normItem(it, String(c.name || g.catName || '').trim());
        if (!nit) continue;
        c.items = c.items || [];
        if (c.items.some((x) => x && x.id === nit.id)) continue;
        const at = Math.max(0, Math.min(Number(g.idx) || 0, c.items.length));
        c.items.splice(at, 0, nit);
        added++;
      }
      writeTrash(rest);
      if (!added && !rels) return { ok: false, msg: '这些条目已经在设定里了，无需恢复。' };
      writeBase(base);
      inject(); rerender();
      return { ok: true, msg: '已恢复这一组共 ' + (added + rels) + ' 条' + (rels ? '（其中关系 ' + rels + ' 条）' : '') + '。' };
    }

    if (rec.kind === 'item') {
      if (rec.item && rec.item.rel) {
        const rit = normRelItem(rec.item);
        if (!rit) return { ok: false, msg: '这条记录已损坏，无法恢复。' };
        const rc = ensureRelCat(base);
        if (!rc.items.some((x) => x && x.id === rit.id)) rc.items.push(rit);
        writeBase(base);
        list.splice(Number(i), 1);
        writeTrash(list);
        inject(); rerender();
        return { ok: true, msg: '已恢复 1 条关系。' };
      }
      const it = normItem(rec.item, String(rec.catName || '').trim());
      if (!it) return { ok: false, msg: '这条记录已损坏，无法恢复。' };
      let c = findCat(base, rec.catId) ||
              (base.cats || []).find((x) => x.name === String(rec.catName || '').trim());
      if (!c) return { ok: false, msg: '原分类已不在（分类固定为 8 类），无法恢复。' };
      c.items = c.items || [];
      if (c.items.some((x) => x && x.id === it.id)) return { ok: false, msg: '这一条已经在分类里了，无需恢复。' };
      const at = Math.max(0, Math.min(Number(rec.idx) || 0, c.items.length));
      c.items.splice(at, 0, it);
      msg = '已恢复「' + c.name + '」里的 1 条。';
    } else {
      return { ok: false, msg: '不认识的删除记录。' };
    }

    writeBase(base);
    list.splice(Number(i), 1);
    writeTrash(list);
    inject(); rerender();
    return { ok: true, msg: msg };
  }

  // 始终返回**当前**聊天的元数据对象。
  // 注意：不能缓存这个对象——ST 可能在任意时刻用 updateChatMetadata() 换掉整个引用。
  function meta() {
    const c = ctx();
    if (!c.chatMetadata) {
      // 极端兜底：context 里没有 chatMetadata（版本差异）→ 自建一个挂在 context 上，
      // 但更可靠的是走 updateChatMetadata，这里只在两者都缺时用。
      if (typeof c.updateChatMetadata === 'function') c.updateChatMetadata({});
      const c2 = ctx();
      if (c2.chatMetadata) return c2.chatMetadata;
      return {};
    }
    return c.chatMetadata;
  }
  /* ---------- 1.4 聊单元数据槽位（v1.6.4 整理；语义与逐个手写时完全一致）----------
   * 背景：pending / miss / hits / req / draft 五组 read/write 原是手抄的同构代码
   *（读：坏数据返回默认值、绝不抛异常；写：空值即删键 + 排队落盘），合计约 70 行。
   * 抽成工厂后，新增一个槽位只要 4 行。
   *
   * ⚠️ 三条必须守住的语义（它们属于业务、不属于 KV，所以由调用方传进来）：
   *   ① **默认值必须是"工厂函数"**，不能是同一个字面量对象 ——
   *      调用方会就地修改 readPending() 的返回值（`pend.items = ...`），
   *      共享同一个引用会互相污染（这是最容易在抽取时踩的一脚）。
   *   ② accept：结构不对的脏数据一律退回默认值，绝不让它进业务层。
   *   ③ isEmpty：每个槽对"空"的定义不同（items 空 / 无键 / text 空），空即删键，不留空壳。
   */
  function kvSlot(key, makeFallback, accept, isEmpty) {
    return {
      read() {
        try {
          const raw = meta()[key];
          if (!raw) return makeFallback();
          const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
          return (accept ? accept(o) : o) || makeFallback();
        } catch (e) { return makeFallback(); }
      },
      write(v) {
        const m = meta();
        if (isEmpty ? isEmpty(v) : v == null) delete m[key];
        else m[key] = JSON.stringify(v);
        schedulePersist();
      },
    };
  }

  function persist() {
    try {
      const c = ctx();
      // 首选 saveMetadata（= saveChatConditional，真正落盘）。
      // 若不可用，退到 saveMetadataDebounced；再退到 saveChat。
      if (typeof c.saveMetadata === 'function') {
        const p = c.saveMetadata();
        if (p && p.catch) p.catch((e) => warn('保存元数据失败', e));
        return;
      }
      if (typeof c.saveMetadataDebounced === 'function') { c.saveMetadataDebounced(); return; }
      if (typeof c.saveChat === 'function') {
        const p = c.saveChat();
        if (p && p.catch) p.catch((e) => warn('保存聊天失败', e));
        return;
      }
      warn('没有可用的保存接口，设定可能无法落盘。');
    } catch (e) { warn('保存元数据失败', e); }
  }

  // 自动落盘：每次改动后延迟 persist 一次，避免刷屏式的 saveMetadata 请求。
  // 这是**主通道**——用户不该为了保存而记得点按钮。手动按钮只是保险。
  let autosaveTimer = null;
  let autosavePending = false;
  let autosaveMetaRef = null;
  function schedulePersist() {
    autosavePending = true;
    try { autosaveMetaRef = meta(); } catch (e) { autosaveMetaRef = null; }
    try {
      if (autosaveTimer) clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => {
        autosaveTimer = null;
        if (!autosavePending) return;
        let sameChat = true;
        try { if (autosaveMetaRef && meta() !== autosaveMetaRef) sameChat = false; } catch (e) {}
        autosavePending = false;
        autosaveMetaRef = null;
        if (!sameChat) { warn('检测到已切换聊天，取消上一个聊天的延迟落盘（避免误写新聊天）。'); return; }
        persist();
      }, AUTOSAVE_DELAY);
    } catch (e) { autosavePending = false; autosaveMetaRef = null; persist(); }   // 定时器不可用（极端环境）→ 立即落盘，宁多勿漏
  }
  // 真正落盘一次（若还有待落盘的改动）。用于关面板 / 切后台 / 卸载这些"必须结算"的时刻。
  function flushPersist() {
    try {
      if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
      if (autosavePending) {
        let sameChat = true;
        try { if (autosaveMetaRef && meta() !== autosaveMetaRef) sameChat = false; } catch (e) {}
        autosavePending = false;
        autosaveMetaRef = null;
        if (!sameChat) return false;
        persist();
        return true;
      }
    } catch (e) { warn('结账落盘失败', e); }
    return false;
  }
  // 手动保存（保险阀）：改动其实已自动落盘，这里只是让用户能主动确认一次。
  function saveNow() {
    try {
      const raw = meta()[KEY];
      if (typeof raw !== 'string' || !raw) {
        warn('保存失败：当前聊天元数据里没有 ' + KEY + '。');
        toast('warning', '没找到要保存的设定（可能还没写入过）。');
        return false;
      }
      flushPersist();      // 先结清待写的
      persist();           // 再无条件落一次盘，确保用户点这一下真的写进去了
      const n = countItems(readBase());
      log('手动保存：' + KEY + ' 长度 =', raw.length, '｜设定 =', n, '条');
      toast('success', `已保存到聊天文件（${n} 条设定）。`);
      return true;
    } catch (e) {
      warn('手动保存失败', e);
      toast('error', '保存失败：' + e.message);
      return false;
    }
  }

  /* v6.17.0：机构 vs 地理防误建 —— 按标题猜测势力组织二级类型（默认「其他」） */
  function guessOrgSubByTitle(title) {
    const t = String(title || '').trim();
    if (!t) return '其他';
    if (/(学校|中学|小学|高中|初中|大学|学院|学堂|书院|职校|幼儿园)$/.test(t)) return '学校';
    if (/(医院|诊所|卫生院|医馆|疗养院|药房)$/.test(t)) return '医院';
    if (/(警局|警察局|派出所|公安局|消防局|消防队|法院|检察院|市政厅|政府|衙门|署|局)$/.test(t)) return '政府机构';
    if (/(军|军队|军团|营|团|旅|师|卫队|骑士团|守备队)$/.test(t)) return '军队';
    if (/(公司|集团|企业|商行|商会|银行|工厂|厂|事务所|工作室|酒店|商场|超市)$/.test(t)) return '公司';
    if (/(教会|教堂|神殿|寺庙|道观|教廷|修道院)$/.test(t)) return '教会';
    if (/(宗门|帮派|门派|帮|派|宗|教|阁|楼|谷|殿|堂)$/.test(t)) return '宗门帮派';
    if (/(家族|世家|氏族)$/.test(t)) return '家族';
    if (/(基金会)$/.test(t)) return '基金会';
    if (/(俱乐部|社团)$/.test(t)) return '俱乐部';
    if (/(协会|联盟|公会|学会|研究所|研究院|实验室)$/.test(t)) return '协会';
    if (/(帝国|王国|共和国|联邦|公国|王朝)$/.test(t)) return '国家';
    return '其他';
  }

  /* v6.17.0：将误建在「地理环境」的机构条目无损迁移到「势力组织」
   * opts: { sub?, dry? } */
  function migrateGeoToOrg(base, itemId, opts) {
    opts = opts || {};
    if (!base || !Array.isArray(base.cats)) return { ok: false, why: '设定库无效' };
    if (typeof isCatOff === 'function' && isCatOff('势力组织')) return { ok: false, why: '「势力组织」分类已停用，请先启用' };
    const loc = findItemById(base, itemId);
    if (!loc || !loc.item) return { ok: false, why: '条目不存在' };
    if (loc.cat !== '地理环境') return { ok: false, why: '该条目不在「地理环境」分类中' };
    const it = loc.item;
    if (it.rel || it.player) return { ok: false, why: '不能迁移关系或玩家条目' };
    if (it.lock === true) return { ok: false, why: '条目已锁定，请先解锁再迁移' };
    const title = String(it.title || '').trim();
    const geoCat = base.cats.find((c) => c && c.name === '地理环境');
    let orgCat = base.cats.find((c) => c && c.name === '势力组织');
    if (!orgCat) {
      orgCat = { id: newId('cat|势力组织'), name: '势力组织', items: [] };
      base.cats.push(orgCat);
    }
    const dup = (orgCat.items || []).find((x) => x && !x.rel && String(x.title || '').trim() === title);
    if (dup) return { ok: false, why: '势力组织下已存在同名条目「' + title + '」，请用合并功能处理' };

    const oldParentId = String(it.parent || '');
    const oldPosText = String((it.fields && it.fields['位置']) || '').trim();
    let intro = String((it.fields && it.fields['介绍']) || '').trim() || '不详';
    const validParent = oldParentId
      ? ((geoCat && geoCat.items) || []).find((x) => x && !x.rel && x.id === oldParentId && x.id !== it.id)
      : null;

    // 1. 地理子节点上提，避免悬空 parent
    let liftedChildren = 0;
    for (const ch of ((geoCat && geoCat.items) || [])) {
      if (!ch || ch.rel || ch.id === it.id) continue;
      if (String(ch.parent || '') === it.id) {
        if (validParent) ch.parent = validParent.id;
        else delete ch.parent;
        liftedChildren++;
      }
    }

    // 2. 迁移本体（保留 id / title / trigger / sticky / follow / on / orgLock）
    const geoIdx = geoCat.items.indexOf(it);
    if (geoIdx >= 0) geoCat.items.splice(geoIdx, 1);
    delete it.parent;
    const sub = String(opts.sub || '').trim() || guessOrgSubByTitle(title);
    it.sub = sub;
    if (!validParent && oldPosText && intro.indexOf(oldPosText) < 0) {
      intro += '（位置：' + oldPosText + '）';
    }
    it.fields = { '介绍': intro };
    orgCat.items.push(it);

    // 3. 校验已有关系边：仍合法保留，不再合法移入回收站（可撤销/恢复）
    const relCat = base.cats.find((c) => c && c.name === REL_CAT_NAME);
    let droppedRels = 0;
    if (relCat && Array.isArray(relCat.items)) {
      for (let i = relCat.items.length - 1; i >= 0; i--) {
        const e = relCat.items[i];
        if (!e || !e.rel) continue;
        if (e.rel.a !== it.id && e.rel.b !== it.id) continue;
        const la = findItemById(base, e.rel.a);
        const lb = findItemById(base, e.rel.b);
        if (!la || !lb || !relEndsOk(e.rel.kind, la, lb)) {
          relCat.items.splice(i, 1);
          droppedRels++;
          if (!opts.dry) {
            try {
              pushTrash({ at: Date.now(), kind: 'item', catId: relCat.id, catName: relCat.name, idx: i, item: JSON.parse(JSON.stringify(e)) });
            } catch (err) {}
          }
        }
      }
    }

    // 4. 原有效上级自动升格为「位置」关系边
    let promotedPlace = false;
    if (validParent && typeof relUpsert === 'function') {
      const rp = relUpsert(base, 'place', it.id, validParent.id, oldPosText, '', { dry: true, noFx: true });
      promotedPlace = !!(rp && rp.ok);
    }

    return {
      ok: true,
      id: it.id,
      title,
      sub,
      liftedChildren,
      droppedRels,
      promotedPlace,
      keptPosInIntro: !validParent && !!oldPosText,
    };
  }

