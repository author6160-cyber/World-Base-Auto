  /* ---------- 3. 注入 ---------- */
  /* 触发分流判据（纯函数）。只依赖传入的参数、不碰任何全局状态 —— 这样手机脚本与桌面编辑器
   * 能用**同一份实现**，测试也才能喂"历史"来复现。
   *   it      条目
   *   texts   **最近 SCAN_DEPTH 条**消息的正文（调用方切好传进来，索引 0 = 最旧那条）
   *   hits    { 条目id: 最后一次命中的消息索引 }
   *   chatLen 当前消息总数（= ctx.chat.length）
   * 三条语义：
   *   ① 没填触发词 → 常驻，永远注入；
   *   ② 窗口内出现任一触发词 → 注入；
   *   ③ 距「最后一次命中」不超过 sticky 轮 → 仍注入（避免话题刚移开、这条就整条消失）。
   * ⚠️ 粘性**不用递减计数器**：swipe / 重新生成会重放事件，减法会漂移且无法自愈；
   *    这里只读「最后一次命中的索引」，是当前聊天状态的纯函数 → 天然自愈。
   */
  function isEntryActive(it, hits, chatLen) {
    const tr = (it && Array.isArray(it.trigger)) ? it.trigger : [];
    if (!tr.length) return true;
    const at = (hits && typeof hits[it.id] === 'number') ? hits[it.id] : null;
    if (at == null) return false;
    const sticky = (it.sticky != null) ? it.sticky : 1;   // 默认：命中后再多保持 1 轮
    return (chatLen - 1 - at) <= sticky;
  }

  /* 扫描窗口 → 算出新的命中记录（纯函数，不碰任何全局状态）。
   *   base    全部设定
   *   texts   **最近 SCAN_DEPTH 条**消息的正文（索引 0 = 最旧那条）
   *   chatLen 当前消息总数（于是 texts[0] 对应的消息索引 = chatLen - texts.length）
   *   prev    上一轮的命中记录
   * 返回 { hits, changed }。changed=false 时调用方**不要写盘**（避免每轮都触发一次落盘）。
   * 顺手清理已删除条目的脏键，否则改设定后 hits 会无限堆积。 */
  function computeHits(base, texts, chatLen, prev) {
    const hits = Object.assign({}, prev || {});
    const alive = {};
    const from = chatLen - ((texts || []).length);
    let changed = false;
    for (const c of ((base && base.cats) || [])) for (const it of (c.items || [])) {
      if (!isItemOn(it)) continue;
      const tr = Array.isArray(it.trigger) ? it.trigger : [];
      if (!tr.length) continue;                       // 常驻条目不需要命中记录
      alive[it.id] = 1;
      let at = null;
      for (let k = (texts || []).length - 1; k >= 0; k--) {
        const s = String(texts[k] == null ? '' : texts[k]);
        let hit = false;
        for (const kw of tr) if (kw && s.indexOf(kw) >= 0) { hit = true; break; }
        if (hit) { at = from + k; break; }            // 记「最靠近当前」的那条命中消息
      }
      if (at != null && hits[it.id] !== at) { hits[it.id] = at; changed = true; }
    }
    for (const k of Object.keys(hits)) {
      const v = Number(hits[k]);
      if (!alive[k] || !(v >= 0 && v < chatLen)) { delete hits[k]; changed = true; }
    }
    return { hits, changed };
  }

  /* 3A-1：触发词扫描前先剥离 <world_edit> 区块（只改临时扫描副本，绝不改动 chat[i].mes 原文），
   * 避免 AI 后台静默建/改未出场条目时把名字留在原始 mes 里导致下一轮自触发。 */
  const WE_SCAN_FENCE_RE = /(?:^|\n)[ \t]*```[a-zA-Z0-9_-]*[ \t]*\n[ \t]*[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*\n[ \t]*```[ \t]*(?=\n|$)/gi;
  const WE_SCAN_BLOCK_RE = /(`[^`\n]*`)|[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/gi;
  function stripWorldEditForScan(text) {
    const raw = String(text == null ? '' : text);
    if (!raw || !/[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i.test(raw)) return raw;
    let out = raw.replace(WE_SCAN_FENCE_RE, '\n').replace(WE_SCAN_BLOCK_RE, (m, code) => (code ? m : ''));
    /* v6.5.0：未闭合 <world_edit> 尾兜底（保留行内代码片段不被误剥） */
    out = out.replace(/(`[^`\n]*`)|[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*$/i, (m, code) => (code ? m : ''));
    return out;
  }

  /* ---------- v5.3.3 强制注入（本轮点名）----------
   * 作者在条目卡点「强制注入」→ 本轮（含重新生成 / swipe）注入一定带上该条目，
   * 不占触发 20 / 跟随 7 任何配额，也不写 sjda_hits（不产生粘性）。
   * 状态存本聊天元数据：{ ids: [...], at: aiDepth() }（at = 点击时的 AI 回复数）。
   * 生效判定（同 aiDepth 规则）：
   *   aiDepth() === at               → 还没回复：本轮生成必带；
   *   aiDepth() === at + 1 且末条是 AI → 已回复，仍属同一轮：swipe / 重新生成 / 删回复重发继续有效；
   *   其余（发出下一条用户消息后）→ 失效。读取时顺手删键，避免删楼后 aiDepth 回退让旧强注复活。 */
  const forceSlot = kvSlot(FORCE_KEY, () => ({ ids: [], at: -1 }),
    (o) => (o && typeof o === 'object' && Array.isArray(o.ids))
      ? { ids: Array.from(new Set(o.ids.filter((x) => typeof x === 'string' && x))).slice(0, 80),
          at: Number.isFinite(Number(o.at)) ? Number(o.at) : -1 }
      : null,
    (v) => !v || !Array.isArray(v.ids) || !v.ids.length);
  function forceStateAlive(st) {
    if (!st || !Array.isArray(st.ids) || !st.ids.length) return false;
    const at = Number.isFinite(Number(st.at)) ? Number(st.at) : -1;
    if (at < 0) return false;
    const now = aiDepth();
    if (at === now) return true;
    if (at === now - 1) {
      const arr = ctx().chat;
      const last = (Array.isArray(arr) && arr.length) ? arr[arr.length - 1] : null;
      return !!(last && !last.is_user);
    }
    return false;
  }
  function readForceState() {
    const st = forceSlot.read();
    if (st.ids.length && !forceStateAlive(st)) { forceSlot.write({ ids: [], at: -1 }); return { ids: [], at: -1 }; }
    return st;
  }
  /* 本轮生效的强制条目 id：剔除不存在 / 关系 / 玩家 / 已停用（停用 = 当它不在场）。 */
  function activeForceIds(base) {
    const st = readForceState();
    if (!st.ids.length) return [];
    const b = base || readBase();
    const out = [];
    for (const id of st.ids) {
      const oi = findItemById(b, id);
      if (!oi || !oi.item || oi.item.rel || oi.cat === REL_CAT_NAME || oi.cat === '人物关系') continue;
      if (isPlayerItem(oi.item) || !isItemOn(oi.item)) continue;
      out.push(id);
    }
    return out;
  }
  function forceSetNow(base) {
    const set = {};
    for (const id of activeForceIds(base)) set[id] = 1;
    return set;
  }
  function toggleForce(id) {
    const base = readBase();
    const oi = findItemById(base, id);
    if (!oi || !oi.item || oi.item.rel || oi.cat === REL_CAT_NAME || oi.cat === '人物关系') return;
    if (isPlayerItem(oi.item)) return;
    const title = String(oi.item.title || '（无标题）');
    if (!isItemOn(oi.item)) { toast('warning', '「' + title + '」已停用，先启用再强制注入。'); return; }
    let st = readForceState();
    if (!st.ids.length) st = { ids: [], at: aiDepth() };
    const k = st.ids.indexOf(id);
    if (k >= 0) {
      st.ids.splice(k, 1);
      forceSlot.write(st.ids.length ? st : { ids: [], at: -1 });
      toast('info', '已取消强制注入：' + title + '。');
    } else {
      st.at = aiDepth();
      st.ids.push(id);
      forceSlot.write(st);
      toast('success', '已强制注入：' + title + '（本轮生效，重新生成仍有效；发下一条消息后自动撤销）。');
    }
    inject(); rerender();
  }

  /* ---------- v6.0.0 剧情数据（本聊天 sjda_story：场景 / 下一步剧情 / 事件流水 / 大总结）----------
   * 不进 base、不进楼层补丁；P2 先接入 next（下一步剧情：仅作者、一次性、AI 回复落地后清空）。
   * scene / events / summaries 由 P4 使用，这里保留归一结构以免后续改槽格式。 */
  const STORY_KEY = 'sjda_story';
  function storySceneNorm(sc) {
    const o = (sc && typeof sc === 'object' && !Array.isArray(sc)) ? sc : {};
    return {
      time: String(o.time == null ? '' : o.time).trim(),
      place: String(o.place == null ? '' : o.place).trim(),
      present: Array.isArray(o.present) ? Array.from(new Set(o.present.filter((x) => typeof x === 'string' && x))).slice(0, 60) : [],
      note: String(o.note == null ? '' : o.note).trim(),
      at: Number(o.at) || 0,
    };
  }
  /* v6.7.0：下一步剧情 = 有序节拍列表（一条一拍：类型 + 内容；列表从上到下就是正文顺序）。
   * 旧的单段 text 继续兼容：没有 beats 时按单块引导；有 beats 时 text 由 beats 拼出（规范值，供旧版本 / 页签标记 / 回退用）。 */
  const NEXT_BEAT_TYPES = ['动作', '神态', '台词', '内心想法', '环境', '整段'];
  const NEXT_BEAT_MAX = 12;
  const NEXT_BEAT_TEXT_MAX = 200;
  function storyNextBeatsNorm(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const raw of arr) {
      if (!raw || typeof raw !== 'object') continue;
      const ty = NEXT_BEAT_TYPES.indexOf(String(raw.type || '')) >= 0 ? String(raw.type) : '动作';
      const txt = String(raw.text == null ? '' : raw.text).replace(/\r\n?/g, '\n').trim().slice(0, NEXT_BEAT_TEXT_MAX);
      if (!txt) continue;
      const actor = String(raw.actor == null ? '' : raw.actor).trim().slice(0, 30);
      const beat = { type: ty, text: txt };
      if (actor) beat.actor = actor;
      out.push(beat);
      if (out.length >= NEXT_BEAT_MAX) break;
    }
    return out;
  }
  function storyNextTextOf(beats) {
    return (beats || []).map((b) => String((b && b.text) || '').trim()).filter(Boolean).join('\n').trim();
  }
  function storyNextNorm(nx) {
    const o = (nx && typeof nx === 'object' && !Array.isArray(nx)) ? nx : {};
    const beats = storyNextBeatsNorm(o.beats);
    let text = String(o.text == null ? '' : o.text).replace(/\r\n?/g, '\n').trim();
    if (beats.length) text = storyNextTextOf(beats);     // 节拍是规范源：旧 text 过期时以节拍为准
    return { text: text, beats: beats, keep: o.keep === true, at: Number(o.at) || 0 };
  }
  function storyNextLastNorm(nx) {
    const o = (nx && typeof nx === 'object' && !Array.isArray(nx)) ? nx : {};
    const beats = storyNextBeatsNorm(o.beats);
    let text = String(o.text == null ? '' : o.text).replace(/\r\n?/g, '\n').trim();
    if (beats.length) text = storyNextTextOf(beats);
    return { text: text, beats: beats, at: Number(o.at) || 0 };
  }
  const STORY_SCENE_LOG_MAX = 30;
  function storySceneLogNorm(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const x of arr) {
      if (!x || typeof x !== 'object') continue;
      const mkey = String(x.mkey || '').trim();
      if (!mkey) continue;
      out.push({
        mkey,
        floor: (x.floor == null || x.floor === '') ? '' : String(x.floor),
        prev: storySceneNorm(x.prev),
        appliedAt: Number(x.appliedAt) || 0,
      });
    }
    return out.slice(-STORY_SCENE_LOG_MAX);
  }
  /* v6.12.0：不可变分卷大总结（L0 → L1 分卷 → 可选 L2 合卷森林）与事件流水优化。
   * 事件：{ id, floor, mkey, time, place, text, at }；mkey = weKey(msg) 绑楼层（删楼/编辑/swipe 自动清）。
   * 总结：{ id, level(1|2), seq, text, childIds[], eventIds[], fromFloor, toFloor, timeStart, timeEnd, legacy, at, model }。 */
  const STORY_SCENE_FIELDS = ['时间', '地点', '在场', '在场+', '在场-', '备注'];
  const STORY_EVENT_MAX_INJECT = 24;
  const STORY_EVENT_INJECT_CHARS = 1600;
  const STORY_EVENT_TEXT_CLIP = 100;    // 注入里每条事件最多 100 字（优先句末标点收尾）
  const STORY_EVENT_TEXT_MAX = 140;     // 存的事件正文上限（给总结用，留足原文）
  const STORY_SUM_L1_SOFT = 350;
  const STORY_SUM_L1_HARD = 500;
  const STORY_SUM_L2_SOFT = 550;
  const STORY_SUM_L2_HARD = 750;
  const STORY_SUM_MAX_NODES = 200;
  const STORY_SUM_CFG_DEF = {
    rounds: 30,       // 5..200：距上次封卷满 N 轮 AI 回复触发自动 L1
    events: 20,       // 0..100：0=关闭条数兜底；否则未归卷事件满 events + keepRecent 触发自动 L1
    keepRecent: 3,    // 0..10：自动封卷时留尾不压的最新事件条数
    autoL2: true,     // 自动 L2 合卷开关（仅 autoSum 开启时随自动流程触发）
    l2Batch: 4,       // 2..10：每次合并最旧的 N 卷 L1
    l2KeepRecent: 2,  // 0..6：自动合卷时保留最新 N 卷 L1 不合并
  };
  function storyNewId(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function storySmartClip(txt, maxLen) {
    const s = String(txt == null ? '' : txt).replace(/\r\n?/g, '\n').trim();
    const lim = Number(maxLen) || 0;
    if (!lim || s.length <= lim) return s;
    const minCut = Math.floor(lim * 0.72);
    for (let i = lim - 1; i >= minCut; i--) {
      if (/[。！？；\n.!?;]/.test(s[i])) {
        const clipped = s.slice(0, i + 1).trim();
        if (clipped) return clipped;
      }
    }
    return s.slice(0, Math.max(1, lim - 1)).trim() + '…';
  }
  function storyClampInt(v, def, min, max) {
    if (v == null || v === '') return def;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return def;
    return Math.max(min, Math.min(max, n));
  }
  function storySumCfgNorm(o) {
    const c = (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    return {
      rounds: storyClampInt(c.rounds, STORY_SUM_CFG_DEF.rounds, 5, 200),
      events: storyClampInt(c.events, STORY_SUM_CFG_DEF.events, 0, 100),
      keepRecent: storyClampInt(c.keepRecent, STORY_SUM_CFG_DEF.keepRecent, 0, 10),
      autoL2: c.autoL2 === undefined ? STORY_SUM_CFG_DEF.autoL2 : (c.autoL2 === true),
      l2Batch: storyClampInt(c.l2Batch, STORY_SUM_CFG_DEF.l2Batch, 2, 10),
      l2KeepRecent: storyClampInt(c.l2KeepRecent, STORY_SUM_CFG_DEF.l2KeepRecent, 0, 6),
    };
  }
  function storySumCfgIsDefault(cfg) {
    const c = storySumCfgNorm(cfg);
    return c.rounds === STORY_SUM_CFG_DEF.rounds
      && c.events === STORY_SUM_CFG_DEF.events
      && c.keepRecent === STORY_SUM_CFG_DEF.keepRecent
      && c.autoL2 === STORY_SUM_CFG_DEF.autoL2
      && c.l2Batch === STORY_SUM_CFG_DEF.l2Batch
      && c.l2KeepRecent === STORY_SUM_CFG_DEF.l2KeepRecent;
  }
  function storyEventNorm(e) {
    const o = (e && typeof e === 'object') ? e : {};
    return {
      id: String(o.id || ''),
      floor: (o.floor == null || o.floor === '') ? '' : String(o.floor),
      mkey: String(o.mkey || ''),
      time: String(o.time == null ? '' : o.time).trim().slice(0, 40),
      place: String(o.place == null ? '' : o.place).trim().slice(0, 40),
      text: String(o.text == null ? '' : o.text).replace(/\r\n?/g, '\n').trim().slice(0, STORY_EVENT_TEXT_MAX),
      at: Number(o.at) || 0,
    };
  }
  function storySumNorm(s) {
    const o = (s && typeof s === 'object') ? s : {};
    const hasLevel = (Number(o.level) === 1 || Number(o.level) === 2);
    const level = Number(o.level) === 2 ? 2 : 1;
    const rawChild = Array.isArray(o.childIds) ? Array.from(new Set(o.childIds.map((x) => String(x || '')).filter(Boolean))) : [];
    const rawEv = Array.isArray(o.eventIds) ? Array.from(new Set(o.eventIds.map((x) => String(x || '')).filter(Boolean))) : [];
    const childIds = rawChild.length ? rawChild : (level === 1 ? rawEv.slice() : []);
    const eventIds = rawEv.length ? rawEv : (level === 1 ? childIds.slice() : []);
    const legacy = o.legacy === true || (!hasLevel && !rawChild.length && !rawEv.length);
    const maxLen = level === 2 ? STORY_SUM_L2_HARD : STORY_SUM_L1_HARD;
    const seqN = Math.round(Number(o.seq) || 0);
    return {
      id: String(o.id || ''),
      level,
      seq: seqN > 0 ? seqN : 0,
      text: storySmartClip(o.text, maxLen),
      childIds,
      eventIds,
      fromFloor: (o.fromFloor == null || o.fromFloor === '') ? '' : String(o.fromFloor),
      toFloor: (o.toFloor == null || o.toFloor === '') ? '' : String(o.toFloor),
      timeStart: String(o.timeStart == null ? '' : o.timeStart).trim().slice(0, 40),
      timeEnd: String(o.timeEnd == null ? '' : o.timeEnd).trim().slice(0, 40),
      legacy: !!legacy,
      at: Number(o.at) || 0,
      model: String(o.model || ''),
    };
  }
  function storyNormalizeSeqs(arr) {
    const used1 = new Set(), used2 = new Set();
    for (const s of arr) {
      if (s.seq > 0) (s.level === 2 ? used2 : used1).add(s.seq);
    }
    let n1 = 1, n2 = 1;
    for (const s of arr) {
      if (s.seq > 0) continue;
      if (s.level === 2) {
        while (used2.has(n2)) n2++;
        s.seq = n2++;
        used2.add(s.seq);
      } else {
        while (used1.has(n1)) n1++;
        s.seq = n1++;
        used1.add(s.seq);
      }
    }
    return arr;
  }
  function storyNextSeq(st, level) {
    const lv = level === 2 ? 2 : 1;
    let max = 0;
    for (const s of ((st && st.summaries) || [])) {
      if (s && s.level === lv && Number(s.seq) > max) max = Number(s.seq);
    }
    return max + 1;
  }
  const storySlot = kvSlot(STORY_KEY,
    () => ({ scene: storySceneNorm(null), sceneLog: [], next: storyNextNorm(null), nextLast: storyNextLastNorm(null), events: [], summaries: [], autoSum: false, autoSumAt: 0, sumCfg: storySumCfgNorm(null), sceneWake: true }),
    (o) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
      const sums = Array.isArray(o.summaries)
        ? storyNormalizeSeqs(o.summaries.filter((x) => x && typeof x === 'object').map(storySumNorm).filter((x) => x.text).slice(-STORY_SUM_MAX_NODES))
        : [];
      return {
        scene: storySceneNorm(o.scene),
        sceneLog: storySceneLogNorm(o.sceneLog),
        next: storyNextNorm(o.next),
        nextLast: storyNextLastNorm(o.nextLast),
        events: Array.isArray(o.events) ? o.events.filter((x) => x && typeof x === 'object').map(storyEventNorm).filter((x) => x.id) : [],
        summaries: sums,
        autoSum: o.autoSum === true,
        autoSumAt: Number(o.autoSumAt) || 0,
        sumCfg: storySumCfgNorm(o.sumCfg),
        sceneWake: o.sceneWake !== false,
      };
    },
    (v) => {
      if (!v) return true;
      if (v.autoSum === true) return false;      // 自动大总结开关是配置，开着的聊天不能把槽删掉
      if (v.sceneWake === false) return false;   // 关闭场景自动唤醒时必须保留配置
      if (!storySumCfgIsDefault(v.sumCfg)) return false;
      if (String((v.next && v.next.text) || '').trim() || ((v.next && v.next.beats) || []).length) return false;
      if (String((v.nextLast && v.nextLast.text) || '').trim() || ((v.nextLast && v.nextLast.beats) || []).length) return false;
      if ((v.events || []).length || (v.summaries || []).length || (v.sceneLog || []).length) return false;
      const sc = v.scene || {};
      return !String(sc.time || '').trim() && !String(sc.place || '').trim() && !String(sc.note || '').trim() && !(sc.present || []).length;
    });
  function readStory() { return storySlot.read(); }
  function writeStory(st) { storySlot.write(st); }
  function storyNextText() { return String(readStory().next.text || '').trim(); }
  /* v6.7.0 / v6.8.0：保存有序节拍（空文本行丢弃；全部为空 = 清空；可选 opts.keep 保留直到手动清空） */
  function setStoryNextBeats(beats, opts) {
    const arr = storyNextBeatsNorm(beats);
    const txt = storyNextTextOf(arr);
    const st = readStory();
    const keep = (opts && typeof opts.keep === 'boolean') ? opts.keep : (st.next && st.next.keep === true);
    st.next = { text: txt, beats: arr, keep: !!keep, at: (arr.length || txt) ? Date.now() : 0 };
    writeStory(st);
    return arr;
  }
  function clearConsumedNextStory() {
    const st = readStory();
    if (st.next && st.next.keep === true) return 0;
    const has = String(st.next.text || '').trim() || ((st.next.beats || []).length > 0);
    if (!has) return 0;
    st.nextLast = storyNextLastNorm({ text: st.next.text, beats: st.next.beats, at: Date.now() });
    st.next = { text: '', beats: [], keep: false, at: 0 };
    writeStory(st);
    return 1;
  }
  function restoreLastNextStory() {
    const st = readStory();
    const last = st.nextLast || {};
    const beats = (Array.isArray(last.beats) && last.beats.length)
      ? storyNextBeatsNorm(last.beats)
      : (String(last.text || '').trim() ? [{ type: '整段', text: String(last.text).trim().slice(0, NEXT_BEAT_TEXT_MAX) }] : []);
    if (!beats.length) return [];
    const keep = !!(st.next && st.next.keep === true);
    st.next = { text: storyNextTextOf(beats), beats, keep, at: Date.now() };
    writeStory(st);
    return beats;
  }
  /* ---- 场景 / 事件 / 分卷森林（L1/L2）派生与注入 ---- */
  function storyBuildIndex(st) {
    const evs = (st && Array.isArray(st.events)) ? st.events : [];
    const sums = (st && Array.isArray(st.summaries)) ? st.summaries : [];
    const evById = new Map();
    const evIdx = new Map();
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      if (e && e.id) { evById.set(e.id, e); evIdx.set(e.id, i); }
    }
    const sumById = new Map();
    const sumIdx = new Map();
    for (let i = 0; i < sums.length; i++) {
      const s = sums[i];
      if (s && s.id) { sumById.set(s.id, s); sumIdx.set(s.id, i); }
    }
    const collectedEvIds = new Set();
    const collectedL1Ids = new Set();
    for (const s of sums) {
      if (!s) continue;
      if (s.level === 1) {
        const cids = (Array.isArray(s.childIds) && s.childIds.length) ? s.childIds : (s.eventIds || []);
        for (const id of cids) if (id) collectedEvIds.add(id);
      } else if (s.level === 2) {
        for (const cid of (s.childIds || [])) if (cid) collectedL1Ids.add(cid);
      }
    }
    return { evs, sums, evById, evIdx, sumById, sumIdx, collectedEvIds, collectedL1Ids };
  }
  function storySumSortKey(node, idx, visited) {
    const vis = visited || new Set();
    if (!node || (node.id && vis.has(node.id))) return { ev: 1e9, fl: 1e9, at: Number(node && node.at) || 0, seq: Number(node && node.seq) || 0 };
    if (node.id) vis.add(node.id);
    let minEv = 1e9;
    if (node.level === 2) {
      for (const cid of (node.childIds || [])) {
        const child = idx.sumById.get(cid);
        if (child) {
          const ck = storySumSortKey(child, idx, vis);
          if (ck.ev < minEv) minEv = ck.ev;
        }
      }
    } else {
      const cids = (Array.isArray(node.childIds) && node.childIds.length) ? node.childIds : (node.eventIds || []);
      for (const id of cids) {
        if (idx.evIdx.has(id)) {
          const pos = idx.evIdx.get(id);
          if (pos < minEv) minEv = pos;
        }
      }
    }
    const flN = Number(node.fromFloor);
    return {
      tier: node.legacy ? 0 : 1,
      ev: minEv,
      fl: (node.fromFloor !== '' && Number.isFinite(flN) && flN > 0) ? flN : 1e9,
      at: Number(node.at) || 0,
      seq: Number(node.seq) || 0,
    };
  }
  function storySortSums(list, idx) {
    return list.slice().sort((a, b) => {
      const ka = storySumSortKey(a, idx);
      const kb = storySumSortKey(b, idx);
      if (ka.tier !== kb.tier) return ka.tier - kb.tier;
      if (ka.ev !== kb.ev) return ka.ev - kb.ev;
      if (ka.fl !== kb.fl) return ka.fl - kb.fl;
      if (ka.at !== kb.at) return ka.at - kb.at;
      if (ka.seq !== kb.seq) return ka.seq - kb.seq;
      return (idx.sumIdx.get(a.id) || 0) - (idx.sumIdx.get(b.id) || 0);
    });
  }
  function storyCoveredEventIds(st) {
    return storyBuildIndex(st).collectedEvIds;
  }
  function storyEventVolumeMap(st) {
    const map = {};
    for (const s of ((st && st.summaries) || [])) {
      if (!s || s.level !== 1) continue;
      const cids = (Array.isArray(s.childIds) && s.childIds.length) ? s.childIds : (s.eventIds || []);
      for (const id of cids) if (id && !map[id]) map[id] = s.seq || 1;
    }
    return map;
  }
  function storyUnsummarizedEvents(st) {
    const idx = storyBuildIndex(st);
    return idx.evs.filter((e) => e && e.id && !idx.collectedEvIds.has(e.id));
  }
  function storyRootSummaries(st) {
    const idx = storyBuildIndex(st);
    const roots = idx.sums.filter((s) => s && (s.level === 2 || !idx.collectedL1Ids.has(s.id)));
    return storySortSums(roots, idx);
  }
  function storyLatestSummary(st) {
    const roots = storyRootSummaries(st);
    return roots.length ? roots[roots.length - 1] : null;
  }
  function storyIsSumIntact(st, node, idxOpt, visitedOpt) {
    if (!node) return false;
    if (node.legacy === true) return true;
    const idx = idxOpt || storyBuildIndex(st);
    const vis = visitedOpt || new Set();
    if (node.id) {
      if (vis.has(node.id)) return false;
      vis.add(node.id);
    }
    if (node.level === 1) {
      const cids = (Array.isArray(node.childIds) && node.childIds.length) ? node.childIds : (node.eventIds || []);
      return cids.length > 0 && cids.every((id) => idx.evById.has(id));
    }
    if (node.level === 2) {
      const cids = Array.isArray(node.childIds) ? node.childIds : [];
      if (!cids.length) return false;
      const nodeAt = Number(node.at) || 0;
      const childEvSet = new Set();
      for (const cid of cids) {
        const child = idx.sumById.get(cid);
        if (!child || !storyIsSumIntact(st, child, idx, new Set(vis))) return false;
        const childAt = Number(child.at) || 0;
        if (childAt > 0 && nodeAt > 0 && childAt > nodeAt) return false;
        const cevs = (Array.isArray(child.childIds) && child.childIds.length) ? child.childIds : (child.eventIds || []);
        for (const eid of cevs) if (eid) childEvSet.add(eid);
      }
      const ownEvs = Array.isArray(node.eventIds) ? node.eventIds.filter(Boolean) : [];
      if (ownEvs.length) {
        for (const eid of ownEvs) {
          if (!idx.evById.has(eid) || !childEvSet.has(eid)) return false;
        }
        const ownEvSet = new Set(ownEvs);
        if (ownEvSet.size !== childEvSet.size) return false;
      }
      return true;
    }
    return false;
  }
  function storyBrokenSummaryIds(st) {
    const idx = storyBuildIndex(st);
    const broken = [];
    for (const s of idx.sums) {
      if (s && s.id && !storyIsSumIntact(st, s, idx)) broken.push(s.id);
    }
    return broken;
  }
  function storySummaryStale(st) {
    return storyBrokenSummaryIds(st).length > 0;
  }
  function storySumRangeText(s) {
    if (!s) return '';
    const bits = [];
    if (s.fromFloor || s.toFloor) {
      const ff = s.fromFloor ? String(s.fromFloor) : '?';
      const tf = s.toFloor ? String(s.toFloor) : '';
      bits.push((tf && tf !== ff) ? ('第' + ff + '–' + tf + '楼') : ('第' + ff + '楼'));
    }
    if (s.timeStart || s.timeEnd) {
      const ts = s.timeStart || '';
      const te = s.timeEnd || '';
      bits.push((ts && te && ts !== te) ? (ts + '至' + te) : (ts || te));
    }
    return bits.join(' · ');
  }
  function storyCollectSurvivingEvents(node, idx, outSet, visited) {
    if (!node || (node.id && visited.has(node.id))) return;
    if (node.id) visited.add(node.id);
    if (node.level === 1) {
      const cids = (Array.isArray(node.childIds) && node.childIds.length) ? node.childIds : (node.eventIds || []);
      for (const id of cids) if (idx.evById.has(id)) outSet.add(id);
    } else if (node.level === 2) {
      for (const cid of (node.childIds || [])) {
        const child = idx.sumById.get(cid);
        if (child) storyCollectSurvivingEvents(child, idx, outSet, visited);
      }
    }
  }
  function storyBudgetEvents(evs) {
    const out = [];
    let chars = 0;
    for (let i = evs.length - 1; i >= 0; i--) {
      const e = evs[i];
      const len = storyEventLine(e, 0).length + 1;
      if (out.length >= STORY_EVENT_MAX_INJECT) break;
      if (out.length >= 1 && (chars + len) > STORY_EVENT_INJECT_CHARS) break;
      out.push(e);
      chars += len;
    }
    return out.reverse();
  }
  function storySelectChronicle(st) {
    const idx = storyBuildIndex(st);
    const roots = storySortSums(idx.sums.filter((s) => s && (s.level === 2 || !idx.collectedL1Ids.has(s.id))), idx);
    const chosenSums = [];
    const chosenSumIds = new Set();
    const degradedEvIds = new Set();
    function visit(node, visited) {
      if (!node || !node.id || visited.has(node.id)) return;
      const nextVis = new Set(visited);
      nextVis.add(node.id);
      if (storyIsSumIntact(st, node, idx)) {
        if (!chosenSumIds.has(node.id)) {
          chosenSumIds.add(node.id);
          chosenSums.push(node);
        }
        return;
      }
      if (node.level === 2) {
        const cids = Array.isArray(node.childIds) ? node.childIds : [];
        for (const cid of cids) {
          const child = idx.sumById.get(cid);
          if (child) visit(child, nextVis);
        }
      } else if (node.level === 1) {
        storyCollectSurvivingEvents(node, idx, degradedEvIds, new Set());
      }
    }
    for (const r of roots) visit(r, new Set());
    const orderedSums = storySortSums(chosenSums, idx);
    const unsummarized = idx.evs.filter((e) => e && e.id && !idx.collectedEvIds.has(e.id));
    const budgetedUnsum = storyBudgetEvents(unsummarized);
    const mergedIds = new Set();
    for (const id of degradedEvIds) mergedIds.add(id);
    for (const e of budgetedUnsum) mergedIds.add(e.id);
    const mergedEvents = Array.from(mergedIds)
      .map((id) => idx.evById.get(id))
      .filter(Boolean)
      .sort((a, b) => (idx.evIdx.get(a.id) || 0) - (idx.evIdx.get(b.id) || 0));
    const l2 = orderedSums.filter((s) => s.level === 2).length;
    const l1 = orderedSums.filter((s) => s.level === 1).length;
    return {
      sums: orderedSums,
      events: mergedEvents,
      degradedEventIds: Array.from(degradedEvIds),
      unsummarized,
      counts: { l2, l1, ev: mergedEvents.length },
    };
  }
  function storySceneNames(base, ids) {
    return (ids || []).map((id) => {
      const loc = findItemById(base, id);
      return (loc && loc.item && !loc.item.rel) ? String(loc.item.title || '').trim() : '';
    }).filter(Boolean);
  }
  function storySceneInject(st, full) {
    const sc = (st && st.scene) || storySceneNorm(null);
    const bits = [];
    if (sc.time) bits.push('时间：' + sc.time);
    if (sc.place) bits.push('地点：' + sc.place);
    const names = storySceneNames(full, sc.present);
    if (names.length) bits.push('在场：' + names.join('、'));
    if (sc.note) bits.push('备注：' + sc.note);
    if (!bits.length) return '';
    return '【当前场景】' + bits.join(' ｜ ');
  }
  function storyEventLine(e, idx) {
    const tm = [e.time, e.place].filter(Boolean).join(' · ');
    const tx = storySmartClip(String(e.text || '').replace(/\s+/g, ' ').trim(), STORY_EVENT_TEXT_CLIP);
    return (idx + 1) + ') ' + (tm ? ('[' + tm + '] ') : '') + tx;
  }
  function storyChronicleInject(st) {
    const sel = storySelectChronicle(st);
    const parts = [];
    for (const s of sel.sums) {
      if (!s || !s.text) continue;
      const range = storySumRangeText(s);
      const label = (s.level === 2 ? ('前情总览' + (s.seq || 1)) : ('第' + (s.seq || 1) + '卷')) + (range ? (' · ' + range) : '');
      parts.push('[' + label + '] ' + s.text);
    }
    if (sel.events.length) {
      parts.push('最近事件：\n' + sel.events.map((e, i) => storyEventLine(e, i)).join('\n'));
    }
    if (!parts.length) return '';
    return '【剧情纪事】\n' + parts.join('\n');
  }
  function storyInjectText(full) {
    if (isLegacyChat()) return '';
    const st = readStory();
    return [storySceneInject(st, full), storyChronicleInject(st)].filter(Boolean).join('\n\n');
  }
  /* 楼层清理：删楼 / 编辑 / swipe → 该层事件一并清，场景按 sceneLog 自动回退（尊重用户后续手改）。 */
  function storyEventNormSim(s) {
    return String(s == null ? '' : s)
      .replace(/[\s，。、；：！？“”‘’"'（）()【】\[\]《》<>·—\-…,.!?;:]+/g, '')
      .toLowerCase();
  }
  function storyEventSimilar(a, b) {
    const na = storyEventNormSim(a), nb = storyEventNormSim(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    const minL = Math.min(na.length, nb.length);
    if (minL >= 8 && (na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0)) return true;
    if (na.length < 2 || nb.length < 2) return false;
    const bg = (s) => {
      const set = new Set();
      for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
      return set;
    };
    const sa = bg(na), sb = bg(nb);
    let inter = 0;
    for (const k of sa) if (sb.has(k)) inter++;
    const union = sa.size + sb.size - inter;
    return union > 0 && (inter / union) >= 0.75;
  }
  function storyPruneDeadSceneLog(st, alive) {
    const logArr = Array.isArray(st.sceneLog) ? st.sceneLog : [];
    if (!logArr.length) return false;
    const isDead = (x) => !!(x && x.mkey && !alive[String(x.mkey)]);
    if (!logArr.some(isDead)) return false;
    const lastLog = logArr[logArr.length - 1];
    if (isDead(lastLog)) {
      const userEdited = Number(st.scene && st.scene.at) > Number(lastLog.appliedAt || 0);
      if (!userEdited) {
        let i = logArr.length - 1;
        while (i > 0 && isDead(logArr[i - 1])) i--;
        st.scene = storySceneNorm(logArr[i].prev);
      }
    }
    st.sceneLog = logArr.filter((x) => !isDead(x));
    return true;
  }
  function storyRollbackSceneForKeys(st, kill) {
    const logArr = Array.isArray(st.sceneLog) ? st.sceneLog : [];
    if (!logArr.length) return false;
    const isHit = (x) => !!(x && x.mkey && kill[String(x.mkey)]);
    if (!logArr.some(isHit)) return false;
    const lastLog = logArr[logArr.length - 1];
    if (isHit(lastLog)) {
      let i = logArr.length - 1;
      while (i > 0 && isHit(logArr[i - 1])) i--;
      st.scene = storySceneNorm(logArr[i].prev);
    }
    st.sceneLog = logArr.filter((x) => !isHit(x));
    return true;
  }
  function storyPruneDeadEvents() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const alive = {};
    let aiN = 0;
    for (const m of arr) {
      if (m && !m.is_user) { alive[weKey(m)] = 1; aiN++; }
    }
    const st = readStory();
    const before = st.events.length;
    st.events = st.events.filter((e) => !(e && e.mkey && !alive[String(e.mkey)]));
    const scCh = storyPruneDeadSceneLog(st, alive);
    let atCh = false;
    if (!(st.summaries || []).length) {
      if (Number(st.autoSumAt) !== 0) { st.autoSumAt = 0; atCh = true; }
    } else if (aiN < Number(st.autoSumAt || 0)) {
      st.autoSumAt = aiN;
      atCh = true;
    }
    if (st.events.length !== before || scCh || atCh) writeStory(st);
    return before - st.events.length;
  }
  function storyDropFloorKeys(keys) {
    const kill = {};
    for (const k of (Array.isArray(keys) ? keys : [keys])) if (k) kill[String(k)] = 1;
    if (!Object.keys(kill).length) return 0;
    const st = readStory();
    const before = st.events.length;
    st.events = st.events.filter((e) => !(e && e.mkey && kill[String(e.mkey)]));
    const n = before - st.events.length;
    const scCh = storyRollbackSceneForKeys(st, kill);
    if (n || scCh) writeStory(st);
    return n;
  }
  /* ---- `@ 场景` / `@ 事件` 语义行（副 API 管理员同一次调用输出；主 AI 协议 / weApply 不碰它们） ---- */
  function isAtLine(raw) { return /^[@＠]\s*\S/.test(String(raw == null ? '' : raw).trim()); }
  function storyAtParse(raw) {
    const line = String(raw == null ? '' : raw).trim();
    const m = line.match(/^[@＠]\s*(.*)$/);
    if (!m) return null;
    let parts = String(m[1] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim());
    const kind = parts.shift() || '';
    if (kind === '场景') {
      parts = parts.filter((x) => x !== '');
      const alias = {
        '当前时间': '时间', '当前地点': '地点', '在场角色': '在场', '角色': '在场', '人物': '在场',
        '时间点': '时间', '地点位置': '地点',
        '加入': '在场+', '入场': '在场+', '新增在场': '在场+',
        '离开': '在场-', '离场': '在场-', '移除在场': '在场-',
      };
      const out = {};
      for (const p of parts) {
        const q = weKV(p);
        if (!q) continue;
        const kk = alias[q.k] || q.k;
        if (STORY_SCENE_FIELDS.indexOf(kk) >= 0) out[kk] = String(q.v == null ? '' : q.v).trim();
      }
      return { kind: 'scene', fields: out, raw: line };
    }
    if (kind === '事件') {
      const time = parts[0] || '', place = parts[1] || '', text = parts.slice(2).join('｜').trim();
      return { kind: 'event', time, place, text, raw: line };
    }
    return null;
  }
  function storyResolvePresent(base, raw) {
    const names = String(raw == null ? '' : raw).split(/[,，、;；\/]/).map((x) => x.trim()).filter(Boolean);
    const ids = [], unknown = [];
    if (!names.length) return { ids, unknown };
    const c = (base.cats || []).find((x) => x.name === '角色');
    const people = ((c && c.items) || []).filter((it) => it && !it.rel && String(it.sub || '') === '人物' && (isGodMode() || !isPlayerItem(it)));
    for (const rawNm of names) {
      const nm = rawNm
        .replace(/^(?:角色|人物)[·•．.]\s*/, '')
        .replace(/[（(]\s*(?:主角|玩家)\s*[)）]$/, '')
        .trim();
      if (!nm) continue;
      const hit = people.find((it) => String(it.title || '').trim() === nm)
        || people.find((it) => Array.isArray(it.trigger) && it.trigger.indexOf(nm) >= 0)
        || (isGodMode() && (nm === PLAYER_DEFAULT_NAME || nm === PLAYER_LEGACY_NAME || (String(ctx().name1 || '').trim() && nm === String(ctx().name1 || '').trim()))
          ? people.find((it) => isPlayerItem(it))
          : null);
      if (hit) { if (ids.indexOf(hit.id) < 0) ids.push(hit.id); }
      else unknown.push(rawNm);
    }
    return { ids, unknown };
  }
  /* 应用一条 @ 行（返回 { applied, kind, warns, why }）。layer = { floor, mkey }（手动记事件为空）。 */
  function storyApplyAt(base, raw, layer) {
    const p = storyAtParse(raw);
    if (!p) return { applied: false, why: '不认识的 @ 行（只认 @ 场景 / @ 事件）' };
    const st = readStory();
    if (p.kind === 'scene') {
      const fs = p.fields || {};
      const keys = Object.keys(fs);
      if (!keys.length) return { applied: false, why: '@ 场景 行没带任何字段（时间 / 地点 / 在场 / 在场+ / 在场- / 备注）' };
      const prevSnap = storySceneNorm(st.scene);
      const sc = Object.assign({}, st.scene);
      sc.present = Array.isArray(sc.present) ? sc.present.slice() : [];
      const warns = [];
      for (const k of keys) {
        if (k === '在场') {
          const rawNames = String(fs[k] == null ? '' : fs[k]).trim();
          if (!rawNames) { sc.present = []; continue; }       // 写空 = 明确清空
          const r = storyResolvePresent(base, rawNames);
          /* 全部名字都不认识（如模型误把玩家名写进在场）→ 不覆盖原名单，只提示 */
          if (r.ids.length) sc.present = r.ids;
          for (const nm of r.unknown) warns.push('在场角色「' + nm + '」不在「角色 · 人物」里（已忽略；' + (isGodMode() ? '上帝模式主角也要照条目标题写' : '玩家天然在场，不写进在场') + '）');
        } else if (k === '在场+') {
          const r = storyResolvePresent(base, fs[k]);
          for (const id of r.ids) if (sc.present.indexOf(id) < 0) sc.present.push(id);
          for (const nm of r.unknown) warns.push('在场+ 角色「' + nm + '」不在「角色 · 人物」里（已忽略；' + (isGodMode() ? '上帝模式主角也要照条目标题写' : '玩家天然在场，不写进在场') + '）');
        } else if (k === '在场-') {
          const r = storyResolvePresent(base, fs[k]);
          if (r.ids.length) sc.present = sc.present.filter((id) => r.ids.indexOf(id) < 0);
          for (const nm of r.unknown) warns.push('在场- 角色「' + nm + '」不在「角色 · 人物」里（已忽略）');
        } else if (k === '时间') sc.time = String(fs[k] || '').slice(0, 40);
        else if (k === '地点') sc.place = String(fs[k] || '').slice(0, 40);
        else if (k === '备注') sc.note = String(fs[k] || '').slice(0, 60);
      }
      sc.at = Date.now();
      const lay = layer || {};
      if (lay.mkey) {
        const mk = String(lay.mkey);
        st.sceneLog = Array.isArray(st.sceneLog) ? st.sceneLog : [];
        const existing = st.sceneLog.find((x) => x && x.mkey === mk);
        if (existing) existing.appliedAt = sc.at;
        else {
          st.sceneLog.push({ mkey: mk, floor: String(lay.floor || ''), prev: prevSnap, appliedAt: sc.at });
          if (st.sceneLog.length > STORY_SCENE_LOG_MAX) st.sceneLog = st.sceneLog.slice(-STORY_SCENE_LOG_MAX);
        }
      }
      st.scene = storySceneNorm(sc);
      writeStory(st);
      return { applied: true, kind: 'scene', warns };
    }
    if (p.kind === 'event') {
      const text = String(p.text || '').replace(/\r\n?/g, '\n').trim().slice(0, STORY_EVENT_TEXT_MAX);
      if (!text) return { applied: false, why: '@ 事件 行缺少事件内容（写法：@ 事件｜时间｜地点｜事件内容）' };
      const lay = layer || {};
      /* 同层已有同样 / 高度相似事件 → 忽略（防止模型复述） */
      if (lay.mkey && (st.events || []).some((e) => e && e.mkey === lay.mkey && storyEventSimilar(e.text, text))) return { applied: false, why: '本轮已记过同样的事件（忽略重复）' };
      const last3 = (st.events || []).slice(-3);
      if (last3.some((e) => e && storyEventSimilar(e.text, text))) return { applied: false, why: '最近已记过同样的事件（忽略重复）' };
      st.events = (st.events || []).concat([storyEventNorm({
        id: storyNewId('ev'), floor: lay.floor || '', mkey: lay.mkey || '', time: p.time, place: p.place, text, at: Date.now(),
      })]);
      writeStory(st);
      return { applied: true, kind: 'event' };
    }
    return { applied: false, why: '不认识的 @ 行（只认 @ 场景 / @ 事件）' };
  }

  // 最近 SCAN_DEPTH 条消息的正文（索引 0 = 最旧那条；已剥离 <world_edit> 区块）
  function scanTexts() {
    const arr = ctx().chat;
    const chat = Array.isArray(arr) ? arr : [];
    const out = [];
    for (let i = Math.max(0, chat.length - SCAN_DEPTH); i < chat.length; i++) {
      const raw = (chat[i] && typeof chat[i].mes === 'string') ? chat[i].mes : '';
      out.push(stripWorldEditForScan(raw));
    }
    return out;
  }
  function chatLen() { const a = ctx().chat; return Array.isArray(a) ? a.length : 0; }

  const hitsSlot = kvSlot(HITS_KEY, () => ({}),
    (o) => (o && typeof o === 'object' && !Array.isArray(o)) ? o : null,
    (v) => !v || !Object.keys(v).length);
  function readHits() { return hitsSlot.read(); }

  /* ---------- 反馈（v2.0）----------
   * 一条反馈 = 「哪一类问题 + 指向谁 + 问题是什么 + 建议怎么做」。
   * 2026-12-02：副 API 下线后，反馈只来自 AI 在 <world_edit> 里的 `?` 行；
   *    不再有"照建议改"（没有第二模型来改写），要改就点「去这条」自己改。
   *
   * state 三态：open（待处理）/ done（已采纳）/ ignored（不打算管）。
   * 重跑评价时**只替换 open**，done/ignored 作为历史保留 —— 否则你忽略过的问题会反复冒出来。 */
  const fbSlot = kvSlot(FB_KEY, () => ({ v: 1, at: 0, runs: 0, items: [] }),
    (o) => (o && typeof o === 'object' && Array.isArray(o.items)) ? o : null,
    (v) => !v || !(v.items || []).length);
  function readFb() {
    const o = fbSlot.read();
    return { v: 1, at: Number(o.at) || 0, runs: Number(o.runs) || 0, items: Array.isArray(o.items) ? o.items : [] };
  }
  function writeFb(o) { fbSlot.write(o); }

  /* ---------- 诊断日志（v4.0.7）----------
   * 出问题时用户只能口述/截图，脚本内部「读到了什么 / 哪行被挡 / 注入了多少字」看不到。
   * 存本聊天 meta（ring buffer，最多 DIAG_MAX 条）；条目三类：
   *   { k:'r', f 楼层, n 读到行数, ok 生效, sk 跳过, ch 是否有改动, rb 回退标记, d:[生效简述], s:[{r 原文,w 原因}] }
   *   { k:'i', c 注入字数, n 条数, g 是否有设定方向 }
   *   { k:'w', m 警告文本 } */
  const diagSlot = kvSlot(DIAG_KEY, () => ({ v: 1, list: [] }),
    (o) => (o && typeof o === 'object' && Array.isArray(o.list)) ? o : null,
    (v) => !v || !(v.list || []).length);
  function readDiag() {
    const o = diagSlot.read();
    return { v: 1, list: Array.isArray(o.list) ? o.list : [] };
  }
  function diagPush(entry) {
    try {
      const d = readDiag();
      d.list.push(Object.assign({ t: Date.now() }, entry));
      if (d.list.length > DIAG_MAX) d.list = d.list.slice(d.list.length - DIAG_MAX);
      diagSlot.write(d);
    } catch (e) {}
  }
  let diagWarnLast = { m: '', at: 0 };
  function diagPushWarn(msg) {
    const m = String(msg || '').slice(0, 200);
    if (!m) return;
    const now = Date.now();
    if (m === diagWarnLast.m && now - diagWarnLast.at < 3000) return;
    diagWarnLast = { m: m, at: now };
    diagPush({ k: 'w', m: m });
  }
  let diagInjSig = '';
  function diagPushInject(chars, n, goal) {
    const sig = chars + '|' + n + '|' + (goal ? 1 : 0);
    if (sig === diagInjSig) return;
    diagInjSig = sig;
    diagPush({ k: 'i', c: Number(chars) || 0, n: Number(n) || 0, g: goal ? 1 : 0 });
  }
  function clearDiag() {
    diagInjSig = '';                  // v6.5.0：清空后下次注入重新记一条
    try { const m = meta(); delete m[DIAG_KEY]; schedulePersist(); } catch (e) {}
  }
  function fbOpenItems() { return readFb().items.filter((x) => x && x.state === 'open'); }
  function fbKeyOf(x) { return String(x && x.kind || '') + '|' + String(x && x.title || ''); }
  function fbSetState(id, st) {
    const o = readFb();
    for (const it of o.items) if (it && it.id === id) it.state = st;
    writeFb(o);
  }
  /* 合并新一轮结果：同 kind+title 的老项若已处理/已忽略 → 保留判断，不再翻出来。
   * 这条是「忽略」有意义的前提 —— 否则每跑一次评价，你忽略过的东西都会回来。 */
  function fbMerge(oldItems, fresh) {
    const decided = {};
    for (const it of (oldItems || [])) {
      if (it && it.state && it.state !== 'open') decided[fbKeyOf(it)] = it.state;
    }
    const out = (oldItems || []).filter((it) => it && it.state && it.state !== 'open');
    for (const it of fresh) {
      const k = fbKeyOf(it);
      if (decided[k]) { it.state = decided[k]; }   // 保留"已忽略/已处理"，但内容按最新一次更新
      out.push(it);
    }
    return out;
  }
  function fbNewItem(o) {
    return {
      id: 'fb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      kind: String(o.kind || '').trim() || FB_KIND_DEFAULT,
      cat: String(o.cat || '').trim(),
      title: String(o.title || '').trim(),
      itemId: String(o.itemId || '').trim(),
      problem: String(o.problem || '').trim(),
      advice: String(o.advice || '').trim(),
      /* 未生效记录的**完整原文**（2026-12-04）。只留 120 字摘要的话，
       * 「重试」建出来的会是半条设定 —— 比不让它重试更糟。 */
      raw: String(o.raw || '').trim().slice(0, 2000),
      floor: (o.floor == null || o.floor === '') ? '' : String(o.floor),
      /* v5.3.4：产生这条反馈的 AI 楼层键（weKey(msg)）。楼层被删 / 编辑 / swipe 换掉 → 它留下的反馈一并清掉；
       * 老数据没有 mkey（空串）→ 不动。 */
      mkey: String(o.mkey || ''),
      state: 'open',
      at: Number(o.at) || 0,
    };
  }
  /* v5.3.4：反馈挂楼层 —— 删除 / 编辑 / swipe AI 楼层时，把该楼层当时留下的「未生效的记录 / 提问」一并清掉
   * （否则删楼回退了设定改动，反馈页却还挂着「1 条待裁决」的旧失败记录）。 */
  function fbFloorTag(m, idx) {
    const fk = m ? String(weKey(m) || '') : '';
    const fl = (idx != null && Number.isFinite(Number(idx)) && Number(idx) >= 0) ? (Number(idx) + 1) : '';
    return { floor: fl, mkey: fk };
  }
  function fbDropFloorKeys(keys) {
    const kill = {};
    for (const k of (Array.isArray(keys) ? keys : [keys])) if (k) kill[String(k)] = 1;
    if (!Object.keys(kill).length) return 0;
    const o = readFb();
    const before = o.items.length;
    o.items = o.items.filter((x) => !(x && x.mkey && kill[String(x.mkey)]));
    const n = before - o.items.length;
    if (n) writeFb(o);
    return n;
  }
  function fbPruneDeadFloors() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const alive = {};
    for (const m of arr) if (m && !m.is_user) alive[weKey(m)] = 1;
    const o = readFb();
    const before = o.items.length;
    o.items = o.items.filter((x) => !(x && x.mkey && !alive[String(x.mkey)]));
    const n = before - o.items.length;
    if (n) writeFb(o);
    return n;
  }

  function writeHits(h) { hitsSlot.write(h); }
  /* 每轮生成前刷新命中记录：
   *   ① 窗口内命中的条目 → 记下「最后一条消息」的索引（= chat.length - 1）；
   *   ② 顺手清理已删除条目的脏键（否则改设定后 hits 会无限堆积）。
   * 只在**真的变了**时才写盘，避免每轮都触发一次落盘。 */
  function refreshHits() {
    const r = computeHits(readBase(), scanTexts(), chatLen(), readHits());
    if (r.changed) writeHits(r.hits);
    return r.hits;
  }

  /* ---------- 注入视图 = 分流后的 base ----------
   * v2.6.1 曾在这里叠一层「想法里提到的人 / 物」（想法不进聊天记录，
   * 触发分流扫不到，模型看到「关系：沈砚（仇人）」却读不到沈砚是谁）。
   * v2.22.0 想法整套删除 → 这个补丁失去了来源，一并删掉。
   * 形状收敛成 `{ base }`：读的人不用再猜 minds / added 是什么、也不用防御性判空。 */
  function injectView() {
    return { base: activeBase() };
  }

  /* 分流后的 base：常驻全留，触发条目按 isEntryActive 取舍。
   * ⚠️ 面板 / 导出 / 桌面编辑器仍然用**全部**设定（readBase），只有注入走这里 ——
   *    否则用户会发现"我刚写的条目在面板里不见了"。 */
  /* ---------- 固定关系 R1–R7（v4.0.0：边存隐藏分类「人物关系」，关系定义见 REL_DEFS） ----------
   * 关系条目：{ id, title, rel:{ kind, a, b, ab?, ba? } }（隐藏分类，不进 8 类列表、不单独注入）。
   * 称谓全部自由填写（不再有关系类型库）。 */

  function relCatOf(base) {
    return ((base && base.cats) || []).find((c) => String(c.name || '') === REL_CAT_NAME) || null;
  }
  function ensureRelCat(base) {
    let c = relCatOf(base);
    if (!c) {
      c = { id: newId('cat|' + REL_CAT_NAME), name: REL_CAT_NAME, items: [] };
      base.cats.push(c);
    }
    if (!Array.isArray(c.items)) c.items = [];
    return c;
  }
  // 所有带 rel 的条目（含所属分类）—— 面板关系清单用它列清单
  function relItems(base) {
    const out = [];
    for (const c of ((base && base.cats) || [])) for (const it of (c.items || [])) {
      if (it && it.rel) out.push({ cat: c, item: it });
    }
    return out;
  }
  /* 本轮真正会被渲染的条目数（关系折进端点，不算独立条目）。 */
  function countRenderItems(base) {
    let n = 0;
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) { if (it && !it.rel) n++; }   // 含玩家条目（注入时占【玩家】块一项）
    }
    return n;
  }

  /* 关系条目的标题：跟着两端名字 + 称谓走（只用于面板清单与回收站辨认）。 */
  function relTitle(na, nb, ab, ba) {
    const x = String(ab == null ? '' : ab).trim();
    const y = String(ba == null ? '' : ba).trim();
    const label = (x && y && x !== y) ? (x + '/' + y) : (x || y);
    return String(na || '?') + ' ↔ ' + String(nb || '?') + (label ? '（' + label + '）' : '');
  }

  /* 打开面板时同步一次关系标题（改名是低频事件；有一端不存在则不动）。
   * v2：关系条目没有 body/trigger/sticky，不再清理旧字段。 */
  function syncRels(base) {
    let changed = false;
    for (const c of ((base && base.cats) || [])) {
      if (c.name !== REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || !it.rel) continue;
        const na = titleOf(base, it.rel.a), nb = titleOf(base, it.rel.b);
        if (na && nb) {
          const want = relTitle(na, nb, it.rel.ab, it.rel.ba);
          if (String(it.title || '') !== want) { it.title = want; changed = true; }
        }
      }
    }
    if (changed) writeBase(base);
    return changed;
  }

  /* 建 / 更新一条固定关系。返回 { ok, id?, why?, created?, updated?, existed? }。
   * opts: { dry, noFx, id }（dry/noFx 时不写回收站、不进反馈） */
  function relEndLabel(loc) {
    if (!loc) return '未知';
    const cat = String(loc.cat || '');
    const sub = (cat === '角色' && loc.item && loc.item.sub) ? String(loc.item.sub) : '';
    return sub ? (cat + '·' + sub) : cat;
  }
  function relUpsert(base, kind, aId, bId, ab, ba, opts) {
    opts = opts || {};
    const def = REL_DEFS[kind];
    if (!def) return { ok: false, why: '未知的关系类型' };
    if (!aId || !bId) return { ok: false, why: '关系两端必须都存在' };
    if (aId === bId) return { ok: false, why: '不能与自己建立关系' };
    const la = findItemById(base, aId), lb = findItemById(base, bId);
    if (!la || !lb) return { ok: false, why: '关系端点条目不存在' };
    if (!relEndsOk(kind, la, lb)) {
      const catA = relEndLabel(la), catB = relEndLabel(lb);
      let extra = '';
      if (kind === 'affil' && la.cat === '角色' && lb.cat === '地理环境') {
        extra = '；目标在「地理环境」，学校/医院/公司等机构需放「势力组织」才可挂「隶属」';
      } else if (kind === 'place' && la.cat === '地理环境' && lb.cat === '地理环境') {
        extra = '；两个条目都在「地理环境」，纯上下级请改用 ~ 地理环境｜子条目｜上级:父条目，机构则先移至「势力组织」';
      }
      return { ok: false, why: '「' + String(la.item.title || '') + '」（' + catA + '）与「' + String(lb.item.title || '') + '」（' + catB + '）之间不允许「' + def.label + '」关系（可用：' + relAllowedHint(la, lb) + '）' + extra };
    }
    let x = String(ab == null ? '' : ab).trim();
    let y = String(ba == null ? '' : ba).trim();
    if (def.labelMode === 'none') { x = ''; y = ''; }
    else if (def.labelMode === 'a') { y = ''; if (!x) return { ok: false, why: '身份/职位必填，如 甲称:学生' }; }
    else if (def.labelMode === 'a?') { y = ''; }
    else if (!x && !y) return { ok: false, why: '称谓必填：写 甲称:称谓（甲是乙的X）' };
    const relCat = ensureRelCat(base);
    const items = relCat.items;
    const na = titleOf(base, aId), nb = titleOf(base, bId);
    const setLabels = (e) => {
      if (e.on === false) delete e.on;   // v6.5.0：upsert 重激活被停用的关系边
      if (e.rel.a === aId) {
        if (x) e.rel.ab = x; else delete e.rel.ab;
        if (y) e.rel.ba = y; else delete e.rel.ba;
      } else {
        if (y) e.rel.ab = y; else delete e.rel.ab;
        if (x) e.rel.ba = x; else delete e.rel.ba;
      }
      e.title = relTitle(titleOf(base, e.rel.a), titleOf(base, e.rel.b), e.rel.ab, e.rel.ba);
    };
    /* v4.0.14：R8 位置的写时归一 —— 同一势力同一地理链只保留最具体的一处（规则见 foldPlaceEdges）：
     *   · 同一 (势力, 地点) 已存在 → 改标签，再按树归一；
     *   · 新边会被已有更具体地点吸收 → 不新建（后代无标签时把标签传给它）；
     *   · 新边更具体 → 用归一后的标签（可继承自祖先）新建，再删掉被吸收的祖先边（进回收站，可恢复）。 */
    if (kind === 'place') {
      const ex0 = items.find((e) => e && e.rel && e.rel.kind === 'place'
        && ((e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId)));
      if (ex0) {
        setLabels(ex0);
        const pn0 = placeNormalize(base, { aId: aId, dry: opts.dry || opts.noFx });
        return { ok: true, id: ex0.id, updated: true, names: pn0.names };
      }
      const rawList = items.filter((e) => e && e.rel && e.rel.kind === 'place' && isItemOn(e)
          && String(e.rel.a || '') === aId && e.rel.b
          && findItemById(base, e.rel.b) && isItemOn(findItemById(base, e.rel.b).item) && relEndsOk('place', la, findItemById(base, e.rel.b)))
        .map((e) => ({ edgeId: e.id, b: String(e.rel.b), label: String(e.rel.ab || '') }));
      const fold = foldPlaceEdges(base, rawList.concat([{ edgeId: '__new__', b: bId, label: x }]));
      const keptNew = (fold.keep || []).find((k) => k.edgeId === '__new__');
      if (!keptNew) {
        const into = (fold.dropped || []).find((d) => d.edgeId === '__new__');
        /* v6.5.0：3 级及以上折叠时 into.into 可能自己也被吸收 → 沿 dropped 链找到最终保留的边（标签不丢） */
        let targetB = into ? into.into : '';
        const seenT = {};
        while (targetB) {
          if (seenT[targetB]) break;
          seenT[targetB] = 1;
          const d2 = (fold.dropped || []).find((d) => d.b === targetB);
          if (!d2) break;
          targetB = d2.into;
        }
        const tgt = targetB ? (fold.keep || []).find((k) => k.b === targetB) : null;
        if (tgt) {
          const e = items.find((it2) => it2 && it2.id === tgt.edgeId);
          const tk = (fold.keep || []).find((k) => k.edgeId === tgt.edgeId);
          if (e && e.rel && tk && String(tk.label || '') !== String(e.rel.ab || '')) {
            if (tk.label) e.rel.ab = tk.label; else delete e.rel.ab;
            e.title = relTitle(titleOf(base, e.rel.a), titleOf(base, e.rel.b), e.rel.ab || '', e.rel.ba || '');
          }
        }
        return { ok: true, id: tgt ? tgt.edgeId : '', existed: true, absorbed: true,
          names: into ? [{ from: nb, to: titleOf(base, targetB) }] : [] };
      }
      x = String(keptNew.label || ''); y = '';
      const id = opts.id || newId();
      const rec = { id: id, title: relTitle(na, nb, x, y), rel: { kind: kind, a: aId, b: bId } };
      if (x) rec.rel.ab = x;
      items.push(rec);
      const pn = placeNormalize(base, { aId: aId, dry: opts.dry || opts.noFx });
      return { ok: true, id: id, created: true, names: pn.names };
    }
    if (def.perA) {
      const ex = items.find((e) => e && e.rel && e.rel.kind === kind && e.rel.a === aId);
      if (ex) { ex.rel.b = bId; setLabels(ex); return { ok: true, id: ex.id, updated: true }; }
    }
    if (def.perPair) {
      const ex = items.find((e) => e && e.rel && e.rel.kind === kind
        && ((e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId)));
      if (ex) { setLabels(ex); return { ok: true, id: ex.id, updated: true }; }
    }
    if (def.multi) {
      const dup = items.find((e) => {
        if (!e || !e.rel || e.rel.kind !== kind) return false;
        const same = (e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId);
        if (!same) return false;
        if (kind === 'role' || kind === 'orgrel') {
          const eab = e.rel.ab || '', eba = e.rel.ba || '';
          return (e.rel.a === aId) ? (eab === x && eba === y) : (eab === y && eba === x);
        }
        return true;      // about：同对去重
      });
      if (dup) { if (dup.on === false) delete dup.on; return { ok: true, id: dup.id, existed: true }; }
    }
    const id = opts.id || newId();
    const rec = { id, title: relTitle(na, nb, x, y), rel: { kind, a: aId, b: bId } };
    if (x) rec.rel.ab = x;
    if (y) rec.rel.ba = y;
    items.push(rec);
    return { ok: true, id, created: true };
  }

  /* 给非法组合的反馈提示：按两端分类给出可用关系。 */
  function relAllowedHint(la, lb) {
    const out = [];
    for (const kind of REL_KINDS) {
      if (relEndsOk(kind, la, lb)) out.push(REL_DEFS[kind].label);
    }
    return out.length ? out.join('、') : '这两类条目之间不能建立关系';
  }

  /* 删一条关系（无向匹配：a/b 顺序互换也命中）。
   * role/orgrel 省略称谓（ab/ba 都空）→ 删该对全部；给了称谓 → 只删匹配的那条。
   * 未命中返回 { ok:false, why:'没有这条关系' }。 */
  function relDelete(base, kind, aId, bId, ab, ba, opts) {
    opts = opts || {};
    if (!aId || !bId) return { ok: false, why: '关系两端必须都存在' };
    if (aId === bId) return { ok: false, why: '关系两端不能是同一条' };
    const relCat = relCatOf(base);
    if (!relCat || !relCat.items || !relCat.items.length) return { ok: false, why: '没有这条关系' };
    const x = String(ab == null ? '' : ab).trim();
    const y = String(ba == null ? '' : ba).trim();
    const labelSensitive = (kind === 'role' || kind === 'orgrel') && (x || y);
    const hits = [];
    for (const e of relCat.items) {
      if (!e || !e.rel || e.rel.kind !== kind) continue;
      const same = (e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId);
      if (!same) continue;
      if (labelSensitive) {
        const eab = e.rel.ab || '', eba = e.rel.ba || '';
        const eX = (e.rel.a === aId) ? eab : eba;
        const eY = (e.rel.a === aId) ? eba : eab;
        if (x && eX !== x) continue;
        if (y && eY !== y) continue;
      }
      hits.push(e);
    }
    if (!hits.length) return { ok: false, why: '没有这条关系' };
    relCat.items = relCat.items.filter((e) => hits.indexOf(e) < 0);
    if (!relCat.items.length) base.cats = base.cats.filter((c) => c !== relCat);
    if (!(opts.dry || opts.noFx)) {
      let i = 0;
      for (const e of hits) {
        const rec = { at: Date.now(), kind: 'item', catId: relCat.id, catName: REL_CAT_NAME, idx: i++, item: JSON.parse(JSON.stringify(e)) };
        if (opts.group) rec.group = opts.group;
        pushTrash(rec);
      }
    }
    return { ok: true, count: hits.length, ids: hits.map((e) => e.id) };
  }

  /* 删除条目后清理挂在它上面的全部关系（连带进回收站；dry/noFx 时不写）。 */
  function dropRelsFor(base, deadIds, opts) {
    if (!deadIds || !deadIds.size) return 0;
    const rc = relCatOf(base);
    if (!rc || !(rc.items || []).length) return 0;
    const dry = !!(opts && (opts.dry || opts.noFx));
    const keep = [];
    let n = 0;
    for (const it of rc.items) {
      if (it && it.rel && (deadIds.has(String(it.rel.a || '')) || deadIds.has(String(it.rel.b || '')))) {
        if (!dry) {
          const rec = { at: Date.now(), kind: 'item', catId: rc.id, catName: rc.name, idx: n, item: JSON.parse(JSON.stringify(it)) };
          if (opts && opts.group) rec.group = opts.group;
          pushTrash(rec);
        }
        n++;
        continue;
      }
      keep.push(it);
    }
    if (!n) return 0;
    rc.items = keep;
    if (!keep.length) base.cats = base.cats.filter((c) => c !== rc);
    return n;
  }

  /* 器物隐式跟随（v5.3.1）：器物有触发词 + 与「普通人物（非玩家）」有归属关系 → 返回该人物 id，否则 ''。
   * 与 activeBase 的唤醒判定同一口径；条目卡片「跟随」徽标用它（让作者看得到器物为何被带进来）。 */
  function implicitFollowOwnerId(base, it) {
    if (!it || !Array.isArray(it.trigger) || !it.trigger.length) return '';
    const loc = findItemById(base, it.id);
    if (!loc || loc.cat !== '器物') return '';
    const ow = (relIndex(base).ownerOf || {})[it.id];
    if (!ow || !ow.id) return '';
    const o = findItemById(base, ow.id);
    if (!o || !o.item || isPlayerItem(o.item)) return '';
    if (o.cat !== '角色' || String(o.item.sub || '') !== '人物') return '';
    return String(ow.id);
  }

  /* v6.13.0：把当前场景 place 文本解析为启用的「地理环境」条目（精确路径 → 唯一精确标题 → 末段唯一标题）。 */
  function resolveScenePlaceItem(base, placeText) {
    const raw = String(placeText == null ? '' : placeText).trim();
    if (!raw || !base) return null;
    const geoCat = (base.cats || []).find((c) => c && c.name === '地理环境');
    if (!geoCat || !Array.isArray(geoCat.items) || !geoCat.items.length) return null;
    const segs = weGeoPathSegs(raw);
    if (segs.length >= 2) {
      const hit = weFindGeoByPath(base, segs);
      if (hit && hit.item && isItemOn(hit.item)) return hit.item;
    }
    const exact = geoCat.items.filter((it) => it && isItemOn(it) && String(it.title || '').trim() === raw);
    if (exact.length === 1) return exact[0];
    if (segs.length >= 2) {
      const tail = segs[segs.length - 1];
      if (tail) {
        const tailHits = geoCat.items.filter((it) => it && isItemOn(it) && String(it.title || '').trim() === tail);
        if (tailHits.length === 1) return tailHits[0];
      }
    }
    return null;
  }
  /* 本轮因「当前场景」自动唤醒的条目 ID（在场人物 + 当前地点；跳过停用/玩家）。 */
  function activeSceneWakeIds(base) {
    const st = readStory();
    if (st && st.sceneWake === false) return [];
    const sc = (st && st.scene) || {};
    const b = base || readBase();
    const out = [];
    const seen = {};
    for (const id of (Array.isArray(sc.present) ? sc.present : [])) {
      if (!id || id === PLAYER_ID || seen[id]) continue;
      const oi = findItemById(b, id);
      if (!oi || !oi.item || !isItemOn(oi.item)) continue;
      if (oi.cat !== '角色' || isPlayerItem(oi.item)) continue;
      if (String(oi.item.sub || defaultSub('角色')) !== '人物') continue;
      seen[id] = 1;
      out.push(id);
    }
    const placeIt = resolveScenePlaceItem(b, sc.place);
    if (placeIt && placeIt.id && !seen[placeIt.id]) {
      seen[placeIt.id] = 1;
      out.push(placeIt.id);
    }
    return out;
  }

  /* 本轮注入的 base（v2）：
   *   · 普通条目按 常驻 / 触发词 / 粘性 筛选，触发条目受 MAX_INJECT_HIT 截断；
   *   · 「跟随关系」唤醒（沿用）；
   *   · 地理祖先链补齐（只带祖先、不占配额）；
   *   · 历史连带：被注入的历史 → 关联目标（只一跳、不占配额；目标为地理再补祖先）；
   *   · 关系条目本身不输出（渲染时按 full 建索引）。 */
  function activeBase() {
    const base = readBase();
    const hits = refreshHits();
    const len = chatLen();
    let left = MAX_INJECT_HIT;
    const keep = {};
    const cats = (base.cats || []).map((c) => ({ id: c.id, name: c.name, items: [] }));
    /* v6.18.0（2C）：单次构建 id -> { cat, item, ci } 索引，消除强注/场景/跟随/历史连带中的 O(N²) 线性扫描 */
    const locById = Object.create(null);
    (base.cats || []).forEach((c, ci) => {
      const catName = String(c.name == null ? '' : c.name);
      for (const it of (c.items || [])) {
        if (it && it.id != null && !(it.id in locById)) {
          locById[it.id] = { cat: catName, item: it, ci: ci };
        }
      }
    });

    /* v5.3.3 强制注入：本轮作者点名的条目（不占 20 条触发配额、不写 hits；停用 / 已删自动作废）。 */
    const forcedIds = activeForceIds(base);
    const forceSet = {};
    for (const id of forcedIds) forceSet[id] = 1;

    const trigPicked = [];
    (base.cats || []).forEach((c, ci) => {
      if (c.name === REL_CAT_NAME) return;
      for (const it of (c.items || [])) {
        if (!it || !isItemOn(it)) continue;
        const isForced = !!forceSet[it.id];
        if (!isForced && !isEntryActive(it, hits, len)) continue;
        const tr = Array.isArray(it.trigger) ? it.trigger : [];
        if (tr.length && !isForced) {
          const at = (typeof hits[it.id] === 'number') ? hits[it.id] : -1;
          trigPicked.push({ it: it, ci: ci, at: at });
          continue;
        }
        cats[ci].items.push(it);
        keep[it.id] = 1;
      }
    });
    /* v6.5.0：触发命中按最近命中楼层倒序，再截 MAX_INJECT_HIT 条（最近提到的优先）。 */
    trigPicked.sort((x, y) => (y.at - x.at) || (x.ci - y.ci));
    for (const p of trigPicked) {
      if (left <= 0) break;
      if (keep[p.it.id]) continue;
      cats[p.ci].items.push(p.it);
      keep[p.it.id] = 1;
      left--;
    }

    /* 强注补齐：触发词没命中 / 被 20 条截掉的强制条目，在这里直接进注入（不占任何配额）。 */
    for (const id of forcedIds) {
      if (keep[id]) continue;
      const oi = locById[id];
      if (!oi || oi.cat === REL_CAT_NAME || !isItemOn(oi.item)) continue;
      if (oi.ci < 0 || oi.ci >= cats.length) continue;
      cats[oi.ci].items.push(oi.item);
      keep[id] = 1;
    }

    /* v6.13.0：当前场景自动唤醒（scene.present 在场人物 + scene.place 当前地点；
     * 跳过停用/玩家，不占 20 条触发配额，不写 hits；位于跟随唤醒前，专属器物与 follow 势力自然连带）。 */
    const sceneWokeIds = activeSceneWakeIds(base);
    for (const id of sceneWokeIds) {
      if (keep[id]) continue;
      const oi = locById[id];
      if (!oi || oi.cat === REL_CAT_NAME || !isItemOn(oi.item)) continue;
      if (oi.ci < 0 || oi.ci >= cats.length) continue;
      cats[oi.ci].items.push(oi.item);
      keep[id] = 1;
    }

    /* 跟随关系唤醒（v5.3.1）：
     *   · 手动「跟随关系」（follow===true，任意可关系分类）；
     *   · 器物隐式跟随：器物有触发词 + 与「普通人物（非玩家）」有归属关系（own）→ 该人物本轮在场就跟着进来（不用勾）。
     * 只一跳（被唤醒条目不会再唤醒它的关系对象，关系扫描只跑一遍）、每轮最多 WOKE_MAX=7 条（隐式与手动共享、按关系条目顺序先到先得）。
     * 跟随唤醒**不占** MAX_INJECT_HIT 触发配额（独立计数，两套互不挤占）。
     * 玩家不算“在场对端”：归属玩家的器物 / 挂在玩家关系边上的 follow 条目，不因玩家常驻被每轮唤醒
     * （玩家要用自己的物品会在输入里写名字 → 触发词唤醒；要每轮在就设常驻=不填触发词）。 */
    const WOKE_MAX = 7;
    let wokeLeft = WOKE_MAX;
    const woke = [];
    const actOn = (id) => !!id && !!keep[id] && id !== PLAYER_ID;
    const relCat = (base.cats || []).find((c) => c.name === REL_CAT_NAME);
    for (const r of ((relCat && relCat.items) || [])) {
      if (!r || !r.rel || !isItemOn(r)) continue;
      const a = String(r.rel.a || ''), b = String(r.rel.b || '');
      const aOn = actOn(a), bOn = actOn(b);
      if (!aOn && !bOn) continue;
      const activeId = aOn ? a : b;
      const other = aOn ? b : a;
      if (!other || keep[other]) continue;
      const oi = locById[other];
      if (!oi || oi.cat === REL_CAT_NAME || !isItemOn(oi.item)) continue;
      let followOk = oi.item.follow === true;    // 手动勾「跟随关系」
      if (!followOk && oi.cat === '器物' && r.rel.kind === 'own') {
        /* 器物隐式跟随：归属端是普通人物（非玩家）才成立 */
        const act = locById[activeId];
        if (act && act.cat === '角色' && String(act.item.sub || '') === '人物' && !isPlayerItem(act.item)) followOk = true;
      }
      if (!followOk) continue;
      const tr = Array.isArray(oi.item.trigger) ? oi.item.trigger : [];
      if (!tr.length) continue;                 // 常驻的不需要唤醒
      if (woke.indexOf(other) < 0) woke.push(other);
    }
    for (const id of woke) {
      if (wokeLeft <= 0) break;
      if (keep[id]) continue;
      const oi = locById[id];
      if (!oi || oi.ci < 0) continue;
      cats[oi.ci].items.push(oi.item);
      keep[id] = 1; wokeLeft--;
    }

    const addItem = (it) => {
      if (!it || keep[it.id] || !isItemOn(it)) return;
      const loc = locById[it.id];
      if (!loc || loc.ci < 0) return;
      cats[loc.ci].items.push(it);
      keep[it.id] = 1;
    };
    const addGeoAncestors = (it) => {
      for (const p of geoAncestors(base, it)) addItem(p);
    };

    /* 地理祖先链：任一地理条目在场 → 其全部祖先一并注入（不占触发配额）。 */
    (base.cats || []).forEach((c) => {
      if (c.name !== '地理环境') return;
      for (const it of (c.items || [])) if (it && keep[it.id]) addGeoAncestors(it);
    });

    /* 历史连带注入：历史在场 → 关联目标（只一跳、不占配额）；目标为地理再补祖先。
     * v6.5.0：只处理「初始就在场」的历史条目，防止被连带唤醒的历史再连锁唤醒（2-hop）。 */
    const R = relIndex(base);
    const histInit = {};
    for (const c of (base.cats || [])) {
      if (c.name !== '历史') continue;
      for (const it of (c.items || [])) if (it && keep[it.id]) histInit[it.id] = 1;
    }
    for (const c of (base.cats || [])) {
      if (c.name !== '历史') continue;
      for (const it of (c.items || [])) {
        if (!it || !histInit[it.id]) continue;
        for (const t of (R.aboutOf[it.id] || [])) {
          const loc = locById[t.id];
          if (!loc || !isItemOn(loc.item)) continue;
          addItem(loc.item);
          if (loc.cat === '地理环境') addGeoAncestors(loc.item);
        }
      }
    }

    return { v: 2, cats };
  }

  /* v6.19.0（1A）：最近一次注入的静默 LOD 统计（不落盘）与核心保真集合 */
  let lastInjectLod = { level: 0, rawLen: 0, finalLen: 0, saved: 0 };
  function buildInjectProtectedIds(full, hits) {
    const set = new Set();
    try { set.add(PLAYER_ID); } catch (e) {}
    try { for (const id of activeForceIds(full)) set.add(id); } catch (e) {}
    try { for (const id of activeSceneWakeIds(full)) set.add(id); } catch (e) {}
    const LAW_CATS = ['世界规则', '律法制度', '力量体系'];
    for (const c of ((full && full.cats) || [])) {
      if (!c || LAW_CATS.indexOf(String(c.name || '')) < 0) continue;
      for (const it of (c.items || [])) if (it && it.id != null) set.add(it.id);
    }
    if (hits && typeof hits === 'object') {
      const ranked = Object.keys(hits)
        .filter((id) => typeof hits[id] === 'number' && hits[id] >= 0)
        .sort((a, b) => hits[b] - hits[a]);
      for (let i = 0; i < Math.min(6, ranked.length); i++) set.add(ranked[i]);
    }
    return set;
  }

  // 真正会注入的完整文本（预览与注入共用，保证所见即所得）
  function injectBody(baseOverride, budgetOverride) {
    const full = readBase();
    if (!full || !(full.cats || []).length) {
      lastInjectLod = { level: 0, rawLen: 0, finalLen: 0, saved: 0 };
      return '';
    }
    const base = baseOverride || full;
    const budget = (budgetOverride != null && Number(budgetOverride) >= 0) ? Number(budgetOverride) : WORLD_BUDGET_SOFT;
    const statOut = { level: 0, rawLen: 0, finalLen: 0, saved: 0 };
    const protectedIds = buildInjectProtectedIds(full, (typeof readHits === 'function' ? readHits() : null));
    // v5.0.0：【玩家】块置顶 + 设定正文；v5.2.0 副模式主 AI 只写正文 → 不带【玩家维护】行
    const text = coreText(base, full, !mgrIsSub(), undefined, undefined, { budget, protectedIds, statOut });
    lastInjectLod = {
      level: statOut.level || 0,
      rawLen: statOut.rawLen || text.length,
      finalLen: statOut.finalLen || text.length,
      saved: statOut.saved || 0,
    };
    if (!text) return '';                 // 空设定（且无玩家）→ 注入空串，不污染上下文
    return BEGIN + '\n' + text + '\n' + END;
  }

  /* ⚠️ v2.3 已删（整块只剩下面那个 hasTargets 判断还在用 —— 副 API 点名时要用）。
   * 面板发来的「建设定」请求：读取 / 写入 / 生成注入文本。
   * 生命周期**照搬剧情指令**：一次性 —— 收到一次 AI 回复后无论成没成，请求都撤掉。
   * （v1.4.1 之前是"没补成就一直留着"，真机证明那是错的：模型不照办时，
   *   它会**每轮都重新注入**，等于在提示词里长期多挂一条被无视的指令。）
   * 没补成就 toast 提示「再点一次」，由 <user> 决定要不要重试。 */
  /* 一次请求 = 「文本」或「点名」**至少有一个**。
   * v1.7.4 起允许「点名 + 空文本」：点「AI 完善」时输入框刻意**留空**（见 startPolish），
   * 空着就表示"方向由 AI 自己判断"。所以这里不能再用"空文本 = 删键"这条老规则，
   * 否则点完「AI 完善」请求会当场消失。 */
  const hasTargets = (o) => !!(o && Array.isArray(o.targets) && o.targets.length);
  /* v1.9.0：`sjda_req` 槽位（readReq / writeReq）已删除。
   * 它存在的唯一理由是"请求要活到下一轮生成"；副 API 是当场跑完的，
   * 「当前这次要求」其实就是面板里那个文本框（+ 勾选 + 点名），不需要落盘。
   * 于是这里只剩**草稿**（下面 draftSlot）：文本框内容要跨面板开关活着。 */
  /* 条目 id → 所属分类 id（v1.9.0）。
   * 为什么不再用 UI.catId：条目卡现在渲染在**总览页**的分类下拉框里，
   * 而 UI.catId 只在"单条编辑页"有意义。动作（上移/下移/删除）必须自己带分类，
   * 否则从总览点删会删到"上次编辑过的那个分类"里去 —— 这是静默改错数据的经典形态。 */
  function catOfEl(itemId) {
    const base = readBase();
    for (const c of (base.cats || [])) {
      if ((c.items || []).some((x) => x && x.id === itemId)) return c.id;
    }
    return null;
  }

  // 按 id 找条目 → { cat, item }（改写通道要用它拿到"现状"和定位替换目标）
  function findItemById(base, id) {
    for (const c of ((base && base.cats) || [])) {
      const it = (c.items || []).find((x) => x && x.id === id);
      if (it) return { cat: String(c.name == null ? '' : c.name), item: it };
    }
    return null;
  }

  /* ⚠️ v2.3 已删（polishSel 等函数不在了，留着是记住为什么需要多选）。
   * 「AI 完善」的**多选**（改写点名制的选择态）。
   * 为什么需要：设定是**成组**的（一个势力 + 它的人物 + 它的规矩），一次只能点一条不成立 —— 真机反馈。
   * 选择态**跨分类累积**：可以在「人物」勾几条、再去「势力组织」勾几条，然后一次性送出去。
   *
   * ⚠️ 有意用**模块级**状态、而不是写进 chatMetadata：
   *    它是一次性的"编辑期选择"，不是数据。存进聊天元数据会留下一个看不见的残留 ——
   *    下次开面板莫名其妙已勾几条，用户会困惑。关面板就丢，是可接受的代价。
   * ⚠️ 用 data 属性定位勾选框（本项目铁律 4），且勾选时**不整块 rerender**
   *    （否则移动端会跳回列表顶部、丢失滚动位置）。 */

  /* ---------- 清理旧版自动建的隐藏正则 ----------
   * v2.12–v2.17 期间，脚本会替用户建一条把 `<mind_now>` 藏起来的正则
   * （聊天里不显示、提示词里保留）。`<mind_now>` 与想法功能在 v2.17.1 / v2.22.0
   * 先后删除，那条正则就成了"幽灵配置"：用户找不到它的来历，删了又不知道会不会坏。
   * 这里在启动与打开面板时各清一次（幂等）。名字用**旧值**匹配 —— 它只用于清理。 */
  const MIND_RX_ID   = 'sjda-mind-now';
  const MIND_RX_NAME = '【世界基底（自动）】隐藏 <mind_now>（自动）';

  function cleanupMindNowRegex() {
    try {
      const c = ctx();
      const es = c && c.extensionSettings;
      if (!es || !Array.isArray(es.regex)) return;
      const k = es.regex.findIndex((r) => r && (r.id === MIND_RX_ID || r.scriptName === MIND_RX_NAME));
      if (k < 0) return;
      es.regex.splice(k, 1);
      if (typeof c.saveSettingsDebounced === 'function') c.saveSettingsDebounced();
      log('已清理旧版自动建的 <mind_now> 隐藏正则');
    } catch (e) { /* 清理失败不影响任何功能 */ }
  }
  /* 真正走 IN_CHAT 的那一段（设定 + 写入规则）。
   * **只此一处拼** —— 注入与预览都调它，免得两处各拼一次、慢慢漂走（预览=产出同源）。 */
  /* v6.0.0：下一步剧情（仅作者填写的一次性引导）→ 发给主 AI 正文（主 / 副模式都发；不进 <world_auto> 既定事实区） */
  function nextStoryBlock(beatsOverride) {
    const nx = readStory().next || {};
    const beats = Array.isArray(beatsOverride) ? storyNextBeatsNorm(beatsOverride) : (Array.isArray(nx.beats) ? nx.beats : []);
    const conflictNote = isGodMode() ? '若与本轮用户输入冲突，以用户输入为准' : '若与玩家本轮输入冲突，以玩家输入为准';
    const prioNote = '作者在以上节拍中明确指定的动作 / 心理 / 情节优先于常规叙事视角限制，其余未指定部分仍遵循叙事视角';
    /* 单条「整段」且无 actor = 旧的自由文本用法：保持原来的单块措辞，不编号 */
    if (beats.length === 1 && beats[0].type === '整段' && !String(beats[0].actor || '').trim()) {
      const t1 = String(beats[0].text || '').trim();
      if (!t1) return '';
      return '\n【下一步剧情 · 本轮引导】\n' + t1
        + '\n（以上是作者为下一轮正文填写的剧情走向引导：请朝这个方向展开正文，不要把这条指引本身写进正文，也不要因此改动设定。）';
    }
    if (beats.length) {
      const list = beats.map((b, i) => {
        const act = String(b.actor || '').trim();
        return (i + 1) + '. 【' + (act ? (act + ' · ') : '') + b.type + '】' + String(b.text || '').trim();
      }).join('\n');
      if (beats.length === 1) {
        return '\n【下一步剧情 · 本轮引导】\n'
          + '把下面这一拍自然写进正文（作者给本轮的方向引导，不是正文；不要照抄序号 / 类型标签）：\n'
          + list
          + '\n（只写这一拍；' + prioNote + '；' + conflictNote + '；不要照抄标签；不要改写设定条目。）';
      }
      return '\n【下一步剧情 · 本轮引导】\n'
        + '按 1 → ' + beats.length + ' 的顺序把以下节拍自然写进正文（作者给本轮的方向引导，不是正文；不要照抄序号 / 类型标签）：\n'
        + list
        + '\n（按顺序写：上一拍发生后再写下一拍；不要调换顺序或跳过关键节拍；每拍自然展开、合理分配篇幅，确保全部 ' + beats.length + ' 拍都在本轮正文落地，不要前重后轻或草草略过末尾节拍；' + prioNote + '；' + conflictNote + '；不要照抄标签；不要改写设定条目。）';
    }
    if (Array.isArray(beatsOverride)) return '';
    const t = storyNextText();
    if (!t) return '';
    return '\n【下一步剧情 · 本轮引导】\n' + t
      + '\n（以上是作者为下一轮正文填写的剧情走向引导：请朝这个方向展开正文，不要把这条指引本身写进正文，也不要因此改动设定。）';
  }
  /* v6.6.0 人物长期规划：只注入「当前在场」角色（剧情页当前场景 · 在场；非上帝模式玩家天然在场）的
   * 长期规划 + 已发生进展。软背景、可忽略；带时间线护栏，不要求本轮推进、不安排动作。 */
  function planContextText(base) {
    try {
      if (isLegacyChat()) return '';
      const st = readStory();
      const god = isGodMode();
      const pInj = playerInjectOn();
      const ids = ((st.scene && st.scene.present) || []).slice();
      if (!god && pInj) {
        const plP = playerOf(base);
        if (plP && plP.id && ids.indexOf(plP.id) < 0) ids.push(plP.id);
      }
      if (!ids.length) return '';
      const lines = [];
      const seen = {};
      for (const id of ids) {
        if (!id || seen[id]) continue;
        seen[id] = 1;
        const loc = findItemById(base, id);
        const it = loc && loc.item;
        if (!it || it.rel || loc.cat !== '角色' || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
        if (it.player && !pInj) continue;
        const f = it.fields || {};
        const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
        const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
        if (!plan && !prog) continue;
        const name = String(it.title || '').trim() || (it.player ? PLAYER_DEFAULT_NAME : '（未命名人物）');
        let line = '- ' + name;
        if (plan) line += '｜长期规划：' + plan;
        if (prog) line += '｜已发生进展：' + prog;
        lines.push(line);
      }
      if (!lines.length) return '';
      const tailGuard = god
        ? '时间只随剧情与场景自然流动。'
        : '不得替玩家决定；时间只随玩家行动与场景自然流动。';
      return '\n【人物长期规划 · 背景】\n（只是角色自己的长期意愿与已发生的进展，不是本轮任务，可完全忽略；场景没有自然机会就不提。不得让角色凭空出现、瞬移、切场或快进 / 跳过时间；' + tailGuard + '）\n' + lines.join('\n');
    } catch (e) { return ''; }
  }
  function planContextBlock(base) { return planContextText(base) || ''; }

  /* v6.3.0 叙事视角（玩法模式）提示词：附在注入最末（最靠近用户输入，权重最高）。
   * 玩家模式 / 观察模式 / 上帝模式 三选一，按聊天存（sjda_playmode，默认玩家模式）。 */
  const PLAY_MODE_PROMPT = {
    player: [
      '【叙事视角 · 玩家模式】',
      '- <user> 由用户扮演：围绕用户输入（<latest_input>）充分展开 <user> 的动作、神态、走位、语气与肢体细节，把用户的意图自然演活，不要一笔带过。',
      '- 在场景互动中保持 <user> 持续在场并积极参与：照其性格、身份与习惯，自然写出 <user> 的日常动作、神态变化、移动、接物、观察、寒暄与简短应答（可穿插多处，不限于一两句），让 <user> 像活在场里的人而非旁观镜头。',
      '- 守住主导权边界：不得替 <user> 做有实质后果的决定 / 选择 / 立场表态 / 重大承诺，不擅自使用关键物品技能、花钱或发动攻击，不写 <user> 的心理独白；场景照常推进，不要停下来等用户回应。',
    ].join('\n'),
    observer: [
      '【叙事视角 · 观察模式】',
      '- <user> 由你按其性格、习惯、处境与长期规划自主演绎：<user> 是有独立意志的角色，主动推进自己的日常与事务——可自主发起对话、提问、拒绝、探索、调查、交涉、选择去向与常规取舍，不必等他人带动或只做被动跟随。',
      '- 若用户输入（<latest_input>）给出了具体言行或意图，自然顺应；用户未介入时，由 <user> 自行决定并展开行动；世界与他人也按各自逻辑自行推进，不必停下来等用户回应，也不要刻意让全场围着 <user> 转。',
      '- 仅保留不可逆红线：避免替 <user> 做彻底不可逆的重大人生抉择（背叛、告白、牺牲、杀人、终身承诺）；其余日常判断、行动与态度表态均可由 <user> 自主完成。',
    ].join('\n'),
    god: [
      '【叙事视角 · 上帝模式】',
      '- 用户不扮演 <user>：<user> 只是这世界里的一个普通角色，与其他角色同等对待，由你按性格与处境自然演绎其言行与决定。',
      '- 用户消息视为作者 / 导演的指示或场景提示，不是 <user> 的台词；不要用「你」称呼 <user>，不要向用户发问、不要等用户做决定。',
      '- <user> 的条目已作为普通角色列在设定中，照其性格、关系、处境演绎即可。',
    ].join('\n'),
  };
  const INPUT_TAG_OPEN_RE = /^(?:【|\[)\s*(剧情|设定)\s*[:：]/;
  function scanInputTags(text) {
    const raw = String(text == null ? '' : text);
    if (!raw || (raw.indexOf('剧情') < 0 && raw.indexOf('设定') < 0)) return [];
    const tags = [];
    const len = raw.length;
    let i = 0;
    let atLineStart = true;
    while (i < len) {
      const ch = raw[i];
      if (atLineStart && ch === '`') {
        let tickEnd = i;
        while (tickEnd < len && raw[tickEnd] === '`') tickEnd++;
        const tickCount = tickEnd - i;
        if (tickCount >= 3) {
          let j = tickEnd;
          let closePos = -1;
          let lineStart = false;
          while (j < len) {
            if (raw[j] === '\n' || raw[j] === '\r') { lineStart = true; j++; continue; }
            if (lineStart && raw[j] === '`') {
              let k = j;
              while (k < len && raw[k] === '`') k++;
              if (k - j >= tickCount) { closePos = k; break; }
              j = k; lineStart = false; continue;
            }
            if (lineStart && raw[j] !== ' ' && raw[j] !== '\t') lineStart = false;
            j++;
          }
          i = closePos >= 0 ? closePos : len;
          atLineStart = false;
          continue;
        }
      }
      if (ch === '`') {
        let j = i + 1;
        while (j < len && raw[j] !== '`' && raw[j] !== '\n' && raw[j] !== '\r') j++;
        if (j < len && raw[j] === '`') { i = j + 1; atLineStart = false; continue; }
      }
      if (ch === '【' || ch === '[') {
        const m = INPUT_TAG_OPEN_RE.exec(raw.slice(i));
        if (m) {
          const openChar = ch;
          const closeChar = ch === '【' ? '】' : ']';
          const kind = m[1] === '设定' ? 'setting' : 'plot';
          const contentStart = i + m[0].length;
          let depth = 1;
          let j = contentStart;
          while (j < len && depth > 0) {
            if (raw[j] === openChar) depth++;
            else if (raw[j] === closeChar) depth--;
            j++;
          }
          if (depth === 0) {
            const contentEnd = j - 1;
            tags.push({
              kind,
              start: i,
              end: j,
              contentStart,
              contentEnd,
              content: raw.slice(contentStart, contentEnd).trim(),
            });
            i = j;
            atLineStart = false;
            continue;
          }
        }
      }
      atLineStart = (ch === '\n' || ch === '\r');
      i++;
    }
    return tags;
  }
  function extractInputTags(text, kind) {
    const tags = scanInputTags(text);
    const out = [];
    for (const t of tags) {
      if (kind && t.kind !== kind) continue;
      if (t.content) out.push(t.content);
    }
    return out;
  }
  function latestUserMessageText() {
    try {
      const arr = ctx().chat || [];
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i] && arr[i].is_user) return String(arr[i].mes || '');
      }
    } catch (e) {}
    return '';
  }
  const PLAY_PLOT_TAG_RULE = [
    '【输入标记 · 【剧情：…】与【设定：…】（均支持多行 / 多块 / 嵌套括号）】',
    '- 【剧情：…】（兼容 `[剧情：…]` / `[剧情:...]` / `【剧情:...】`）：若用户本条输入（<latest_input>）包含 `【剧情：…】`，标记内的内容为作者导演裁定：**必须落地、不可被打断**，优先级高于常规叙事视角限制与「自然因果」阻力。',
    '- 标记内简略提及他人、环境或过程时，允许自然扩写与顺势续写；若写了 `<user>` 的行动，同样按必落地执行，第一人称「我」与 `<user>` 均指代 `<user>`（保持当前叙事人称）。',
    '- 【设定：…】（兼容 `[设定：…]` / `[设定:...]` / `【设定:...】`）：标记内的内容是作者钦定且与 `<world_auto>` 同级的最高优先级既定事实（「一直如此」）。本轮立刻照此演绎；若与旧记忆或前文冲突，按新设定自然重释，不要演出「刚获得 / 刚刚变了」的来历。',
    '- 【设定：…】中的暗设、秘密或后台背景信息只约束逻辑一致性，不要为了展示而强行在正文里抖出或提前剧透。',
    '- 标记仅用于指导剧情推进与设定生效，不要把标记括号或字面指令当作角色台词念出。',
  ].join('\n');
  const PLAY_CAUSAL_RULE = [
    '【行动结果 · 自然因果】',
    '- 日常合理、无明显冲突的举动默认顺利推进，不要刻意卡壳或强行制造摩擦。',
    '- 仅当**标记外**的行动触及 <world_auto> 已有角色的性格、立场、戒心、利益或当前场景的客观限制时，才按人设独立回应，允许拒绝、盘问、提条件、打断或只部分达成。',
    '- 严禁凭空编造无铺垫的意外或刻意刁难；`【剧情：…】` 标记内的内容免疫上述阻力。',
  ].join('\n');
  function playPerspectiveText() {
    const mode = readPlayMode();
    let txt = PLAY_MODE_PROMPT[mode] || PLAY_MODE_PROMPT.player;
    if (!txt) return '';
    const causal = (mode === 'player' || mode === 'observer') && readPlayCausal();
    if (causal && mode === 'player') {
      txt = txt.replace('把用户的意图自然演活', '把 <user> 发起的言行与试探自然展开');
    }
    if (causal) txt += '\n\n' + PLAY_CAUSAL_RULE;
    txt += '\n\n' + PLAY_PLOT_TAG_RULE;
    try {
      const pl = playerOf(readBase());
      const t = pl ? String(pl.title || '').trim() : '';
      if (t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME) {
        txt = txt.replace(/<user>/g, t);
      }
    } catch (e) {}
    return txt;
  }
  function playPerspectiveBlock() {
    if (isLegacyChat()) return '';
    const t = playPerspectiveText();
    return t ? ('\n\n' + t) : '';
  }
  function injectCore(v, bodyOverride) {
    if (isLegacyChat()) return '';      // 旧结构只读 + 不注入
    const base = (v && v.base) || emptyBase();
    const body = (bodyOverride != null) ? bodyOverride : injectBody(base);
    const nextBlk = nextStoryBlock();
    const planBlk = planContextBlock(readBase());   // v6.6.0：在场判定用完整 base（不依赖触发词命中）
    const hasAnyWorldContent = !!(body || nextBlk || planBlk);
    const latestUsr = latestUserMessageText();
    const hasUserPlotTag = extractInputTags(latestUsr, 'plot').length > 0;
    const hasUserSettingTag = extractInputTags(latestUsr, 'setting').length > 0;
    const playBlk = (hasAnyWorldContent || hasUserPlotTag || hasUserSettingTag) ? playPerspectiveBlock() : '';   // v6.3.0 / v6.16.0：空设定且无输入标签不注入
    /* v5.2.0 副 API 模式：主 AI 只写正文 —— 不注入写入规则（也不要求写 <world_edit>）。 */
    if (mgrIsSub()) return body + nextBlk + planBlk + playBlk;
    /* v3.1.1 / v6.16.0：有设定方向在跟踪或用户输入含【设定：…】时，即使当前没有可注入的设定正文也要注入 <world_edit_rule>。 */
    return body + nextBlk + planBlk + recordBlock(hasAnyWorldContent || goalActive() || hasUserSettingTag, { hasUserSettingTag }) + playBlk;
  }
  /* 预览 / 字数 / 反馈材料用的**全部**内容：IN_CHAT 那段 + BEFORE_PROMPT 的设定方向层。
   * ⚠️ 注入时**不能**用它 —— 两段位置不同，必须分两次 setExtensionPrompt。 */
  /* BEFORE_PROMPT 单槽内容：只剩「设定方向」一段；空段剔除，全空返回 ''（= 不占位）。
   * v5.2.0 副 API 模式：设定方向由管理员读取并完成，不再发给主 AI（主 AI 只写正文）。 */
  function beforeBlock() {
    if (isLegacyChat()) return '';      // 旧结构只读 + 不注入
    if (mgrIsSub()) return '';
    return [goalBlock()].filter(Boolean).join('\n\n');
  }
  function injectFullText(v, bodyOverride) {
    const before = beforeBlock();
    return injectCore(v, bodyOverride)
      + (before ? '\n\n（以上走 IN_CHAT d1，以下走 BEFORE_PROMPT、位置在用户消息之前）\n' + before : '');
  }

  /* ST 宏解析（v5.0.0 修）：注入前交给 ST 的 substituteParams —— `<user>` / `{{user}}` / `<bot>` 等
   * 都会换成当前用户角色名 / 角色名（玩家默认名存 `<user>` 就靠它变成真名）。
   * 扩展注入槽（setExtensionPrompt）在部分 ST 版本不走宏替换，所以这里主动做一遍；没有该接口时
   * 只兜底替换 `<user>` / `{{user}}` → name1。 */
  function macroResolve(text) {
    const s = String(text == null ? '' : text);
    if (!s) return s;
    try {
      const c = ctx();
      if (c && typeof c.substituteParams === 'function') return String(c.substituteParams(s));
      const nm = String((c && c.name1) || '').trim();
      if (nm) return s.replace(/<\s*user\s*>/gi, () => nm).replace(/\{\{\s*user\s*\}\}/gi, () => nm);
    } catch (e) {}
    return s;
  }

  function inject() {
    const c = ctx();
    if (typeof c.setExtensionPrompt !== 'function') return;
    const posChat = (PT.IN_CHAT != null) ? PT.IN_CHAT : 1;   // 硬编码兜底：IN_CHAT = 1
    try {
      if (isLegacyChat()) {
        /* 旧结构聊天：一律注入空串（只读 + 不注入；也不刷新命中记录等副作用）。 */
        c.setExtensionPrompt(TAG_INJECT, '', posChat, INJECT_DEPTH, false);
        const posBefore = (PT.BEFORE_PROMPT != null) ? PT.BEFORE_PROMPT : 2;
        c.setExtensionPrompt(TAG_BEFORE, '', posBefore, 0, false);
        return;
      }
      /* 设定：IN_CHAT depth 1 —— 2026-10-11 实测出来的位置（再远就压不住聊天历史惯性）。 */
      const v = injectView();
      const injTxt = macroResolve(injectCore(v));
      c.setExtensionPrompt(TAG_INJECT, injTxt, posChat, INJECT_DEPTH, false);
      try {
        let nInj0 = 0;
        try { nInj0 = countRenderItems(v && v.base); } catch (e2) {}
        diagPushInject(String(injTxt || '').length, nInj0, goalActive());
      } catch (e2) {}
      /* v2.1.0：BEFORE_PROMPT 单槽（原 sjda_plot / sjda_goal / sjda_next 三槽合一，见 TAG_BEFORE 注释）。
       * 为什么每次都要设（哪怕为空）：不设会残留上一轮的内容 —— 清空的唯一方式是写入空串。
       * 空内容时 setExtensionPrompt 传空串，ST 不会为它占位，等于没有。 */
      const posBefore = (PT.BEFORE_PROMPT != null) ? PT.BEFORE_PROMPT : 2;
      c.setExtensionPrompt(TAG_BEFORE, macroResolve(beforeBlock()), posBefore, 0, false);
      /* 一次性清理 v2.1.0 之前的三个旧 key（首跑各写一次空串；ST 空串 = 删除该 key）。 */
      if (!legacyCleared) {
        legacyCleared = true;
        for (const k of LEGACY_BEFORE_KEYS) {
          try { c.setExtensionPrompt(k, '', posBefore, 0, false); } catch (e) {}
        }
      }
      /* v1.9.0：**只注入设定**。原来这里还有一条 BEFORE_PROMPT 的「请求通道」，
       * 把 <user> 的共建要求挂到下一轮生成上。副 API 验证可用之后它就没有存在意义了：
       *   ① 它天生"落后一轮"（正文按旧设定演完，区块才到）—— 这正是用户要解决的问题；
       *   ② 它要求 AI 在写正文的同时额外输出区块，模型经常不照办；
       *   ③ 区块会进聊天记录，得靠 3 条隐藏正则去遮 —— 而正则本身也是维护负担。
       * 删掉之后：设定共建只在副 API 里发生，聊天里一个多余字符都没有。 */
    } catch (e) { warn('注入失败', e); }
  }

  /* ---------- 4. 事件挂钩 ---------- */
  function hook(name, cb) {
    try {
      const es = ctx().eventSource;
      if (es && ET[name]) { es.on(ET[name], cb); return ET[name]; }
    } catch (e) { warn('挂事件失败 ' + name, e); }
    return null;
  }
  const hooked = [];
  const hookSave = (name, cb) => {
    const ev = hook(name, cb);
    if (ev) hooked.push([ev, cb]);
    // 挂不上就**说出来**：静默失败会让"功能没反应"变成查不出的悬案
    // （ET 表里没有这个事件名 = 当前 ST 版本不支持，功能会优雅降级而不是崩）
    else warn('事件未挂上（当前 ST 的 event_types 里没有它）：' + name);
    return ev;
  };

  hookSave('GENERATION_AFTER_COMMANDS', inject);          // 生成前注入（re-roll / continue / 兕底）
  /* MESSAGE_SENT -> inject（v1.14.1 修触发词漏检）：
   * ST Generate() 里 GENERATION_AFTER_COMMANDS 先于 chat.push() 发出 ——
   * inject() 跑时用户消息还没进 chat，scanTexts 扫不到触发词 -> 该注入的没注入。
   * 症状：首次不遵守设定、re-roll 又好（消息已在 chat）。
   * MESSAGE_SENT 在 chat.push() 之后 -> 此时重算命中，触发词在窗口里。 */
  hookSave('MESSAGE_SENT', inject);                       // 消息入 chat 后补一次
  // 切聊天 / 聊天载入完成：重新读取该聊天的设定并注入，并补齐缺失的默认分类骨架。
  // ⚠️ 必须重读（readBase 每次都现场取 meta()），因为 ST 此时刚刚换过 chat_metadata 引用。
  /* v6.14.0：双条目合并时同步替换 sjda_story.scene.present 中的 srcId 为 dstId 并去重。 */
  function storyReplacePresentId(srcId, dstId) {
    const s = String(srcId || '').trim();
    const d = String(dstId || '').trim();
    if (!s || !d || s === d) return false;
    const st = readStory();
    const sc = (st && st.scene) || {};
    const pres = Array.isArray(sc.present) ? sc.present : [];
    if (pres.indexOf(s) < 0) return false;
    const next = [];
    for (const id of pres) {
      const nid = (id === s) ? d : id;
      if (nid && next.indexOf(nid) < 0) next.push(nid);
    }
    st.scene = Object.assign({}, sc, { present: next });
    writeStory(st);
    return true;
  }

  hookSave('CHAT_CHANGED', () => {
    try { resetBaseInfoCache(); } catch (e) {}
    diagInjSig = '';                  // v6.5.0：切聊天后诊断注入签名重新计
    try {
      if (autosaveMetaRef && meta() !== autosaveMetaRef) {
        if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
        autosavePending = false;
        autosaveMetaRef = null;
      }
    } catch (e) {}
    try { closeSheet(); } catch (e) {}
    try {
      UI.itemId = null; UI.catId = null; UI.prefill = null; UI.subDraft = ''; UI.parentDraft = ''; UI.formDraft = null;
      UI.playerEdit = false; UI.nextDraft = null; UI.nextKeepDraft = null; UI.nextPrev = false; UI.mgrDetail = false; UI.sumOld = false; UI.sumDone = false; UI.sumSel = [];
      playerDraft = null; plotEdit = null;
      maintPreview = null; maintFormErr = '';
      if (typeof rlDlg !== 'undefined') rlDlg = null;
      if (typeof relAddDlg !== 'undefined') relAddDlg = null;
      if (typeof assistResetRuntime === 'function') assistResetRuntime();
      if (typeof mgrCatchupState !== 'undefined' && mgrCatchupState) {
        mgrCatchupState.stopReq = true;
        mgrCatchupState.running = false;
        mgrCatchupState.total = 0; mgrCatchupState.done = 0; mgrCatchupState.curFloor = 0;
        mgrCatchupState.ok = 0; mgrCatchupState.fail = 0; mgrCatchupState.errs = [];
      }
      if (typeof maintAbortCtrl !== 'undefined' && maintAbortCtrl) {
        try { maintAbortCtrl.abort(); } catch (e) {}
        maintAbortCtrl = null;
      }
      if (typeof maintBusy !== 'undefined') maintBusy = false;
      if (typeof mgrTimer !== 'undefined' && mgrTimer) { try { clearTimeout(mgrTimer); } catch (e) {} mgrTimer = null; }
      if (typeof orgSchedTimer !== 'undefined' && orgSchedTimer) { try { clearTimeout(orgSchedTimer); } catch (e) {} orgSchedTimer = null; }
      if (typeof mgrClearQueue === 'function') mgrClearQueue();
      searchQuery = '';
      if (typeof quickFilter !== 'undefined') quickFilter = '';
    } catch (e) {}
    // 切到新聊天：本聊天为空 → 按当前用户绑定的模板（或默认模板）带入一份副本
    if (!applyTemplateIfEmpty()) seedIfEmpty();
    applyCatsRuntime();     // v6.0.0：按新聊天的分类配置重算主模式 03 内容
    try { if (typeof syncFabErrBadge === 'function') syncFabErrBadge(); } catch (e) {}
    inject(); refreshButton();
    try { if (panelRoot()) rerender({ top: true }); } catch (e) {}
  });
  /* 切 persona（v2.1）。**只对空聊天自动套用**；已有设定一律不动 ——
   * 切用户是全局动作，不该顺手把人家正在写的这份设定换掉（换了还要靠快照才能找回）。
   * 提示条不用在这里拼：rerender 每次都会现场取 curPersona() 重算。 */
  hookSave('PERSONA_CHANGED', () => {
    if (applyTemplateIfEmpty()) inject();
    rerender(); refreshButton();
  });
  // 有些版本 CHAT_CHANGED 早于聊天数据落位，载入完成事件再补一次（缺失时静默）
  hookSave('CHAT_LOADED', () => { if (!applyTemplateIfEmpty()) seedIfEmpty(); const weCh = consumeWorldEdit(); applyCatsRuntime(); inject(); if (weCh) rerender(); });
  /* swipe / 重新生成：被撤掉的那条没了，注入要按新的最后一条重算。
   * 2026-12-02：swipe 还会带来一个新的 <world_edit>，所以先消费（内部会回滚上一次）。 */
  /* swipe：**先把状态按现存楼层重建，再消费新区块**。
   * 顺序反了会踩外部写入守卫 —— 重放结果与元数据不一致时，守卫会以为"外部改过"，
   * 于是把旧版本的改动当成新基线留下（实测：甲撤不掉）。 */
  hookSave('MESSAGE_SWIPED', () => {
    rebuildFromChat(); consumeWorldEdit();
    try { clearConsumedNextStory(); } catch (e) {}   // v6.0.0：swipe / 重新生成落地同样消耗「下一步剧情」
    inject(); rerender();
    if (mgrIsSub()) { try { mgrAfterMessage({ delayMs: MGR_SWIPE_DELAY_MS }); } catch (e) {} }
  });
  /* 删楼 / 编辑消息（v1.9.0）：这两个事件以前**根本没监听**，所以删掉几轮之后
   * 设定停在删除前的状态，用户只能手动删条目。现在按现存楼层重放即可自动回退。 */
  hookSave('MESSAGE_DELETED', () => { rebuildFromChat(); inject(); rerender(); });
  hookSave('MESSAGE_EDITED', (mesId) => {
    let arr0 = [];
    try { arr0 = ctx().chat || []; } catch (e) { arr0 = []; }
    const nId = (mesId != null && mesId !== '') ? Number(mesId) : NaN;
    const idx0 = (Number.isInteger(nId) && nId >= 0 && nId < arr0.length) ? nId : (arr0.length - 1);
    const nonLast = idx0 >= 0 && idx0 < arr0.length - 1;
    /* v6.5.0：非末楼被编辑 → 清理失效补丁并重扫该楼 <world_edit>（末楼走原流程） */
    if (nonLast) {
      rebuildFromChat();
      try { if (typeof rescanFloorEdit === 'function') rescanFloorEdit(idx0); } catch (e) {}
      try { rebuildFromChat(); } catch (e) {}
      inject(); rerender();
      return;
    }
    rebuildFromChat(); consumeWorldEdit(); inject(); rerender();
    if (mgrIsSub()) { try { const a = ctx().chat || []; const last = a[a.length - 1]; if (last && !last.is_user) mgrAfterMessage(); } catch (e) {} }
  });
  /* 主 API 写入（2026-12-02）：AI 回复落地后读正文末尾的 <world_edit>。
   * ⚠️ 必须挂 MESSAGE_RECEIVED 而不是 MESSAGE_SENT —— 后者是**用户**消息入 chat 时，
   *    那时 AI 还没回，读到的永远是上一条。 */
  hookSave('MESSAGE_RECEIVED', () => {
    const weCh = consumeWorldEdit();   // v6.5.0：consumeWorldEdit 不再自行 inject/rerender，避免钩子里重复注入
    /* v6.0.0：「下一步剧情」只对下一轮生效 —— 这一轮 AI 回复落地后自动清空（含主 / 副模式；删楼不复活） */
    let nextCleared = 0;
    try { nextCleared = clearConsumedNextStory(); } catch (e) {}
    inject();
    if (weCh || nextCleared) { try { rerender(); } catch (e) {} }
    if (mgrIsSub()) { try { mgrAfterMessage(); } catch (e) {} }
    else { try { orgAfterMessage(); } catch (e) {} }
  });

