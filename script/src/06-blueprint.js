  /* ============================================================
   * v7.0.0：长篇剧情蓝图、伏笔记忆与分卷归档引擎（独立模块）
   * ------------------------------------------------------------
   * 设计原则：
   *   1. 存储槽 sjda_blueprint（按聊天隔离 kvSlot），零倒计时、零每轮递增、零自动跳幕。
   *   2. 幕后真相（premise.secret / node.secret / foreshadow.secret）物理隔离：
   *      bpInjectBlock() 永不读取这些字段，仅作者面板与副 API 编剧模式可见。
   *   3. 按需软注入：仅注入当前活跃幕触发/钉选的 ≤2 条节点、≤2 条伏笔、≤1 条归档卷（含钉选 ≤2）。
   *   4. 副 API 每轮 <story_edit> 仅做已发生事实核销（@ 节点 / @ 伏笔），绑定 floorLog 随删楼/重跑回退。
   *   5. 剧情页顶栏使用独立 .sjda-bpbox 容器（绝不使用 .sjda-pfcard）。
   * ============================================================ */
  const BP_KEY = 'sjda_blueprint';
  const BP_MAX_ACTS = 12;
  const BP_MAX_NODES = 16;
  const BP_MAX_FORESHADOWS = 40;
  const BP_MAX_VOLUMES = 12;
  const BP_LOG_MAX = 40;
  const BP_INJECT_MAX_NODES = 2;
  const BP_INJECT_MAX_FS = 2;
  const BP_INJECT_MAX_VOL = 1;
  const BP_INJECT_MAX_VOL_PIN = 2;

  const BP_ACT_STATUS = ['planned', 'active', 'done'];
  const BP_NODE_STATUS = ['pending', 'active', 'done', 'skipped'];
  const BP_FS_STATUS = ['unplanted', 'planted', 'resolved', 'dropped'];

  const BP_ACT_LABEL = { planned: '筹备', active: '进行中', done: '已完结' };
  const BP_NODE_LABEL = { pending: '待触发', active: '进行中', done: '已达成', skipped: '已略过' };
  const BP_FS_LABEL = { unplanted: '未埋设', planted: '已埋待收', resolved: '已回收', dropped: '已放弃' };

  function bpNewId(prefix) {
    return (prefix || 'bp') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }
  function bpSplitList(raw, maxN) {
    const arr = Array.isArray(raw)
      ? raw
      : String(raw == null ? '' : raw).split(/[,，、;；]/);
    const out = [];
    const seen = new Set();
    for (const x of arr) {
      const s = String(x == null ? '' : x).trim().slice(0, 24);
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
      if (out.length >= (maxN || 8)) break;
    }
    return out;
  }
  function bpNormBool(v, defVal) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (/^(1|true|yes|on|是|开|启用|钉选)$/.test(s)) return true;
      if (/^(0|false|no|off|否|关|停用|取消)$/.test(s)) return false;
    }
    return defVal;
  }
  function bpNormActStatus(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'active' || /^(进行中|当前|活跃|开启)$/.test(s)) return 'active';
    if (s === 'done' || /^(已完结|完结|完成|结束|收束)$/.test(s)) return 'done';
    return 'planned';
  }
  function bpNormNodeStatus(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'active' || /^(进行中|推进|推进中|已触发|活跃)$/.test(s)) return 'active';
    if (s === 'done' || /^(已达成|达成|完成|已完成)$/.test(s)) return 'done';
    if (s === 'skipped' || /^(已略过|略过|跳过|放弃)$/.test(s)) return 'skipped';
    return 'pending';
  }
  function bpNormFsStatus(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'planted' || /^(已埋设|埋设|已埋|已埋待收|埋下)$/.test(s)) return 'planted';
    if (s === 'resolved' || /^(已回收|回收|已收|揭晓|已揭晓|兑现)$/.test(s)) return 'resolved';
    if (s === 'dropped' || /^(已放弃|放弃|作废|废弃)$/.test(s)) return 'dropped';
    return 'unplanted';
  }
  function bpNormNode(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 50);
    if (!title) return null;
    return {
      id: String(src.id || bpNewId('nd')).slice(0, 48),
      title,
      status: BP_NODE_STATUS.indexOf(src.status) >= 0 ? src.status : bpNormNodeStatus(src.status),
      trigger: bpSplitList(src.trigger, 8),
      onstage: String(src.onstage == null ? '' : src.onstage).trim().slice(0, 200),
      secret: String(src.secret == null ? '' : src.secret).trim().slice(0, 240),
      progress: String(src.progress == null ? '' : src.progress).trim().slice(0, 160),
      pin: !!src.pin,
      doneFloor: String(src.doneFloor == null ? '' : src.doneFloor).trim().slice(0, 16),
      doneMkey: String(src.doneMkey == null ? '' : src.doneMkey).trim().slice(0, 64),
    };
  }
  function bpNormAct(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 60);
    if (!title) return null;
    const rawNodes = Array.isArray(src.nodes) ? src.nodes : [];
    const nodes = [];
    for (const rn of rawNodes) {
      const nd = bpNormNode(rn);
      if (nd) nodes.push(nd);
      if (nodes.length >= BP_MAX_NODES) break;
    }
    return {
      id: String(src.id || bpNewId('act')).slice(0, 48),
      title,
      goal: String(src.goal == null ? '' : src.goal).trim().slice(0, 200),
      status: BP_ACT_STATUS.indexOf(src.status) >= 0 ? src.status : bpNormActStatus(src.status),
      nodes,
    };
  }
  function bpNormFs(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 50);
    if (!title) return null;
    return {
      id: String(src.id || bpNewId('fs')).slice(0, 48),
      title,
      detail: String(src.detail == null ? '' : src.detail).trim().slice(0, 200),
      secret: String(src.secret == null ? '' : src.secret).trim().slice(0, 200),
      trigger: bpSplitList(src.trigger, 8),
      status: BP_FS_STATUS.indexOf(src.status) >= 0 ? src.status : bpNormFsStatus(src.status),
      pin: !!src.pin,
      plantFloor: String(src.plantFloor == null ? '' : src.plantFloor).trim().slice(0, 16),
      plantMkey: String(src.plantMkey == null ? '' : src.plantMkey).trim().slice(0, 64),
      resolveFloor: String(src.resolveFloor == null ? '' : src.resolveFloor).trim().slice(0, 16),
      resolveMkey: String(src.resolveMkey == null ? '' : src.resolveMkey).trim().slice(0, 64),
    };
  }
  function bpNormVol(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 60);
    const summary = String(src.summary == null ? '' : src.summary).trim().slice(0, 500);
    if (!title && !summary) return null;
    return {
      id: String(src.id || bpNewId('vol')).slice(0, 48),
      title: title || '未命名卷',
      actId: String(src.actId == null ? '' : src.actId).trim().slice(0, 48),
      fromFloor: String(src.fromFloor == null ? '' : src.fromFloor).trim().slice(0, 16),
      toFloor: String(src.toFloor == null ? '' : src.toFloor).trim().slice(0, 16),
      summary,
      keywords: bpSplitList(src.keywords, 10),
      pin: !!src.pin,
      at: Number(src.at) || 0,
    };
  }
  function bpEmpty() {
    return {
      v: 1,
      enabled: true,
      premise: { idea: '', outline: '', tone: '', secret: '' },
      activeActId: '',
      acts: [],
      foreshadows: [],
      volumes: [],
      floorLog: [],
    };
  }
  function bpNorm(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const pSrc = (src.premise && typeof src.premise === 'object') ? src.premise : {};
    const premise = {
      idea: String(pSrc.idea == null ? '' : pSrc.idea).trim().slice(0, 500),
      outline: String(pSrc.outline == null ? '' : pSrc.outline).trim().slice(0, 800),
      tone: String(pSrc.tone == null ? '' : pSrc.tone).trim().slice(0, 120),
      secret: String(pSrc.secret == null ? '' : pSrc.secret).trim().slice(0, 600),
    };
    const acts = [];
    for (const ra of (Array.isArray(src.acts) ? src.acts : [])) {
      const a = bpNormAct(ra);
      if (a) acts.push(a);
      if (acts.length >= BP_MAX_ACTS) break;
    }
    const foreshadows = [];
    for (const rf of (Array.isArray(src.foreshadows) ? src.foreshadows : [])) {
      const f = bpNormFs(rf);
      if (f) foreshadows.push(f);
      if (foreshadows.length >= BP_MAX_FORESHADOWS) break;
    }
    const volumes = [];
    for (const rv of (Array.isArray(src.volumes) ? src.volumes : [])) {
      const v = bpNormVol(rv);
      if (v) volumes.push(v);
      if (volumes.length >= BP_MAX_VOLUMES) break;
    }
    const floorLog = [];
    for (const rl of (Array.isArray(src.floorLog) ? src.floorLog : []).slice(-BP_LOG_MAX)) {
      if (!rl || typeof rl !== 'object' || !rl.mkey || !rl.targetId) continue;
      if (rl.kind !== 'node' && rl.kind !== 'foreshadow') continue;
      floorLog.push({
        mkey: String(rl.mkey).slice(0, 64),
        floor: String(rl.floor == null ? '' : rl.floor).slice(0, 16),
        kind: rl.kind,
        targetId: String(rl.targetId).slice(0, 48),
        prev: (rl.prev && typeof rl.prev === 'object') ? JSON.parse(JSON.stringify(rl.prev)) : {},
        at: Number(rl.at) || 0,
      });
    }
    let activeActId = String(src.activeActId == null ? '' : src.activeActId).trim().slice(0, 48);
    if (activeActId && !acts.some((a) => a.id === activeActId && a.status !== 'done')) {
      const fb = acts.find((a) => a.status !== 'done');
      activeActId = fb ? fb.id : '';
    } else if (!activeActId) {
      const fb = acts.find((a) => a.status !== 'done');
      if (fb) activeActId = fb.id;
    }
    return {
      v: 1,
      enabled: src.enabled !== false,
      premise,
      activeActId,
      acts,
      foreshadows,
      volumes,
      floorLog,
    };
  }
  function bpIsEmpty(o) {
    if (!o || typeof o !== 'object') return true;
    const p = o.premise || {};
    const hasP = !!(String(p.idea || '').trim() || String(p.outline || '').trim() || String(p.tone || '').trim() || String(p.secret || '').trim());
    return !hasP
      && o.enabled !== false
      && (!Array.isArray(o.acts) || o.acts.length === 0)
      && (!Array.isArray(o.foreshadows) || o.foreshadows.length === 0)
      && (!Array.isArray(o.volumes) || o.volumes.length === 0)
      && (!Array.isArray(o.floorLog) || o.floorLog.length === 0);
  }
  const bpSlot = kvSlot(BP_KEY, bpEmpty, bpNorm, bpIsEmpty);
  function readBlueprint() { return bpNorm(bpSlot.read()); }
  function writeBlueprint(bp) {
    const n = bpNorm(bp);
    bpSlot.write(n);
    return n;
  }
  function bpStable(bp) {
    const n = bpNorm(bp);
    return JSON.stringify({
      enabled: n.enabled,
      premise: n.premise,
      activeActId: n.activeActId,
      acts: n.acts,
      foreshadows: n.foreshadows,
      volumes: n.volumes,
    });
  }
  function bpActiveAct(bp) {
    const n = bp || readBlueprint();
    if (!n || !Array.isArray(n.acts) || !n.acts.length) return null;
    if (n.activeActId) {
      const hit = n.acts.find((a) => a.id === n.activeActId && a.status !== 'done');
      if (hit) return hit;
    }
    return n.acts.find((a) => a.status !== 'done') || null;
  }
  function bpMatchTriggers(triggers, hay) {
    if (!Array.isArray(triggers) || !triggers.length || !hay) return false;
    const low = String(hay).toLowerCase();
    for (const tr of triggers) {
      const s = String(tr || '').trim().toLowerCase();
      if (s && low.indexOf(s) >= 0) return true;
    }
    return false;
  }

  /* ---- 主 AI 按需软注入（物理隔离一切 secret 字段） ---- */
  function bpPlayerDisplayName() {
    try {
      const pl = playerOf(readBase());
      const t = pl ? String(pl.title || '').trim() : '';
      if (t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME) return t;
    } catch (e) {}
    return '<user>';
  }
  function bpInjectBlock(base) {
    if (isLegacyChat()) return '';
    const bp = readBlueprint();
    if (!bp.enabled) return '';
    const full = base || readBase();
    const st = readStory();
    const sc = st && st.scene ? st.scene : {};
    const partsHay = [];
    try { partsHay.push(scanTexts().join('\n')); } catch (e) {}
    if (sc.place) partsHay.push(String(sc.place));
    if (sc.note) partsHay.push(String(sc.note));
    try {
      const names = storySceneNames(full, sc.present);
      if (names && names.length) partsHay.push(names.join(' '));
    } catch (e) {}
    const hay = partsHay.join('\n');

    const act = bpActiveAct(bp);
    const pickNodes = [];
    if (act && Array.isArray(act.nodes)) {
      const cands = act.nodes.filter((nd) => nd.status === 'pending' || nd.status === 'active');
      for (const nd of cands) {
        if (nd.pin) pickNodes.push(nd);
        if (pickNodes.length >= BP_INJECT_MAX_NODES) break;
      }
      if (pickNodes.length < BP_INJECT_MAX_NODES) {
        for (const nd of cands) {
          if (nd.pin) continue;
          if (bpMatchTriggers(nd.trigger, hay)) pickNodes.push(nd);
          if (pickNodes.length >= BP_INJECT_MAX_NODES) break;
        }
      }
    }

    const pickFs = [];
    const fsCands = (bp.foreshadows || []).filter((fs) => fs.status === 'planted' || (fs.status === 'unplanted' && fs.pin));
    for (const fs of fsCands) {
      if (fs.pin) pickFs.push(fs);
      if (pickFs.length >= BP_INJECT_MAX_FS) break;
    }
    if (pickFs.length < BP_INJECT_MAX_FS) {
      for (const fs of fsCands) {
        if (fs.pin) continue;
        if (bpMatchTriggers(fs.trigger, hay)) pickFs.push(fs);
        if (pickFs.length >= BP_INJECT_MAX_FS) break;
      }
    }

    const pickVols = [];
    const vols = bp.volumes || [];
    for (const vol of vols) {
      if (vol.pin) pickVols.push(vol);
      if (pickVols.length >= BP_INJECT_MAX_VOL_PIN) break;
    }
    if (pickVols.length < BP_INJECT_MAX_VOL) {
      for (const vol of vols) {
        if (vol.pin) continue;
        if (bpMatchTriggers(vol.keywords, hay)) pickVols.push(vol);
        if (pickVols.length >= BP_INJECT_MAX_VOL) break;
      }
    }

    const showActGoal = !!(act && (pickNodes.length > 0 || (act.status === 'active' && act.goal)));
    if (!showActGoal && !pickNodes.length && !pickFs.length && !pickVols.length) return '';

    const pName = bpPlayerDisplayName();
    const mode = readPlayMode();
    const tail = mode === 'observer'
      ? '可由角色按性格与处境自然流露线索或顺势接触，但仍不得快进时间或替 ' + pName + ' 做不可逆重大抉择。）'
      : (mode === 'god'
        ? '可将以下节点与伏笔作为群像叙事的潜在线索，在场景契合时自然铺陈，时间仍须随当下情节连续推进。）'
        : '严禁替 ' + pName + ' 做决定或强推主线；一切线索只在 ' + pName + ' 主动探索或场景自然触及时顺势浮现。）');

    const lines = [
      '【长篇蓝图 · 软背景】',
      '（以下仅为长篇软背景、相关伏笔与历史卷备忘，不是本轮必须完成的任务，场景没有自然契机可完全忽略。严禁为了引出节点或回收伏笔而强行跳时间、凭空切场、瞬移不在场角色或提前揭晓未到来的转折。' + tail,
    ];
    if (bp.premise && bp.premise.tone) lines.push('基调：' + bp.premise.tone);
    if (showActGoal && act) {
      lines.push('当前篇章：' + act.title + (act.goal ? ('｜' + act.goal) : ''));
    }
    for (const nd of pickNodes) {
      const segs = [nd.title + '（' + (BP_NODE_LABEL[nd.status] || nd.status) + '）'];
      if (nd.onstage) segs.push(nd.onstage);
      if (nd.progress) segs.push('已发生：' + nd.progress);
      lines.push('- [节点] ' + segs.join('｜'));
    }
    for (const fs of pickFs) {
      const segs = [fs.title + '（' + (BP_FS_LABEL[fs.status] || fs.status) + '）'];
      if (fs.detail) segs.push(fs.detail);
      lines.push('- [伏笔] ' + segs.join('｜'));
    }
    for (const vol of pickVols) {
      const rng = (vol.fromFloor || vol.toFloor) ? ('（第 ' + (vol.fromFloor || '?') + '–' + (vol.toFloor || '?') + ' 楼）') : '';
      lines.push('- [归档卷] ' + vol.title + rng + '：' + vol.summary);
    }
    if (storyNextText()) {
      lines.push('（本轮以【下一步剧情】为准，以上蓝图仅作背景参考。）');
    }
    return '\n\n' + lines.join('\n');
  }

  /* ---- 副 API 每轮事实核销与 floorLog 回退 ---- */
  function bpAtParse(raw) {
    const line = String(raw == null ? '' : raw).trim();
    const m = line.match(/^[@＠]\s*(.*)$/);
    if (!m) return null;
    const parts = String(m[1] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim()).filter((x, i) => i === 0 || x !== '');
    const kind = parts.shift() || '';
    if (kind === '节点') {
      const title = String(parts.shift() || '').trim();
      if (!title) return null;
      let status = '', progress = '';
      for (const p of parts) {
        const kv = weKV(p);
        if (!kv) {
          if (!progress) progress = p;
          continue;
        }
        const k = kv.k.replace(/\s+/g, '');
        if (/^(状态|status)$/.test(k)) status = bpNormNodeStatus(kv.v);
        else if (/^(进展|说明|事实|progress|note)$/.test(k)) progress = kv.v.slice(0, 160);
      }
      if (!status && !progress) return null;
      return { kind: 'node', title, status, progress, raw: line };
    }
    if (kind === '伏笔') {
      const title = String(parts.shift() || '').trim();
      if (!title) return null;
      let status = '', detail = '';
      for (const p of parts) {
        const kv = weKV(p);
        if (!kv) {
          if (!detail) detail = p;
          continue;
        }
        const k = kv.k.replace(/\s+/g, '');
        if (/^(状态|status)$/.test(k)) status = bpNormFsStatus(kv.v);
        else if (/^(说明|内容|进展|detail|note)$/.test(k)) detail = kv.v.slice(0, 200);
      }
      if (!status && !detail) return null;
      return { kind: 'foreshadow', title, status, detail, raw: line };
    }
    return null;
  }
  function bpFindNodeByTitle(bp, title) {
    const t = String(title || '').trim();
    if (!t) return null;
    const act = bpActiveAct(bp);
    if (act) {
      const hit = (act.nodes || []).find((n) => n.title === t);
      if (hit) return { act, node: hit };
    }
    for (const a of (bp.acts || [])) {
      if (a.status === 'done') continue;
      if (act && a.id === act.id) continue;
      const hit = (a.nodes || []).find((n) => n.title === t);
      if (hit) return { act: a, node: hit };
    }
    return null;
  }
  function bpFindFsByTitle(bp, title) {
    const t = String(title || '').trim();
    if (!t) return null;
    return (bp.foreshadows || []).find((f) => f.title === t) || null;
  }
  function bpApplyAt(raw, layer) {
    const pp = bpAtParse(raw);
    if (!pp) return { applied: false, why: '无法解析 @ 节点 / @ 伏笔' };
    const bp = readBlueprint();
    const mkey = (layer && layer.mkey) ? String(layer.mkey) : '';
    const floor = (layer && layer.floor != null) ? String(layer.floor) : '';

    if (pp.kind === 'node') {
      const hit = bpFindNodeByTitle(bp, pp.title);
      if (!hit) return { applied: false, why: '未找到匹配的蓝图节点「' + pp.title + '」（核销不自动新建）' };
      const nd = hit.node;
      const nextStatus = pp.status || nd.status;
      const nextProg = pp.progress ? pp.progress : nd.progress;
      if (nextStatus === nd.status && nextProg === nd.progress) {
        return { applied: false, why: '状态无变化（忽略重复核销）' };
      }
      if (mkey && !bp.floorLog.some((x) => x.mkey === mkey && x.kind === 'node' && x.targetId === nd.id)) {
        bp.floorLog.push({
          mkey,
          floor,
          kind: 'node',
          targetId: nd.id,
          prev: { status: nd.status, progress: nd.progress, doneFloor: nd.doneFloor, doneMkey: nd.doneMkey },
          at: Date.now(),
        });
        if (bp.floorLog.length > BP_LOG_MAX) bp.floorLog = bp.floorLog.slice(-BP_LOG_MAX);
      }
      nd.status = nextStatus;
      nd.progress = nextProg;
      if (nextStatus === 'done') {
        if (floor) nd.doneFloor = floor;
        if (mkey) nd.doneMkey = mkey;
      }
      writeBlueprint(bp);
      return {
        applied: true,
        kind: 'node',
        brief: '节点「' + nd.title + '」→ ' + (BP_NODE_LABEL[nd.status] || nd.status) + (pp.progress ? ('（' + pp.progress.slice(0, 24) + '）') : ''),
      };
    }

    if (pp.kind === 'foreshadow') {
      const fs = bpFindFsByTitle(bp, pp.title);
      if (!fs) return { applied: false, why: '未找到匹配的伏笔「' + pp.title + '」（核销不自动新建）' };
      const nextStatus = pp.status || fs.status;
      const nextDetail = pp.detail ? pp.detail : fs.detail;
      if (nextStatus === fs.status && nextDetail === fs.detail) {
        return { applied: false, why: '状态无变化（忽略重复核销）' };
      }
      if (mkey && !bp.floorLog.some((x) => x.mkey === mkey && x.kind === 'foreshadow' && x.targetId === fs.id)) {
        bp.floorLog.push({
          mkey,
          floor,
          kind: 'foreshadow',
          targetId: fs.id,
          prev: {
            status: fs.status,
            detail: fs.detail,
            plantFloor: fs.plantFloor,
            plantMkey: fs.plantMkey,
            resolveFloor: fs.resolveFloor,
            resolveMkey: fs.resolveMkey,
          },
          at: Date.now(),
        });
        if (bp.floorLog.length > BP_LOG_MAX) bp.floorLog = bp.floorLog.slice(-BP_LOG_MAX);
      }
      fs.status = nextStatus;
      fs.detail = nextDetail;
      if (nextStatus === 'planted' && !fs.plantFloor) {
        if (floor) fs.plantFloor = floor;
        if (mkey) fs.plantMkey = mkey;
      }
      if (nextStatus === 'resolved') {
        if (floor) fs.resolveFloor = floor;
        if (mkey) fs.resolveMkey = mkey;
      }
      writeBlueprint(bp);
      return {
        applied: true,
        kind: 'foreshadow',
        brief: '伏笔「' + fs.title + '」→ ' + (BP_FS_LABEL[fs.status] || fs.status),
      };
    }
    return { applied: false, why: '不支持的核销类型' };
  }
  function bpRollbackLogEntries(bp, isHit) {
    const log = Array.isArray(bp.floorLog) ? bp.floorLog : [];
    let ch = false;
    for (let i = log.length - 1; i >= 0; i--) {
      const en = log[i];
      if (!en || !isHit(en)) continue;
      if (en.kind === 'node') {
        for (const a of (bp.acts || [])) {
          const nd = (a.nodes || []).find((n) => n.id === en.targetId);
          if (nd && en.prev) {
            if (en.prev.status != null) nd.status = en.prev.status;
            if (en.prev.progress != null) nd.progress = en.prev.progress;
            if (en.prev.doneFloor != null) nd.doneFloor = en.prev.doneFloor;
            if (en.prev.doneMkey != null) nd.doneMkey = en.prev.doneMkey;
            ch = true;
            break;
          }
        }
      } else if (en.kind === 'foreshadow') {
        const fs = (bp.foreshadows || []).find((f) => f.id === en.targetId);
        if (fs && en.prev) {
          if (en.prev.status != null) fs.status = en.prev.status;
          if (en.prev.detail != null) fs.detail = en.prev.detail;
          if (en.prev.plantFloor != null) fs.plantFloor = en.prev.plantFloor;
          if (en.prev.plantMkey != null) fs.plantMkey = en.prev.plantMkey;
          if (en.prev.resolveFloor != null) fs.resolveFloor = en.prev.resolveFloor;
          if (en.prev.resolveMkey != null) fs.resolveMkey = en.prev.resolveMkey;
          ch = true;
        }
      }
      log.splice(i, 1);
      ch = true;
    }
    bp.floorLog = log;
    return ch;
  }
  function bpDropFloorKeys(keys) {
    const kill = {};
    for (const k of (Array.isArray(keys) ? keys : [keys])) if (k) kill[String(k)] = 1;
    if (!Object.keys(kill).length) return 0;
    const bp = readBlueprint();
    if (!bp.floorLog.length) return 0;
    const before = bp.floorLog.length;
    const ch = bpRollbackLogEntries(bp, (en) => !!kill[String(en.mkey || '')]);
    if (ch) writeBlueprint(bp);
    return before - bp.floorLog.length;
  }
  function bpPruneDeadFloors() {
    const bp = readBlueprint();
    if (!bp.floorLog.length) return 0;
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const alive = {};
    for (const m of arr) if (m && !m.is_user) alive[weKey(m)] = 1;
    const before = bp.floorLog.length;
    const ch = bpRollbackLogEntries(bp, (en) => !!en.mkey && !alive[String(en.mkey)]);
    if (ch) writeBlueprint(bp);
    return before - bp.floorLog.length;
  }
  function bpMgrVerifyContextText() {
    const bp = readBlueprint();
    const act = bpActiveAct(bp);
    const nodes = act ? (act.nodes || []).filter((n) => n.status === 'pending' || n.status === 'active') : [];
    const fsList = (bp.foreshadows || []).filter((f) => f.status === 'unplanted' || f.status === 'planted');
    if (!nodes.length && !fsList.length) return '';
    const lines = [];
    if (nodes.length && act) {
      lines.push('待核销节点（当前幕：' + act.title + '）：');
      for (const n of nodes.slice(0, 12)) {
        lines.push('- 节点｜' + n.title + '｜' + (BP_NODE_LABEL[n.status] || n.status) + (n.onstage ? ('｜' + n.onstage) : '') + (n.progress ? ('｜进展:' + n.progress) : ''));
      }
    }
    if (fsList.length) {
      lines.push('待核销伏笔：');
      for (const f of fsList.slice(0, 16)) {
        lines.push('- 伏笔｜' + f.title + '｜' + (BP_FS_LABEL[f.status] || f.status) + (f.detail ? ('｜' + f.detail) : ''));
      }
    }
    return lines.join('\n');
  }

  /* ---- 编剧共创协议纯函数：<blueprint_edit> 与 <next_edit> ---- */
  function bpParseEditLine(raw) {
    const line = String(raw == null ? '' : raw).trim();
    if (!line) return null;
    const m = line.match(/^([+~\-＋～－])\s*(总纲|幕|节点|伏笔|归档)\s*[｜|丨∣¦│‖]\s*(.+)$/);
    if (!m) return null;
    const sym = (m[1] === '+' || m[1] === '＋') ? '+' : ((m[1] === '-' || m[1] === '－') ? '-' : '~');
    const target = m[2];
    const parts = String(m[3] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim()).filter(Boolean);
    if (!parts.length) return null;
    const fields = {};
    const free = [];
    for (const p of parts) {
      const kv = weKV(p);
      if (kv) {
        const k = kv.k.replace(/\s+/g, '');
        fields[k] = kv.v;
      } else {
        free.push(p);
      }
    }
    if (target === '总纲') {
      return { sym: '~', target: 'premise', fields, raw: line };
    }
    if (target === '幕') {
      const title = free[0] || fields['标题'] || fields['名称'] || '';
      if (!title) return null;
      return { sym, target: 'act', title, fields, raw: line };
    }
    if (target === '节点') {
      let actTitle = '', title = '';
      if (sym === '+' && free.length >= 2) { actTitle = free[0]; title = free[1]; }
      else { actTitle = fields['幕'] || ''; title = free[0] || fields['标题'] || fields['名称'] || ''; }
      if (!title) return null;
      return { sym, target: 'node', actTitle, title, fields, raw: line };
    }
    if (target === '伏笔') {
      const title = free[0] || fields['标题'] || fields['名称'] || '';
      if (!title) return null;
      return { sym, target: 'foreshadow', title, fields, raw: line };
    }
    if (target === '归档') {
      const title = free[0] || fields['标题'] || fields['名称'] || '';
      if (!title) return null;
      return { sym, target: 'volume', title, fields, raw: line };
    }
    return null;
  }
  function bpPremiseFieldMap(fields) {
    const out = {};
    if (fields['想法'] != null || fields['idea'] != null) out.idea = String(fields['想法'] != null ? fields['想法'] : fields['idea']).trim().slice(0, 500);
    if (fields['大纲'] != null || fields['outline'] != null) out.outline = String(fields['大纲'] != null ? fields['大纲'] : fields['outline']).trim().slice(0, 800);
    if (fields['基调'] != null || fields['tone'] != null) out.tone = String(fields['基调'] != null ? fields['基调'] : fields['tone']).trim().slice(0, 120);
    if (fields['真相'] != null || fields['secret'] != null) out.secret = String(fields['真相'] != null ? fields['真相'] : fields['secret']).trim().slice(0, 600);
    return out;
  }
  function bpFilterEditOp(op, perm, bp) {
    if (!op) return '无法解析蓝图编辑行';
    if (perm === 'read') return '当前处于「仅讨论」模式，已拦截蓝图提案';
    const b = bp || bpEmpty();
    if (perm === 'create') {
      if (op.target === 'premise') {
        const pm = bpPremiseFieldMap(op.fields || {});
        const cur = b.premise || {};
        const blockedKeys = Object.keys(pm).filter((k) => pm[k] && String(cur[k] || '').trim());
        const allowedKeys = Object.keys(pm).filter((k) => pm[k] && !String(cur[k] || '').trim());
        if (!allowedKeys.length && blockedKeys.length) {
          return '当前处于「创作草案」模式，总纲字段已有内容，禁止覆盖（请切至「编辑修订」）';
        }
        return '';
      }
      if (op.sym !== '+') {
        return '当前处于「创作草案」模式，仅允许新增蓝图条目，已拦截修改/删除';
      }
      if (op.target === 'act' && (b.acts || []).some((a) => a.title === op.title)) {
        return '幕「' + op.title + '」已存在，创作模式禁止同名覆盖';
      }
      if (op.target === 'node') {
        const targetAct = op.actTitle ? (b.acts || []).find((a) => a.title === op.actTitle) : bpActiveAct(b);
        if (targetAct && (targetAct.nodes || []).some((n) => n.title === op.title)) {
          return '节点「' + op.title + '」已存在，创作模式禁止同名覆盖';
        }
      }
      if (op.target === 'foreshadow' && (b.foreshadows || []).some((f) => f.title === op.title)) {
        return '伏笔「' + op.title + '」已存在，创作模式禁止同名覆盖';
      }
      if (op.target === 'volume' && (b.volumes || []).some((v) => v.title === op.title)) {
        return '归档卷「' + op.title + '」已存在，创作模式禁止同名覆盖';
      }
    }
    return '';
  }
  function bpApplyEditOps(bp, ops, perm) {
    const work = bpNorm(JSON.parse(JSON.stringify(bp || bpEmpty())));
    const beforeSig = bpStable(work);
    const statuses = [];
    const diffSummary = [];

    for (const op of (ops || [])) {
      const fWhy = bpFilterEditOp(op, perm, work);
      if (fWhy) {
        statuses.push({ op, ok: false, why: fWhy });
        continue;
      }
      const f = op.fields || {};
      if (op.target === 'premise') {
        const pm = bpPremiseFieldMap(f);
        const appliedLabels = [];
        const details = [];
        for (const [k, v] of Object.entries(pm)) {
          if (!v) continue;
          if (perm === 'create' && String(work.premise[k] || '').trim()) continue;
          if (work.premise[k] === v) continue;
          const oldV = String(work.premise[k] || '').trim();
          work.premise[k] = v;
          const lbl = k === 'secret' ? '真相 [幕后真相·不注入主AI]' : (k === 'idea' ? '想法' : (k === 'outline' ? '大纲' : '基调'));
          appliedLabels.push(lbl);
          details.push(lbl + '：' + (oldV ? oldV.slice(0, 60) : '空') + ' → ' + v.slice(0, 80));
        }
        if (!appliedLabels.length) {
          statuses.push({ op, ok: false, why: '总纲无实质改动' });
        } else {
          const msg = '更新总纲（' + appliedLabels.join(' / ') + '）';
          statuses.push({ op, ok: true, label: msg, details });
          diffSummary.push(msg + '；' + details.join('；'));
        }
        continue;
      }

      if (op.target === 'act') {
        if (op.sym === '+') {
          if (work.acts.length >= BP_MAX_ACTS) { statuses.push({ op, ok: false, why: '已达幕数上限 ' + BP_MAX_ACTS }); continue; }
          if (work.acts.some((a) => a.title === op.title)) { statuses.push({ op, ok: false, why: '幕「' + op.title + '」已存在' }); continue; }
          const a = bpNormAct({
            id: bpNewId('act'),
            title: op.title,
            goal: f['目标'] || f['goal'] || '',
            status: f['状态'] ? bpNormActStatus(f['状态']) : (work.acts.length === 0 ? 'active' : 'planned'),
            nodes: [],
          });
          work.acts.push(a);
          if (bpNormBool(f['当前'], false) || !work.activeActId) work.activeActId = a.id;
          const details = ['状态：' + (BP_ACT_LABEL[a.status] || a.status)];
          if (a.goal) details.push('目标：' + a.goal.slice(0, 80));
          const msg = '＋ 幕「' + a.title + '」' + (a.goal ? ('｜' + a.goal.slice(0, 32)) : '');
          statuses.push({ op, ok: true, label: msg, details });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          const a = work.acts.find((x) => x.title === op.title);
          if (!a) { statuses.push({ op, ok: false, why: '未找到幕「' + op.title + '」' }); continue; }
          const details = [];
          const prevTitle = a.title, prevGoal = a.goal, prevStatus = a.status, prevCur = work.activeActId === a.id;
          if (f['改名']) a.title = String(f['改名']).trim().slice(0, 60) || a.title;
          if (f['目标'] != null || f['goal'] != null) a.goal = String(f['目标'] != null ? f['目标'] : f['goal']).trim().slice(0, 200);
          if (f['状态'] != null || f['status'] != null) a.status = bpNormActStatus(f['状态'] != null ? f['状态'] : f['status']);
          if (bpNormBool(f['当前'], false)) work.activeActId = a.id;
          if (a.title !== prevTitle) details.push('标题：' + prevTitle + ' → ' + a.title);
          if (a.goal !== prevGoal) details.push('目标：' + (prevGoal || '空') + ' → ' + (a.goal || '空'));
          if (a.status !== prevStatus) details.push('状态：' + (BP_ACT_LABEL[prevStatus] || prevStatus) + ' → ' + (BP_ACT_LABEL[a.status] || a.status));
          if (!prevCur && work.activeActId === a.id) details.push('设为当前活跃幕');
          const msg = '～ 幕「' + a.title + '」';
          statuses.push({ op, ok: true, label: msg, details });
          diffSummary.push(msg + (details.length ? ('：' + details.join('；')) : ''));
        } else if (op.sym === '-') {
          const idx = work.acts.findIndex((x) => x.title === op.title);
          if (idx < 0) { statuses.push({ op, ok: false, why: '未找到幕「' + op.title + '」' }); continue; }
          const old = work.acts[idx];
          work.acts.splice(idx, 1);
          const msg = '－ 幕「' + op.title + '」';
          const details = ['移除幕（含 ' + ((old.nodes && old.nodes.length) || 0) + ' 个节点）'];
          statuses.push({ op, ok: true, label: msg, details });
          diffSummary.push(msg);
        }
        continue;
      }

      if (op.target === 'node') {
        if (op.sym === '+') {
          let act = op.actTitle ? work.acts.find((a) => a.title === op.actTitle) : bpActiveAct(work);
          if (!act && op.actTitle) {
            if (work.acts.length >= BP_MAX_ACTS) { statuses.push({ op, ok: false, why: '已达幕数上限' }); continue; }
            act = bpNormAct({ id: bpNewId('act'), title: op.actTitle, status: work.acts.length === 0 ? 'active' : 'planned', nodes: [] });
            work.acts.push(act);
            if (!work.activeActId) work.activeActId = act.id;
          }
          if (!act) {
            act = bpNormAct({ id: bpNewId('act'), title: '第一幕', status: 'active', nodes: [] });
            work.acts.push(act);
            work.activeActId = act.id;
          }
          if (act.nodes.length >= BP_MAX_NODES) { statuses.push({ op, ok: false, why: '该幕已达节点上限 ' + BP_MAX_NODES }); continue; }
          if (act.nodes.some((n) => n.title === op.title)) { statuses.push({ op, ok: false, why: '节点「' + op.title + '」已存在' }); continue; }
          const nd = bpNormNode({
            id: bpNewId('nd'),
            title: op.title,
            status: f['状态'] ? bpNormNodeStatus(f['状态']) : 'pending',
            trigger: f['触发'] || f['触发词'] || f['trigger'] || '',
            onstage: f['台前'] || f['内容'] || f['onstage'] || '',
            secret: f['真相'] || f['secret'] || '',
            progress: f['进展'] || f['progress'] || '',
            pin: bpNormBool(f['钉选'], false),
          });
          act.nodes.push(nd);
          const details = [];
          if (nd.trigger.length) details.push('触发：' + nd.trigger.join(', '));
          if (nd.onstage) details.push('台前：' + nd.onstage.slice(0, 80));
          if (nd.secret) details.push('真相 [幕后真相·不注入主AI]：' + nd.secret.slice(0, 80));
          if (nd.progress) details.push('进展：' + nd.progress.slice(0, 80));
          if (nd.pin) details.push('钉选：是');
          const msg = '＋ 节点「' + nd.title + '」（' + act.title + '）' + (nd.secret ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, details, hasSecret: !!nd.secret });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          let hit = null;
          if (op.actTitle) {
            const prefAct = work.acts.find((a) => a.title === op.actTitle);
            if (prefAct) {
              const nd0 = prefAct.nodes.find((n) => n.title === op.title);
              if (nd0) hit = { act: prefAct, node: nd0 };
            }
          }
          if (!hit) {
            for (const a of work.acts) {
              const nd0 = a.nodes.find((n) => n.title === op.title);
              if (nd0) { hit = { act: a, node: nd0 }; break; }
            }
          }
          if (!hit) { statuses.push({ op, ok: false, why: '未找到节点「' + op.title + '」' }); continue; }
          const nd = hit.node;
          const oldSnap = {
            actTitle: hit.act.title,
            title: nd.title,
            status: nd.status,
            trigger: nd.trigger.join(', '),
            onstage: nd.onstage,
            secret: nd.secret,
            progress: nd.progress,
            pin: nd.pin,
          };
          const details = [];
          const moveTargetTitle = String(f['幕'] || '').trim();
          if (moveTargetTitle && moveTargetTitle !== hit.act.title) {
            const dstAct = work.acts.find((a) => a.title === moveTargetTitle);
            if (!dstAct) { statuses.push({ op, ok: false, why: '目标幕「' + moveTargetTitle + '」不存在' }); continue; }
            if (dstAct.nodes.length >= BP_MAX_NODES) { statuses.push({ op, ok: false, why: '目标幕已达节点上限 ' + BP_MAX_NODES }); continue; }
            if (dstAct.nodes.some((n) => n.title === (f['改名'] ? String(f['改名']).trim().slice(0, 50) : nd.title))) {
              statuses.push({ op, ok: false, why: '目标幕「' + dstAct.title + '」已存在同名节点' });
              continue;
            }
            const srcIdx = hit.act.nodes.findIndex((n) => n.id === nd.id);
            if (srcIdx >= 0) hit.act.nodes.splice(srcIdx, 1);
            dstAct.nodes.push(nd);
            details.push('所属幕：' + hit.act.title + ' → ' + dstAct.title);
          }
          if (f['改名']) nd.title = String(f['改名']).trim().slice(0, 50) || nd.title;
          if (f['状态'] != null || f['status'] != null) nd.status = bpNormNodeStatus(f['状态'] != null ? f['状态'] : f['status']);
          if (f['触发'] != null || f['触发词'] != null || f['trigger'] != null) nd.trigger = bpSplitList(f['触发'] != null ? f['触发'] : (f['触发词'] != null ? f['触发词'] : f['trigger']), 8);
          if (f['台前'] != null || f['内容'] != null || f['onstage'] != null) nd.onstage = String(f['台前'] != null ? f['台前'] : (f['内容'] != null ? f['内容'] : f['onstage'])).trim().slice(0, 200);
          if (f['真相'] != null || f['secret'] != null) nd.secret = String(f['真相'] != null ? f['真相'] : f['secret']).trim().slice(0, 240);
          if (f['进展'] != null || f['progress'] != null) nd.progress = String(f['进展'] != null ? f['进展'] : f['progress']).trim().slice(0, 160);
          if (f['钉选'] != null) nd.pin = bpNormBool(f['钉选'], nd.pin);
          if (nd.title !== oldSnap.title) details.push('标题：' + oldSnap.title + ' → ' + nd.title);
          if (nd.status !== oldSnap.status) details.push('状态：' + (BP_NODE_LABEL[oldSnap.status] || oldSnap.status) + ' → ' + (BP_NODE_LABEL[nd.status] || nd.status));
          const newTrig = nd.trigger.join(', ');
          if (newTrig !== oldSnap.trigger) details.push('触发：' + (oldSnap.trigger || '空') + ' → ' + (newTrig || '空'));
          if (nd.onstage !== oldSnap.onstage) details.push('台前：' + (oldSnap.onstage || '空') + ' → ' + (nd.onstage || '空'));
          if (nd.secret !== oldSnap.secret) details.push('真相 [幕后真相·不注入主AI]：' + (oldSnap.secret || '空') + ' → ' + (nd.secret || '空'));
          if (nd.progress !== oldSnap.progress) details.push('进展：' + (oldSnap.progress || '空') + ' → ' + (nd.progress || '空'));
          if (nd.pin !== oldSnap.pin) details.push('钉选：' + (oldSnap.pin ? '是' : '否') + ' → ' + (nd.pin ? '是' : '否'));
          const hasSec = nd.secret !== oldSnap.secret || f['真相'] != null || f['secret'] != null;
          const msg = '～ 节点「' + nd.title + '」' + (hasSec ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, details, hasSecret: hasSec });
          diffSummary.push(msg + (details.length ? ('：' + details.join('；')) : ''));
        } else if (op.sym === '-') {
          let removed = false;
          for (const a of work.acts) {
            if (op.actTitle && a.title !== op.actTitle) continue;
            const idx = a.nodes.findIndex((n) => n.title === op.title);
            if (idx >= 0) { a.nodes.splice(idx, 1); removed = true; break; }
          }
          if (!removed) { statuses.push({ op, ok: false, why: '未找到节点「' + op.title + '」' }); continue; }
          const msg = '－ 节点「' + op.title + '」';
          statuses.push({ op, ok: true, label: msg, details: ['移除节点「' + op.title + '」'] });
          diffSummary.push(msg);
        }
        continue;
      }

      if (op.target === 'foreshadow') {
        if (op.sym === '+') {
          if (work.foreshadows.length >= BP_MAX_FORESHADOWS) { statuses.push({ op, ok: false, why: '已达伏笔上限 ' + BP_MAX_FORESHADOWS }); continue; }
          if (work.foreshadows.some((x) => x.title === op.title)) { statuses.push({ op, ok: false, why: '伏笔「' + op.title + '」已存在' }); continue; }
          const fs = bpNormFs({
            id: bpNewId('fs'),
            title: op.title,
            detail: f['内容'] || f['说明'] || f['detail'] || '',
            secret: f['真相'] || f['secret'] || '',
            trigger: f['触发'] || f['触发词'] || f['trigger'] || '',
            status: f['状态'] ? bpNormFsStatus(f['状态']) : 'unplanted',
            pin: bpNormBool(f['钉选'], false),
          });
          work.foreshadows.push(fs);
          const details = [];
          if (fs.trigger.length) details.push('触发：' + fs.trigger.join(', '));
          if (fs.detail) details.push('内容：' + fs.detail.slice(0, 80));
          if (fs.secret) details.push('真相 [幕后真相·不注入主AI]：' + fs.secret.slice(0, 80));
          const msg = '＋ 伏笔「' + fs.title + '」' + (fs.secret ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, details, hasSecret: !!fs.secret });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          const fs = work.foreshadows.find((x) => x.title === op.title);
          if (!fs) { statuses.push({ op, ok: false, why: '未找到伏笔「' + op.title + '」' }); continue; }
          const oldSnap = { title: fs.title, detail: fs.detail, secret: fs.secret, trigger: fs.trigger.join(', '), status: fs.status, pin: fs.pin };
          if (f['改名']) fs.title = String(f['改名']).trim().slice(0, 50) || fs.title;
          if (f['内容'] != null || f['说明'] != null || f['detail'] != null) fs.detail = String(f['内容'] != null ? f['内容'] : (f['说明'] != null ? f['说明'] : f['detail'])).trim().slice(0, 200);
          if (f['真相'] != null || f['secret'] != null) fs.secret = String(f['真相'] != null ? f['真相'] : f['secret']).trim().slice(0, 200);
          if (f['触发'] != null || f['触发词'] != null || f['trigger'] != null) fs.trigger = bpSplitList(f['触发'] != null ? f['触发'] : (f['触发词'] != null ? f['触发词'] : f['trigger']), 8);
          if (f['状态'] != null || f['status'] != null) fs.status = bpNormFsStatus(f['状态'] != null ? f['状态'] : f['status']);
          if (f['钉选'] != null) fs.pin = bpNormBool(f['钉选'], fs.pin);
          const details = [];
          if (fs.title !== oldSnap.title) details.push('标题：' + oldSnap.title + ' → ' + fs.title);
          if (fs.status !== oldSnap.status) details.push('状态：' + (BP_FS_LABEL[oldSnap.status] || oldSnap.status) + ' → ' + (BP_FS_LABEL[fs.status] || fs.status));
          const newTrig = fs.trigger.join(', ');
          if (newTrig !== oldSnap.trigger) details.push('触发：' + (oldSnap.trigger || '空') + ' → ' + (newTrig || '空'));
          if (fs.detail !== oldSnap.detail) details.push('内容：' + (oldSnap.detail || '空') + ' → ' + (fs.detail || '空'));
          if (fs.secret !== oldSnap.secret) details.push('真相 [幕后真相·不注入主AI]：' + (oldSnap.secret || '空') + ' → ' + (fs.secret || '空'));
          if (fs.pin !== oldSnap.pin) details.push('钉选：' + (oldSnap.pin ? '是' : '否') + ' → ' + (fs.pin ? '是' : '否'));
          const hasSec = fs.secret !== oldSnap.secret || f['真相'] != null || f['secret'] != null;
          const msg = '～ 伏笔「' + fs.title + '」' + (hasSec ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, details, hasSecret: hasSec });
          diffSummary.push(msg + (details.length ? ('：' + details.join('；')) : ''));
        } else if (op.sym === '-') {
          const idx = work.foreshadows.findIndex((x) => x.title === op.title);
          if (idx < 0) { statuses.push({ op, ok: false, why: '未找到伏笔「' + op.title + '」' }); continue; }
          work.foreshadows.splice(idx, 1);
          const msg = '－ 伏笔「' + op.title + '」';
          statuses.push({ op, ok: true, label: msg, details: ['移除伏笔「' + op.title + '」'] });
          diffSummary.push(msg);
        }
        continue;
      }

      if (op.target === 'volume') {
        if (op.sym === '+') {
          if (work.volumes.length >= BP_MAX_VOLUMES) { statuses.push({ op, ok: false, why: '已达归档卷上限 ' + BP_MAX_VOLUMES }); continue; }
          if (work.volumes.some((x) => x.title === op.title)) { statuses.push({ op, ok: false, why: '归档卷「' + op.title + '」已存在' }); continue; }
          const rng = String(f['范围'] || '').split(/[-–~～]/);
          const vol = bpNormVol({
            id: bpNewId('vol'),
            title: op.title,
            fromFloor: f['起楼'] || (rng[0] ? rng[0].trim() : ''),
            toFloor: f['止楼'] || (rng[1] ? rng[1].trim() : ''),
            keywords: f['关键词'] || f['触发'] || f['keywords'] || '',
            summary: f['摘要'] || f['内容'] || f['summary'] || '',
            pin: bpNormBool(f['钉选'], false),
            at: Date.now(),
          });
          if (!vol || !vol.summary) { statuses.push({ op, ok: false, why: '归档卷缺少摘要内容' }); continue; }
          work.volumes.push(vol);
          const details = [];
          if (vol.keywords.length) details.push('关键词：' + vol.keywords.join(', '));
          details.push('摘要：' + vol.summary.slice(0, 80));
          const msg = '＋ 归档卷「' + vol.title + '」';
          statuses.push({ op, ok: true, label: msg, details });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          const vol = work.volumes.find((x) => x.title === op.title);
          if (!vol) { statuses.push({ op, ok: false, why: '未找到归档卷「' + op.title + '」' }); continue; }
          const oldSnap = { title: vol.title, kw: vol.keywords.join(', '), summary: vol.summary, pin: vol.pin };
          if (f['改名']) vol.title = String(f['改名']).trim().slice(0, 60) || vol.title;
          if (f['范围'] != null) {
            const rng = String(f['范围']).split(/[-–~～]/);
            vol.fromFloor = rng[0] ? rng[0].trim().slice(0, 16) : '';
            vol.toFloor = rng[1] ? rng[1].trim().slice(0, 16) : '';
          }
          if (f['关键词'] != null || f['触发'] != null) vol.keywords = bpSplitList(f['关键词'] != null ? f['关键词'] : f['触发'], 10);
          if (f['摘要'] != null || f['内容'] != null) vol.summary = String(f['摘要'] != null ? f['摘要'] : f['内容']).trim().slice(0, 500);
          if (f['钉选'] != null) vol.pin = bpNormBool(f['钉选'], vol.pin);
          const details = [];
          if (vol.title !== oldSnap.title) details.push('标题：' + oldSnap.title + ' → ' + vol.title);
          const newKw = vol.keywords.join(', ');
          if (newKw !== oldSnap.kw) details.push('关键词：' + (oldSnap.kw || '空') + ' → ' + (newKw || '空'));
          if (vol.summary !== oldSnap.summary) details.push('摘要：' + (oldSnap.summary || '空').slice(0, 40) + ' → ' + (vol.summary || '空').slice(0, 60));
          const msg = '～ 归档卷「' + vol.title + '」';
          statuses.push({ op, ok: true, label: msg, details });
          diffSummary.push(msg + (details.length ? ('：' + details.join('；')) : ''));
        } else if (op.sym === '-') {
          const idx = work.volumes.findIndex((x) => x.title === op.title);
          if (idx < 0) { statuses.push({ op, ok: false, why: '未找到归档卷「' + op.title + '」' }); continue; }
          work.volumes.splice(idx, 1);
          const msg = '－ 归档卷「' + op.title + '」';
          statuses.push({ op, ok: true, label: msg, details: ['移除归档卷「' + op.title + '」'] });
          diffSummary.push(msg);
        }
      }
    }

    const nextBp = bpNorm(work);
    const changed = bpStable(nextBp) !== beforeSig;
    return { nextBp, statuses, changed, diffSummary };
  }
  function bpParseNextBlock(body) {
    const raw = String(body == null ? '' : body).trim();
    if (!raw) return null;
    let mode = 'replace';
    const beats = [];
    for (const lnRaw of raw.split(/\r?\n/)) {
      const ln = String(lnRaw || '').trim();
      if (!ln) continue;
      const modeM = ln.match(/^模式\s*[:：]\s*(追加|替换|append|replace)$/i);
      if (modeM) {
        mode = /^(追加|append)$/i.test(modeM[1]) ? 'append' : 'replace';
        continue;
      }
      const beatM = ln.match(/^[+＋]\s*节拍\s*[｜|丨∣¦│‖]\s*(.+)$/);
      if (beatM) {
        const parts = beatM[1].split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => x.trim()).filter(Boolean);
        let ty = '动作', actor = '', text = '';
        const free = [];
        for (const p of parts) {
          const kv = weKV(p);
          if (kv) {
            const k = kv.k.replace(/\s+/g, '');
            if (/^(类型|type)$/.test(k)) ty = kv.v;
            else if (/^(角色|人物|who|actor)$/.test(k)) actor = kv.v.slice(0, 30);
            else if (/^(内容|text|节拍)$/.test(k)) text = kv.v;
            else free.push(p);
          } else free.push(p);
        }
        if (!text && free.length) text = free.join(' ');
        if (!text) continue;
        const type = NEXT_BEAT_TYPES.indexOf(ty) >= 0 ? ty : '动作';
        beats.push({ id: newId(), type, actor, text: text.slice(0, NEXT_BEAT_TEXT_MAX) });
      } else {
        const numM = ln.match(/^\d+[.、)）]\s*【([^】]+)】\s*(.+)$/);
        if (numM) {
          const tagParts = numM[1].split(/\s*[·・\/]\s*/).map((x) => x.trim()).filter(Boolean);
          let actor = '', ty = '动作';
          if (tagParts.length >= 2) { actor = tagParts[0].slice(0, 30); ty = tagParts[1]; }
          else if (tagParts.length === 1) {
            if (NEXT_BEAT_TYPES.indexOf(tagParts[0]) >= 0) ty = tagParts[0];
            else actor = tagParts[0].slice(0, 30);
          }
          const type = NEXT_BEAT_TYPES.indexOf(ty) >= 0 ? ty : '动作';
          const text = String(numM[2] || '').trim().slice(0, NEXT_BEAT_TEXT_MAX);
          if (text) beats.push({ id: newId(), type, actor, text });
        } else {
          const stripped = ln.replace(/^[+＋\-•·*]\s*/, '').replace(/^\d+[.、)）]\s*/, '').trim();
          if (stripped) beats.push({ id: newId(), type: '整段', actor: '', text: stripped.slice(0, NEXT_BEAT_TEXT_MAX) });
        }
      }
      if (beats.length >= NEXT_BEAT_MAX) break;
    }
    if (!beats.length) return null;
    return { mode, beats };
  }

  /* ---- 分卷归档与一键直落/助手拆拍 ---- */
  function bpBuildArchiveDraft() {
    const bp = readBlueprint();
    const act = bpActiveAct(bp);
    const st = readStory();
    const sums = Array.isArray(st.summaries) ? st.summaries : [];
    const latestSum = sums.length ? sums[sums.length - 1] : null;
    const kwSet = [];
    if (act) {
      for (const nd of (act.nodes || [])) {
        for (const tr of (nd.trigger || [])) if (kwSet.indexOf(tr) < 0) kwSet.push(tr);
      }
    }
    try {
      const scNames = storySceneNames(readBase(), (st.scene && st.scene.present) || []);
      for (const nm of (scNames || [])) if (nm && kwSet.indexOf(nm) < 0) kwSet.push(nm);
    } catch (e) {}
    return {
      title: act ? act.title : ('第 ' + (bp.volumes.length + 1) + ' 卷'),
      actId: act ? act.id : '',
      fromFloor: latestSum ? String(latestSum.fromFloor || latestSum.from || '') : '',
      toFloor: latestSum ? String(latestSum.toFloor || latestSum.to || '') : '',
      summary: latestSum ? String(latestSum.text || '').trim().slice(0, 500) : '',
      keywords: kwSet.slice(0, 10).join(', '),
      clearSummary: true,
      finishAct: !!act,
    };
  }
  function bpArchiveVolume(opts) {
    opts = opts || {};
    const summary = String(opts.summary == null ? '' : opts.summary).trim().slice(0, 500);
    if (!summary) return { ok: false, why: '归档摘要不能为空' };
    const bp = readBlueprint();
    if (bp.volumes.length >= BP_MAX_VOLUMES) return { ok: false, why: '已达归档卷上限 ' + BP_MAX_VOLUMES };
    const vol = bpNormVol({
      id: bpNewId('vol'),
      title: String(opts.title || '').trim() || ('第 ' + (bp.volumes.length + 1) + ' 卷'),
      actId: String(opts.actId || ''),
      fromFloor: String(opts.fromFloor || ''),
      toFloor: String(opts.toFloor || ''),
      summary,
      keywords: opts.keywords || '',
      pin: !!opts.pin,
      at: Date.now(),
    });
    bp.volumes.push(vol);
    if (opts.finishAct && opts.actId) {
      const act = bp.acts.find((a) => a.id === opts.actId);
      if (act) act.status = 'done';
      const nextAct = bp.acts.find((a) => a.status !== 'done');
      if (nextAct) {
        bp.activeActId = nextAct.id;
        if (nextAct.status === 'planned') nextAct.status = 'active';
      } else {
        bp.activeActId = '';
      }
    }
    writeBlueprint(bp);
    if (opts.clearSummary) {
      const st = readStory();
      st.summaries = [];
      writeStory(st);
    }
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return { ok: true, volume: vol };
  }
  function bpDropToNext(kind, id) {
    const bp = readBlueprint();
    let text = '';
    if (kind === 'node') {
      for (const a of bp.acts) {
        const nd = a.nodes.find((n) => n.id === id);
        if (nd) { text = nd.onstage || nd.title; break; }
      }
    } else if (kind === 'foreshadow') {
      const fs = bp.foreshadows.find((f) => f.id === id);
      if (fs) text = fs.detail || fs.title;
    }
    text = String(text || '').trim().slice(0, NEXT_BEAT_TEXT_MAX);
    if (!text) return { ok: false, why: '未找到对应节点或伏笔' };
    const st = readStory();
    const beats = Array.isArray(st.next.beats) ? st.next.beats.slice() : [];
    if (beats.length >= NEXT_BEAT_MAX) return { ok: false, why: '下一步剧情已达 ' + NEXT_BEAT_MAX + ' 拍上限' };
    beats.push({ id: newId(), type: '整段', actor: '', text });
    const normBeats = (typeof storyNextBeatsNorm === 'function') ? storyNextBeatsNorm(beats) : beats;
    st.next = { text: storyNextTextOf(normBeats), beats: normBeats, keep: !!st.next.keep, at: Date.now() };
    writeStory(st);
    UI.nextDraft = null;
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try { toast('success', '已落入下一步剧情，可微调后发送'); } catch (e) {}
    return { ok: true, text, count: beats.length };
  }
  function bpSplitWithAssist(kind, id) {
    const bp = readBlueprint();
    let prompt = '';
    if (kind === 'node') {
      let hit = null;
      for (const a of bp.acts) {
        const nd = a.nodes.find((n) => n.id === id);
        if (nd) { hit = { act: a, nd }; break; }
      }
      if (!hit) { toast('warning', '未找到该节点'); return; }
      const nd = hit.nd;
      prompt = '请把蓝图节点「' + nd.title + '」（所属幕：' + hit.act.title + '）拆成 2–4 条可直接放进「下一步剧情」的节拍草案（输出 <next_edit> 区块，模式:追加）。'
        + '\n台前提示：' + (nd.onstage || '（空）')
        + (nd.secret ? ('\n幕后真相（供你把握分寸，绝不要在节拍里提前剧透）：' + nd.secret) : '')
        + (nd.progress ? ('\n已发生进展：' + nd.progress) : '');
    } else if (kind === 'foreshadow') {
      const fs = bp.foreshadows.find((f) => f.id === id);
      if (!fs) { toast('warning', '未找到该伏笔'); return; }
      prompt = '请结合当前场景，把伏笔「' + fs.title + '」拆成 2–3 条自然埋设或推进的节拍草案（输出 <next_edit> 区块，模式:追加）。'
        + '\n伏笔说明：' + (fs.detail || '（空）')
        + (fs.secret ? ('\n预定回收真相（供你把握分寸，绝不要提前揭晓）：' + fs.secret) : '');
    }
    if (!prompt) return;
    if (typeof openAssistSheet === 'function') {
      openAssistSheet('story', { prefill: prompt, autoSend: false });
    }
  }

  /* ---- 剧情页长篇蓝图工作台 UI（使用 .sjda-bpbox，严禁 .sjda-pfcard） ---- */
  function bpStoryBarHtml(base) {
    void base;
    if (isLegacyChat()) return '';
    const bp = readBlueprint();
    const act = bpActiveAct(bp);
    const totalNodes = act ? act.nodes.length : 0;
    const doneNodes = act ? act.nodes.filter((n) => n.status === 'done').length : 0;
    const openFs = bp.foreshadows.filter((f) => f.status === 'unplanted' || f.status === 'planted').length;
    const open = !!UI.bpOpen;
    const tab = UI.bpTab || 'acts';
    const reveal = UI.bpReveal || {};

    let h = '<div class="sjda-bpbox" data-sjda-bpbox="1">'
      + '<div class="sjda-bptop">'
      + '<div class="sjda-bptop-l">'
      + '<span class="sjda-bptitle">长篇蓝图</span>'
      + (act ? ('<span class="sjda-bpbadge">' + esc(act.title) + '</span>') : '<span class="sjda-bpbadge is-dim">未建幕</span>')
      + '<span class="sjda-bpstat">节点 ' + doneNodes + '/' + totalNodes + '</span>'
      + '<span class="sjda-bpstat">伏笔 ' + openFs + '</span>'
      + '<span class="sjda-bpstat">卷档 ' + bp.volumes.length + '</span>'
      + '</div>'
      + '<div class="sjda-bptop-r">'
      + '<label class="sjda-bpchk" title="控制是否按触发词/钉选向主 AI 软注入蓝图"><input type="checkbox" data-sjda-bpenable="1"' + (bp.enabled ? ' checked' : '') + '><span>注入</span></label>'
      + '<button class="sjda-mini" data-sjda-bptoggle="1">' + (open ? '收起' : '展开') + '</button>'
      + '<button class="sjda-mini" data-sjda-assist="story">编剧共创</button>'
      + '<button class="sjda-mini" data-sjda-bparchive="1">收束本卷</button>'
      + '</div></div>';

    if (!open) return h + '</div>';

    h += '<div class="sjda-bptabs">'
      + [['acts', '分幕与节点'], ['fs', '伏笔台账'], ['vol', '分卷归档'], ['premise', '总纲与想法']].map(([k, lbl]) =>
          '<button class="sjda-bptab' + (tab === k ? ' is-on' : '') + '" data-sjda-bptab="' + k + '">' + esc(lbl) + '</button>'
        ).join('')
      + '</div><div class="sjda-bpbody">';

    if (tab === 'premise') {
      const revP = !!reveal['premise'];
      h += '<div class="sjda-bpfield"><label>简单想法 / 灵感种子</label>'
        + '<textarea class="sjda-textarea" rows="2" data-sjda-bppremise="idea" placeholder="写一两句你想演的故事走向，点下方让编剧帮你起草大纲…">' + esc(bp.premise.idea) + '</textarea>'
        + '<div class="sjda-bpactrow"><button class="sjda-btn sjda-btn-primary sjda-btn-sm" data-sjda-bppremisedraft="1">让编剧起草大纲</button></div></div>'
        + '<div class="sjda-bpfield"><label>全篇总纲骨架</label>'
        + '<textarea class="sjda-textarea" rows="3" data-sjda-bppremise="outline" placeholder="全篇主要脉络（仅作作者与编剧参考，不整段灌给主 AI）">' + esc(bp.premise.outline) + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>基调与禁忌</label>'
        + '<input class="sjda-input" data-sjda-bppremise="tone" placeholder="例如：克制悬疑、慢热群像、严禁突兀反转" value="' + esc(bp.premise.tone) + '"></div>'
        + '<div class="sjda-bpfield"><div class="sjda-bprowhead"><label>全局幕后真相（永不注入主 AI）</label>'
        + '<button class="sjda-mini" data-sjda-bpreveal="premise">' + (revP ? '隐藏真相' : '👁 查看/编辑真相') + '</button></div>'
        + (revP ? ('<textarea class="sjda-textarea" rows="2" data-sjda-bppremise="secret" placeholder="只有作者和副 API 编剧可见">' + esc(bp.premise.secret) + '</textarea>') : '<div class="sjda-bpsec-mask">已隐藏防剧透（物理隔离，永不进入主 AI 注入）</div>')
        + '</div>'
        + '<div class="sjda-bpactrow"><button class="sjda-btn sjda-btn-primary sjda-btn-sm" data-sjda-bppremisesave="1">保存总纲</button></div>';
    } else if (tab === 'acts') {
      const viewId = (UI.bpActView && bp.acts.some((a) => a.id === UI.bpActView)) ? UI.bpActView : (act ? act.id : (bp.acts[0] ? bp.acts[0].id : ''));
      const curAct = bp.acts.find((a) => a.id === viewId) || null;
      h += '<div class="sjda-bpactbar">'
        + '<select class="sjda-select sjda-bpactsel" data-sjda-bpactsel="1">'
        + (bp.acts.length
          ? bp.acts.map((a) => '<option value="' + esc(a.id) + '"' + (curAct && a.id === curAct.id ? ' selected' : '') + '>' + esc(a.title) + '（' + esc(BP_ACT_LABEL[a.status] || a.status) + (bp.activeActId === a.id ? '·当前' : '') + '）</option>').join('')
          : '<option value="">（尚未创建幕）</option>')
        + '</select>'
        + '<button class="sjda-mini" data-sjda-bpactnew="1">＋ 新建幕</button>'
        + (curAct ? ('<button class="sjda-mini" data-sjda-bpactedit="' + esc(curAct.id) + '">编辑幕</button>') : '')
        + (curAct && bp.activeActId !== curAct.id && curAct.status !== 'done' ? ('<button class="sjda-mini" data-sjda-bpactset="' + esc(curAct.id) + '">设为当前</button>') : '')
        + '</div>';
      if (curAct) {
        if (curAct.goal) h += '<div class="sjda-bpgoal">' + esc(curAct.goal) + '</div>';
        if (!curAct.nodes.length) {
          h += '<div class="sjda-bpempty">这一幕还没有里程碑节点。可手动添加，或点下方找编剧起草。</div>';
        } else {
          for (const nd of curAct.nodes) {
            const rk = 'nd:' + nd.id;
            const rev = !!reveal[rk];
            h += '<div class="sjda-bpcard is-' + esc(nd.status) + '" data-sjda-bpnodecard="' + esc(nd.id) + '">'
              + '<div class="sjda-bpcard-h">'
              + '<span class="sjda-bpst">' + esc(BP_NODE_LABEL[nd.status] || nd.status) + '</span>'
              + '<b class="sjda-bpctitle">' + esc(nd.title) + '</b>'
              + (nd.pin ? '<span class="sjda-bpbadge is-pin">钉选</span>' : '')
              + (nd.trigger.length ? ('<span class="sjda-bptags">' + nd.trigger.map((t) => '<span class="sjda-bptag">' + esc(t) + '</span>').join('') + '</span>') : '')
              + '</div>'
              + (nd.onstage ? ('<div class="sjda-bpcbody">' + esc(nd.onstage) + '</div>') : '')
              + (nd.progress ? ('<div class="sjda-bpcprog">进展：' + esc(nd.progress) + (nd.doneFloor ? ('（' + esc(nd.doneFloor) + '楼）') : '') + '</div>') : '')
              + (nd.secret && rev ? ('<div class="sjda-bpcsec">幕后真相：' + esc(nd.secret) + '</div>') : '')
              + '<div class="sjda-bpcops">'
              + '<button class="sjda-mini" data-sjda-bpnodepin="' + esc(curAct.id + ':' + nd.id) + '">' + (nd.pin ? '取消钉选' : '📌 钉选') + '</button>'
              + (nd.secret ? ('<button class="sjda-mini" data-sjda-bpreveal="' + esc(rk) + '">' + (rev ? '隐藏真相' : '👁 真相') + '</button>') : '')
              + '<button class="sjda-mini" data-sjda-bpdrop="node:' + esc(nd.id) + '">直落节拍</button>'
              + '<button class="sjda-mini" data-sjda-bpsplit="node:' + esc(nd.id) + '">助手拆拍</button>'
              + '<button class="sjda-mini" data-sjda-bpnodeedit="' + esc(curAct.id + ':' + nd.id) + '">编辑</button>'
              + '<button class="sjda-mini" data-sjda-bpnodestatus="' + esc(curAct.id + ':' + nd.id) + '">切换状态</button>'
              + '</div></div>';
          }
        }
        h += '<div class="sjda-bpactrow">'
          + '<button class="sjda-mini" data-sjda-bpnodeadd="' + esc(curAct.id) + '">＋ 新建节点</button>'
          + '<button class="sjda-mini" data-sjda-bpactdraft="' + esc(curAct.id) + '">找编剧调整本幕</button>'
          + '</div>';
      } else {
        h += '<div class="sjda-bpempty">还没有分幕。可以点「＋ 新建幕」，或切换到「总纲与想法」让编剧起草。</div>';
      }
    } else if (tab === 'fs') {
      if (!bp.foreshadows.length) {
        h += '<div class="sjda-bpempty">还没有伏笔记录。把想埋的长线线索记在这里，触发关键词时自动软唤醒。</div>';
      } else {
        const order = { planted: 0, unplanted: 1, resolved: 2, dropped: 3 };
        const sorted = bp.foreshadows.slice().sort((a, b) => (order[a.status] || 9) - (order[b.status] || 9));
        for (const fs of sorted) {
          const rk = 'fs:' + fs.id;
          const rev = !!reveal[rk];
          const fl = [fs.plantFloor ? ('埋:' + fs.plantFloor + '楼') : '', fs.resolveFloor ? ('收:' + fs.resolveFloor + '楼') : ''].filter(Boolean).join(' / ');
          h += '<div class="sjda-bpcard is-' + esc(fs.status) + '" data-sjda-bpfscard="' + esc(fs.id) + '">'
            + '<div class="sjda-bpcard-h">'
            + '<span class="sjda-bpst">' + esc(BP_FS_LABEL[fs.status] || fs.status) + '</span>'
            + '<b class="sjda-bpctitle">' + esc(fs.title) + '</b>'
            + (fs.pin ? '<span class="sjda-bpbadge is-pin">钉选</span>' : '')
            + (fl ? ('<span class="sjda-bpstat">' + esc(fl) + '</span>') : '')
            + (fs.trigger.length ? ('<span class="sjda-bptags">' + fs.trigger.map((t) => '<span class="sjda-bptag">' + esc(t) + '</span>').join('') + '</span>') : '')
            + '</div>'
            + (fs.detail ? ('<div class="sjda-bpcbody">' + esc(fs.detail) + '</div>') : '')
            + (fs.secret && rev ? ('<div class="sjda-bpcsec">幕后真相：' + esc(fs.secret) + '</div>') : '')
            + '<div class="sjda-bpcops">'
            + '<button class="sjda-mini" data-sjda-bpfspin="' + esc(fs.id) + '">' + (fs.pin ? '取消钉选' : '📌 钉选') + '</button>'
            + (fs.secret ? ('<button class="sjda-mini" data-sjda-bpreveal="' + esc(rk) + '">' + (rev ? '隐藏真相' : '👁 真相') + '</button>') : '')
            + '<button class="sjda-mini" data-sjda-bpdrop="foreshadow:' + esc(fs.id) + '">直落节拍</button>'
            + '<button class="sjda-mini" data-sjda-bpsplit="foreshadow:' + esc(fs.id) + '">助手拆拍</button>'
            + '<button class="sjda-mini" data-sjda-bpfsedit="' + esc(fs.id) + '">编辑</button>'
            + '<button class="sjda-mini" data-sjda-bpfsstatus="' + esc(fs.id) + '">切换状态</button>'
            + '</div></div>';
        }
      }
      h += '<div class="sjda-bpactrow"><button class="sjda-mini" data-sjda-bpfsadd="1">＋ 新建伏笔</button></div>';
    } else if (tab === 'vol') {
      h += '<div class="sjda-bpactrow" style="margin-top:0"><button class="sjda-btn sjda-btn-primary sjda-btn-sm" data-sjda-bparchive="1">📦 收束当前卷（归档大总结）</button></div>';
      if (!bp.volumes.length) {
        h += '<div class="sjda-bpempty">尚未归档历史卷。收束一卷时把大总结归档为可按关键词唤醒的历史卷，释放新卷 400 字额度。</div>';
      } else {
        for (const vol of bp.volumes) {
          const rng = (vol.fromFloor || vol.toFloor) ? ('第 ' + (vol.fromFloor || '?') + '–' + (vol.toFloor || '?') + ' 楼') : '';
          h += '<div class="sjda-bpcard" data-sjda-bpvolcard="' + esc(vol.id) + '">'
            + '<div class="sjda-bpcard-h">'
            + '<b class="sjda-bpctitle">' + esc(vol.title) + '</b>'
            + (rng ? ('<span class="sjda-bpstat">' + esc(rng) + '</span>') : '')
            + (vol.pin ? '<span class="sjda-bpbadge is-pin">钉选</span>' : '')
            + (vol.keywords.length ? ('<span class="sjda-bptags">' + vol.keywords.map((t) => '<span class="sjda-bptag">' + esc(t) + '</span>').join('') + '</span>') : '')
            + '</div>'
            + '<div class="sjda-bpcbody">' + esc(vol.summary) + '</div>'
            + '<div class="sjda-bpcops">'
            + '<button class="sjda-mini" data-sjda-bpvolpin="' + esc(vol.id) + '">' + (vol.pin ? '取消钉选' : '📌 钉选') + '</button>'
            + '<button class="sjda-mini" data-sjda-bpvoledit="' + esc(vol.id) + '">编辑</button>'
            + '<button class="sjda-mini" data-sjda-bpvoldel="' + esc(vol.id) + '">删除</button>'
            + '</div></div>';
        }
      }
    }
    h += '</div></div>';
    return h;
  }

  /* ---- 编辑浮层（幕 / 节点 / 伏笔 / 分卷归档） ---- */
  function bpOpenActSheet(actId) {
    const bp = readBlueprint();
    const cur = actId ? bp.acts.find((a) => a.id === actId) : null;
    const isNew = !cur;
    openSheet({
      title: isNew ? '新建幕' : '编辑幕',
      body: '<div class="sjda-bpfield"><label>幕标题</label><input class="sjda-input" id="sjda-bpa-title" value="' + esc(cur ? cur.title : '') + '" placeholder="如：第一幕 · 入城"></div>'
        + '<div class="sjda-bpfield"><label>本幕目标 / 氛围（软背景）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpa-goal" placeholder="这一幕大概的气氛与焦点">' + esc(cur ? cur.goal : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>状态</label><select class="sjda-select" id="sjda-bpa-status">'
        + BP_ACT_STATUS.map((s) => '<option value="' + s + '"' + ((cur ? cur.status : (bp.acts.length === 0 ? 'active' : 'planned')) === s ? ' selected' : '') + '>' + esc(BP_ACT_LABEL[s]) + '</option>').join('')
        + '</select></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpa-cur"' + ((!cur && !bp.activeActId) || (cur && bp.activeActId === cur.id) ? ' checked' : '') + '><span>设为当前活跃幕</span></label>',
      foot: (isNew ? '' : '<button class="sjda-btn" id="sjda-bpa-del">删除</button>')
        + '<span class="sjda-grow"></span>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpa-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpa-save');
        if (sv) sv.addEventListener('click', () => {
          const title = String((el.querySelector('#sjda-bpa-title') || {}).value || '').trim();
          if (!title) { toast('warning', '请填写幕标题'); return; }
          const b = readBlueprint();
          const goal = String((el.querySelector('#sjda-bpa-goal') || {}).value || '').trim();
          const status = String((el.querySelector('#sjda-bpa-status') || {}).value || 'planned');
          const setCur = !!(el.querySelector('#sjda-bpa-cur') || {}).checked;
          if (isNew) {
            if (b.acts.length >= BP_MAX_ACTS) { toast('warning', '已达幕数上限 ' + BP_MAX_ACTS); return; }
            const a = bpNormAct({ id: bpNewId('act'), title, goal, status, nodes: [] });
            b.acts.push(a);
            if (setCur || !b.activeActId) b.activeActId = a.id;
            UI.bpActView = a.id;
          } else {
            const a = b.acts.find((x) => x.id === actId);
            if (a) { a.title = title.slice(0, 60); a.goal = goal.slice(0, 200); a.status = bpNormActStatus(status); if (setCur) b.activeActId = a.id; }
          }
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
        const dl = el.querySelector('#sjda-bpa-del');
        if (dl) dl.addEventListener('click', () => {
          const b = readBlueprint();
          b.acts = b.acts.filter((x) => x.id !== actId);
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
  function bpOpenNodeSheet(actId, nodeId) {
    const bp = readBlueprint();
    const act = bp.acts.find((a) => a.id === actId) || bpActiveAct(bp);
    if (!act) { toast('warning', '请先创建一幕'); return; }
    const cur = nodeId ? act.nodes.find((n) => n.id === nodeId) : null;
    const isNew = !cur;
    openSheet({
      title: isNew ? ('新建节点 · ' + act.title) : ('编辑节点 · ' + cur.title),
      body: '<div class="sjda-bpfield"><label>节点标题</label><input class="sjda-input" id="sjda-bpn-title" value="' + esc(cur ? cur.title : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>状态</label><select class="sjda-select" id="sjda-bpn-status">'
        + BP_NODE_STATUS.map((s) => '<option value="' + s + '"' + ((cur ? cur.status : 'pending') === s ? ' selected' : '') + '>' + esc(BP_NODE_LABEL[s]) + '</option>').join('')
        + '</select></div>'
        + '<div class="sjda-bpfield"><label>触发词（逗号分隔，命中才按需软注入）</label><input class="sjda-input" id="sjda-bpn-trig" value="' + esc(cur ? cur.trigger.join(', ') : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>台前软提示（可进主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpn-onstage">' + esc(cur ? cur.onstage : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>幕后真相（物理隔离 · 永不注入主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpn-secret">' + esc(cur ? cur.secret : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>已发生进展</label><input class="sjda-input" id="sjda-bpn-prog" value="' + esc(cur ? cur.progress : '') + '"></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpn-pin"' + (cur && cur.pin ? ' checked' : '') + '><span>手动钉选（本轮优先软注入）</span></label>',
      foot: (isNew ? '' : '<button class="sjda-btn" id="sjda-bpn-del">删除</button>')
        + '<span class="sjda-grow"></span>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpn-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpn-save');
        if (sv) sv.addEventListener('click', () => {
          const title = String((el.querySelector('#sjda-bpn-title') || {}).value || '').trim();
          if (!title) { toast('warning', '请填写节点标题'); return; }
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === act.id);
          if (!a) return;
          const payload = {
            title,
            status: String((el.querySelector('#sjda-bpn-status') || {}).value || 'pending'),
            trigger: String((el.querySelector('#sjda-bpn-trig') || {}).value || ''),
            onstage: String((el.querySelector('#sjda-bpn-onstage') || {}).value || ''),
            secret: String((el.querySelector('#sjda-bpn-secret') || {}).value || ''),
            progress: String((el.querySelector('#sjda-bpn-prog') || {}).value || ''),
            pin: !!(el.querySelector('#sjda-bpn-pin') || {}).checked,
          };
          if (isNew) {
            if (a.nodes.length >= BP_MAX_NODES) { toast('warning', '该幕已达节点上限 ' + BP_MAX_NODES); return; }
            a.nodes.push(bpNormNode(Object.assign({ id: bpNewId('nd') }, payload)));
          } else {
            const nd = a.nodes.find((n) => n.id === nodeId);
            if (nd) Object.assign(nd, bpNormNode(Object.assign({}, nd, payload)));
          }
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
        const dl = el.querySelector('#sjda-bpn-del');
        if (dl) dl.addEventListener('click', () => {
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === act.id);
          if (a) a.nodes = a.nodes.filter((n) => n.id !== nodeId);
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
  function bpOpenFsSheet(fsId) {
    const bp = readBlueprint();
    const cur = fsId ? bp.foreshadows.find((f) => f.id === fsId) : null;
    const isNew = !cur;
    openSheet({
      title: isNew ? '新建伏笔' : ('编辑伏笔 · ' + cur.title),
      body: '<div class="sjda-bpfield"><label>伏笔标题</label><input class="sjda-input" id="sjda-bpf-title" value="' + esc(cur ? cur.title : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>状态</label><select class="sjda-select" id="sjda-bpf-status">'
        + BP_FS_STATUS.map((s) => '<option value="' + s + '"' + ((cur ? cur.status : 'unplanted') === s ? ' selected' : '') + '>' + esc(BP_FS_LABEL[s]) + '</option>').join('')
        + '</select></div>'
        + '<div class="sjda-bpfield"><label>触发词（逗号分隔）</label><input class="sjda-input" id="sjda-bpf-trig" value="' + esc(cur ? cur.trigger.join(', ') : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>伏笔说明（台前，可进主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpf-detail">' + esc(cur ? cur.detail : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>预定回收真相（物理隔离 · 永不注入主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpf-secret">' + esc(cur ? cur.secret : '') + '</textarea></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpf-pin"' + (cur && cur.pin ? ' checked' : '') + '><span>手动钉选（优先软注入）</span></label>',
      foot: (isNew ? '' : '<button class="sjda-btn" id="sjda-bpf-del">删除</button>')
        + '<span class="sjda-grow"></span>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpf-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpf-save');
        if (sv) sv.addEventListener('click', () => {
          const title = String((el.querySelector('#sjda-bpf-title') || {}).value || '').trim();
          if (!title) { toast('warning', '请填写伏笔标题'); return; }
          const b = readBlueprint();
          const payload = {
            title,
            status: String((el.querySelector('#sjda-bpf-status') || {}).value || 'unplanted'),
            trigger: String((el.querySelector('#sjda-bpf-trig') || {}).value || ''),
            detail: String((el.querySelector('#sjda-bpf-detail') || {}).value || ''),
            secret: String((el.querySelector('#sjda-bpf-secret') || {}).value || ''),
            pin: !!(el.querySelector('#sjda-bpf-pin') || {}).checked,
          };
          if (isNew) {
            if (b.foreshadows.length >= BP_MAX_FORESHADOWS) { toast('warning', '已达伏笔上限 ' + BP_MAX_FORESHADOWS); return; }
            b.foreshadows.push(bpNormFs(Object.assign({ id: bpNewId('fs') }, payload)));
          } else {
            const fs = b.foreshadows.find((f) => f.id === fsId);
            if (fs) Object.assign(fs, bpNormFs(Object.assign({}, fs, payload)));
          }
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
        const dl = el.querySelector('#sjda-bpf-del');
        if (dl) dl.addEventListener('click', () => {
          const b = readBlueprint();
          b.foreshadows = b.foreshadows.filter((f) => f.id !== fsId);
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
  function bpOpenArchiveSheet() {
    const d = bpBuildArchiveDraft();
    openSheet({
      title: '收束本卷 · 归档大总结',
      body: '<div class="sjda-sheetnote" style="margin-top:0">将当前大总结固化为按关键词唤醒的历史卷摘要，腾出新卷 400 字额度。</div>'
        + '<div class="sjda-bpfield"><label>卷标题</label><input class="sjda-input" id="sjda-bpv-title" value="' + esc(d.title) + '"></div>'
        + '<div class="sjda-bpfield" style="display:flex;gap:8px">'
        + '<div style="flex:1"><label>起始楼层</label><input class="sjda-input" id="sjda-bpv-from" value="' + esc(d.fromFloor) + '"></div>'
        + '<div style="flex:1"><label>结束楼层</label><input class="sjda-input" id="sjda-bpv-to" value="' + esc(d.toFloor) + '"></div>'
        + '</div>'
        + '<div class="sjda-bpfield"><label>唤醒关键词（逗号分隔）</label><input class="sjda-input" id="sjda-bpv-kw" value="' + esc(d.keywords) + '"></div>'
        + '<div class="sjda-bpfield"><label>卷末归档摘要（≤500 字）</label><textarea class="sjda-textarea" rows="4" id="sjda-bpv-sum">' + esc(d.summary) + '</textarea></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpv-clear"' + (d.clearSummary ? ' checked' : '') + '><span>归档后清空当前大总结（开启新卷）</span></label>'
        + (d.actId ? ('<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpv-fin"' + (d.finishAct ? ' checked' : '') + '><span>完结当前幕并切到下一幕</span></label>') : ''),
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpv-save">确认归档</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpv-save');
        if (sv) sv.addEventListener('click', () => {
          const r = bpArchiveVolume({
            title: String((el.querySelector('#sjda-bpv-title') || {}).value || '').trim(),
            actId: d.actId,
            fromFloor: String((el.querySelector('#sjda-bpv-from') || {}).value || '').trim(),
            toFloor: String((el.querySelector('#sjda-bpv-to') || {}).value || '').trim(),
            keywords: String((el.querySelector('#sjda-bpv-kw') || {}).value || '').trim(),
            summary: String((el.querySelector('#sjda-bpv-sum') || {}).value || '').trim(),
            clearSummary: !!(el.querySelector('#sjda-bpv-clear') || {}).checked,
            finishAct: !!(el.querySelector('#sjda-bpv-fin') || {}).checked,
          });
          if (!r.ok) { toast('warning', r.why || '归档失败'); return; }
          closeSheet();
          UI.bpOpen = true;
          UI.bpTab = 'vol';
          rerender();
          toast('success', '已归档卷「' + r.volume.title + '」');
        });
      },
    });
  }
  function bpOpenVolSheet(volId) {
    const bp = readBlueprint();
    const cur = bp.volumes.find((v) => v.id === volId);
    if (!cur) return;
    openSheet({
      title: '编辑归档卷 · ' + cur.title,
      body: '<div class="sjda-bpfield"><label>卷标题</label><input class="sjda-input" id="sjda-bpve-title" value="' + esc(cur.title) + '"></div>'
        + '<div class="sjda-bpfield"><label>唤醒关键词</label><input class="sjda-input" id="sjda-bpve-kw" value="' + esc(cur.keywords.join(', ')) + '"></div>'
        + '<div class="sjda-bpfield"><label>摘要</label><textarea class="sjda-textarea" rows="4" id="sjda-bpve-sum">' + esc(cur.summary) + '</textarea></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpve-pin"' + (cur.pin ? ' checked' : '') + '><span>手动钉选（常驻唤醒）</span></label>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpve-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpve-save');
        if (sv) sv.addEventListener('click', () => {
          const b = readBlueprint();
          const v = b.volumes.find((x) => x.id === volId);
          if (!v) return;
          v.title = String((el.querySelector('#sjda-bpve-title') || {}).value || '').trim().slice(0, 60) || v.title;
          v.keywords = bpSplitList((el.querySelector('#sjda-bpve-kw') || {}).value || '', 10);
          v.summary = String((el.querySelector('#sjda-bpve-sum') || {}).value || '').trim().slice(0, 500) || v.summary;
          v.pin = !!(el.querySelector('#sjda-bpve-pin') || {}).checked;
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
