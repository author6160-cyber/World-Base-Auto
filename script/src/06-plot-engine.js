  /* =====================================================================
   * v6.2.0 剧情驱动引擎（事件台账 / 事件主角 / 悬念 / 台前-后台隔离）
   * 数据：聊天元数据 sjda_plot（与 sjda_story 分槽）；不进 base / 不进设定补丁。
   * 副 API：每轮轻同步（@ 剧情进展 / @ 线索 / @ 主角小步 / @ 台前切口 / @ 验证 / @ 剧情收束）
   *        + 手动「总编剧」策划（AI 完善策划 → 预览 → 应用）。
   * 主 AI：只拿到【剧情驱动 · 本轮简报】（1 主切口 + 可选 1 微痕；永不包含 secret，收束揭晓阶段除外）。
   * ===================================================================== */
  const PLOT_KEY = 'sjda_plot';
  const PLOT_KINDS = ['主线', '悬念', '支线', '倒计时'];
  const PLOT_AGENCIES = ['player', 'world', 'co'];
  const PLOT_STAGES = ['起线', '延展', '成形', '收束', '已完结', '淡出'];
  const PLOT_ACTIVE_STAGES = ['起线', '延展', '成形', '收束'];
  const PLOT_SNAP_MAX = 30;
  /* v6.4.0 半自动模式：线索 = 作者锁定的素材清单（类型 / 关联器物 / 待建立 / 建议经手 / 关键仅作提示），
   * 不再有「状态 / 验证 / 门槛」；副 API 只能写过程（阶段 / 现状 / 下一步 / 切口 / 小步 / 收束时机）。 */
  const PLOT_CLUE_TYPES = ['物品', '言语', '其他'];
  /* v6.2.2：悬案「原因」里出现这些词 = 只是暂时不具备条件 → 应记「受阻」而非「悬案」 */
  const PLOT_UNSOLVED_WORDS = /暂|暂时|外出|旅行|出差|离开|没空|改天|以后|稍后|等.{0,6}回来|时机未到|时间未到|抽空|请假|失联|忙/;
  const PLOT_INJECT_LEVELS = ['轻', '中', '强'];
  const PLOT_KIND_WEIGHT = { '主线': 40, '悬念': 30, '支线': 20, '倒计时': 10 };
  function plotNewId() { return 'pl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function plotClueNewId() { return 'cl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function plotNum(v, def, min, max) { const n = Math.floor(Number(v)); if (!Number.isFinite(n)) return def; return Math.max(min, Math.min(max, n)); }
  function plotBool(v) { return v === true || /^(?:true|1|yes|是|对|关键|通过)$/i.test(String(v == null ? '' : v).trim()); }
  function plotClueNorm(c) {
    const o = (c && typeof c === 'object') ? c : {};
    const ty = String(o.type || '').trim();
    return {
      id: String(o.id || '').trim() || plotClueNewId(),
      text: String(o.text == null ? '' : o.text).replace(/\s+/g, ' ').trim().slice(0, 160),
      type: PLOT_CLUE_TYPES.indexOf(ty) >= 0 ? ty : '其他',
      key: o.key === true || /^(?:关键|核心|key|true|是)$/i.test(String(o.key == null ? '' : o.key).trim()),
      itemId: String(o.itemId || '').trim().slice(0, 80),
      itemName: String(o.itemName == null ? '' : o.itemName).trim().slice(0, 30),
      hintWho: String(o.hintWho == null ? (o.by == null ? '' : o.by) : o.hintWho).trim().slice(0, 30),
      source: String(o.source == null ? '' : o.source).trim().slice(0, 60),
      note: String(o.note == null ? '' : o.note).trim().slice(0, 120),
    };
  }
  function plotEventNorm(e) {
    const o = (e && typeof e === 'object') ? e : {};
    const kind = PLOT_KINDS.indexOf(String(o.kind || '')) >= 0 ? String(o.kind) : '支线';
    const agencyRaw = String(o.agency || '').trim();
    const agency = PLOT_AGENCIES.indexOf(agencyRaw) >= 0 ? agencyRaw : (o.agency === '玩家' ? 'player' : (o.agency === '世界' ? 'world' : 'world'));
    const stage = PLOT_STAGES.indexOf(String(o.stage || '')) >= 0 ? String(o.stage) : '起线';
    const leadKind = ['人物', '玩家', '势力', '环境'].indexOf(String(o.leadKind || '')) >= 0 ? String(o.leadKind) : (String(o.leadId || '') === 'player' ? '玩家' : (String(o.leadId || '') ? '人物' : '环境'));
    const pr = (o.progress && typeof o.progress === 'object') ? o.progress : {};
    const on = Array.isArray(o.onstage) ? o.onstage.map((x) => String(x == null ? '' : x).trim()).filter(Boolean) : [];
    const clues = Array.isArray(o.clues) ? o.clues.map(plotClueNorm).filter((c) => c.text).slice(0, 30) : [];
    /* v6.4.0：旧数据没有 seed → 用旧 desc 充当想法种子；新数据 seed 可独立为空（不回落 desc） */
    const seedRaw = (o.seed === undefined && o.desc != null) ? o.desc : o.seed;
    return {
      id: String(o.id || '').trim() || plotNewId(),
      title: String(o.title == null ? '' : o.title).trim().slice(0, 30),
      kind: kind,
      leadId: String(o.leadId || '').trim(),
      leadName: String(o.leadName || '').trim().slice(0, 30),
      leadKind: leadKind,
      assist: String(o.assist || '').trim().slice(0, 60),
      agency: agency,
      stage: stage,
      when: String(o.when || '').trim().slice(0, 80),
      seed: String(seedRaw == null ? '' : seedRaw).trim().slice(0, 400),
      desc: String(o.desc == null ? '' : o.desc).trim().slice(0, 400),
      next: String(o.next == null ? '' : o.next).trim().slice(0, 240),
      onstage: Array.from(new Set(on)).slice(0, 3),
      secret: String(o.secret == null ? '' : o.secret).trim().slice(0, 600),
      clues: clues,
      clueRev: plotNum(o.clueRev, 0, 0, 9999),
      progress: {
        rounds: plotNum(pr.rounds, 0, 0, 99999),
        steps: plotNum(pr.steps, 0, 0, 99999),
        cooldown: plotNum(pr.cooldown, 2, 0, 20),
        lastStepFloor: (pr.lastStepFloor == null || pr.lastStepFloor === '') ? 0 : Math.floor(Number(pr.lastStepFloor) || 0),
        lastStep: String(pr.lastStep || '').trim().slice(0, 200),
        seenClueRev: plotNum(pr.seenClueRev, 0, 0, 9999),
      },
      stall: o.stall === true,
      blockWhy: String(o.blockWhy == null ? '' : o.blockWhy).trim().slice(0, 80),
      resumeWhen: String(o.resumeWhen == null ? '' : o.resumeWhen).trim().slice(0, 80),
      outcome: String(o.outcome || '').trim() === '悬案' ? '悬案' : '',
      pin: o.pin === true,
      createdAt: Number(o.createdAt) || Date.now(),
      updatedAt: Number(o.updatedAt) || Date.now(),
      closedAt: Number(o.closedAt) || 0,
      reason: String(o.reason || '').trim().slice(0, 200),
    };
  }
  function plotStateNorm(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const dir = (o.director && typeof o.director === 'object') ? o.director : {};
    const lv = PLOT_INJECT_LEVELS.indexOf(String(dir.injectLevel || '')) >= 0 ? String(dir.injectLevel) : '中';
    return {
      events: Array.isArray(o.events) ? o.events.filter((e) => e && typeof e === 'object').map(plotEventNorm).filter((e) => e.id && e.title) : [],
      director: { injectLevel: lv, maxActive: plotNum(dir.maxActive, 3, 1, 8) },
      lastBrief: String(o.lastBrief || ''),
      history: Array.isArray(o.history) ? o.history.filter((x) => x && typeof x === 'object').slice(-10) : [],
      snaps: (o.snaps && typeof o.snaps === 'object' && !Array.isArray(o.snaps)) ? o.snaps : {},
    };
  }
  const plotSlot = kvSlot(PLOT_KEY,
    () => ({ events: [], director: { injectLevel: '中', maxActive: 3 }, lastBrief: '', history: [], snaps: {} }),
    (o) => plotStateNorm(o),
    (v) => !v || (!(v.events || []).length && !(v.history || []).length && !Object.keys(v.snaps || {}).length && String(v.lastBrief || '') === '' && v.director && v.director.injectLevel === '中'));
  function readPlot() { return plotSlot.read(); }
  function writePlot(st) { plotSlot.write(st); }
  function plotSnapshotEvents(state) { return JSON.parse(JSON.stringify(state.events || [])); }
  function plotHistoryPush(state) {
    state.history = (state.history || []).concat([{ at: Date.now(), events: plotSnapshotEvents(state) }]).slice(-10);
  }
  function plotFindEvent(state, title) {
    const t = String(title || '').trim();
    if (!t) return null;
    const arr = (state && state.events) || [];
    return arr.find((e) => e && String(e.title).trim() === t) || arr.find((e) => e && String(e.title).trim().indexOf(t) >= 0) || null;
  }
  function plotLeadLabel(ev) {
    const nm = String(ev && ev.leadName || '').trim();
    const kd = String(ev && ev.leadKind || '环境');
    if (kd === '玩家') return '玩家';
    if (nm) return nm;
    return kd === '环境' ? '环境 / 制度' : kd;
  }
  function plotAgencyLabel(a) { return a === 'player' ? '等玩家行动' : (a === 'co' ? '共同推进' : '世界自推'); }
  /* v6.4.0：线索关联器物 —— 有 itemId 时实时读设定库「器物」条目标题；条目被删 / 找不到返回提示 */
  function plotItemLabel(base, c) {
    if (c && c.itemId) {
      const loc = findItemById(base, c.itemId);
      if (loc && loc.item) return String(loc.item.title || '（未命名器物）');
      return '（关联器物已删除）';
    }
    return String((c && c.itemName) || '').trim();
  }
  function plotClueLinked(base, c) {
    return !!(c && c.itemId && findItemById(base, c.itemId));
  }
  /* 线索标签：类型[·关键][·器物/待建立/关联已失效][·建议经手] */
  function plotClueTag(c, base) {
    const ty = PLOT_CLUE_TYPES.indexOf(String(c && c.type)) >= 0 ? String(c.type) : '其他';
    const bits = [ty];
    if (c && c.key) bits.push('关键');
    if (ty === '物品' && c) {
      if (c.itemId) bits.push(plotClueLinked(base, c) ? ('器物:' + plotItemLabel(base, c)) : '关联器物已删除');
      else if (c.itemName) bits.push('待建立:' + c.itemName);
    }
    if (c && c.hintWho) bits.push('建议经手:' + c.hintWho);
    return bits.join('·');
  }
  /* v6.4.0：悬案资格 —— 必须写原因、不得是暂态理由（不再检查线索状态；线索/真相由作者锁定） */
  function plotUnsolvedCheck(ev, reason) {
    const why = String(reason == null ? '' : reason).trim();
    if (!why) return { ok: false, why: '悬案必须写原因（明确无法继续调查：证据被毁 / 关键人已死 / 线索全断 / 追溯期已过）' };
    const m = why.match(PLOT_UNSOLVED_WORDS);
    if (m) return { ok: false, why: '「' + m[0] + '」只是暂时不具备条件 → 请用「受阻」：@ 剧情进展｜' + String((ev && ev.title) || '事件') + '｜受阻:原因｜恢复:条件；不要收悬案' };
    return { ok: true };
  }
  function plotIsActive(ev) {
    return !!(ev && !ev.stall && ev.outcome !== '悬案' && PLOT_ACTIVE_STAGES.indexOf(ev.stage) >= 0);
  }
  function plotSortActive(evs) {
    return evs.slice().sort((a, b) => {
      const ra = (a.stage === '收束' ? 100 : 0) + (PLOT_KIND_WEIGHT[a.kind] || 0);
      const rb = (b.stage === '收束' ? 100 : 0) + (PLOT_KIND_WEIGHT[b.kind] || 0);
      if (ra !== rb) return rb - ra;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }
  /* 主 AI 简报：只含台前；secret 只在进入「收束（揭晓）」阶段才出现（收束时机由副 API 决定）。 */
  function plotBriefText() {
    try {
      if (isLegacyChat()) return '';
      const state = readPlot();
      const active = plotSortActive((state.events || []).filter(plotIsActive));
      if (!active.length) return '';
      const base = readBase();
      let scenePresent = [];
      try { scenePresent = readStory().scene.present || []; } catch (e) {}
      const level = state.director.injectLevel;
      const cutFor = (ev) => {
        const arr = (ev.onstage || []).filter(Boolean);
        if (!arr.length) return '';
        const idx = (Number(ev.progress && ev.progress.rounds) || 0) % arr.length;
        return String(arr[idx] || '').slice(0, 90);
      };
      const lineFor = (ev, tag) => {
        const bits = [];
        bits.push(tag + '「' + ev.title + '」');
        bits.push('主语/事件主角：' + plotLeadLabel(ev) + '（' + plotAgencyLabel(ev.agency) + '）');
        bits.push('阶段：' + ev.stage);
        if (ev.kind) bits.push('类型：' + ev.kind);
        if (ev.next && ev.stage !== '收束') bits.push('下一步：' + String(ev.next).slice(0, 100));
        const cut = cutFor(ev);
        if (cut) bits.push('本轮可呈现的台前切口：' + cut);
        if (ev.progress && ev.progress.lastStep && ev.stage !== '收束') bits.push('事件主角近期动向（背景，不要直接写成完整场景）：' + String(ev.progress.lastStep).slice(0, 80));
        if (ev.stage === '收束' && ev.secret) bits.push('已达揭晓阶段：可结合以下真相写验证 / 揭晓（仅本轮；由符合人设且已介入调查的人完成，别让不擅推理的角色凭空想通）：' + String(ev.secret).slice(0, 240));
        if (ev.agency === 'player' && ev.stage !== '收束') {
          const pm = readPlayMode();
          bits.push(pm === 'god'
            ? '本事件等 <user> 行动：<user> 是普通角色，按其性格与处境自然演绎其行动即可'
            : (pm === 'observer'
              ? '本事件等 <user> 行动：可写 <user> 的小行动，但不要以其决定强推剧情'
              : '本事件需等玩家行动：不要替玩家决定或代写回应'));
        }
        if (ev.leadKind === '人物' && ev.leadId) {
          const inScene = scenePresent.indexOf(ev.leadId) >= 0;
          if (inScene) bits.push('事件主角当前在场：只按其性格、能力与身份自然行动，不要赋予其超出人设的洞察');
          else bits.push('事件主角当前不在场：不要切去写别处的完整场景，只写迹象、消息、转述或结果');
        }
        return '- ' + bits.join('｜');
      };
      const pmBrief = readPlayMode();
      const guardTxt = pmBrief === 'god' ? '' : (pmBrief === 'observer' ? '不要替 <user> 做重大决定、不要用 <user> 的决定强推剧情；' : '不要替玩家做决定/回应；');
      const lines = ['【剧情驱动 · 本轮简报】', '（仅供本轮演绎参考：不要照抄简报；' + guardTxt + '线索由谁发现 / 想通须符合在场人物的性格与能力，不得默认安在事件主角或不符合人设的人身上；未到揭晓阶段不要宣布结论。）'];
      lines.push(lineFor(active[0], '主事件'));
      if (level !== '轻' && active[1]) {
        const cut2 = cutFor(active[1]);
        if (cut2) lines.push('- 微痕「' + active[1].title + '」：' + cut2);
      }
      return lines.join('\n');
    } catch (e) { return ''; }
  }
  function plotBriefBlock() {
    const t = plotBriefText();
    return t ? ('\n' + t) : '';
  }
  /* ---- @ 行解析 / 应用（副 API 每轮轻同步） ---- */
  function plotAtParse(raw) {
    const line = String(raw == null ? '' : raw).trim();
    const m = line.match(/^[@＠]\s*(.*)$/);
    if (!m) return null;
    let parts = String(m[1] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim());
    parts = parts.filter((x, i) => i === 0 || x !== '');
    const head = parts.shift() || '';
    if (['剧情进展', '剧情', '事件进展'].indexOf(head) >= 0) {
      const title = parts.shift() || '';
      const fields = {};
      for (const p of parts) { const q = weKV(p); if (q) fields[q.k] = q.v; }
      return { kind: 'prog', title, fields, raw: line };
    }
    if (head === '线索' || head === '新线索') {
      /* v6.4.0：半自动模式下线索由作者锁定；仍识别此行，好让 plotApplyAt 给出明确拒绝理由（而不是「不认识的 @ 行」） */
      return { kind: 'clue', title: parts.shift() || '', raw: line };
    }
    if (head === '主角小步' || head === '主角动向') {
      const title = parts.shift() || '';
      return { kind: 'step', title, text: parts.join('｜').trim(), raw: line };
    }
    if (head === '台前切口' || head === '切口') {
      const title = parts.shift() || '';
      const fields = {};
      for (const p of parts) { const q = weKV(p); if (q) fields[q.k] = q.v; }
      const text = String(fields['内容'] || fields['切口'] || parts.join('｜')).replace(/^(?:内容|切口)\s*[:：]\s*/, '').trim();
      return { kind: 'cut', title, text, raw: line };
    }
    if (head === '验证') {
      /* v6.4.0：同上——半自动模式不再有验证状态机 */
      return { kind: 'verify', title: parts.shift() || '', raw: line };
    }
    if (head === '剧情收束' || head === '收束' || head === '完结' || head === '已完结' || head === '淡出' || head === '悬案') {
      const title = parts.shift() || '';
      let stage = head === '淡出' ? '淡出' : (head === '悬案' ? '悬案' : '已完结');
      let reason = '';
      for (const p of parts) {
        const q = weKV(p);
        if (q && /^(阶段|结果)$/.test(q.k)) { stage = /悬案/.test(q.v) ? '悬案' : (/淡出/.test(q.v) ? '淡出' : '已完结'); }
        else if (q && /^(原因|说明|备注)$/.test(q.k)) reason = q.v;
        else if (/^(收束|完结|已完结|结案|已结案|结束|悬案|淡出)$/.test(p)) stage = /悬案/.test(p) ? '悬案' : (/淡出|结束/.test(p) ? '淡出' : '已完结');
        else if (p) reason = reason ? (reason + '｜' + p) : p;
      }
      return { kind: 'close', title, stage, reason, raw: line };
    }
    return null;
  }
  const PLOT_PROC_KEYS = ['stage', 'desc', 'next', 'onstage', 'progress', 'stall', 'blockWhy', 'resumeWhen', 'outcome', 'closedAt', 'reason', 'updatedAt'];
  function plotSnapProcOf(ev) {
    const o = {};
    for (const k of PLOT_PROC_KEYS) o[k] = (k === 'onstage' || k === 'progress') ? JSON.parse(JSON.stringify(ev[k] == null ? (k === 'onstage' ? [] : {}) : ev[k])) : ev[k];
    return o;
  }
  function plotRestoreProcInto(state, snap) {
    if (!snap) return 0;
    let changed = 0;
    if (snap.proc && typeof snap.proc === 'object') {
      for (const ev of (state.events || [])) {
        if (!ev || !snap.proc[ev.id] || ev.pin) continue;
        const p = snap.proc[ev.id];
        for (const k of PLOT_PROC_KEYS) {
          if (Object.prototype.hasOwnProperty.call(p, k)) {
            ev[k] = (k === 'onstage' || k === 'progress') ? JSON.parse(JSON.stringify(p[k])) : p[k];
          }
        }
        changed++;
      }
      return changed;
    }
    /* 兼容旧快照（曾存整份 events[]）：只按 id 回填过程字段，不删作者新建事件、不覆盖锁定三要素/标题/主角/锁线 */
    if (Array.isArray(snap.events)) {
      const byId = {};
      for (const old of snap.events) if (old && old.id) byId[old.id] = old;
      for (const ev of (state.events || [])) {
        if (!ev || !byId[ev.id] || ev.pin) continue;
        const old = byId[ev.id];
        for (const k of PLOT_PROC_KEYS) {
          if (Object.prototype.hasOwnProperty.call(old, k)) {
            ev[k] = (k === 'onstage' || k === 'progress') ? JSON.parse(JSON.stringify(old[k])) : old[k];
          }
        }
        changed++;
      }
    }
    return changed;
  }
  function plotEnsureSnap(state, layer) {
    if (!state.snaps) state.snaps = {};
    const key = layer && layer.mkey;
    if (!key) return;
    if (!state.snaps[key]) {
      const proc = {};
      for (const ev of (state.events || [])) if (ev && ev.id) proc[ev.id] = plotSnapProcOf(ev);
      state.snaps[key] = { proc, floor: Number(layer.floor) || 0, at: Date.now() };
      const ks = Object.keys(state.snaps);
      if (ks.length > PLOT_SNAP_MAX) {
        ks.sort((a, b) => (Number(state.snaps[a] && state.snaps[a].at) || 0) - (Number(state.snaps[b] && state.snaps[b].at) || 0));
        while (ks.length > PLOT_SNAP_MAX) delete state.snaps[ks.shift()];
      }
    }
  }
  function plotApplyAt(base, raw, layer) {
    const p = plotAtParse(raw);
    if (!p) return { applied: false, why: '不认识的 @ 行（只认 @ 场景 / @ 事件 / @ 剧情进展 / @ 主角小步 / @ 台前切口 / @ 剧情收束）' };
    if (p.kind === 'clue' || p.kind === 'verify') {
      return { applied: false, why: '半自动模式：思路种子 / 线索清单 / 真相由作者锁定，AI 不能写 @ 线索 或 @ 验证；请用 @ 台前切口 / @ 主角小步 安排投放与推进' };
    }
    const state = readPlot();
    const ev = plotFindEvent(state, p.title);
    if (!ev) return { applied: false, why: '找不到剧情事件「' + String(p.title || '').slice(0, 30) + '」（先在「引擎」页新建）' };
    if (ev.pin) return { applied: false, why: '事件「' + ev.title + '」已锁线，AI 不能改（作者手动解锁后再试）' };
    if (ev.outcome === '悬案') return { applied: false, why: '事件「' + ev.title + '」已记为悬案（终态，只有作者在「引擎」页「重开」才能继续）；AI 不再更新' };
    /* 快照必须在任何改动之前拍（否则删楼回退会恢复到改了一半的状态） */
    plotEnsureSnap(state, layer);
    let mutated = false;
    if (p.kind === 'prog') {
      const fs = p.fields || {};
      const nextStage = fs['阶段'] ? String(fs['阶段']).trim() : '';
      if (nextStage) {
        if (PLOT_STAGES.indexOf(nextStage) < 0) return { applied: false, why: '阶段「' + nextStage + '」无效（可用：' + PLOT_STAGES.join('/') + '）' };
        /* v6.4.0：收束时机由副 API 按正文自然程度决定（不再有线索 / 轮数 / 验证门槛） */
        if (ev.stage !== nextStage) { ev.stage = nextStage; mutated = true; if (nextStage === '收束' || nextStage === '已完结' || nextStage === '淡出') ev.closedAt = Date.now(); }
      }
      if (fs['状态'] != null && String(fs['状态']).trim()) { ev.desc = String(fs['状态']).trim().slice(0, 400); mutated = true; }
      if (fs['下一步'] != null) { ev.next = String(fs['下一步']).trim().slice(0, 240); mutated = true; }
      if (fs['时机'] != null) { ev.when = String(fs['时机']).trim().slice(0, 80); mutated = true; }
      /* v6.2.2：受阻（暂时不具备调查条件）—— 设/解除暂搁并记原因、恢复条件；不要与「悬案」混淆 */
      if (fs['受阻'] != null) {
        const w = String(fs['受阻']).trim();
        if (/^(?:无|否|none|解除|false|0)$/i.test(w)) { ev.stall = false; ev.blockWhy = ''; ev.resumeWhen = ''; mutated = true; }
        else if (w) { ev.stall = true; ev.blockWhy = w.slice(0, 80); mutated = true; }
      }
      if (fs['恢复'] != null) {
        const rw = String(fs['恢复']).trim();
        ev.resumeWhen = /^(?:无|否|none|false|0)$/i.test(rw) ? '' : rw.slice(0, 80);
        if (ev.resumeWhen && !ev.stall && fs['受阻'] == null) ev.stall = true;
        mutated = true;
      }
      if (!mutated) return { applied: false, why: '@ 剧情进展 行没有可应用的字段（状态 / 下一步 / 阶段 / 时机 / 受阻 / 恢复）' };
    } else if (p.kind === 'step') {
      if (ev.agency === 'player') return { applied: false, why: '事件「' + ev.title + '」推进权是 player（等玩家行动），不能写 @ 主角小步' };
      if (!p.text) return { applied: false, why: '@ 主角小步 行缺少内容' };
      const fl = Number(layer && layer.floor) || 0;
      const cd = Number(ev.progress.cooldown) || 0;
      if (fl && ev.progress.lastStepFloor && (fl - ev.progress.lastStepFloor) < cd) {
        return { applied: false, why: '事件「' + ev.title + '」主角小步冷却中（间隔 ' + cd + ' 轮）' };
      }
      ev.progress.steps = (Number(ev.progress.steps) || 0) + 1;
      ev.progress.lastStep = p.text.slice(0, 200);
      if (fl) ev.progress.lastStepFloor = fl;
      mutated = true;
    } else if (p.kind === 'cut') {
      if (!p.text) return { applied: false, why: '@ 台前切口 行缺少内容' };
      const t = p.text.slice(0, 90);
      if ((ev.onstage || []).indexOf(t) < 0) ev.onstage = (ev.onstage || []).concat([t]).slice(-3);
      mutated = true;
    } else if (p.kind === 'close') {
      if (p.stage === '悬案') {
        const chk = plotUnsolvedCheck(ev, p.reason);
        if (!chk.ok) return { applied: false, why: chk.why };
        ev.outcome = '悬案';
        ev.stage = '已完结';
        ev.closedAt = Date.now();
        ev.reason = String(p.reason || '').trim().slice(0, 200);
        ev.stall = false; ev.blockWhy = ''; ev.resumeWhen = '';
        mutated = true;
      } else {
        ev.outcome = '';
        ev.stage = p.stage === '淡出' ? '淡出' : (p.stage === '已完结' ? '已完结' : '收束');
        ev.closedAt = Date.now();
        ev.reason = String(p.reason || '').trim().slice(0, 200);
        mutated = true;
      }
    }
    if (!mutated) return { applied: false, why: '@ 行没有产生变化' };
    ev.updatedAt = Date.now();
    writePlot(state);
    return { applied: true, kind: p.kind, title: ev.title };
  }
  /* 每轮副 API 有效回复：所有活跃未终态、未暂搁/未受阻事件 rounds +1（按楼层快照，可删楼回退） */
  function plotTickRounds(layer) {
    const state = readPlot();
    const evs = (state.events || []).filter((e) => e && !e.pin && plotIsActive(e));
    if (!evs.length) return 0;
    plotEnsureSnap(state, layer);
    for (const e of evs) {
      e.progress.rounds = (Number(e.progress.rounds) || 0) + 1;
      e.progress.seenClueRev = Number(e.clueRev) || 0;   // v6.4.0：副 API 本轮已看到最新线索清单（清「作者刚更新线索」提示）
    }
    writePlot(state);
    return evs.length;
  }
  function plotDropFloorKeys(keys) {
    const state = readPlot();
    const kill = Array.isArray(keys) ? keys : [keys];
    let changed = 0;
    for (const k of kill) {
      if (!k) continue;
      const snap = state.snaps && state.snaps[String(k)];
      if (snap) { changed += plotRestoreProcInto(state, snap); delete state.snaps[String(k)]; changed++; }
    }
    if (changed) writePlot(state);
    return changed;
  }
  function plotRebuildAfterChat() {
    try {
      const state = readPlot();
      const snapKeys = Object.keys(state.snaps || {});
      if (!snapKeys.length) return 0;
      let arr = [];
      try { arr = ctx().chat || []; } catch (e) { arr = []; }
      const alive = {};
      for (const m of arr) if (m && !m.is_user) alive[weKey(m)] = 1;
      const dead = [];
      let changed = 0;
      for (const k of snapKeys) {
        if (!alive[k]) {
          const sn = state.snaps[k] || {};
          dead.push({ key: k, floor: Number(sn.floor) || 0, at: Number(sn.at) || 0, snap: sn });
          delete state.snaps[k];
          changed++;
        }
      }
      if (dead.length) {
        dead.sort((a, b) => (b.floor - a.floor) || (b.at - a.at));
        const latest = dead[0];
        const aliveLater = Object.keys(state.snaps || {}).some((k) => (Number(state.snaps[k] && state.snaps[k].floor) || 0) > latest.floor);
        if (!aliveLater && latest.snap) {
          changed += plotRestoreProcInto(state, latest.snap);
        }
      }
      if (changed) writePlot(state);
      return changed;
    } catch (e) { return 0; }
  }
  /* ---- 每轮管理员上下文 & 总编剧策划 ---- */
  function plotAdminContextText() {
    const state = readPlot();
    const evs = (state.events || []).filter((e) => e && e.stage !== '淡出' && e.stage !== '已完结');
    if (!evs.length) return '';
    const base = readBase();
    const lines = [];
    for (const e of evs) {
      const pr = e.progress || {};
      const clueDirty = (Number(e.clueRev) || 0) > (Number(pr.seenClueRev) || 0) && !e.pin && !e.stall && e.outcome !== '悬案';
      const bits = [
        '[事件] ' + e.title + '｜类型:' + e.kind + '｜事件主角:' + plotLeadLabel(e) + '(' + e.leadId + ')'
          + (e.assist ? '｜协助:' + e.assist : '')
          + '｜推进权:' + e.agency + '（' + plotAgencyLabel(e.agency) + '）'
          + '｜阶段:' + e.stage + (e.when ? '｜时机:' + e.when : '')
          + '｜已同步轮数:' + (Number(pr.rounds) || 0) + '｜主角小步:' + (Number(pr.steps) || 0) + '｜冷却:' + (pr.cooldown == null ? 2 : pr.cooldown)
          + (pr.lastStepFloor ? '｜上次小步楼层:' + pr.lastStepFloor : '')
          + (e.pin ? '｜🔒已锁线(不可改)' : '')
          + (e.outcome === '悬案' ? '｜结局:悬案（终态，不要写 @ 行；只有作者可重开）' : '')
          + (e.stall ? ('｜⏸受阻:' + (e.blockWhy || '未写原因') + (e.resumeWhen ? '（恢复:' + e.resumeWhen + '）' : '')) : ''),
        '  Seed（作者想法种子 · 只读）: ' + (e.seed || '（空）'),
        '  线索清单（作者锁定 · 只读素材；只能安排在正文投放，不能增删改）: '
          + ((e.clues || []).length
            ? e.clues.map((c) => '[' + plotClueTag(c, base) + '] ' + c.text + (c.source ? '（' + c.source + '）' : '') + (c.note ? '（' + c.note + '）' : '')).join(' ｜ ')
            : '（作者未填线索）'),
        '  真相（作者锁定 · 主 AI 不可见；只在阶段进入 收束 后主 AI 才会拿到并要求揭晓）: ' + (e.secret || '（空）'),
        '  Desc（当前进展 · 可更新）: ' + (e.desc || '（空）'),
        '  Next: ' + (e.next || '（空）'),
        '  台前切口: ' + ((e.onstage || []).join(' ／ ') || '（空）'),
      ];
      if (clueDirty) bits.push('  ⚠ 作者在上次同步后更新了线索清单：请检查台前切口是否仍适用；必要时用 @ 台前切口 / @ 主角小步 安排新线索的投放（线索文本 / 种子 / 真相不可改）。');
      if (pr.lastStep) bits.push('  主角近期小步: ' + pr.lastStep);
      if (e.reason) bits.push('  收束/淡出原因: ' + e.reason);
      lines.push(bits.join('\n'));
    }
    return '【活跃剧情事件（含作者种子 / 线索清单 / 真相；仅你与作者可见，主 AI 永远看不到真相）】\n' + lines.join('\n')
      + '\n（轻同步规则：只根据本轮正文与事件既有 Seed / Next / 线索清单证据写 @ 行；无变化不要写。'
      + ' @ 剧情进展｜事件标题｜阶段:…｜状态:…｜下一步:…｜时机:…｜受阻:原因｜恢复:条件（状态=当前进展，只写正文已发生的新变化）；'
      + ' @ 主角小步｜事件标题｜…（仅 world/co 事件，玩家没参与且符合时机/冷却时，主角做的一小步：准备/打探/写信/赶路/托人/试探；须符合主角性格、能力与身份；不结算关键结果、不替玩家回应）；'
      + ' @ 台前切口｜事件标题｜…（给主 AI 的可见迹象 / 线索苗头，不含真相）；'
      + ' @ 剧情收束｜事件标题｜收束/淡出/悬案｜原因:…（收束时机由你按正文自然程度决定；进入收束后主 AI 才会拿到真相并写验证/揭晓）。'
      + ' **半自动分工（硬规则）**：思路种子 / 线索清单 / 真相由作者锁定——不要写 @ 线索 / @ 验证（会被挡下），也不能新增 / 改写 / 删除事件里的线索、种子或真相；线索只能随正文自然带出（写进 @ 台前切口 或 @ 主角小步）。'
      + ' 线索由谁发现 / 想通要符合该人物的性格、智力、知识与身份（笨拙 / 不擅推理者不能无依据地想通关键线索；线索有「建议经手」时优先按建议安排，别默认安在事件主角头上）。'
      + ' 暂时不具备调查条件（人物外出 / 等时间 / 不在场）写 @ 剧情进展｜标题｜受阻:原因｜恢复:条件，不要当悬案；悬案只在明确无法继续调查（证据被毁 / 关键人已死 / 线索全断）时写 @ 剧情收束｜标题｜悬案｜原因:…。锁线事件一律不要写。）';
  }
  function plotPlanSystemPrompt() {
    return [
      '你是「世界基底」的剧情总编剧（过程策划），负责为作者已定好的事件完善「过程」：阶段建议、时机、下一步、台前切口。只输出一个 <plot_plan>…</plot_plan> 区块，不要解释、不要区块外文字。',
      '',
      '输出格式（只策划目标事件一个块）：',
      '<plot_plan>',
      'Stage: 起线/延展/成形（建议当前阶段；不要写 收束 / 淡出）',
      'When: 时机 / 触发条件（可选，如 每 2 轮 / 收到回信时）',
      'Next: 下一步有依据的变化或恢复条件（≤120 字；指向可探索的线索方向，不要写成答案）',
      'Onstage: 台前切口 1 || 台前切口 2（1–3 条，每条 ≤60 字：主 AI 可见的迹象 / 线索苗头，绝不能包含真相）',
      '</plot_plan>',
      '',
      '规则：',
      '1. 事件的「想法种子 / 线索清单 / 真相」由作者锁定：你不得改写、新增、删除或替换它们，输出里也不要直接写真相答案。',
      '2. 台前切口与真相严格分离：Onstage 只写正文可自然出现的迹象 / 消息 / 他人转述，不含真相，也不要写成「某角色已发现 / 已想通」。',
      '3. 围绕作者给的线索清单安排过程：优先把尚未呈现的线索写进台前切口或下一步；线索由谁发现 / 想通要符合该人物性格与能力（线索有「建议经手」时按它安排，别默认交给事件主角或明显不擅推理的人）。',
      '4. 事件主角应能主动推进（准备、打探、联系、赶路等小步），但不得替玩家做决定 / 回应、不得直接结算关键结果。',
      '5. 设计成可失手的路线而非固定流程：线索可能被毁 / 丢失或需要替代来源时留出空间；不要设计「必须拿到唯一某个物品才能推进、丢了就无解」的线性流程。',
      '6. 字段保持简短；宁缺勿滥；不要输出 <world_edit> 或设定条目改动。',
    ].join('\n');
  }
  function plotPlanUserPrompt(eventId) {
    const state = readPlot();
    const ev = (state.events || []).find((e) => e.id === String(eventId));
    if (!ev) return '';
    const base = readBase();
    const others = (state.events || []).filter((e) => e && e.id !== ev.id && e.stage !== '淡出' && e.stage !== '已完结')
      .map((e) => '- ' + e.title + '（' + e.kind + '｜' + e.stage + '｜' + plotLeadLabel(e) + '）').join('\n') || '（无）';
    let scene = '';
    try { const sc = readStory().scene; scene = '时间：' + (sc.time || '未填') + '；地点：' + (sc.place || '未填') + '；在场：' + (storySceneNames(base, sc.present).join('、') || '未填'); } catch (e) {}
    return [
      '【本书 / 聊天近期正文（供策划参考，最高事实基准）】',
      mgrRecentDialogue(4) || '（没有对话）',
      '',
      '【当前场景】' + scene,
      '',
      '【本次要策划的目标事件（种子 / 线索清单 / 真相由作者锁定；你只完善过程）】',
      JSON.stringify({
        title: ev.title, kind: ev.kind, lead: plotLeadLabel(ev), agency: ev.agency, stage: ev.stage,
        when: ev.when, seed: ev.seed, desc_now: ev.desc, next: ev.next, onstage: ev.onstage,
        clues: ev.clues.map((c) => ({ tag: plotClueTag(c, base), text: c.text, source: c.source || undefined, note: c.note || undefined })),
        secret_for_reference_only_never_put_in_onstage: ev.secret || undefined,
      }, null, 2),
      '',
      '【其他活跃事件（避免撞车 / 抢同一个线索）】\n' + others,
      '',
      '【任务】请为「' + ev.title + '」输出 <plot_plan>（只含 Stage / When / Next / Onstage）；不要改种子 / 线索 / 真相。',
    ].join('\n');
  }
  let plotPlanDraft = null;
  function plotPlanParse(raw) {
    const txt = String(raw == null ? '' : raw).replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '');
    const m = txt.match(/<plot_plan>([\s\S]*?)<\/plot_plan>/i);
    const fence = String.fromCharCode(96, 96, 96);
    const block = (m ? m[1] : txt).split(fence).join('\n');
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = { stage: '', when: '', next: '', onstage: [] };
    let seen = false;
    for (const ln of lines) {
      const mm = ln.match(/^(Stage|When|Next|Onstage)\s*[:：]\s*(.*)$/i);
      if (!mm) continue;
      const key = mm[1].toLowerCase(), val = String(mm[2] || '').trim();
      if (key === 'stage') { out.stage = ['起线', '延展', '成形'].indexOf(val) >= 0 ? val : ''; seen = true; }
      else if (key === 'when') { out.when = val; seen = true; }
      else if (key === 'next') { out.next = val; seen = true; }
      else if (key === 'onstage') { out.onstage = val.split(/\s*(?:\|\||／)\s*/).map((x) => x.trim()).filter(Boolean).slice(0, 3); seen = true; }
    }
    return seen ? out : null;
  }
  let plotBusy = false;
  async function plotPlanGene(eventId) {
    if (plotBusy) { toast('info', '策划进行中，稍等…'); return null; }
    const state = readPlot();
    const ev = (state.events || []).find((e) => e.id === String(eventId));
    if (!ev) { toast('warning', '找不到这条事件。'); return null; }
    if (ev.outcome === '悬案') { toast('warning', '该事件已记为悬案；先在卡片点「重开」再让 AI 策划。'); return null; }
    if (isLegacyChat()) { toast('warning', '旧结构聊天只能只读。'); return null; }
    plotBusy = true;
    try {
      const raw = await orgCallModel(plotPlanSystemPrompt(), plotPlanUserPrompt(ev.id));
      const draft = plotPlanParse(raw);
      if (!draft) { toast('warning', '总编剧返回里没有可用的 <plot_plan> 区块。'); return null; }
      plotPlanDraft = { id: ev.id, draft: draft, raw: String(raw || '').slice(0, 2000) };
      openPlotPlanSheet();
      return draft;
    } catch (e) {
      toast('warning', '剧情策划失败：' + String((e && e.message) || e).slice(0, 120));
      return null;
    } finally { plotBusy = false; }
  }
  function openPlotPlanSheet() {
    if (!plotPlanDraft) return;
    const st = readPlot();
    const ev = (st.events || []).find((e) => e.id === plotPlanDraft.id);
    if (!ev) { toast('warning', '目标事件已不存在。'); return; }
    const d = plotPlanDraft.draft;
    const body = '<div class="sjda-sheetnote" style="margin-top:0">总编剧策划预览（<b>尚未应用</b>）；只完善<b>过程</b>（阶段 / 时机 / 下一步 / 台前切口）。<b>想法种子 / 线索清单 / 真相保持不变</b>（旧过程值会自动记入历史，可撤销）。</div>'
      + '<div class="sjda-formhint">目标事件：<b>' + esc(ev.title) + '</b>（' + esc(ev.kind) + ' · 主角 ' + esc(plotLeadLabel(ev)) + ' · ' + esc(plotAgencyLabel(ev.agency)) + '）</div>'
      + '<pre class="sjda-injtext" data-sjda-drvplanpreview="1">' + esc([
        'Stage: ' + (d.stage || (ev.stage + '（不变）')),
        'When: ' + (d.when || (ev.when || '（空）')),
        'Next: ' + (d.next || '（空）'),
        'Onstage: ' + (d.onstage.join(' || ') || '（空）'),
      ].join('\n')) + '</pre>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: '总编剧策划预览',
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-drvplanapply="1">应用策划</button>',
    });
  }
  function plotPlanApply() {
    if (!plotPlanDraft) { closeSheet(); return; }
    const state = readPlot();
    const ev = (state.events || []).find((e) => e.id === plotPlanDraft.id);
    if (!ev) { closeSheet(); toast('warning', '目标事件已不存在。'); return; }
    const d = plotPlanDraft.draft;
    plotHistoryPush(state);
    if (d.when) ev.when = d.when.slice(0, 80);
    if (d.next) ev.next = d.next.slice(0, 240);
    if (d.onstage && d.onstage.length) ev.onstage = d.onstage.slice(0, 3).map((x) => x.slice(0, 90));
    if (d.stage && ['起线', '延展', '成形'].indexOf(d.stage) >= 0) ev.stage = d.stage;
    ev.updatedAt = Date.now();
    writePlot(state);
    plotPlanDraft = null;
    closeSheet();
    inject(); rerender({ top: true });
    toast('success', '已应用总编剧策划到「' + ev.title + '」。');
  }
  /* ---- 引擎页 UI ---- */
  function plotLeadOptionsHtml(base, curVal) {
    const opt = (v, label) => '<option value="' + esc(v) + '"' + (curVal === v ? ' selected' : '') + '>' + esc(label) + '</option>';
    let out = opt('__env', '无（环境 / 制度）') + opt('player', '玩家');
    for (const catName of ['角色', '势力组织']) {
      const c = (base.cats || []).find((x) => x.name === catName);
      if (!c) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (catName === '角色' && String(it.sub || '') !== '人物') continue;
        const v = catName === '角色' ? ('char:' + it.id) : ('org:' + it.id);
        out += opt(v, (catName === '角色' ? '人物 · ' : '势力 · ') + String(it.title || '（无标题）'));
      }
    }
    return out;
  }
  function plotLeadToVal(ev) {
    if (!ev) return '__env';
    if (ev.leadKind === '玩家' || ev.leadId === 'player') return 'player';
    if (ev.leadKind === '势力' && ev.leadId) return 'org:' + ev.leadId;
    if (ev.leadKind === '人物' && ev.leadId) return 'char:' + ev.leadId;
    return '__env';
  }
  function plotLeadFromVal(base, val) {
    const v = String(val || '');
    if (v === 'player') return { leadKind: '玩家', leadId: 'player', leadName: '玩家' };
    if (v === '__env' || !v) return { leadKind: '环境', leadId: '', leadName: '' };
    const i = v.indexOf(':');
    const typ = v.slice(0, i), id = v.slice(i + 1);
    const loc = findItemById(base, id);
    const nm = loc && loc.item ? String(loc.item.title || '') : '';
    return { leadKind: typ === 'org' ? '势力' : '人物', leadId: id, leadName: nm };
  }
  /* v6.4.0：线索行编辑器 —— 物品关联下拉（读设定库「器物」条目，id 存 itemId）+ 待建立名 + 建议经手 */
  function plotItemOptionsHtml(base, curSel) {
    const opt = (v, label) => '<option value="' + esc(v) + '"' + (curSel === v ? ' selected' : '') + '>' + esc(label) + '</option>';
    let out = opt('', '不关联器物') + opt('__pending', '待建立（还没写进设定库）');
    const c = (base.cats || []).find((x) => x.name === '器物');
    let hit = false;
    for (const it of ((c && c.items) || [])) {
      if (!it || it.rel) continue;
      if (curSel === 'item:' + it.id) hit = true;
      out += opt('item:' + it.id, '器物 · ' + String(it.title || '（无标题）'));
    }
    /* 关联的器物条目已被删：保留原 itemId 作为选项，避免编辑保存时静默丢失关联 */
    if (!hit && /^item:/.test(String(curSel || ''))) out += opt(curSel, '器物 · （条目已删除）');
    return out;
  }
  function plotClueRowHtml(base, c) {
    const o = c || {};
    const type = PLOT_CLUE_TYPES.indexOf(String(o.type || '')) >= 0 ? String(o.type) : '其他';
    const isItem = type === '物品';
    const sel = o.itemId ? ('item:' + o.itemId) : (o.itemName ? '__pending' : '');
    const pendName = o.itemId ? '' : (o.itemName || '');
    return '<div class="sjda-cluerow" data-sjda-cluerow="1" data-sjda-cid="' + esc(o.id || '') + '" style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:8px">'
      + '<select class="sjda-input sjda-pinput" style="width:78px" data-sjda-cluetype="1">' + PLOT_CLUE_TYPES.map((x) => '<option value="' + x + '"' + (type === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>'
      + '<input class="sjda-input" style="flex:1;min-width:140px" data-sjda-cluetext="1" value="' + esc(o.text || '') + '" placeholder="线索内容（物品 / 他人无意中的言语 / 其他）">'
      + '<label style="white-space:nowrap"><input type="checkbox" data-sjda-cluekey="1"' + (o.key ? ' checked' : '') + '> 关键</label>'
      + '<input class="sjda-input" style="width:100px" data-sjda-cluesrc="1" value="' + esc(o.source || '') + '" placeholder="来源（可选）">'
      + '<input class="sjda-input" style="width:120px" data-sjda-cluehint="1" value="' + esc(o.hintWho || '') + '" placeholder="建议经手人（可选）">'
      + '<span data-sjda-clueitembox="1" style="display:' + (isItem ? 'flex' : 'none') + ';flex-wrap:wrap;gap:4px;align-items:center;width:100%">'
      + '<select class="sjda-input sjda-pinput" style="flex:1;min-width:150px" data-sjda-clueitem="1">' + plotItemOptionsHtml(base, sel) + '</select>'
      + '<input class="sjda-input" style="width:150px" data-sjda-clueitemname="1" value="' + esc(pendName) + '" placeholder="待建立器物名">'
      + '</span>'
      + '<button class="sjda-mini sjda-mini-danger" data-sjda-cluedel="1" title="移除这条线索">移除</button>'
      + '</div>';
  }
  function plotCollectClues(sh) {
    const out = [];
    Array.from(sh.querySelectorAll('[data-sjda-cluerow]')).forEach((row) => {
      const q = (a) => row.querySelector('[' + a + ']');
      const val = (a) => { const el = q(a); return el ? String(el.value == null ? '' : el.value).trim() : ''; };
      const text = val('data-sjda-cluetext');
      if (!text) return;
      const type = PLOT_CLUE_TYPES.indexOf(val('data-sjda-cluetype')) >= 0 ? val('data-sjda-cluetype') : '其他';
      const itemSel = val('data-sjda-clueitem');
      let itemId = '', itemName = '';
      if (type === '物品') {
        if (itemSel.indexOf('item:') === 0) itemId = itemSel.slice(5);
        else if (itemSel === '__pending') itemName = val('data-sjda-clueitemname');
      }
      out.push(plotClueNorm({
        id: row.getAttribute('data-sjda-cid') || '',
        text, type,
        key: !!((q('data-sjda-cluekey') || {}).checked),
        itemId, itemName,
        hintWho: val('data-sjda-cluehint'),
        source: val('data-sjda-cluesrc'),
        note: '',
      }));
    });
    return out.slice(0, 30);
  }
  function openPlotSheet(id) {
    const base = readBase();
    const state = readPlot();
    const ev = id ? (state.events || []).find((e) => e.id === String(id)) : null;
    if (id && !ev) { toast('warning', '找不到这条事件。'); return; }
    const e = ev || plotEventNorm({ title: '', kind: '主线', leadKind: '环境', agency: 'world', stage: '起线' });
    const sel = (attr, vals, cur) => '<select class="sjda-input sjda-pinput" ' + attr + '="1">'
      + vals.map((v) => '<option value="' + esc(v[0]) + '"' + (String(cur) === String(v[0]) ? ' selected' : '') + '>' + esc(v[1]) + '</option>').join('') + '</select>';
    const moreOpen = e.kind === '悬念';
    const clueRows = (e.clues || []).map((c) => plotClueRowHtml(base, c)).join('');
    const body = '<div class="sjda-sheetnote" style="margin-top:0">'
      + '<b>半自动模式</b>：<b>想法种子 / 线索清单 / 真相</b>由你锁定，副 API 只能写过程（阶段 / 下一步 / 台前切口 / 收束时机）；只有<b>标题</b>必填。线索「物品」可直接关联设定库「器物」条目（改名自动跟随）；还没建的器物选「待建立」先记名字，建好后再回来关联。'
      + '</div>'
      + '<div class="sjda-field"><label class="sjda-flabel">标题<span class="sjda-freq">*</span></label><input class="sjda-input" data-sjda-drv-title="1" value="' + esc(e.title) + '" placeholder="如 藏宝图疑云"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">类型</label>' + sel('data-sjda-drv-kind', [['主线', '主线'], ['悬念', '悬念'], ['支线', '支线'], ['倒计时', '倒计时']], e.kind) + '</div>'
      + '<div class="sjda-field"><label class="sjda-flabel">事件主角（主动推动者）</label><select class="sjda-input sjda-pinput" data-sjda-drv-lead="1">' + plotLeadOptionsHtml(base, plotLeadToVal(e)) + '</select><div class="sjda-formnote">选「无（环境 / 制度）」= 没有具体人物，按世界自身推进。</div></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">想法种子<span class="sjda-formnote">作者锁定（AI 只读）；写这件事的起点 / 你大概想往哪走（不写经过、不写怎么发生）</span></label><textarea class="sjda-textarea" data-sjda-drv-seed="1" rows="3" placeholder="例：主角在客栈收到一张缺角藏宝图，谁寄的、缺角在哪都不知道；想查清缺角下落">' + esc(e.seed || '') + '</textarea></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">线索清单<span class="sjda-formnote">作者锁定，AI 只读素材（副 API 只安排投放，不改内容）；「物品」可关联设定库「器物」或先写待建立名；「关键」仅作提示（不参与校验）；「建议经手人」可选（让副 API 优先按此人安排发现 / 想通）</span></label>'
      + '<div data-sjda-drv-clues="1">' + (clueRows || '') + '</div>'
      + '<button class="sjda-mini" data-sjda-clueadd="1">＋ 添加线索</button></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">真相<span class="sjda-formnote">作者锁定；仅副 API 与作者可见，永不提前注入主 AI —— 只有副 API 把阶段推进到「收束」后，简报才会带上它并要求揭晓</span></label><textarea class="sjda-textarea" data-sjda-drv-secret="1" rows="3" placeholder="例如：缺角其实藏在钟楼地下的铜匣里">' + esc(e.secret) + '</textarea></div>'
      + '<details class="sjda-fold" data-sjda-drv-more="1"' + (moreOpen ? ' open' : '') + '><summary>更多设置（可选）：协助方 / 推进权 / 阶段 / 时机 / 当前进展 / 下一步 / 台前切口 / 悬案</summary>'
      + '<div class="sjda-field"><label class="sjda-flabel">协助方<span class="sjda-formnote">可选，如 势力 / 同伴名字</span></label><input class="sjda-input" data-sjda-drv-assist="1" value="' + esc(e.assist) + '"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">推进权</label>' + sel('data-sjda-drv-agency', [['world', 'world：玩家不推主角也按规则小步推进'], ['co', 'co：玩家/主角都可推'], ['player', 'player：必须等玩家行动']], e.agency) + '</div>'
      + '<div class="sjda-field"><label class="sjda-flabel">阶段</label>' + sel('data-sjda-drv-stage', PLOT_STAGES.map((x) => [x, x]), e.stage) + '<div class="sjda-formnote">收束 / 揭晓时机默认由副 API 按正文自然程度决定（无轮数 / 线索数 / 验证门槛）；作者可随时手改或锁线。</div>'
      + '<label class="sjda-secrow" style="margin-top:6px"><input type="checkbox" data-sjda-drv-unsolved="1"' + (e.outcome === '悬案' ? ' checked' : '') + '> 悬案（明确无法继续调查）'
      + '<span>只有<b>明确无法继续</b>（证据已毁 / 关键人已死 / 线索全断）才勾；勾上后按「收束」结束，原因必填且不得是暂态理由。<b>暂时</b>不具备条件（外出 / 旅行 / 没空）请用「暂搁」或让管理员记<b>受阻</b>。</span></label>'
      + '<input class="sjda-input" style="margin-top:4px" data-sjda-drv-reason="1" value="' + esc(e.reason) + '" placeholder="悬案 / 淡出的原因（勾悬案时必填）">'
      + '</div>'
      + '<div class="sjda-field"><label class="sjda-flabel">时机 / 触发条件<span class="sjda-formnote">可选，如 每 2 轮 / 玩家到钟楼后 / 收到回信时</span></label><input class="sjda-input" data-sjda-drv-when="1" value="' + esc(e.when) + '"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">当前进展<span class="sjda-formnote">通常由副 API 自动维护（@ 剧情进展 状态:…）；也可手改（与想法种子分开）</span></label><textarea class="sjda-textarea" data-sjda-drv-desc="1" rows="2">' + esc(e.desc || '') + '</textarea></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">下一步 Next<span class="sjda-formnote">有依据的下一步 / 恢复条件；不要写成计划结局</span></label><textarea class="sjda-textarea" data-sjda-drv-next="1" rows="2">' + esc(e.next) + '</textarea></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">台前切口<span class="sjda-formnote">每行一条（最多 3 条）；给主 AI 的可见迹象 / 线索苗头，<b>绝不能写真相</b>。副 API 每轮会按线索清单追加新切口（旧的保留到被挤掉）；想立刻换掉旧切口可在这里手动清空 / 改写</span></label><textarea class="sjda-textarea" data-sjda-drv-onstage="1" rows="3">' + esc((e.onstage || []).join('\n')) + '</textarea></div>'
      + '</details>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: ev ? '编辑事件' : '新建事件',
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn" data-sjda-drvokplan="' + esc(ev ? ev.id : '') + '" title="先保存，再让副 API 总编剧完善过程（阶段 / 时机 / 下一步 / 台前切口），不改种子 / 线索 / 真相（先出预览再应用）">保存并让 AI 策划</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-drvok="' + esc(ev ? ev.id : '') + '">保存</button>',
    });
  }
  function plotSheetOk(id, opts) {
    const sh = sheetEl(); if (!sh) return;
    const get = (attr) => { const el = sh.querySelector('[' + attr + ']'); return el ? String(el.value == null ? '' : el.value) : ''; };
    const title = get('data-sjda-drv-title').trim().slice(0, 30);
    if (!title) { relLabelErr('事件标题不能为空。'); return; }
    const base = readBase();
    const state = readPlot();
    const ev0 = id ? (state.events || []).find((e) => e.id === String(id)) : null;
    if (id && !ev0) { relLabelErr('找不到这条事件（可能已被删除）。'); return; }
    if ((state.events || []).some((x) => x && x.id !== (ev0 && ev0.id) && String(x.title).trim() === title)) { relLabelErr('已有同名事件「' + title + '」。'); return; }
    const unsolved = !!(sh.querySelector('[data-sjda-drv-unsolved]') || {}).checked;
    const reason = get('data-sjda-drv-reason').trim().slice(0, 200);
    if (unsolved && !reason) { relLabelErr('勾选悬案时请填写原因（明确无法继续调查：证据被毁 / 关键人已死 / 线索全断）。'); return; }
    const lead = plotLeadFromVal(base, get('data-sjda-drv-lead'));
    const newClues = plotCollectClues(sh);
    const oldCluesJson = JSON.stringify((ev0 && ev0.clues) || []);
    const cluesChanged = !!ev0 && JSON.stringify(newClues) !== oldCluesJson;
    const wasUnsolved = !!(ev0 && ev0.outcome === '悬案');
    const ev = plotEventNorm(Object.assign({}, ev0 || {}, {
      id: ev0 ? ev0.id : plotNewId(),
      title,
      kind: get('data-sjda-drv-kind') || '主线',
      leadId: lead.leadId, leadName: lead.leadName, leadKind: lead.leadKind,
      assist: get('data-sjda-drv-assist'),
      agency: get('data-sjda-drv-agency') || 'world',
      stage: unsolved ? '已完结' : (get('data-sjda-drv-stage') || '起线'),
      outcome: unsolved ? '悬案' : '',
      reason: reason,
      when: get('data-sjda-drv-when'),
      seed: get('data-sjda-drv-seed').trim().slice(0, 400),
      desc: get('data-sjda-drv-desc'),
      next: get('data-sjda-drv-next'),
      onstage: get('data-sjda-drv-onstage').split(/\r?\n/).map((x) => x.trim()).filter(Boolean),
      secret: get('data-sjda-drv-secret'),
      clues: newClues,
      clueRev: ev0 ? ((Number(ev0.clueRev) || 0) + (cluesChanged ? 1 : 0)) : 0,
      createdAt: ev0 ? ev0.createdAt : Date.now(),
      updatedAt: Date.now(),
      closedAt: (unsolved || (ev0 && ev0.closedAt)) ? (ev0 && ev0.closedAt ? ev0.closedAt : Date.now()) : 0,
      progress: ev0 ? ev0.progress : undefined,
      stall: unsolved ? false : (ev0 ? ev0.stall : false),
      pin: ev0 ? ev0.pin : false,
    }));
    if (unsolved && ev0 && ev0.outcome !== '悬案') {
      const chk = plotUnsolvedCheck(ev0, reason);
      if (!chk.ok) toast('info', '提示：' + chk.why + '（你已手动标记悬案，AI 侧仍按规则校验。）');
    }
    plotHistoryPush(state);
    if (ev0) state.events = state.events.map((x) => x.id === ev0.id ? ev : x);
    else state.events = (state.events || []).concat([ev]);
    writePlot(state);
    closeSheet();
    inject(); rerender({ top: true });
    toast('success', ev0 ? '事件已更新。' : '事件已创建。');
    if (wasUnsolved && unsolved && cluesChanged) {
      toast('info', '线索已更新；事件仍是「悬案」（AI 不会动悬案）—— 要恢复推进请点卡片上的「重开」。');
    }
    /* v6.2.1：「保存并让 AI 策划」——保存成功后直接进入总编剧过程策划（先出预览，不自动应用） */
    if (opts && opts.plan) { plotPlanGene(ev.id).catch(() => {}); }
  }
  function plotToggleFlag(id, key) {
    const state = readPlot();
    const ev = (state.events || []).find((e) => e.id === String(id));
    if (!ev) return;
    ev[key] = !ev[key];
    /* v6.2.2：作者点「恢复推进」时清掉受阻原因 / 恢复条件（手动暂搁不带原因） */
    if (key === 'stall' && !ev.stall) { ev.blockWhy = ''; ev.resumeWhen = ''; }
    ev.updatedAt = Date.now();
    writePlot(state);
    inject(); rerender({ top: true });
    toast('info', '「' + ev.title + '」' + (key === 'stall' ? (ev.stall ? '已暂搁（不注入简报）' : '恢复推进') : (ev.pin ? '已锁线（AI 不能改）' : '已解锁')));
  }
  function plotAuthorClose(id, stage) {
    const state = readPlot();
    const ev = (state.events || []).find((e) => e.id === String(id));
    if (!ev) return;
    plotHistoryPush(state);
    ev.outcome = '';
    ev.stage = stage === '淡出' ? '淡出' : (stage === '收束' ? '收束' : '已完结');
    ev.closedAt = Date.now();
    ev.updatedAt = Date.now();
    writePlot(state);
    inject(); rerender({ top: true });
    toast('info', '「' + ev.title + '」已标记为 ' + ev.stage + '。');
  }
  /* v6.2.2：重开（只有作者能做）—— 悬案 / 收束 / 淡出 回到「成形」，清掉悬案标记与受阻 */
  function plotReopen(id) {
    const state = readPlot();
    const ev = (state.events || []).find((e) => e.id === String(id));
    if (!ev) return;
    plotHistoryPush(state);
    ev.stage = '成形';
    ev.outcome = '';
    ev.closedAt = 0;
    ev.reason = '';
    ev.stall = false; ev.blockWhy = ''; ev.resumeWhen = '';
    ev.updatedAt = Date.now();
    writePlot(state);
    inject(); rerender({ top: true });
    toast('success', '「' + ev.title + '」已重新开启（回到「成形」，可继续调查）。');
  }
  function plotDelete(id) {
    const state = readPlot();
    const ev = (state.events || []).find((e) => e.id === String(id));
    if (!ev) return;
    plotHistoryPush(state);
    state.events = (state.events || []).filter((e) => e.id !== String(id));
    writePlot(state);
    inject(); rerender({ top: true });
    toast('info', '事件「' + ev.title + '」已删除（可点撤销改动恢复）。');
  }
  function plotUndoHistory() {
    const state = readPlot();
    const h = state.history || [];
    if (!h.length) { toast('info', '没有可撤销的引擎改动。'); return; }
    const last = h[h.length - 1];
    state.history = h.slice(0, -1);
    if (Array.isArray(last.events)) state.events = last.events;
    writePlot(state);
    inject(); rerender({ top: true });
    toast('success', '已撤销上一次引擎改动。');
  }
  function plotPageHtml() {
    const state = readPlot();
    const base = readBase();
    const brief = plotBriefText();
    const evs = state.events || [];
    const activeN = evs.filter(plotIsActive).length;
    const levelSel = '<select class="sjda-input sjda-pinput" style="width:auto;display:inline-block" data-sjda-drvlevel="1">'
      + PLOT_INJECT_LEVELS.map((x) => '<option value="' + x + '"' + (state.director.injectLevel === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>';
    const card = (e) => {
      const badges = ['<span class="sjda-kind">' + esc(e.kind) + '</span>',
        '<span class="sjda-kind">' + esc(e.stage) + '</span>',
        '<span class="sjda-kind" title="推进权">' + esc(plotAgencyLabel(e.agency)) + '</span>',
        e.outcome === '悬案' ? '<span class="sjda-kind" title="悬案：明确无法继续调查（作者可重开）">悬案</span>' : '',
        e.stall ? '<span class="sjda-offbadge"' + (e.blockWhy ? ' title="' + esc('受阻：' + e.blockWhy) + '"' : '') + '>' + (e.blockWhy ? '受阻' : '暂搁') + '</span>' : '',
        e.pin ? '<span class="sjda-lockbadge" title="作者锁线：AI 不改">🔒</span>' : ''].join(' ');
      const clueLines = (e.clues || []).map((c) => '[' + plotClueTag(c, base) + '] ' + c.text + (c.source ? '（' + c.source + '）' : '')).join(' ／ ');
      const stallKey = (e.stall && (e.blockWhy || e.resumeWhen))
        ? ['受阻', (e.blockWhy || '未写原因') + (e.resumeWhen ? '（恢复条件：' + e.resumeWhen + '）' : '')]
        : null;
      const rows = [
        ['事件主角', plotLeadLabel(e) + '（' + plotAgencyLabel(e.agency) + '）' + (e.assist ? ' · 协助：' + e.assist : '')],
        ['时机 / 轮数', (e.when || '未设定') + ' · 已同步 ' + (e.progress.rounds || 0) + ' 轮 · 主角小步 ' + (e.progress.steps || 0) + ' 次' + (e.progress.lastStepFloor ? '（上次 F' + e.progress.lastStepFloor + '）' : '')],
        ['想法种子', e.seed || '（未填）'],
        ['当前进展', e.desc || '（未填）'],
        ['下一步', e.next || '（未填）'],
        ...(stallKey ? [stallKey] : []),
        ...(e.outcome === '悬案' ? [['结局', '悬案' + (e.reason ? '：' + e.reason : '（未写原因）')]] : []),
        ['台前切口', (e.onstage || []).join(' ／ ') || '（未填）'],
        ['真相', e.secret ? '已填写（仅副 API 与你可见；点「改」查看）' : '（未填）'],
        ['线索清单', clueLines || '（未填）'],
      ];
      return '<div class="sjda-pfcard" data-sjda-drvev="' + esc(e.id) + '">'
        + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">' + esc(e.title) + '</span> ' + badges + '<span class="sjda-grow"></span>'
        + '<button class="sjda-mini" data-sjda-drvedit="' + esc(e.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-ai" data-sjda-drvplan="' + esc(e.id) + '" title="让副 API 总编剧完善过程（阶段 / 时机 / 下一步 / 台前切口），不改种子 / 线索 / 真相（先预览再应用）">AI 策划</button>'
        + '</div>'
        + rows.map(([k, v]) => '<div class="sjda-pfkv"><span class="sjda-pfkv-k">' + esc(k) + '</span><span class="sjda-pfkv-v">' + esc(v) + '</span></div>').join('')
        + '<div class="sjda-itemrelacts">'
        + '<button class="sjda-mini" data-sjda-drvstall="' + esc(e.id) + '">' + (e.stall ? '恢复推进' : '暂搁') + '</button>'
        + '<button class="sjda-mini" data-sjda-drvpin="' + esc(e.id) + '">' + (e.pin ? '解锁' : '锁线') + '</button>'
        + (e.stage === '收束' || e.stage === '已完结' || e.stage === '淡出' || e.outcome === '悬案'
          ? '<button class="sjda-mini" data-sjda-drvreopen="' + esc(e.id) + '" title="重新开启：回到「成形」继续调查（清掉悬案标记与受阻）">重开</button>' : '')
        + '<button class="sjda-mini" data-sjda-drvclose="' + esc(e.id) + '">完结</button>'
        + '<button class="sjda-mini" data-sjda-drvfade="' + esc(e.id) + '">淡出</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-drvdel="' + esc(e.id) + '">删</button>'
        + '</div></div>';
    };
    return '<div class="sjda-form sjda-formpage sjda-engpage" data-sjda-engpage="1">'
      + '<div class="sjda-pfcard" data-sjda-engdir="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">剧情引擎</span><span class="sjda-pftag">副 API 每轮轻同步 · 因果由你手控</span><span class="sjda-grow"></span>'
      + (state.history && state.history.length ? '<button class="sjda-mini" data-sjda-drvundo="1" title="撤销上一次引擎改动（编辑 / 删 / 策划应用）">撤销改动</button>' : '')
      + '<button class="sjda-mini sjda-mini-ai" data-sjda-drvnew="1">＋ 新建事件</button></div>'
      + '<div class="sjda-formhint">半自动模式：每条事件的<b>想法种子 / 线索清单 / 真相</b>由你锁定；副 API 每轮轻同步只写<b>过程</b>（阶段 / 当前进展 / 下一步 / 台前切口 / 主角小步 / 何时收束），不改三要素。线索「物品」可关联设定库「器物」条目（待建立的建好后回事件里关联）；真相只给副 API 与你，永不提前注入主 AI（进入「收束」阶段后才会随简报给出）。<b>事件主角</b>与<b>推进权</b>：<b>world / co</b> 在玩家不推时由主角按冷却小步推进（只进台账/台前迹象，不写别处完整场景）；<b>player</b> 须等玩家行动。主 AI 只拿下方简报（1 主切口 + 可选 1 微痕）。活跃事件 ' + activeN + ' 条（上限 ' + state.director.maxActive + '）。</div>'
      + '<div class="sjda-formhint">简报侵入度：' + levelSel + '　<button class="sjda-mini" data-sjda-drvnow="1" title="立即让副 API 轻同步最后一条 AI 回复（通常每轮自动跑，这里手动触发）">立即轻同步</button></div>'
      + '</div>'
      + '<div class="sjda-pfcard" data-sjda-engbrief="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">本轮简报预览</span><span class="sjda-pftag">注入给主 AI 的原文（不含真相）</span></div>'
      + (brief ? '<pre class="sjda-injtext" data-sjda-drvbrief="1">' + esc(brief) + '</pre>' : '<div class="sjda-formhint" data-sjda-drvbrief="1">还没有活跃事件；新建事件并填上「台前切口」后，这里会出现本轮给主 AI 的简报。</div>')
      + '</div>'
      + ((evs.length ? evs.map(card).join('') : '<div class="sjda-pfcard"><div class="sjda-formhint" data-sjda-engempty="1">还没有剧情事件。点「＋ 新建事件」写下标题、想法种子、线索清单与真相；过程（阶段 / 下一步 / 台前切口 / 何时收束）交给副 API。</div></div>'))
      + '</div>';
  }

