  /* ---- 大总结 · 剧情卷宗（v6.12.0 不可变 L1 分卷 + 可选 L2 合卷森林） ---- */
  function curAiCount() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    let n = 0;
    for (const m of arr) if (m && !m.is_user) n++;
    return n;
  }
  function storyRangeOfEvents(evs) {
    const list = Array.isArray(evs) ? evs : [];
    const floors = list.map((e) => {
      const n = Number(e && e.floor);
      return (e && e.floor !== '' && Number.isFinite(n) && n > 0) ? n : 0;
    }).filter((n) => n > 0);
    const fromFloor = floors.length ? String(Math.min.apply(null, floors)) : '';
    const toFloor = floors.length ? String(Math.max.apply(null, floors)) : '';
    const times = list.map((e) => String((e && e.time) || '').trim()).filter(Boolean);
    return {
      fromFloor,
      toFloor,
      timeStart: times.length ? times[0].slice(0, 40) : '',
      timeEnd: times.length ? times[times.length - 1].slice(0, 40) : '',
    };
  }
  function storyRangeOfSums(sums) {
    const list = Array.isArray(sums) ? sums : [];
    const floors = [];
    const evIds = [];
    let timeStart = '', timeEnd = '';
    for (const s of list) {
      if (!s) continue;
      if (s.fromFloor !== '' && Number.isFinite(Number(s.fromFloor)) && Number(s.fromFloor) > 0) floors.push(Number(s.fromFloor));
      if (s.toFloor !== '' && Number.isFinite(Number(s.toFloor)) && Number(s.toFloor) > 0) floors.push(Number(s.toFloor));
      if (!timeStart && s.timeStart) timeStart = String(s.timeStart).slice(0, 40);
      if (s.timeEnd) timeEnd = String(s.timeEnd).slice(0, 40);
      else if (s.timeStart) timeEnd = String(s.timeStart).slice(0, 40);
      for (const id of (Array.isArray(s.eventIds) ? s.eventIds : (s.childIds || []))) {
        if (id && evIds.indexOf(id) < 0) evIds.push(id);
      }
    }
    return {
      fromFloor: floors.length ? String(Math.min.apply(null, floors)) : '',
      toFloor: floors.length ? String(Math.max.apply(null, floors)) : '',
      timeStart,
      timeEnd,
      eventIds: evIds,
    };
  }
  function storyUncollectedIntactL1Roots(st, idxOpt) {
    const idx = idxOpt || storyBuildIndex(st);
    const list = idx.sums.filter((s) => s && s.level === 1 && !idx.collectedL1Ids.has(s.id) && storyIsSumIntact(st, s, idx));
    return storySortSums(list, idx);
  }
  function storyVolCardHtml(s, idx, opts) {
    opts = opts || {};
    const intact = storyIsSumIntact(opts.st, s, idx);
    const isL2 = s.level === 2;
    const range = storySumRangeText(s);
    const title = isL2 ? ('前情总览 ' + (s.seq || 1)) : ('第 ' + (s.seq || 1) + ' 卷');
    const meta = [];
    if (range) meta.push(range);
    if (s.legacy) meta.push('旧版迁移');
    else if (isL2) meta.push('合 ' + (s.childIds || []).length + ' 卷');
    else meta.push((s.childIds || []).length + ' 条事件');
    if (s.at) meta.push(agoText(s.at));
    if (s.model) meta.push(s.model);
    const canSel = !!opts.canSel;
    const selList = Array.isArray(UI.sumSel) ? UI.sumSel : [];
    const checked = canSel && selList.indexOf(s.id) >= 0;
    const childHtml = isL2
      ? '<details class="sjda-volsub"><summary>查看原分卷（' + (s.childIds || []).length + ' 卷）</summary>'
        + (s.childIds || []).map((cid) => {
            const c = idx.sumById.get(cid);
            if (!c) return '<div class="sjda-formhint">（原分卷已删除）</div>';
            const cr = storySumRangeText(c);
            const cIntact = storyIsSumIntact(opts.st, c, idx);
            return '<div class="sjda-volsub-item">'
              + '<div class="sjda-volhead">'
              + '<span class="sjda-volmeta">第 ' + esc(c.seq || 1) + ' 卷' + (cr ? ' · ' + esc(cr) : '') + '</span>'
              + (cIntact ? '' : '<span class="sjda-volbadge is-warn">已受损</span>')
              + '<span class="sjda-grow"></span>'
              + (!cIntact
                ? '<div class="sjda-volacts">'
                  + '<button class="sjda-mini" data-sjda-sumedit="' + esc(c.id) + '">编辑</button>'
                  + (!c.legacy ? '<button class="sjda-mini" data-sjda-sumregen="' + esc(c.id) + '">重生成</button>' : '')
                  + '</div>'
                : '')
              + '</div>'
              + '<div class="sjda-volbody">' + bodyHtml(c.text) + '</div></div>';
          }).join('')
        + '</details>'
      : '';
    return '<div class="sjda-vol' + (isL2 ? ' sjda-vol-l2' : '') + (intact ? '' : ' sjda-vol-broken') + '" data-sjda-vol="' + esc(s.id) + '">'
      + '<div class="sjda-volhead">'
      + (canSel ? '<input type="checkbox" class="sjda-volchk" data-sjda-sumsel="' + esc(s.id) + '"' + (checked ? ' checked' : '') + ' title="勾选连续分卷以合并为总览">' : '')
      + '<span class="sjda-volbadge' + (isL2 ? ' is-l2' : '') + '">' + esc(title) + '</span>'
      + (intact ? '' : '<span class="sjda-volbadge is-warn">已受损</span>')
      + '<span class="sjda-grow"></span>'
      + '<div class="sjda-volacts">'
      + '<button class="sjda-mini" data-sjda-sumedit="' + esc(opts.isLatest ? '1' : s.id) + '">编辑</button>'
      + (!s.legacy ? '<button class="sjda-mini" data-sjda-sumregen="' + esc(s.id) + '">重生成</button>' : '')
      + '<button class="sjda-mini sjda-mini-danger" data-sjda-sumdel="' + esc(s.id) + '">删卷</button>'
      + '</div></div>'
      + '<div class="sjda-volbody sjda-storysum" data-sjda-sumview="' + esc(opts.isLatest ? '1' : s.id) + '">' + bodyHtml(s.text) + '</div>'
      + '<div class="sjda-volmeta" data-sjda-summeta="' + esc(opts.isLatest ? '1' : s.id) + '">' + esc(meta.join(' · ')) + '</div>'
      + (!intact ? '<div class="sjda-pfainote" data-sjda-sumstale="1" style="margin-top:6px">该卷可能包含已删除的楼层 / 事件；注入时已自动降级为存活事件，可点本卷「重生成」。</div>' : '')
      + childHtml
      + '</div>';
  }
  function storySummaryCardHtml() {
    const st = readStory();
    const cfg = storySumCfgNorm(st.sumCfg);
    const idx = storyBuildIndex(st);
    const roots = storyRootSummaries(st);
    const unsum = storyUnsummarizedEvents(st).length;
    const aiN = curAiCount();
    const deltaRounds = Math.max(0, aiN - Math.min(Number(st.autoSumAt) || 0, aiN));
    const l1Roots = storyUncollectedIntactL1Roots(st, idx);
    const l1RootIds = new Set(l1Roots.map((x) => x.id));
    const canMergeAny = l1Roots.length >= 2;
    const selValid = (Array.isArray(UI.sumSel) ? UI.sumSel : []).filter((id) => l1RootIds.has(id));
    const recentRoots = roots.length > 2 ? roots.slice(-2) : roots;
    const earlierRoots = roots.length > 2 ? roots.slice(0, -2) : [];
    const last = roots.length ? roots[roots.length - 1] : null;
    const volsHtml = roots.length
      ? '<div class="sjda-vollist">'
        + (earlierRoots.length
          ? '<details class="sjda-volfold"><summary>展开更早分卷（' + earlierRoots.length + ' 卷）</summary>'
            + earlierRoots.map((s) => storyVolCardHtml(s, idx, { st, canSel: l1RootIds.has(s.id) && canMergeAny })).join('')
            + '</details>'
          : '')
        + recentRoots.map((s, i) => storyVolCardHtml(s, idx, {
            st,
            canSel: l1RootIds.has(s.id) && canMergeAny,
            isLatest: i === recentRoots.length - 1,
          })).join('')
        + '</div>'
      : '<div class="sjda-formhint" data-sjda-sumempty="1">还没有大总结分卷。积累事件后点「生成本卷总结」：仅压缩当前未归卷事件为独立分卷永久保存（L1 ≤ ' + STORY_SUM_L1_HARD + ' 字），不覆盖旧卷、不反复滚雪球失真。</div>';
    const warnMany = (!st.autoSum && unsum >= 15)
      ? '<div class="sjda-pfainote" style="margin-top:6px">未归卷事件已较多（' + unsum + ' 条），建议点击「生成本卷总结」。</div>'
      : '';
    const autoDesc = '每 ' + cfg.rounds + ' 轮'
      + (cfg.events > 0 ? ('或未归卷满 ' + (cfg.events + cfg.keepRecent) + ' 条') : '')
      + '自动封卷'
      + (cfg.keepRecent > 0 ? ('（留尾 ' + cfg.keepRecent + ' 条不压）') : '')
      + (cfg.autoL2 ? ('；满 ' + (cfg.l2Batch + cfg.l2KeepRecent) + ' 卷自动合总览') : '')
      + '（默认关；副 API 管理员完成后触发）';
    const cfgHtml = '<details class="sjda-volcfg"><summary>分卷与合卷参数</summary>'
      + '<div class="sjda-volcfg-grid">'
      + '<label class="sjda-volcfg-item"><span>自动触发轮数</span><input type="number" class="sjda-input" min="5" max="200" data-sjda-sumcfg="rounds" value="' + cfg.rounds + '"></label>'
      + '<label class="sjda-volcfg-item"><span>条数兜底（0=关）</span><input type="number" class="sjda-input" min="0" max="100" data-sjda-sumcfg="events" value="' + cfg.events + '"></label>'
      + '<label class="sjda-volcfg-item"><span>留尾不压条数</span><input type="number" class="sjda-input" min="0" max="10" data-sjda-sumcfg="keepRecent" value="' + cfg.keepRecent + '"></label>'
      + '<label class="sjda-volcfg-item"><span>合卷批数 L1</span><input type="number" class="sjda-input" min="2" max="10" data-sjda-sumcfg="l2Batch" value="' + cfg.l2Batch + '"></label>'
      + '<label class="sjda-volcfg-item"><span>合卷留尾卷数</span><input type="number" class="sjda-input" min="0" max="6" data-sjda-sumcfg="l2KeepRecent" value="' + cfg.l2KeepRecent + '"></label>'
      + '</div>'
      + '<label class="sjda-mgrpick" style="margin-top:6px"><input type="checkbox" data-sjda-sumcfg="autoL2"' + (cfg.autoL2 ? ' checked' : '') + '>'
      + '<span>自动二级合卷 L2（原 L1 分卷完整保留可查看）</span></label>'
      + '</details>';
    return '<div class="sjda-pfcard" data-sjda-sumcard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">大总结 · 剧情卷宗</span><span class="sjda-pftag">不可变分卷 · L1/L2 森林</span>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-mini" data-sjda-chronicle="1" title="时间轴阅读或导出为 Markdown 故事梗概">阅读/导出</button>'
      + (last ? '<button class="sjda-mini sjda-mini-danger" data-sjda-sumclear="1">清空</button>' : '')
      + '</div>'
      + volsHtml
      + warnMany
      + '<div class="sjda-field" style="margin-top:8px"><label class="sjda-flabel">追加要求<span class="sjda-formnote">可选（只影响这一次生成）</span></label>'
      + '<input class="sjda-input" data-sjda-sumadd="1" placeholder="如 重点保留与钟楼有关的线索；精简过渡过程"></div>'
      + '<div class="sjda-itemrelacts">'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-sumgen="1" title="仅把当前未归卷事件压缩为新的独立 L1 分卷">生成本卷总结</button>'
      + (canMergeAny ? '<button class="sjda-btn" data-sjda-summerge="1"' + (selValid.length >= 2 ? '' : ' title="请先勾选至少 2 卷连续 L1 分卷"') + '>合并所选为总览' + (selValid.length ? ('（' + selValid.length + '）') : '') + '</button>' : '')
      + '</div>'
      + '<div class="sjda-formhint" data-sjda-sumunsum="1">未归卷事件：' + unsum + ' 条 · 距上次封卷 ' + deltaRounds + ' 轮 · 共 ' + roots.length + ' 个根卷。' + (mgrIsSub() ? '' : '主模式不自动记事件（可手动记）；') + '</div>'
      + '<label class="sjda-mgrpick" style="margin-top:6px"><input type="checkbox" data-sjda-sumauto="1"' + (st.autoSum ? ' checked' : '') + '>'
      + '<span>' + esc(autoDesc) + '</span></label>'
      + cfgHtml
      + '</div>';
  }
  function resolveSummaryTarget(st, id) {
    const sums = (st && st.summaries) || [];
    if (!sums.length) return null;
    const key = String(id || '').trim();
    if (!key || key === '1') return storyLatestSummary(st);
    return sums.find((s) => s && s.id === key) || null;
  }
  function summaryEditSheet(id) {
    const st = readStory();
    const target = resolveSummaryTarget(st, id);
    if (!target) { toast('info', '还没有可编辑的大总结分卷。'); return; }
    const lim = target.level === 2 ? STORY_SUM_L2_HARD : STORY_SUM_L1_HARD;
    const title = target.level === 2 ? ('编辑前情总览 ' + (target.seq || 1)) : ('编辑第 ' + (target.seq || 1) + ' 卷');
    openSheet({
      title,
      body: '<div class="sjda-sheetnote" style="margin-top:0">直接修改本卷正文（≤' + lim + ' 字，超长优先句末截断）。要删除本卷请用卡片上的「删卷」。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">总结正文</label>'
        + '<textarea class="sjda-textarea" data-sjda-sumedit-ta="1" rows="8">' + esc(target.text) + '</textarea></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-sumeditok="' + esc(target.id) + '">保存</button>',
    });
  }
  function summaryEditOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const el = sh.querySelector('[data-sjda-sumedit-ta]');
    const st = readStory();
    const target = resolveSummaryTarget(st, id);
    if (!target) { relLabelErr('找不到要编辑的分卷。'); return; }
    const lim = target.level === 2 ? STORY_SUM_L2_HARD : STORY_SUM_L1_HARD;
    const txt = storySmartClip(String(el ? el.value : '').replace(/\r\n?/g, '\n').trim(), lim);
    if (!txt) { relLabelErr('总结正文不能为空（要删除请用「删卷」）。'); return; }
    st.summaries = (st.summaries || []).map((s) => (s && s.id === target.id)
      ? storySumNorm(Object.assign({}, s, { text: txt, at: Date.now(), model: '作者手改' }))
      : s);
    writeStory(st);
    closeSheet();
    inject(); rerender();
    toast('success', '分卷总结已更新。');
  }
  function summaryDelete(id) {
    const st = readStory();
    const target = resolveSummaryTarget(st, id);
    if (!target) return;
    const w = hostWin();
    const msg = target.level === 2
      ? ('删除前情总览 ' + (target.seq || 1) + '？（原 L1 分卷会保留并恢复为独立根卷）')
      : ('删除第 ' + (target.seq || 1) + ' 卷？（底层事件会保留并回到「未归卷」，可重新封卷）');
    if (w && typeof w.confirm === 'function' && !w.confirm(msg)) return;
    st.summaries = (st.summaries || []).filter((s) => !(s && s.id === target.id));
    if (!st.summaries.length) st.autoSumAt = 0;
    UI.sumSel = (Array.isArray(UI.sumSel) ? UI.sumSel : []).filter((x) => x !== target.id);
    writeStory(st);
    inject(); rerender();
    toast('info', target.level === 2 ? '已删除总览（原 L1 分卷已保留）。' : '已删除该卷（事件已保留并回到未归卷）。');
  }
  function summaryClear() {
    const st = readStory();
    if (!(st.summaries || []).length) return;
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('清空全部大总结分卷？（事件流水会保留，可重新生成）')) return;
    st.summaries = [];
    st.autoSumAt = 0;
    UI.sumSel = [];
    writeStory(st);
    inject(); rerender();
    toast('info', '大总结分卷已清空（事件保留，可重新生成）。');
  }
  function mgrSummaryL1SystemPrompt() {
    return [
      '你是「世界基底」的剧情分卷纪要员。任务：将本卷待归档的「事件流水」压缩为一段独立的剧情分卷总结（L1）。',
      '核心铁律：',
      '1. 只归纳给定事件，严禁编造、评论或重写「上一卷衔接锚点」里的内容；锚点仅用于理解时间与人物衔接。',
      '2. 命题保真：严格区分亲见事实 / 某人口述 / 推测打算，不升级确定性；重要约定须将条件→对象→后果→期限成对保留。',
      '3. 时间锚点：沿用材料内具体时间或绑定事件，不用无锚的“昨天 / 明天”。',
      '4. 与设定库分工去重：人物静态外貌与基础身份、当前金钱余额与常规物品清单已在设定库维护，本卷聚焦剧情因果链、关键转折、关系拐点、约定代价与未解悬念。',
      '5. 写成单段紧凑自然短句，不要标题、分点列表、XML / 标签或代码块。',
      '6. 参考 ' + STORY_SUM_L1_SOFT + ' 字以内，硬上限 ' + STORY_SUM_L1_HARD + ' 字；只输出总结正文。',
    ].join('\n');
  }
  function mgrSummaryL1UserPrompt(prevSum, evs, addendum, st) {
    const secs = [];
    if (prevSum && prevSum.text) {
      const anchor = storySmartClip(String(prevSum.text || '').slice(-120), 120);
      const label = prevSum.level === 2 ? ('前情总览' + (prevSum.seq || 1)) : ('第' + (prevSum.seq || 1) + '卷');
      const range = storySumRangeText(prevSum);
      secs.push('【上一卷末尾衔接锚点（只供时间与人物衔接，严禁重写或并入本卷正文）】\n[' + label + (range ? ' · ' + range : '') + '] ' + anchor);
    }
    const lines = evs.map((e, i) => {
      const tm = [e.time, e.place].filter(Boolean).join(' · ');
      const fl = e.floor ? ('第' + e.floor + '楼 ') : '';
      return (i + 1) + '. ' + fl + (tm ? ('[' + tm + '] ') : '') + String(e.text || '');
    });
    secs.push('【本卷待归档事件（按时间先后）】\n' + (lines.join('\n') || '（无）'));
    const sc = (st && st.scene) || null;
    if (sc && (sc.time || sc.place)) {
      secs.push('【当前场景参考】\n' + [sc.time ? ('时间：' + sc.time) : '', sc.place ? ('地点：' + sc.place) : ''].filter(Boolean).join(' ｜ '));
    }
    if (addendum) secs.push('【作者追加要求】\n' + addendum);
    secs.push('【任务】\n请输出本卷独立总结正文（参考 ≤' + STORY_SUM_L1_SOFT + ' 字，上限 ' + STORY_SUM_L1_HARD + ' 字，只输出正文）。');
    return secs.join('\n\n');
  }
  function mgrSummaryL2SystemPrompt() {
    return [
      '你是「世界基底」的剧情总览整理员。任务：将多卷连续的 L1 分卷总结同层合并为一段阶段性「前情总览」（L2）。',
      '核心铁律：',
      '1. 以「阶段变化与持续后果」为叙述单位，删去已了结的过程细节与失效数值，保留持续影响后续的转折、长期约定与未解悬念。',
      '2. 严守命题保真：不编造、不把行为臆测为内心结论、不混淆传闻与事实；保留因果链与时间推进顺序。',
      '3. 与设定库分工去重：不罗列人物静态设定或当前余额库存。',
      '4. 写成单段紧凑自然文本，不要标题、分点列表、XML / 标签或代码块。',
      '5. 参考 ' + STORY_SUM_L2_SOFT + ' 字以内，硬上限 ' + STORY_SUM_L2_HARD + ' 字；只输出总览正文。',
    ].join('\n');
  }
  function mgrSummaryL2UserPrompt(sums, addendum, st) {
    const secs = [];
    const lines = sums.map((s, i) => {
      const range = storySumRangeText(s);
      return (i + 1) + '. [第' + (s.seq || 1) + '卷' + (range ? ' · ' + range : '') + '] ' + String(s.text || '');
    });
    secs.push('【待合并的连续分卷（按时间先后）】\n' + lines.join('\n'));
    const sc = (st && st.scene) || null;
    if (sc && (sc.time || sc.place)) {
      secs.push('【当前场景参考】\n' + [sc.time ? ('时间：' + sc.time) : '', sc.place ? ('地点：' + sc.place) : ''].filter(Boolean).join(' ｜ '));
    }
    if (addendum) secs.push('【作者追加要求】\n' + addendum);
    secs.push('【任务】\n请输出合并后的「前情总览」正文（参考 ≤' + STORY_SUM_L2_SOFT + ' 字，上限 ' + STORY_SUM_L2_HARD + ' 字，只输出正文）。');
    return secs.join('\n\n');
  }
  function cleanSummaryModelText(raw, maxLen) {
    let txt = String(raw == null ? '' : raw).replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
    txt = txt.replace(/^```[a-zA-Z]*\s*/, '').replace(/```$/, '').trim();
    return txt ? storySmartClip(txt, maxLen) : '';
  }
  let sumBusy = false;
  /* 生成新 L1 分卷 / 单卷重生成（L1 或 L2）：绝不混压旧卷，绝不 .slice(-2) 丢卷。 */
  async function storyGenSummary(opts) {
    opts = opts || {};
    const regen = !!opts.regen;
    const auto = !!opts.auto;
    if (sumBusy) { if (!auto) toast('info', '大总结正在生成，稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { if (!auto) toast('warning', '旧结构（只读）不参与大总结。'); return { ok: false, why: 'legacy' }; }
    const chkKey = orgChatKey();
    const st0 = readStory();
    let addendum = '';
    if (!auto) {
      try {
        const root = panelRoot();
        const el = root && root.querySelector('[data-sjda-sumadd]');
        addendum = el ? String(el.value || '').trim().slice(0, 200) : '';
      } catch (e) {}
    }

    /* 分支 A：单卷重生成 */
    if (regen) {
      const target = resolveSummaryTarget(st0, opts.targetId);
      if (!target) { if (!auto) toast('info', '没有可重生成的分卷。'); return { ok: false, why: 'no_target' }; }
      const idx0 = storyBuildIndex(st0);
      if (target.level === 2) {
        const expectedIds = Array.isArray(target.childIds) ? target.childIds.filter(Boolean) : [];
        const childSums = expectedIds.map((cid) => idx0.sumById.get(cid)).filter(Boolean);
        if (!childSums.length) { if (!auto) toast('warning', '该总览没有存活的子分卷，无法重生成。'); return { ok: false, why: 'no_children' }; }
        const hasMissing = childSums.length < expectedIds.length;
        const brokenKids = childSums.filter((c) => !storyIsSumIntact(st0, c, idx0));
        if (hasMissing || brokenKids.length) {
          if (!auto) toast('warning', '请先展开「查看原分卷」重生成受损子卷，或删卷后重新合卷。');
          return { ok: false, why: 'broken_children' };
        }
        sumBusy = true;
        let raw = '';
        try {
          raw = await orgCallModel(mgrSummaryL2SystemPrompt(), mgrSummaryL2UserPrompt(storySortSums(childSums, idx0), addendum, st0));
        } catch (e) {
          sumBusy = false;
          const msg = String((e && e.message) || e).slice(0, 140);
          toast('warning', '重生成总览失败：' + msg);
          return { ok: false, why: msg };
        }
        sumBusy = false;
        if (chkKey && orgChatKey() !== chkKey) return { ok: false, why: 'chat_changed' };
        const txt = cleanSummaryModelText(raw, STORY_SUM_L2_HARD);
        if (!txt) { toast('warning', '重生成总览失败：返回为空'); return { ok: false, why: 'empty' }; }
        const st = readStory();
        const idx = storyBuildIndex(st);
        const liveKids = storySortSums((target.childIds || []).map((cid) => idx.sumById.get(cid)).filter(Boolean), idx);
        const range = storyRangeOfSums(liveKids);
        const updated = storySumNorm(Object.assign({}, target, {
          text: txt,
          childIds: liveKids.map((x) => x.id),
          eventIds: range.eventIds,
          fromFloor: range.fromFloor,
          toFloor: range.toFloor,
          timeStart: range.timeStart,
          timeEnd: range.timeEnd,
          legacy: false,
          at: Date.now(),
          model: orgModelLabel(),
        }));
        st.summaries = (st.summaries || []).map((s) => (s && s.id === target.id) ? updated : s);
        writeStory(st);
        try { inject(); } catch (e) {}
        try { rerender(); } catch (e) {}
        toast('success', '前情总览 ' + (updated.seq || 1) + ' 已重生成。');
        return { ok: true, sum: updated };
      }
      /* L1 重生成 */
      const cids = (Array.isArray(target.childIds) && target.childIds.length) ? target.childIds : (target.eventIds || []);
      const evs = cids.map((id) => idx0.evById.get(id)).filter(Boolean)
        .sort((a, b) => (idx0.evIdx.get(a.id) || 0) - (idx0.evIdx.get(b.id) || 0));
      if (!evs.length) {
        if (!auto) toast('warning', target.legacy ? '旧版迁移总结未绑定事件，无法重生成（可直接编辑）。' : '该卷下已无存活事件，无法重生成。');
        return { ok: false, why: 'no_events' };
      }
      const allRoots = storyRootSummaries(st0);
      const tPos = allRoots.findIndex((s) => s && s.id === target.id);
      const prevAnchor = (tPos > 0 && storyIsSumIntact(st0, allRoots[tPos - 1], idx0)) ? allRoots[tPos - 1] : null;
      sumBusy = true;
      let raw = '';
      try {
        raw = await orgCallModel(mgrSummaryL1SystemPrompt(), mgrSummaryL1UserPrompt(prevAnchor, evs, addendum, st0));
      } catch (e) {
        sumBusy = false;
        const msg = String((e && e.message) || e).slice(0, 140);
        toast('warning', '重生成分卷失败：' + msg);
        return { ok: false, why: msg };
      }
      sumBusy = false;
      if (chkKey && orgChatKey() !== chkKey) return { ok: false, why: 'chat_changed' };
      const txt = cleanSummaryModelText(raw, STORY_SUM_L1_HARD);
      if (!txt) { toast('warning', '重生成分卷失败：返回为空'); return { ok: false, why: 'empty' }; }
      const st = readStory();
      const idx = storyBuildIndex(st);
      const liveEvs = evs.map((e) => idx.evById.get(e.id)).filter(Boolean);
      const liveIds = liveEvs.map((e) => e.id);
      const range = storyRangeOfEvents(liveEvs);
      const updated = storySumNorm(Object.assign({}, target, {
        text: txt,
        childIds: liveIds,
        eventIds: liveIds,
        fromFloor: range.fromFloor,
        toFloor: range.toFloor,
        timeStart: range.timeStart,
        timeEnd: range.timeEnd,
        legacy: false,
        at: Date.now(),
        model: orgModelLabel(),
      }));
      st.summaries = (st.summaries || []).map((s) => (s && s.id === target.id) ? updated : s);
      writeStory(st);
      try { inject(); } catch (e) {}
      try { rerender(); } catch (e) {}
      toast('success', '第 ' + (updated.seq || 1) + ' 卷已重生成。');
      return { ok: true, sum: updated };
    }

    /* 分支 B：新增 L1 不可变分卷 */
    const unsum = storyUnsummarizedEvents(st0);
    let evs = [];
    if (Array.isArray(opts.eventsOverride)) {
      evs = opts.eventsOverride.filter((e) => e && e.id);
    } else if (auto) {
      const cfg = storySumCfgNorm(st0.sumCfg);
      evs = cfg.keepRecent > 0 ? unsum.slice(0, Math.max(0, unsum.length - cfg.keepRecent)) : unsum;
    } else {
      const kr = Number.isFinite(Number(opts.keepRecent)) ? Math.max(0, Math.round(Number(opts.keepRecent))) : 0;
      evs = kr > 0 ? unsum.slice(0, Math.max(0, unsum.length - kr)) : unsum;
    }
    if (!evs.length) {
      if (!auto) toast('info', '没有可归档的未归卷事件。');
      return { ok: false, why: 'no_events' };
    }
    const idx0 = storyBuildIndex(st0);
    const roots0 = storyRootSummaries(st0);
    let prevAnchor = null;
    for (let i = roots0.length - 1; i >= 0; i--) {
      if (storyIsSumIntact(st0, roots0[i], idx0)) { prevAnchor = roots0[i]; break; }
    }
    sumBusy = true;
    let raw = '';
    try {
      raw = await orgCallModel(mgrSummaryL1SystemPrompt(), mgrSummaryL1UserPrompt(prevAnchor, evs, addendum, st0));
    } catch (e) {
      sumBusy = false;
      const msg = String((e && e.message) || e).slice(0, 140);
      if (auto) log('[大总结] 自动封卷失败：' + msg); else toast('warning', '生成分卷总结失败：' + msg);
      return { ok: false, why: msg };
    }
    sumBusy = false;
    if (chkKey && orgChatKey() !== chkKey) return { ok: false, why: 'chat_changed' };
    const txt = cleanSummaryModelText(raw, STORY_SUM_L1_HARD);
    if (!txt) { if (auto) log('[大总结] 自动封卷返回为空'); else toast('warning', '生成分卷总结失败：返回为空'); return { ok: false, why: 'empty' }; }
    const st = readStory();
    const curById = new Map((st.events || []).map((e) => [e.id, e]));
    const liveEvs = evs.map((e) => curById.get(e.id)).filter(Boolean);
    const incIds = liveEvs.map((e) => e.id);
    if (!incIds.length) return { ok: false, why: 'no_events' };
    const range = storyRangeOfEvents(liveEvs);
    const seq = storyNextSeq(st, 1);
    const sum = storySumNorm({
      id: storyNewId('sm'),
      level: 1,
      seq,
      text: txt,
      childIds: incIds,
      eventIds: incIds,
      fromFloor: range.fromFloor,
      toFloor: range.toFloor,
      timeStart: range.timeStart,
      timeEnd: range.timeEnd,
      legacy: false,
      at: Date.now(),
      model: orgModelLabel(),
    });
    st.summaries = (st.summaries || []).concat([sum]).slice(-STORY_SUM_MAX_NODES);
    st.autoSumAt = curAiCount();
    writeStory(st);
    UI.sumOld = false;
    UI.sumSel = [];
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    if (auto) log('[大总结] 已自动封存第 ' + seq + ' 卷（' + incIds.length + ' 条事件，覆盖到第 ' + (range.toFloor || '?') + ' 楼）');
    else toast('success', '已封存第 ' + seq + ' 卷（' + incIds.length + ' 条事件）。');
    return { ok: true, sum };
  }
  /* 合并多卷完好 L1 为 1 条 L2 总览（保留原 L1 完整不删除） */
  async function storyMergeL2(opts) {
    opts = opts || {};
    const auto = !!opts.auto;
    if (sumBusy) { if (!auto) toast('info', '大总结正在生成，稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { if (!auto) toast('warning', '旧结构（只读）不支持合卷。'); return { ok: false, why: 'legacy' }; }
    const chkKey = orgChatKey();
    const st0 = readStory();
    const idx0 = storyBuildIndex(st0);
    const availL1 = storyUncollectedIntactL1Roots(st0, idx0);
    const rawIds = Array.isArray(opts.ids) ? opts.ids.map(String).filter(Boolean) : [];
    const reqSet = new Set(rawIds);
    const selSums = availL1.filter((s) => reqSet.has(s.id));
    if (selSums.length < 2 || selSums.length !== reqSet.size) {
      if (!auto) toast('warning', '请勾选至少 2 卷未归属总览的完好 L1 分卷。');
      return { ok: false, why: 'invalid_selection' };
    }
    if (!auto) {
      const positions = selSums.map((s) => availL1.findIndex((x) => x.id === s.id));
      for (let i = 1; i < positions.length; i++) {
        if (positions[i] !== positions[i - 1] + 1) {
          toast('warning', '手动合卷必须勾选连续的 L1 分卷。');
          return { ok: false, why: 'not_contiguous' };
        }
      }
    }
    let addendum = '';
    if (!auto) {
      try {
        const root = panelRoot();
        const el = root && root.querySelector('[data-sjda-sumadd]');
        addendum = el ? String(el.value || '').trim().slice(0, 200) : '';
      } catch (e) {}
    }
    sumBusy = true;
    let raw = '';
    try {
      raw = await orgCallModel(mgrSummaryL2SystemPrompt(), mgrSummaryL2UserPrompt(selSums, addendum, st0));
    } catch (e) {
      sumBusy = false;
      const msg = String((e && e.message) || e).slice(0, 140);
      if (auto) log('[大总结] 自动合卷 L2 失败：' + msg); else toast('warning', '合卷失败：' + msg);
      return { ok: false, why: msg };
    }
    sumBusy = false;
    if (chkKey && orgChatKey() !== chkKey) return { ok: false, why: 'chat_changed' };
    const txt = cleanSummaryModelText(raw, STORY_SUM_L2_HARD);
    if (!txt) { if (auto) log('[大总结] 自动合卷返回为空'); else toast('warning', '合卷失败：返回为空'); return { ok: false, why: 'empty' }; }
    const st = readStory();
    const idx = storyBuildIndex(st);
    const liveSums = storySortSums(selSums.map((s) => idx.sumById.get(s.id)).filter(Boolean), idx);
    if (liveSums.length < 2) return { ok: false, why: 'children_changed' };
    const range = storyRangeOfSums(liveSums);
    const seq = storyNextSeq(st, 2);
    const l2 = storySumNorm({
      id: storyNewId('sm'),
      level: 2,
      seq,
      text: txt,
      childIds: liveSums.map((s) => s.id),
      eventIds: range.eventIds,
      fromFloor: range.fromFloor,
      toFloor: range.toFloor,
      timeStart: range.timeStart,
      timeEnd: range.timeEnd,
      legacy: false,
      at: Date.now(),
      model: orgModelLabel(),
    });
    st.summaries = (st.summaries || []).concat([l2]).slice(-STORY_SUM_MAX_NODES);
    writeStory(st);
    UI.sumSel = [];
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    if (auto) log('[大总结] 已自动合卷前情总览 ' + seq + '（含 ' + liveSums.length + ' 卷 L1）');
    else toast('success', '已合并为前情总览 ' + seq + '（原 ' + liveSums.length + ' 卷 L1 完整保留）。');
    return { ok: true, sum: l2 };
  }
  async function storyMaybeAutoMergeL2() {
    const st = readStory();
    if (!st.autoSum) return { ok: false, why: 'off' };
    const cfg = storySumCfgNorm(st.sumCfg);
    if (!cfg.autoL2) return { ok: false, why: 'l2_off' };
    const rootsL1 = storyUncollectedIntactL1Roots(st);
    if (rootsL1.length < cfg.l2Batch + cfg.l2KeepRecent) return { ok: false, why: 'not_enough_l1' };
    const batch = rootsL1.slice(0, cfg.l2Batch).map((s) => s.id);
    return await storyMergeL2({ ids: batch, auto: true });
  }
  /* 自动大总结：默认关；开启后距上次封卷满 30 轮或未归卷满 20+3 条触发（留尾 3 条不压），同一 aiN 幂等防重。 */
  let autoSumInFlightKey = '';
  async function storyMaybeAutoSummary() {
    const st = readStory();
    if (!st.autoSum) return { ok: false, why: 'off' };
    const cfg = storySumCfgNorm(st.sumCfg);
    const unsum = storyUnsummarizedEvents(st);
    const sealable = cfg.keepRecent > 0 ? unsum.slice(0, Math.max(0, unsum.length - cfg.keepRecent)) : unsum;
    if (!sealable.length) return { ok: false, why: 'no_events' };
    const aiN = curAiCount();
    if (aiN > 0 && Number(st.autoSumAt) === aiN) return { ok: false, why: 'done' };
    const baseAiN = Math.min(Number(st.autoSumAt) || 0, aiN);
    const deltaRounds = aiN - baseAiN;
    const byRounds = aiN > 0 && deltaRounds >= cfg.rounds;
    const byEvents = cfg.events > 0 && unsum.length >= cfg.events + cfg.keepRecent;
    if (!byRounds && !byEvents) return { ok: false, why: 'not_now' };
    const tryKey = String(orgChatKey() || '') + '|' + aiN;
    if (autoSumInFlightKey === tryKey) return { ok: false, why: 'busy' };
    autoSumInFlightKey = tryKey;
    const targetEvs = byRounds ? sealable : unsum.slice(0, cfg.events);
    let res;
    try {
      res = await storyGenSummary({ auto: true, eventsOverride: targetEvs });
    } finally {
      if (autoSumInFlightKey === tryKey) autoSumInFlightKey = '';
    }
    if (res && res.ok) {
      try { await storyMaybeAutoMergeL2(); } catch (e) {}
    }
    return res;
  }

  /* ---------- v6.0.0 角色状态页浮层：当前动作 / 内心想法（两格）----------
   * 入口：设定页 · 角色分类条目卡片「改」旁「状态」按钮 → 浮层（玩家不再有状态浮层：当前动作并入玩家资料编辑）。
   * 两项全非必填；留空 = 清空。保存写 base 字段（作者手改路径：writeBase → inject → rerender，不产生 AI 补丁）。
   * 「下一步计划」已取消（改为全局「下一步剧情」，在「剧情」页顶部，仅作者）。 */
  function stateSheetPlaceholder(k) {
    if (k === '内心想法') return '此刻心里的念头（AI 会随正文更新）';
    return '此刻正在做的事 / 处境（AI 会随正文更新）';
  }
  function openStateSheet(kind, id) {
    const base = readBase();
    const loc = findItemById(base, id);
    if (!loc || !loc.item || loc.item.rel || loc.cat !== '角色' || isPlayerItem(loc.item)) { toast('warning', '找不到这个角色条目。'); return; }
    const it = loc.item;
    const keys = ROLE_STATE_FIELDS;
    const title = '当前状态 · ' + (String(it.title || '').trim() || '（未命名）');
    const F = it.fields || {};
    const body = keys.map((k) => {
      const v = String(F[k] == null ? '' : F[k]);
      const lim = STATE_FIELD_LIMIT[k] || 30;
      return '<div class="sjda-field"><label class="sjda-flabel">' + esc(k) + '<span class="sjda-formnote">非必填 · 建议 ' + lim + ' 字以内</span></label>'
        + '<textarea class="sjda-textarea sjda-sinput" data-sjda-st="' + esc(k) + '" rows="2" placeholder="' + esc(stateSheetPlaceholder(k)) + '">' + esc(v) + '</textarea></div>';
    }).join('')
      + '<div class="sjda-sheetnote" style="margin-top:0">两项都<b>非必填</b>，留空 = 清空该字段。当前动作 / 内心想法会随正文由 AI 更新，你也可以在这里手动改。</div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: title,
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-stateok="' + esc('role|' + String(id || '')) + '">保存</button>',
    });
  }
  function stateSheetOk(kind, id) {
    const sh = sheetEl(); if (!sh) return;
    const base = readBase();
    const loc = findItemById(base, id);
    const it = (loc && loc.item && !loc.item.rel && loc.cat === '角色' && !isPlayerItem(loc.item)) ? loc.item : null;
    const keys = ROLE_STATE_FIELDS;
    if (!it) { relLabelErr('找不到条目（可能已被删除）。'); return; }
    const F = Object.assign({}, it.fields || {});
    let changed = false;
    const els = sh.querySelectorAll('[data-sjda-st]');
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const k = String(el.getAttribute('data-sjda-st') || '');
      if (keys.indexOf(k) < 0) continue;
      const nv = String(el.value || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
      const ov = String(F[k] == null ? '' : F[k]).replace(/\s+$/, '');
      if (nv === ov) continue;
      if (nv) F[k] = nv; else delete F[k];
      changed = true;
    }
    if (!changed) { closeSheet(); return; }
    it.fields = F;
    writeBase(base); inject(); closeSheet(); rerender();
    toast('success', '已保存当前状态。');
  }

  function buildPanelHtml() {
    const dark = isDarkTheme();
    if (isLegacyChat()) {
      return `
<div class="sjda-mask">
  <div class="sjda-box" role="dialog" aria-label="世界基底（自动）">
    <div class="sjda-head">
      <div class="sjda-title">世界基底（自动）<span class="sjda-ver">v${VERSION}</span></div>
      <div class="sjda-actions"><button class="sjda-btn sjda-btn-close" data-sjda-close="1">关闭</button></div>
    </div>
    <div class="sjda-body-wrap" data-sjda-body="1">${legacyNoticeHtml()}</div>
  </div>
</div>`;
    }
    const base = readBase();
    const ab = activeBase();                 // 只取一次（内部会刷新命中记录，有副作用）
    const injText = macroResolve(coreText(ab, base, !mgrIsSub()));
    const nChars = injText.length;
    const nInj = countRenderItems(ab);
    const injHint = '本轮真正会发给 AI 的设定正文：' + nInj + ' 条 · ' + nChars + ' 字符'
      + '（只算设定，不含 <world_auto> 外壳与每轮固定的记录规则）' +
      (nChars > SIZE_WARN ? '。偏大：只在特定情境才相关的条目，建议加触发词' : '');
    const nFb = fbOpenItems().length;
    const on = (v) => (UI.tab === v ? ' sjda-tabon' : '');
    /* v5.1.0：手动整理入口（标题栏，显眼可见）——跑完弹「整理结果」可立即撤销；有可撤销批次时才显示「撤销」。
     * v5.2.0：副 API 模式下改为「管理本层」（立即让管理员处理最后一条 AI 回复）+「撤销」（撤掉本层管理补丁）。 */
    const mgrSubNow = mgrIsSub();
    const orgHdrBtns = mgrSubNow
      ? '<button class="sjda-gear sjda-gear-pri" data-sjda-mgrnow="1" title="副 API 管理员立即重新管理最后一条 AI 回复">管理本层</button>'
        + ((readOps().patches && Object.keys(readOps().patches).length) ? '<button class="sjda-gear" data-sjda-mgrundo="1" title="撤销最后一条 AI 回复的管理结果（回到本层之前的设定）">撤销</button>' : '')
      : '<button class="sjda-gear sjda-gear-pri" data-sjda-orgnow="1" title="手动整理一次（副 API）：只改关系与触发词、不改内容；结果可立即撤销">整理</button>'
        + ((readOps().org || []).length ? '<button class="sjda-gear" data-sjda-orgundo="1" title="撤销最近一次整理（按整理前快照恢复触发词与关系）">撤销</button>' : '');
    return `
<div class="sjda-mask">
  <div class="sjda-box" role="dialog" aria-label="世界基底（自动）">
    <div class="sjda-head">
      <div class="sjda-title">世界基底（自动）<span class="sjda-ver">v${VERSION}</span><span class="sjda-count sjda-count-inj${nChars > SIZE_WARN ? ' sjda-count-warn' : ''}" title="${esc(injHint)}">注入 ${nInj} 条 · ${nChars} 字</span></div>
      <div class="sjda-actions">${orgHdrBtns}<button class="sjda-gear" data-sjda-assist="1" title="打开副 API 设定助手（多轮聊需求共创配套设定 / 审单勾选落盘）">助手</button><button class="sjda-gear" data-sjda-settings="1" title="设置（模板备份 / 最近删除）" aria-label="设置">⚙</button><button class="sjda-gear sjda-themebt" data-sjda-theme="1" title="${dark ? '切换为浅色主题' : '切换为深色主题'}" aria-label="切换主题">${dark ? '☀' : '☾'}</button><button class="sjda-btn sjda-btn-close" data-sjda-close="1">关闭</button></div>
    </div>
    <div class="sjda-tabs" role="tablist">
      <button class="sjda-tab${on('player')}" data-sjda-tab="player" role="tab" aria-selected="${UI.tab === 'player'}">玩家</button>
      <button class="sjda-tab${on('cur')}" data-sjda-tab="cur" role="tab" aria-selected="${UI.tab === 'cur'}">设定</button>
      <button class="sjda-tab${on('story')}" data-sjda-tab="story" role="tab" aria-selected="${UI.tab === 'story'}">剧情${storyNextText() ? '<span class="sjda-tabbadge sjda-tabbadge-gray" title="有未消费的下一步剧情">1</span>' : ''}</button>
      <button class="sjda-tab${on('dirs')}" data-sjda-tab="dirs" role="tab" aria-selected="${UI.tab === 'dirs'}">设定方向</button>
      <button class="sjda-tab${on('fb')}" data-sjda-tab="fb" role="tab" aria-selected="${UI.tab === 'fb'}">反馈${nFb ? '<span class="sjda-tabbadge">' + nFb + '</span>' : ''}</button>
      <button class="sjda-tab${on('inj')}" data-sjda-tab="inj" role="tab" aria-selected="${UI.tab === 'inj'}">注入</button>
      <button class="sjda-tab${on('cfg')}" data-sjda-tab="cfg" role="tab" aria-selected="${UI.tab === 'cfg'}">配置</button>
    </div>
    ${UI.tab === 'cur' ? searchBarHtml() : ''}
    <div class="sjda-body-wrap" data-sjda-body="1">${bodyInnerHtml()}</div>
  </div>
</div>`;
  }

  /* ---------- 页 3：当前注入（v1.12）----------
   * 把原来折叠在「设定共建」底下的自检拆出来，做成**不用展开**的一页：
   *   注入原文（全量，就是真正发出去的那段）
   *   → 体量分布（常驻/触发、按分类、关系配额）
   *   → 副 API（状态 / 模型 / 上次调用）
   *   → 命中记录（哪一楼提到、粘性还剩几轮）
   * 为什么不做折叠：核对注入这件事，用户要的是"一眼看全"；
   * 折叠只会让"我到底发了什么"重新变成一个需要点开的问题。 */
  /* ---------- 页 4：反馈（v2.0）----------
   * 只做三件事：跑一次评价、看结果、点一下把问题变成动作。
   * 为什么不做自动 / 角标：这是**阶段性的活** —— 设定补齐后就不再需要它。
   * 常驻提醒会变成噪声，而噪声会让人连真的提醒一起忽略。 */
  function fbCardsHtml(items) {
    if (!items.length) return '';
    return items.map((x) => {
      /* 「挡」= 脚本校验没过，跟 AI 主动提问（「问」）不是一回事，用不同色标分开。
       * ⚠️ v1.7.1 之前这类记录写成 kind='问'（用户截图里就显示成「问」）——
       *    按 title 认回来，否则老数据看起来像"AI 在问我"，而且按钮也不会出现。 */
      const kindShow = (String(x.title || '') === '未生效的记录') ? '挡' : x.kind;
      const cls = ({ 缺: 'ms', 薄: 'th', 冲: 'cf', 断: 'bk', 繁: 'ft', 变: 'ch', 挡: 'bk' })[kindShow] || 'ms';
      const base = readBase();
      const loc = x.itemId ? findItemById(base, x.itemId) : null;
      const dead = !!x.itemId && !loc;
      const isRel = !!(loc && loc.item && loc.item.rel);
      const resolved = !!x.state && x.state !== 'open';
      const acts = [];
      /* 未生效的记录：解析规则补强后，原样再跑一次 —— 不让用户手抄那一大段。
       * 只有存了完整原文的项才给这个按钮（老数据没有 raw，点了也建不出整条）。 */
      const geoTarget = (!resolved && typeof fbGeoToOrgTarget === 'function') ? fbGeoToOrgTarget(x, base) : null;
      if (geoTarget) {
        acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-fbgeo2org="' + esc(x.id) + '"'
          + ' title="将「' + esc(geoTarget.title) + '」无损移至「势力组织·' + esc(geoTarget.sub) + '」并重试建立隶属关系">移至势力组织并重试</button>');
      }
      if (!resolved && x.raw && String(x.title || '') === '未生效的记录') {
        acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-fbretry="' + esc(x.id) + '"'
          + ' title="用补好的解析规则把原文再跑一次">重试</button>');
      }
      if (!resolved) {
        if (x.itemId && !dead) {
          acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-fbgoto="' + esc(x.id) + '">' + (isRel ? '看关系' : '去这条') + ' ›</button>');
        } else {
          acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-fbnew="' + esc(x.id) + '">新建条目</button>');
        }
        acts.push('<button class="sjda-mini" data-sjda-fbdone="' + esc(x.id) + '">已处理</button>');
        acts.push('<button class="sjda-mini" data-sjda-fbignore="' + esc(x.id) + '">忽略</button>');
      }
      return '<div class="sjda-fbitem">'
        + '<div class="sjda-fbitop">'
        + '<span class="sjda-fbtag sjda-fbtag-' + cls + '">' + esc(kindShow) + '</span>'
        + '<b class="sjda-fbtitle">' + esc(x.title || '（未命名）') + '</b>'
        + (x.cat ? '<span class="sjda-fbcat">' + esc(x.cat) + '</span>' : '')
        + (x.floor ? '<span class="sjda-fbfloor">第 ' + esc(x.floor) + ' 楼</span>' : '')
        + (dead ? '<span class="sjda-fbdead">条目已删</span>' : '')
        + '</div>'
        + (x.problem ? '<div class="sjda-fbline sjda-fbp">' + esc(x.problem) + '</div>' : '')
        + (x.advice ? '<div class="sjda-fbline sjda-fba">建议：' + esc(x.advice) + '</div>' : '')
        + (acts.length ? '<div class="sjda-fbacts">' + acts.join('') + '</div>' : '')
        + '</div>';
    }).join('');
  }

  function fbFindItemById(id) {
    for (const x of readFb().items) if (x && x.id === id) return x;
    return null;
  }

  /* 「去这条 / 看关系」：直接进编辑页，而不是滚到列表里高亮。
   * 理由：点这个按钮的意图是"我要改它"，编辑页就是这一条的详情；
   * 列表滚动只是"让我看它在哪"，还得多点一次。 */
  function fbGoto(id) {
    const x = fbFindItemById(id);
    if (!x) return;
    const base = readBase();
    const loc = x.itemId ? findItemById(base, x.itemId) : null;
    if (!loc) { toast('warning', '这条已经不在了（可能刚被删）。'); return; }
    if (loc.item && loc.item.rel) { toast('info', '这是关系条目，请在两端条目里编辑关系。'); return; }
    const cat = (base.cats || []).find((c) => (c.items || []).some((it) => it && it.id === x.itemId));
    if (cat) UI.catOpen[cat.id] = 1;
    UI.tab = 'cur';
    UI.mode = 'edit';
    UI.itemId = x.itemId;
    UI.catId = cat ? cat.id : UI.catId;
    searchQuery = '';
    rerender({ top: true });
  }

  /* 「去改这条」（v2.1.0 · U3）：注入页「常驻大户」的直达按钮，模式同 fbGoto ——
   * 直接进条目编辑页（点它的意图就是"我要改它"，典型动作是去填触发词、收体量）。 */
  function gotoItem(itemId) {
    const base = readBase();
    const loc = findItemById(base, itemId);
    if (!loc) { toast('warning', '这条已经不在了（可能刚被删）。'); return; }
    if (loc.item && loc.item.rel) { toast('info', '这是关系条目，请在两端条目里编辑关系。'); return; }
    const cat = (base.cats || []).find((c) => (c.items || []).some((it) => it && it.id === itemId));
    if (cat) UI.catOpen[cat.id] = 1;
    UI.tab = 'cur';
    UI.mode = 'edit';
    UI.itemId = itemId;
    UI.catId = cat ? cat.id : UI.catId;
    searchQuery = '';
    rerender({ top: true });
  }

  /* 「新建条目」：进新建表单，标题按 AI 建议预填，并把「建议」挂在表单顶部当提示。
   * 不预填正文 —— AI 只给了"要建什么"，正文该由你或主 API 的记录规则来写。 */
  function fbNewFrom(id) {
    const x = fbFindItemById(id);
    if (!x) return;
    const base = readBase();
    const cat = (base.cats || []).find((c) => String(c.name || '').trim() === String(x.cat || '').trim())
      || (base.cats || []).find((c) => c.name !== REL_CAT_NAME);
    UI.tab = 'cur';
    UI.catId = cat ? cat.id : null;
    UI.itemId = '';
    UI.mode = 'edit';
    /* v6.5.0：占位标题「未生效的记录」不预填 */
    const preTitle = (String(x.title || '') === '未生效的记录') ? '' : (x.title || '');
    UI.prefill = { title: preTitle, advice: x.advice || '' };
    searchQuery = '';
    rerender({ top: true });
  }

  function fbMark(id, st) {
    fbSetState(id, st);
    rerender();
  }

  /* 重试一条被挡下的记录（2026-12-04）。
   * 为什么需要它：模型写歪一行，原文可能有一两百字（人物外貌、关系、背景），
   * 让用户手抄一遍等于把功能退回手工。解析补强之后，点一下就能落盘。
   * ⚠️ 只跑**这一条**：闸门照常（allowAdd 看设定方向），但不受"每轮 3 条"的批量额度影响 ——
   *    这是用户手动补救，不是 AI 批量写入。 */
  /* 重扫最后一条 AI 回复（2026-12-04）。
   *
   * 场景：模型写了三条人物，全被解析挡下，反馈箱里只剩 120 字摘要 ——
   * 用户既不想手抄，也不想重生成整段正文。
   * 做法：把最后一条 AI 消息里的 <world_edit> 重新解析一遍再应用。
   *
   * ⚠️ 重复应用是安全的：同一批里已经生效的 + 会报"已存在"，~ 写的是同一个值，
   *    - 会报"找不到"。所以不会把设定搞坏，最多在提问箱里多几条无害提示。
   * ⚠️ 重扫走的是"用户手动补救"这条路：写入会推进基线（README 已知限制 3），
   *    也就是说**重扫那一刻的状态成为新起点**，之前的楼层不再可回退。
   *    这是刻意的 —— 补救产生的改动必须算作"事实"，不能被下一次删楼抹掉。
   */
  function fbRescanLast() {
    const arr = ctx().chat || [];
    let idx = -1;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] && !arr[i].is_user) { idx = i; break; }
    }
    if (idx < 0) { toast('warning', '没有可重扫的 AI 回复。'); return; }
    const body = weExtract(arr[idx].mes);
    if (body == null) { toast('warning', '最后一条 AI 回复里没有 <world_edit> 区块。'); return; }
    const ops = [];
    for (const ln of String(body).split(/\r?\n/)) {
      const op = weParseLine(ln);
      if (op) ops.push(op);
    }
    if (!ops.length) { toast('warning', '区块里没有可识别的行。'); return; }
    const mkey = weKey(arr[idx]);
    const r = weApply(ops, { allowAdd: goalActive(), manual: true, layerKey: mkey, floor: idx + 1, fbMkey: mkey });
    /* 重扫过了 → 当前楼的旧「挡」记录结案（它们描述的就是这一批；其他楼的记录不动）。 */
    const o = readFb();
    for (const it of o.items) {
      if (it && it.state === 'open'
        && (it.kind === '挡' || String(it.title || '') === '未生效的记录')
        && String(it.mkey || '') === mkey) it.state = 'done';
    }
    for (const sk of r.skip) {
      o.items.push(fbNewItem({
        kind: '挡', title: '未生效的记录', raw: String(sk.raw || ''),
        problem: sk.why + ' ｜ 原文：' + String(sk.raw || '').slice(0, 120), at: chatLen(),
        floor: idx + 1, mkey: mkey,
      }));
    }
    writeFb(o);
    if (r.done.length) { try { weMarkBasis(); } catch (e) {} }
    try { inject(); } catch (e) {}
    rerender();
    if (r.done.length) {
      toast('success', '重扫完成：写入 ' + r.done.length + ' 条'
        + (r.skip.length ? ('，仍有 ' + r.skip.length + ' 条没过（原因见下方）') : ''));
    } else {
      toast('warning', '重扫了 ' + ops.length + ' 行，一条都没过 —— 看下方原因。');
    }
  }

  function fbGeoToOrgTarget(x, base) {
    if (!x || (x.state && x.state !== 'open')) return null;
    if (String(x.title || '') !== '未生效的记录' || !x.raw) return null;
    if (typeof isCatOff === 'function' && isCatOff('势力组织')) return null;
    const op = (typeof weParseLine === 'function') ? weParseLine(x.raw) : null;
    if (!op || op.sym !== '=' || op.del || !Array.isArray(op.parts) || op.parts.length < 2) return null;
    const aTok = String(op.parts[0] || '').trim();
    const bTok = String(op.parts[1] || '').trim();
    if (!aTok || !bTok) return null;
    const rest = op.parts.slice(2).map((s) => String(s == null ? '' : s).trim()).filter(Boolean);
    let typeWord = '';
    let hasACall = false;
    for (const seg of rest) {
      const kv = (typeof weKV === 'function') ? weKV(seg) : null;
      if (kv && /^(甲称|称谓)$/.test(kv.k)) { hasACall = true; continue; }
      if (kv && /^(乙称)$/.test(kv.k)) continue;
      if (kv && /^(类型|关系)$/.test(kv.k)) { typeWord = kv.v; continue; }
      if (!typeWord) typeWord = seg;
    }
    const isAffilIntent = typeWord === '隶属' || (!typeWord && hasACall);
    if (!isAffilIntent) return null;
    const b = base || readBase();
    const resolveEnd = (tok) => {
      if (typeof weRelResolve === 'function') {
        const rr = weRelResolve(b, tok);
        if (rr && rr.ok && rr.item) return { cat: rr.cat, item: rr.item };
      }
      if ((typeof isUserMacroName === 'function' && isUserMacroName(tok)) || tok === PLAYER_LEGACY_NAME) {
        const pl = (typeof playerOf === 'function') ? playerOf(b) : null;
        if (pl) return { cat: '角色', item: pl };
      }
      for (const c of (b.cats || [])) {
        if (!c || c.name === REL_CAT_NAME) continue;
        for (const it of (c.items || [])) {
          if (!it || it.rel) continue;
          if (String(it.title || '').trim() === tok) return { cat: c.name, item: it };
        }
      }
      return null;
    };
    const locA = resolveEnd(aTok);
    const locB = resolveEnd(bTok);
    if (!locA || !locB) return null;
    if (locA.cat !== '角色' || (locA.item.sub && locA.item.sub === '动物')) return null;
    if (locB.cat !== '地理环境' || locB.item.lock === true || locB.item.player) return null;
    const orgCat = (b.cats || []).find((c) => c && c.name === '势力组织');
    const bTitle = String(locB.item.title || '').trim();
    if (orgCat && (orgCat.items || []).some((it) => it && !it.rel && String(it.title || '').trim() === bTitle)) return null;
    return {
      itemId: locB.item.id,
      title: bTitle,
      sub: (typeof guessOrgSubByTitle === 'function') ? guessOrgSubByTitle(bTitle) : '其他',
    };
  }

  function fbGeoToOrgAndRetry(id) {
    const o = readFb();
    const it = o.items.find((x) => x && x.id === id);
    if (!it) return { ok: false, why: '反馈项不存在' };
    const base = JSON.parse(JSON.stringify(readBase()));
    const target = fbGeoToOrgTarget(it, base);
    if (!target) { toast('warning', '当前条目不满足一键迁移条件'); return { ok: false, why: '不满足迁移条件' }; }
    const op = weParseLine(it.raw);
    if (!op) { toast('warning', '原文解析失败'); return { ok: false, why: '原文解析失败' }; }
    pushSnapshot('移至势力组织并重试前');
    const mRes = migrateGeoToOrg(base, target.itemId);
    if (!mRes.ok) { toast('warning', mRes.why || '迁移失败'); return mRes; }
    const aRes = weApply([op], { allowAdd: true, manual: true, base, dry: true, fbMkey: it.mkey, floor: it.floor });
    writeBase(base);
    if (aRes && aRes.done && aRes.done.length) {
      it.state = 'done';
      o.items = o.items.filter((x) => x === it || !(x && x.state === 'open' && String(x.raw || '') === String(it.raw || '')));
      writeFb(o);
      try { inject(); } catch (e) {}
      try { rerender(); } catch (e) {}
      toast('success', '已迁移「' + mRes.title + '」至势力组织·' + mRes.sub + '并建立隶属关系');
      return { ok: true, migrate: mRes, retry: aRes };
    }
    const why = (aRes && aRes.skip && aRes.skip[0] && aRes.skip[0].why) || '关系重试未生效';
    it.problem = why + ' ｜ 原文：' + String(it.raw).slice(0, 120);
    writeFb(o);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    toast('warning', '已迁移至势力组织，但关系重试未生效：' + why);
    return { ok: false, migrate: mRes, retry: aRes, why };
  }

  function fbRetry(id) {
    const o = readFb();
    const it = o.items.find((x) => x && x.id === id);
    if (!it) return;
    if (!it.raw) { toast('warning', '这一条没存原文，只能点「新建条目」手动落。'); return; }
    /* v6.5.0：@ 行（场景 / 事件）单独走 @ 行入口 */
    if (isAtLine(it.raw)) {
      const baseNow = readBase();
      let applied = false, why = '';
      const pp = (typeof storyAtParse === 'function') ? storyAtParse(it.raw) : null;
      if (pp) {
        const res = storyApplyAt(baseNow, it.raw, { floor: it.floor, mkey: it.mkey });
        applied = !!(res && res.applied); why = (res && res.why) || '';
      } else {
        why = '不认识的 @ 行（只认 @ 场景 / @ 事件）';
      }
      if (applied) {
        it.state = 'done';
        o.items = o.items.filter((x) => x === it || !(x && x.state === 'open' && String(x.raw || '') === String(it.raw || '')));
        writeFb(o);
        try { inject(); } catch (e) {}
        rerender();
        toast('success', '已重试并写入：' + it.raw.slice(0, 40));
      } else {
        it.problem = (why || '仍然没成功') + ' ｜ 原文：' + String(it.raw).slice(0, 120);
        writeFb(o);
        rerender();
        toast('warning', '还是没成功：' + (why || '未知原因'));
      }
      return;
    }
    const op = weParseLine(it.raw);
    if (!op) { toast('warning', '这一行还是解析不出来（不是 + ~ - = & # ? 开头的行）。'); return; }
    const r = weApply([op], { allowAdd: true, manual: true, layerKey: weLastKey(), floor: it.floor, fbMkey: it.mkey });
    if (r.done.length) {
      it.state = 'done';
      /* v6.5.0：同原文的旧 open 提示一并清理，避免重复堆积 */
      o.items = o.items.filter((x) => x === it || !(x && x.state === 'open' && String(x.raw || '') === String(it.raw || '')));
      writeFb(o);
      try { weMarkBasis(); } catch (e) {}
      try { inject(); } catch (e) {}
      rerender();
      toast('success', '已重试并写入：' + (r.done[0].title || '（无标题）'));
    } else {
      it.problem = ((r.skip[0] && r.skip[0].why) || '仍然没成功')
        + ' ｜ 原文：' + String(it.raw).slice(0, 120);
      writeFb(o);
      rerender();
      toast('warning', '还是没成功：' + ((r.skip[0] && r.skip[0].why) || '未知原因'));
    }
  }


  /* ---------- 页 4：反馈 = AI 提问箱（2026-12-02 重构）----------
   * 副 API 下线后，反馈不再是"AI 跑一次评价"，而是 AI 在 <world_edit> 里
   * 用 `?` 行提交它拿不准的判断（这条和正文冲突 / 缺依据 / 该不该删）。
   * 裁决在用户手里：去这条（看或改）→ 已处理；忽略 → 不再出现。
   *
   * 为什么保留这一页：主 API 现在能直接写设定，最危险的不是"没写"，
   * 而是"写错了没人知道"。把不确定项单独摘出来，比让它硬改安全得多。 */
  function fbPageHtml() {
    const fb = readFb();
    const open = fb.items.filter((x) => x && x.state === 'open');
    const done = fb.items.filter((x) => x && x.state === 'done').length;
    const ign = fb.items.filter((x) => x && x.state === 'ignored').length;

    /* 有「挡」类记录时才出现：它的用途单一 —— 把上一条回复里被挡下的操作重跑一次。 */
    /* 旧数据的 kind 是「问」，所以不能只看 kind —— 一并按 title 认。 */
    const isBlocked = (x) => !!x && (x.kind === '挡' || String(x.title || '') === '未生效的记录');
    /* v5.3.4：副 API 模式下主 AI 正文没有 <world_edit>（也不解析），「重扫上一条」永远会失败 → 不显示；
     * 管理员挡下的记录用卡片上的「重试 / 新建条目」处理。 */
    const canRescan = !mgrIsSub() && open.some(isBlocked);
    const head = '<div class="sjda-fbhead">'
      + '<span class="sjda-fbsum">' + (open.length
        ? ('<b>' + open.length + '</b> 条待裁决')
        : 'AI 提问箱') + '</span>'
      + (canRescan
        ? '<button class="sjda-mini sjda-mini-ai" data-sjda-fbrescan="1"'
          + ' title="把上一条 AI 回复里的 <world_edit> 重新解析并应用">重扫上一条</button>'
        : '')
      + '</div>';

    const note = '<div class="sjda-fbnote">'
      + '<b>问</b> = AI 拿不准来问你；<b>挡</b> = AI 写的操作被校验挡下（可「重试」或「新建条目」）。<b>你裁决</b>。'
      + '</div>';

    const list = open.length
      ? '<div class="sjda-fblist">' + fbCardsHtml(open) + '</div>'
      : '<div class="sjda-fbempty">'
        + '<div class="sjda-fbemptyi">◌</div>'
        + '<div class="sjda-fbemptyt">没有待裁决的问题</div>'
        + '<div class="sjda-fbemptyb">AI 拿不准时会在这里提问。<br>'
        + '空着是好事。</div>'
        + '</div>';

    const more = (done || ign)
      ? '<div class="sjda-fbmore" data-sjda-fbmore="1">已处理 ' + done + ' 条 · 已忽略 ' + ign + ' 条 › </div>'
        + (UI.fbMore ? '<div class="sjda-fblist sjda-fblist-old">'
          + fbCardsHtml(fb.items.filter((x) => x && x.state !== 'open')) + '</div>' : '')
      : '';

    /* 说明块只在真有卡片时出现 —— 空态正文已经解释过同一件事。
     * v5.2.0 迁移：「最近 AI 设定变更」明细卡从「注入」页移到本页底部（撤销本楼 / 锁定条目的入口与 AI 提问同页）。 */
    return head + (open.length ? note : '') + list + more + weRecentHtml();
  }


  /* ---------- 页 2：设定方向（2026-12-04 由"剧情方向"改造）----------
   * 方向 = 作者要**预先建好**的设定，是前瞻性的规划，不是这一轮的剧情任务。
   * 不要求 AI 在正文里"演出来"：它只影响记录时补哪些条目。
   *
   * 与旧版的差别（别把零件加回来）：
   *   · 删掉「时效」—— 目标是"建成为止"，不是"推几轮就停"；
   *   · 删掉「阶段」—— 那是剧情节奏的拆法；
   *   · 删掉「长设定」开关 —— 整页就是长设定，再挂一个开关只会自相矛盾。
   * 完成由作者勾「已达成」：脚本没有语义判断力，不猜"够没够"。
   */
  const DIR_CAT = { name: '设定方向', note: '本聊天 · 建完勾「已达成」', add: '新增设定方向' };
  const DIR_PH = '如：城南医院需要 2 名外科医生，要求女性；或：搭出城南医院的人员架构（院长 / 科室主任 / 主治 / 护士长）';
  let plotEdit = null;                 // null = 列表；{ cat, id }（id 为空 = 新建）
  /* 一行：状态徽标 + 文本 + 开/关 + 改 + 删。 */
  function plotRowHtml(cat, x, depth) {
    const alive = goalAlive(x);
    const isDone = x.done === true || goalAutoDone(x);
    const text = (x.kind === 'modify')
      ? ('改「' + (x.target || '未填目标') + '」：' + x.text)
      : (x.kind === 'auto'
        ? ('自动' + (x.target ? ('「' + x.target + '」') : '') + '：' + x.text)
        : x.text);
    let label;
    if (x.done === true) label = '已达成';
    else if (x.on === false) label = '已停用';
    else if (goalAutoDone(x)) label = '已达成';
    else if (x.kind === 'modify') label = '待改';
    else if (x.kind === 'auto') label = '待判断';
    else if (x.need) {
      /* 有分类才数得出来；没分类就只能说"要几条"。v3.1.1：进度 = 该方向新增了几条（原有条目不算）。 */
      const pr = x.cat ? goalProgress(x) : null;
      label = (pr ? pr.added : 0) + '/' + x.need + ' 条';
    } else label = '待建';
    const badgeCls = alive ? ' sjda-hkind-live' : (isDone ? ' sjda-hkind-done' : ' sjda-hkind-thorn');
    const key = cat + ':' + x.id;
    return '<div class="sjda-dirrow' + (alive ? ' sjda-dirlive' : ' sjda-dirdead') + '">'
      + '<div class="sjda-dirmain">'
      + '<div class="sjda-dirhead">'
      + '<span class="sjda-hkind' + badgeCls + '">' + esc(label) + '</span>'
      + (x.cat ? '<span class="sjda-dircat">' + esc(x.cat) + '</span>' : '')
      + '</div>'
      + '<span class="sjda-dirtxt">' + esc(text) + '</span>'
      + '</div>'
      + '<div class="sjda-diracts">'
      + (isDone ? '' : '<button class="sjda-mini" data-sjda-plottoggle="' + esc(key) + '"'
        + ' title="' + (alive ? '停用：不注入（内容留着）' : '启用：重新注入') + '">'
        + (alive ? '关' : '开') + '</button>')
      + '<button class="sjda-mini" data-sjda-plotedit="' + esc(key) + '">改</button>'
      + '<button class="sjda-mini sjda-mini-danger" data-sjda-plotdel="' + esc(key) + '">删</button>'
      + '</div>'
      + '</div>';
  }

  /* ---------- 设定方向页 ----------
   * 2026-12-04：语义从"这几轮往哪走"改成"设定要长成什么样"。
   * 页面结构照旧（列表 + 表单），去掉时效 / 阶段 / 长设定开关
   * —— 它们都是剧情方向的零件，留着只会让新语义读起来自相矛盾。 */
  function dirFormHtml() {
    const d = readGoals();
    const editing = plotEdit.id ? (d.list.find((x) => x.id === plotEdit.id) || null) : null;
    const curOn = editing ? (editing.on !== false) : true;
    const curDone = editing ? (editing.done === true) : false;
    /* v2.2.0 / v3.2.0：建设 / 修改 / 自动判断三类。编辑态类型锁定（要换类型 = 删了重建，成本极低），
     * 免得 build↔modify↔auto 切换时 need/target 字段语义互相踩踏。 */
    const kind = editing
      ? (editing.kind === 'modify' ? 'modify' : (editing.kind === 'auto' ? 'auto' : 'build'))
      : ((plotEdit && plotEdit.kind === 'build') ? 'build'
        : ((plotEdit && plotEdit.kind === 'modify') ? 'modify' : 'auto'));
    const need = editing ? (editing.need || 0) : 0;
    const cat = editing ? (editing.cat || '') : '';
    const sub = editing ? (editing.sub || '') : '';
    const target = editing ? (editing.target || '') : '';
    const delKey = 'dirs:' + (editing ? editing.id : '');

    return '\n'
      + '<div class="sjda-detailhead sjda-detailhead-edit">'
      + '<button class="sjda-mini" data-sjda-plotback="1">‹ 返回</button>'
      + '<span class="sjda-detailname">' + (editing ? '改设定方向' : DIR_CAT.add) + '</span>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-plotsave="1">'
      + (editing ? '保存' : '添加') + '</button>'
      + '</div>'
      + '<div class="sjda-form sjda-formpage">'
      + '<div class="sjda-formtitle">类型<span class="sjda-formnote">自动判断 = AI 自己决定新建还是修改；建设 = 建新条目；修改 = 改写已有条目</span></div>'
      + '<div class="sjda-goalkinds">'
      + '<label class="sjda-goalkind' + (kind === 'auto' ? ' sjda-goalkind-on' : '') + (editing ? ' sjda-goalkind-lock' : '') + '">'
      + '<input type="radio" name="sjda-goalkind" data-sjda-goalkind="auto"'
      + (kind === 'auto' ? ' checked' : '') + (editing ? ' disabled' : '') + '><span>自动判断</span></label>'
      + '<label class="sjda-goalkind' + (kind === 'build' ? ' sjda-goalkind-on' : '') + (editing ? ' sjda-goalkind-lock' : '') + '">'
      + '<input type="radio" name="sjda-goalkind" data-sjda-goalkind="build"'
      + (kind === 'build' ? ' checked' : '') + (editing ? ' disabled' : '') + '><span>建设</span></label>'
      + '<label class="sjda-goalkind' + (kind === 'modify' ? ' sjda-goalkind-on' : '') + (editing ? ' sjda-goalkind-lock' : '') + '">'
      + '<input type="radio" name="sjda-goalkind" data-sjda-goalkind="modify"'
      + (kind === 'modify' ? ' checked' : '') + (editing ? ' disabled' : '') + '><span>修改</span></label>'
      + '</div>'

      + '<div class="sjda-formtitle" style="margin-top:12px">要求<span class="sjda-formnote">写成可核对的一句话</span></div>'
      + '<textarea class="sjda-input sjda-plotta" data-sjda-plottext style="min-height:72px"'
      + ' placeholder="' + esc(DIR_PH) + '">' + (editing ? esc(editing.text) : '') + '</textarea>'
      + '<div class="sjda-formhint">写「要建成 / 改成什么样」（如「城南医院需要 2 名外科医生」）；不写剧情（如「让主角去医院」）。</div>'

      + '<div data-sjda-onlymodify style="display:' + (kind !== 'build' ? '' : 'none') + '">'
      + '<div class="sjda-formtitle" style="margin-top:12px">目标条目<span class="sjda-formnote">修改类必填；自动判断类可留空</span></div>'
      + '<input class="sjda-input" data-sjda-goaltarget maxlength="60" value="' + esc(target) + '"'
      + ' placeholder="如：老陈（<world_auto> 里那条的标题；自动判断类留空由 AI 自己找）">'
      + '</div>'

      + '<div class="sjda-formtitle" style="margin-top:12px">落到分类<span class="sjda-formnote">可留空（由 AI 判断）</span></div>'
      + '<select class="sjda-input" data-sjda-goalcat>'
      + '<option value="">（由 AI 判断）</option>'
      + CAT_DEFS.map((d) => '<option value="' + esc(d.name) + '"' + (d.name === cat ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('')
      + '</select>'
      + '<div data-sjda-goalsubbox>' + (() => {
        const def = catDef(cat);
        if (!def || !def.subs) return '';
        return '<div class="sjda-formtitle" style="margin-top:12px">二级<span class="sjda-formnote">可留空</span></div>'
          + '<select class="sjda-input" data-sjda-goalsub><option value="">（不限）</option>'
          + def.subs.map((sv) => '<option value="' + esc(sv) + '"' + (sv === sub ? ' selected' : '') + '>' + esc(sv) + '</option>').join('')
          + '</select>';
      })() + '</div>'

      + '<div data-sjda-onlybuild style="display:' + (kind === 'build' ? '' : 'none') + '">'
      + '<div class="sjda-formtitle" style="margin-top:12px">要新增几条<span class="sjda-formnote">0 = 不限；原有条目不算进度</span></div>'
      + '<input class="sjda-input" type="number" min="0" max="99" inputmode="numeric"'
      + ' data-sjda-goalneed value="' + (need || '') + '" placeholder="如：2（要新增 2 条；0 或留空 = 不限条数）">'
      + '</div>'

      + '<label class="sjda-secrow" style="margin-top:10px"><input type="checkbox" data-sjda-ploton'
      + (curOn ? ' checked' : '') + '> 启用'
      + '<span>关掉不注入（留着）。</span></label>'
      + (editing
        ? '<label class="sjda-secrow"><input type="checkbox" data-sjda-goaldone'
          + (curDone ? ' checked' : '') + '> 已达成'
          + '<span>勾上不再注入；条数够 / 目标条目已改写会自动标记，也可手动勾。</span></label>'
        : '')
      + (editing
        ? '<button class="sjda-btn sjda-formdel" data-sjda-plotdel="' + esc(delKey) + '">删除这一条</button>'
        : '')
      + '</div>';
  }

  function dirListHtml() {
    const d = readGoals();
    const n = d.list.length;
    const alive = d.list.filter(goalAlive).length;
    const subMode = mgrIsSub();
    const o = readOps();
    const dl = subMode ? (o.dirLast || null) : null;
    const rows = n
      ? '<div class="sjda-dirstate">' + d.list.map((x) => plotRowHtml('dirs', x, 0)).join('') + '</div>'
      : '<div class="sjda-relempty">还没有设定方向。点下面「＋ 新增设定方向」加一条。</div>';
    /* v5.2.0 优化 4：副 API 模式下给活跃方向一个「立即执行」入口（否则要等下一轮 AI 回复后才由管理员执行 → 晚一轮）。 */
    const canRun = subMode && alive > 0;
    const runBtn = canRun
      ? '<button class="sjda-btn sjda-btn-primary" data-sjda-dirrun="1" title="让副 API 管理员现在按跟踪中的方向建 / 改设定（不用等下一轮回复；只执行方向，不处理正文其它新信息、不整理）">立即执行</button>'
      : '';
    const newBtnCls = canRun ? 'sjda-btn' : 'sjda-btn sjda-btn-primary';
    const subHint = subMode
      ? '<div class="sjda-formhint sjda-dirnote">副 API 托管中：设定方向随每轮管理员执行；点上方「立即执行」可让管理员现在只按方向建 / 改设定（不用等下一轮回复）。结果挂在最近一条 AI 楼层上，随删楼 / 撤销本层回退。</div>'
      : '';
    const lastHtml = dl
      ? '<div class="sjda-formhint sjda-dirnote" data-sjda-dirlast="1">上次立即执行：' + esc(agoText(dl.at))
        + (dl.floor ? (' · 第 ' + dl.floor + ' 楼后') : '')
        + (dl.err ? (' · <b class="sjda-direrr">失败：' + esc(String(dl.err).slice(0, 100)) + '</b>')
          : (' · 生效 ' + (dl.n || 0) + ' 条' + (dl.skipN ? (' · 跳过 ' + dl.skipN + ' 条（反馈页可查）') : '')))
        + (dl.model ? (' · ' + esc(String(dl.model))) : '') + '</div>'
      : '';
    return '<div class="sjda-secthead">'
      + '<span class="sjda-secttitle">' + esc(DIR_CAT.name)
      + (n ? (' · 跟踪 ' + alive + '/' + n + ' 条') : '') + '</span>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-btn" data-sjda-assist="dir" title="与副 API 多轮聊需求，自动配套创建设定与设定方向（先审单再落盘）">💬 聊需求共创</button>'
      + runBtn
      + '<button class="' + newBtnCls + '" data-sjda-plotnew="dirs">＋ '
      + esc(DIR_CAT.add) + '</button>'
      + '</div>'
      + subHint + lastHtml + rows
      + '<details class="sjda-helpbox"' + (n ? '' : ' open') + '>'
      + '<summary>用法说明与示例</summary>'
      + '<div class="sjda-sheetnote" style="margin-top:6px">'
      + '<b>设定方向</b> = 你要 AI 预先建好 / 改好的设定（不是剧情任务）：'
      + '<b>自动判断（默认）</b>只写要求，AI 自己看现有条目决定新建还是修改（做完报 ! 行自动达成）；'
      + '<b>建设</b>写要建成什么样（每轮补 1~3 条，够数停）；<b>修改</b>指定已有条目 + 要改成什么样。'
      + '不要求正文使用；条数够 / 目标条目已改写 / AI 报达成会<b>自动标记「已达成」</b>（也可手动勾）。'
      + '</div>'
      + '<div class="sjda-sheetnote">执行方式：<b>主 API 写入</b>模式 → 随你下一轮发送由主 AI 按 &lt;setting_goal&gt; 补设定；<b>副 API 接管</b>模式 → 默认随每轮管理员执行，也可点上方「<b>立即执行</b>」马上只执行跟踪中的方向（不用等下一轮回复）。</div>'
      + '<div class="sjda-sheetnote">例：自动判断「老陈其实是主角的叔叔」或「世界规则：所有人到午夜忘记名字」；'
      + '建设「城南医院需要 2 名外科医生，女性」；修改「把『老陈』改成：其实是码头帮的暗桩」。</div>'
      + '</details>';
  }

  function dirsPageHtml() {
    return (plotEdit && plotEdit.cat === 'dirs') ? dirFormHtml() : dirListHtml();
  }

  /* 记录规则（2026-12-03：从世界书搬到这里）。
   *
   * 为什么搬：世界书那条在 `position: 0`（角色卡之前），离生成隔着一整段设定与历史，
   * 模型常把它当背景资料读过去 —— 真机表现就是"正文压根不记录"。
   * 现在放在 IN_CHAT d1 的**最后一块**（比 <world_auto> 更贴近生成），
   * 并且每轮动态告诉它「这一轮新增允不允许」，免得它白写一堆会被拒的 +。
   *
   * 写法遵循项目里验证过的四条：祈使句 + 触发器（三种情况）+ 完成态（区块在正文最后）
   * + 一行示例（示例才照抄；只给行格式模型会自造标签）。
   */
  function recordBlock(hasBody) {
    /* 空设定不注入：没有条目时 AI 也没有可改的东西，规则只会白占体量。 */
    if (!hasBody) return '';
    const allowAdd = goalActive();
    const cap = allowAdd ? WE_MAX_NEW : WE_BASE_NEW;
    /* 动态块只负责「轮到这一步了 + 本轮变量 + 历史例外 / 关系短示例 / 地理归位」；
     * 键表、完整示例、关系规范表、历史口径都在常驻世界书「写入协议」里（不重复键表）。
     * 示例全部用中性名（沈砚 / 林知夏 / 青锋剑 / 青龙会 / 三年前的大火 / 北京），
     * 不用分类名当占位（防模型照抄 `= 角色｜角色｜…`）。 */
    const firstLine = allowAdd
      ? '【这轮写完后，最后一步】**本轮有「设定方向」在跟踪（见 <setting_goal>）—— 必须按它更新设定后再写 <world_edit>**：'
        + '缺的用 + 新建（本轮最多 ' + cap + ' 条），要改的用 ~ 改写；'
        + '**即使正文没有出现新名字 / 没有变化，也必须在正文最末写 <world_edit>**。'
        + '若正文另有新名字 / 已有条目的新信息（把「不详」补成正文写明的值、处境变化），照常一并记录（改已有条目用 ~，只写新写明的字段）；角色「当前动作」或「内心想法」变了用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖（只写当下，变了才写）；正文只暗示或没交代的旧背景 / 旧事出现时，即使没有新名字也补一条 + 历史。'
        + '若用户输入含 `【设定：…】`，即使正文未写透也须在 `<world_edit>` 中忠实落库（不擅自脑补未提细节，缺必填标「不详」）。'
        + '符号照抄常驻协议、别自造。'
      : '【这轮写完后，最后一步】这一轮出现新名字、已有条目有了新信息（把「不详」补成正文写明的值，或处境变了）、或上一轮记的和正文对不上时，'
        + '按常驻的「设定写入协议」在正文最末写 <world_edit> 区块（改已有条目用 ~，只写新写明的字段）；角色「当前动作」或「内心想法」变了用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖（只写当下，变了才写）；'
        + '正文只暗示或没交代的旧背景 / 旧事出现时，即使没有新名字也补一条 + 历史；'
        + '若用户输入含 `【设定：…】`，即使正文未写透也须在 `<world_edit>` 中忠实落库（不擅自脑补未提细节，缺必填标「不详」）；'
        + '**都没有就不写**，符号照抄常驻协议、别自造。';
    /* v6.5.0：遵守 isCatOff() —— 停用分类不出现在示例 / 关系提示里 */
    const relExs = [];
    if (!isCatOff('角色')) relExs.push('= 沈砚｜林知夏｜甲称:同学｜乙称:同桌');
    if (!isCatOff('角色') && !isCatOff('地理环境')) relExs.push('= 林知夏｜北京｜常住地址');
    if (!isCatOff('器物') && !isCatOff('角色')) relExs.push('= 青锋剑｜林知夏｜归属');
    if (!isCatOff('角色') && !isCatOff('势力组织')) relExs.push('= 林知夏｜青龙会｜甲称:学生');
    if (!isCatOff('势力组织') && !isCatOff('地理环境')) relExs.push('= 青藤中学｜北京｜位置｜甲称:主校区');
    if (!isCatOff('历史') && !isCatOff('角色')) relExs.push('= 三年前的大火｜林知夏｜关联');
    const lines = [
      '<world_edit_rule>',
      firstLine,
      relExs.length ? ('关系不写进字段，用 = 行（甲称:X＝甲是乙的X；可加乙称:Y＝乙是甲的Y）：' + relExs.join('；') + '。') : '',
      (!isCatOff('势力组织') && !isCatOff('地理环境')) ? '位置只挂最具体一处（有下级就别再挂上级）；多校区各一条、甲称写校区名。' : '',
      (!isCatOff('势力组织') && !isCatOff('地理环境')) ? '机构归类：学校/医院/警局/公司/教会/宗门等有师生/职员/成员编制的机构一律建入「势力组织」再用 位置 挂地理，不要只建进「地理环境」。' : '',
      !isCatOff('地理环境') ? '地理：需要上级才建上级；建好上级就把该挂其下的条目用 ~ 地理环境｜子条目｜上级:新上级 移入。' : '',
      '· 本轮最多 ' + cap + ' 条新增（字段键照常驻协议；正文写明的照抄，不许用「不详」盖掉已有值；+ 只新建，改已有用 ~）；'
        + (allowAdd ? '改（~）、关系（=）与方向达成（!）不占额度' : '（有「设定方向」在跟踪时放宽到 ' + WE_MAX_NEW + ' 条）；改、关系、删、提问不限')
        + '。',
      '</world_edit_rule>',
    ].filter(Boolean);
    return '\n' + lines.join('\n');
  }

  function weLastInfo() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { /* 没聊天 */ }
    const lastIdx = arr.length - 1;
    const o = readOps();
    const last = o.last;
    if (!last) return { state: 'none' };
    const at = Number(last.mesId);
    if (at !== lastIdx) return { state: 'stale', at: at + 1, cur: lastIdx + 1 };
    const raw = Number(last.raw) || 0;
    if (!raw) return { state: 'empty' };
    return { state: 'ok', n: Number(last.n) || 0, skip: Number(last.skipN) || 0, raw: raw };
  }

  /* 「最近一次设定维护」四分诊卡（v2.1.0 U5：从作弊页挪到**注入页顶部** ——
   * 它是"看状态"的分诊台，不是作弊能力；想确认"这轮记了没"去注入页看，与注入原文同页核对。
   * 三态：没写区块（none）/ 区块在旧楼（stale）/ 区块没可识别行（empty）/ 正常（计数）。 */
  function weDiagCardHtml() {
    /* v5.2.0：副 API 接管模式 —— 维护结果看管理员状态，不提示主 AI 写区块 / 新增额度。 */
    if (mgrIsSub()) {
      const o = readOps();
      const ml = o.mgrLast || null;
      let diag;
      if (!ml && mgrOpeningOnlyNow() && mgrCfg().skipOpeningFloor !== false) {
        diag = '等待开局（第 0 楼未自动整理；选好开场白后可点「管理本层」或发首条消息后一并整理）。';
      } else if (!ml) {
        diag = '还没有管理员管理记录：主 AI 回复落定后会自动调用副 API 管理员；也可点标题栏「管理本层」。';
      } else if (ml.err) {
        diag = '最近一次管理（第 ' + (ml.floor || '?') + ' 楼）失败：' + String(ml.err);
      } else {
        diag = '最近一次管理：第 ' + (ml.floor || '?') + ' 楼 · 生效 ' + (ml.n || 0) + ' 条'
          + (ml.skipN ? '，跳过 ' + ml.skipN + ' 条（原因见「反馈」页）' : '')
          + (ml.undo ? ' · 已撤销本层' : '') + '。';
      }
      return '<div class="sjda-sheetnote" style="margin-top:0">'
        + '<b>最近一次设定维护 · 副 API 管理员</b><br>' + esc(diag)
        + '<br>管理员单批上限：<b>' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增</b>'
        + '（主 AI 只写正文：不注入 &lt;world_edit_rule&gt; / 设定方向 / 玩家维护提示；记录与整理由管理员一次完成，改动明细见「反馈」页）'
        + '</div>';
    }
    const info = weLastInfo();
    let diag;
    if (info.state === 'none') {
      diag = '还没读到过记录区块。若 AI 一直写正文却从不记录，先看下面注入原文里有没有 <world_edit_rule>；'
        + '有的话说明规则没被遵守（换更强的模型，或把这一步写进方向页）。';
    } else if (info.state === 'stale') {
      diag = '最近一次记录在第 ' + info.at + ' 楼；当前最后一条（第 ' + info.cur + ' 楼）里没有区块。';
    } else if (info.state === 'empty') {
      diag = '最后一条 AI 回复里有 <world_edit> 区块，但里面没有可识别的行 —— 格式写歪了。';
    } else {
      diag = '最后一条 AI 回复：读到 ' + info.raw + ' 行，生效 ' + info.n + ' 条'
        + (info.skip ? '，挡下 ' + info.skip + ' 条（原因见「反馈」页）' : '') + '。';
    }
    return '<div class="sjda-sheetnote" style="margin-top:0">'
      + '<b>最近一次设定维护</b><br>' + esc(diag)
      + '<br>新增额度：<b>' + (goalActive()
        ? WE_MAX_NEW + ' 条/轮（有设定方向在跟踪）'
        : WE_BASE_NEW + ' 条/轮 —— 想放宽到 ' + WE_MAX_NEW + ' 条，去「设定方向」页加一条目标')
      + '</b>'
      + '</div>';
  }

  /* 3B：把一条 <world_edit> 原文整理成可读摘要（供 toast 与「最近 AI 设定变更」明细复用）。 */
  function weFormatOpLabel(raw, fallbackTitle, updated) {
    const op = weParseLine(raw);
    if (!op) {
      const t = String(fallbackTitle || raw || '').trim().slice(0, 32);
      return { sym: '·', cat: '', title: t, brief: t || '设定变更', body: '' };
    }
    const p = op.parts || [];
    const symShow = (op.sym === '+' && updated) ? '~' : op.sym;
    if (op.sym === '+' || op.sym === '~' || op.sym === '-') {
      const cat = String(p[0] || '').trim();
      const title = String(p[1] || fallbackTitle || '').trim();
      const rest = (op.parts || []).slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean).join('｜');
      const brief = symShow + ' ' + (cat ? (cat + '「' + (title || '无标题') + '」') : (title || '无标题'));
      return { sym: symShow, cat: cat, title: title, brief: brief, body: rest };
    }
    if (op.sym === '=') {
      const title = (String(p[0] || '').trim() || '?') + ' ↔ ' + (String(p[1] || '').trim() || '?');
      return { sym: '=', cat: '', title: title, brief: (op.del ? '- = 解除关系「' : '= 关系「') + title + '」', body: p.slice(2).join('｜') };
    }
    if (op.sym === '!') {
      const t = String(p[1] || p[0] || fallbackTitle || '').trim();
      return { sym: '!', cat: '', title: t, brief: '! 达成「' + t.slice(0, 18) + '」', body: '' };
    }
    if (op.sym === '?') {
      const obj = String(p[0] || '').trim();
      const q = String(p[1] || '').trim();
      return { sym: '?', cat: '', title: obj || '提问', brief: '? ' + (obj || '提问') + (q ? ('：' + q.slice(0, 18)) : ''), body: q };
    }
    if (op.sym === '#') {
      const t = p.join(' ').trim();
      return { sym: '#', cat: '', title: t, brief: '# 分类 ' + t, body: '' };
    }
    if (op.sym === '$') {
      const k = String(p[0] || '').trim();
      const t = p.slice(1).join('｜');
      return { sym: '$', cat: '', title: t || k, brief: '$ 玩家·' + k + ' ' + t.slice(0, 24), body: t };
    }
    return { sym: op.sym || '·', cat: '', title: String(fallbackTitle || ''), brief: String(raw || '').slice(0, 32), body: '' };
  }

  function weFindLiveItem(base, catName, title) {
    const t = String(title || '').trim();
    if (!t || !base) return null;
    const rc = weResolveCat(catName || '');
    if (rc && !rc.badSub) {
      const loc = weLocateItem(base, rc.cat, t, rc.sub);
      if (loc.ok) return loc.item;
    }
    for (const c of (base.cats || [])) {
      if (!c || c.name === REL_CAT_NAME) continue;
      const hit = (c.items || []).find((it) => it && !it.rel && String(it.title || '').trim() === t);
      if (hit) return hit;
    }
    return null;
  }

  /* 3B：撤销某一楼层的 AI 设定改动（把该楼 patch 置空并标 undone=true → 幂等防重复应用，再重放现存楼层）。 */
  function weUndoFloor(key) {
    const k = String(key || '');
    if (!k) return false;
    if (isLegacyChat()) { toast('warning', '旧结构为只读，请先迁移后再操作。'); return false; }
    const o = readOps();
    const p = o.patches && o.patches[k];
    if (!p || !Array.isArray(p.lines) || !p.lines.length) {
      toast('warning', '这一楼已没有可撤销的 AI 改动。');
      return false;
    }
    const w = hostWin();
    if (w && w.confirm && !w.confirm('撤销这一楼 AI 写进设定的全部改动？（不影响聊天正文）')) return false;
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const before = weRebuild(arr.length, o);
    let cur = null;
    try { cur = normBase(readBase()); } catch (e) { cur = null; }
    if (!before || !cur || weStable(before.base) !== weStable(cur)) {
      toast('warning', '当前设定已与历史基线不一致，为防误删已取消自动撤销（请手动调整条目）。');
      return false;
    }
    o.patches[k] = { fp: p.fp || '', lines: [], undone: true, at: Date.now() };
    /* v5.2.0 优化 4：挂在这一楼的「设定方向立即执行」批次也一起撤销（它们可能依赖本楼补丁建出的内容，留着会回放出残结果） */
    if (o.dirPatches && o.dirPatches[k]) delete o.dirPatches[k];
    if (o.last && o.last.fp && p.fp && o.last.fp === p.fp) o.last.undone = true;
    const st = weRebuild(arr.length, o);
    if (!st) {
      toast('warning', '当前没有基线快照，无法自动撤销。');
      return false;
    }
    weCommit(st);
    writeOps(o);
    try { inject(); } catch (e) {}
    rerender();
    toast('success', '已撤销该楼层的 AI 设定改动。');
    return true;
  }

  /* 3B：在变更明细里一键锁定 / 解锁条目（防 AI 后续再改歪或误删）。 */
  function weToggleLock(itemId) {
    const base = readBase();
    const loc = findItemById(base, itemId);
    if (!loc || !loc.item || loc.item.rel) {
      toast('warning', '找不到这条设定（可能已被删除）。');
      return false;
    }
    const next = !(loc.item.lock === true);
    if (next) loc.item.lock = true; else delete loc.item.lock;
    writeBase(base);
    rerender();
    toast('success', next
      ? ('已锁定「' + (loc.item.title || '无标题') + '」：AI 以后不能改或删')
      : ('已解锁「' + (loc.item.title || '无标题') + '」'));
    return true;
  }

  /* 3B：「最近 AI 设定变更」明细卡（仅展示最近 5 层有生效改动的楼层，绝不挂到聊天每楼层）。
   * v5.2.0：挂在「反馈」页底部（不再放注入页）。 */
  function weRecentHtml() {
    const o = readOps();
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const floors = [];
    for (let i = arr.length - 1; i >= 0 && floors.length < 5; i--) {
      const msg = arr[i];
      if (!msg || msg.is_user) continue;
      const k = weKey(msg);
      const p = o.patches && o.patches[k];
      if (!p || p.undone || !Array.isArray(p.lines) || !p.lines.length) continue;
      floors.push({ floor: i + 1, key: k, at: p.at || 0, lines: p.lines, canUndo: true });
    }
    /* 若用户刚手动锁定/修改过条目（推进了基线清空了 patches），仍保留最近一次变更记录供查看与锁定 */
    if (!floors.length && o.last && !o.last.undone && Array.isArray(o.last.lines) && o.last.lines.length) {
      floors.push({
        floor: (Number(o.last.mesId) >= 0 ? Number(o.last.mesId) + 1 : 0),
        key: '',
        at: o.last.at || 0,
        lines: o.last.lines,
        canUndo: false,
      });
    }
    if (!floors.length) return '';
    const base = readBase();
    const symCls = (s) => (s === '+' ? 'add' : (s === '~' ? 'upd' : (s === '-' ? 'del' : (s === '=' ? 'rel' : 'other'))));
    const blocks = floors.map((fl) => {
      const seenRaw = new Set();
      const rows = [];
      for (const raw of fl.lines) {
        if (!raw || seenRaw.has(raw)) continue;
        seenRaw.add(raw);
        const info = weFormatOpLabel(raw);
        const live = (info.sym === '+' || info.sym === '~') ? weFindLiveItem(base, info.cat, info.title) : null;
        const snip = info.body ? info.body.replace(/\s+/g, ' ').slice(0, 54) + (info.body.length > 54 ? '…' : '') : '';
        const acts = live
          ? ('<div class="sjda-weacts">'
            + '<button class="sjda-mini" data-sjda-gotoitem="' + esc(live.id) + '">查看</button>'
            + '<button class="sjda-mini' + (live.lock ? ' sjda-tgl-on' : '') + '" data-sjda-welock="' + esc(live.id) + '"'
            + ' title="' + (live.lock ? '已锁定：AI 不能改或删。点一下解锁' : '锁定这一条：AI 以后不能改或删') + '">'
            + (live.lock ? '🔒 已锁' : '🔒 锁定') + '</button>'
            + '</div>')
          : '';
        rows.push('<div class="sjda-werow">'
          + '<span class="sjda-wesym sjda-wesym-' + symCls(info.sym) + '">' + esc(info.sym) + '</span>'
          + '<div class="sjda-wemain">'
          + '<div class="sjda-wetitle">' + esc(info.cat ? (info.cat + ' · ' + (info.title || '无标题')) : (info.title || info.brief)) + '</div>'
          + (snip ? '<div class="sjda-wesnip">' + esc(snip) + '</div>' : '')
          + '</div>'
          + acts
          + '</div>');
      }
      const headLeft = (fl.floor ? ('第 ' + fl.floor + ' 楼') : '最近一次')
        + (fl.at ? (' · ' + agoText(fl.at)) : '');
      const undoBtn = fl.canUndo
        ? '<button class="sjda-mini sjda-mini-danger" data-sjda-weundo="' + esc(fl.key) + '" title="撤销这一楼 AI 写进设定的全部改动（不影响聊天正文）">撤销本楼</button>'
        : '<span class="sjda-weflag">已手动更新基线</span>';
      return '<div class="sjda-wefloor">'
        + '<div class="sjda-wefhead"><span>' + esc(headLeft) + '</span>' + undoBtn + '</div>'
        + rows.join('')
        + '</div>';
    }).join('');
    return '<div class="sjda-injblock" data-sjda-werecent="1">'
      + '<div class="sjda-injhead">最近 AI 设定变更<span class="sjda-injmeta">近 ' + floors.length + ' 轮</span></div>'
      + '<div class="sjda-injbody">' + blocks + '</div>'
      + '</div>';
  }

  /* 解析 "cat:id" 这种键。只切第一个冒号 —— id 理论上可能带冒号。 */
  function plotKey(k) {
    const s = String(k == null ? '' : k);
    const i = s.indexOf(':');
    if (i < 0) return null;
    const cat = s.slice(0, i);
    if (cat !== 'dirs') return null;
    return { cat: cat, id: s.slice(i + 1) };
  }

  /* 保存当前表单。方向：文本或轮数变了 → 重新计时（改了方向就该从这一刻重新数）。 */
  function plotSaveForm() {
    const root = panelRoot();
    if (!root || !plotEdit) return;
    const cat = plotEdit.cat;
    const txt = String((root.querySelector('[data-sjda-plottext]') || {}).value || '').trim();
    if (!txt) { toast('warning', '写一句话再保存。'); return; }
    const on = !!(root.querySelector('[data-sjda-ploton]') || {}).checked;

    if (cat === 'dirs') {
      const catName = String((root.querySelector('[data-sjda-goalcat]') || {}).value || '').trim().slice(0, 24);
      const subName = String((root.querySelector('[data-sjda-goalsub]') || {}).value || '').trim().slice(0, 24);
      const need = Math.max(0, Math.min(99,
        parseInt((root.querySelector('[data-sjda-goalneed]') || {}).value, 10) || 0));
      const doneEl = root.querySelector('[data-sjda-goaldone]');
      const done = !!(doneEl && doneEl.checked);
      const d = readGoals();
      /* v2.2.0 / v3.2.0：类型。编辑态类型锁定 → 沿用存储里的 kind；新建默认自动判断，读单选。 */
      let kind = 'auto', target = '';
      if (plotEdit.id) {
        const old = d.list.find((x) => x.id === plotEdit.id);
        kind = old && old.kind === 'modify' ? 'modify' : (old && old.kind === 'auto' ? 'auto' : 'build');
      } else {
        const kEl = root.querySelector('[data-sjda-goalkind]:checked')
          || root.querySelector('[data-sjda-goalkind]');
        const kv = kEl ? kEl.getAttribute('data-sjda-goalkind') : '';
        kind = kv === 'modify' ? 'modify' : (kv === 'build' ? 'build' : 'auto');
      }
      if (kind !== 'build') {
        target = String((root.querySelector('[data-sjda-goaltarget]') || {}).value || '').trim().slice(0, 60);
        if (kind === 'modify' && !target) { toast('warning', '修改类方向要填「目标条目」（改哪一条）。'); return; }
      }
      if (plotEdit.id) {
        const it = d.list.find((x) => x.id === plotEdit.id);
        if (it) {
          const oldKind = it.kind === 'modify' ? 'modify' : (it.kind === 'auto' ? 'auto' : 'build');
          const oldTarget = String(it.target || '');
          const dirChanged = (it.text !== txt || String(it.cat || '') !== catName || String(it.sub || '') !== subName
            || oldKind !== kind || oldTarget !== (kind !== 'build' ? target : ''));
          it.text = txt; it.cat = catName; it.kind = kind;
          if (subName) it.sub = subName; else delete it.sub;
          it.target = (kind !== 'build') ? target : '';
          it.need = (kind === 'build') ? need : 0; it.on = on; it.done = done;
          /* v3.1.1：改了方向内容 / 分类 → 计数基线重取当前分类条数（进度重新从 0 开始）；
           * 只改条数 / 启停 → 保留原基线，已有进度不清零。自动判断 / 修改类不需要基线。 */
          if (kind !== 'build') it.base = 0;
          else if (dirChanged || typeof it.base !== 'number' || it.base < 0) it.base = goalCatCount(catName, subName);
        }
      } else {
        d.list.push({ id: newId(), kind: kind, target: (kind !== 'build') ? target : '', text: txt, cat: catName,
          sub: subName || undefined,
          need: (kind === 'build') ? need : 0,
          base: (kind === 'build') ? goalCatCount(catName, subName) : 0,
          on: on, done: done, from: aiDepth() });
      }
      writeGoals(d);
    }
    plotEdit = null;
    try { inject(); } catch (e) {}
    rerender({ top: true });
    toast('success', '已保存。');
  }

  function plotToggleItem(cat, id) {
    const d = readGoals();
    const it = d.list.find((x) => x.id === id);
    if (!it) return;
    it.on = (it.on === false);
    writeGoals(d);
    try { inject(); } catch (e) {}
    rerender();
  }

  function plotDelItem(cat, id) {
    const w = hostWin();
    const d = readGoals();
    const one = d.list.find((x) => x.id === id);
    if (!one) return;
    if (w.confirm && !w.confirm('删掉这条设定方向？\n「' + one.text + '」\n（建好的条目不会跟着删）')) return;
    d.list = d.list.filter((x) => x.id !== id);
    writeGoals(d);
    plotEdit = null;
    try { inject(); } catch (e) {}
    rerender({ top: true });
  }

  function injPageHtml() {
    const v = injectView();                        // 与真正注入**同源**（v2.6.1）
    const ab = v.base;
    const abBody = injectBody(ab);                 // v6.5.0：正文只生成一次（预览 / 视角同源判断共用）
    const body = macroResolve(injectFullText(v, abBody));
    const nInj = countRenderItems(ab);
    let nConst = 0, nTrig = 0;
    for (const c of (ab.cats || [])) for (const it of (c.items || [])) {
      if (it.rel) continue;                                   // 关系不是独立条目
      if (Array.isArray(it.trigger) && it.trigger.length) nTrig++; else nConst++;
    }
    const sz = sizeReport(ab, readBase());
    const maxCat = sz.cats.length ? sz.cats[0].chars : 0;
    const distRows = sz.cats.map((x) => {
      const pct = maxCat ? Math.max(4, Math.round(x.chars / maxCat * 100)) : 0;
      return '<div class="sjda-distrow">'
        + '<span class="sjda-distname">' + esc(x.name) + '</span>'
        + '<span class="sjda-distbar"><i style="width:' + pct + '%"></i></span>'
        + '<span class="sjda-distnum">' + x.chars + ' 字' + (sz.sumCats ? ' · ' + Math.round(x.chars / sz.sumCats * 100) + '%' : '') + '</span>'
        + '</div>';
    }).join('');

    const relTotal = relItems(readBase()).length;   // 全部关系条数
    const szTip = sz.total > SIZE_WARN
      ? '<div class="sjda-injtip sjda-injtip-warn">总字数 ' + sz.total + '，超过建议上限 ' + SIZE_WARN + ' —— 偏大的多是常驻条目，建议给只在特定情境才相关的加触发词。</div>'
      : '<div class="sjda-injtip">总字数 ' + sz.total + '，在建议上限 ' + SIZE_WARN + ' 以内。</div>';

    /* 常驻大户（2026-12-04）：用户反馈"设定基本都是常驻" —— 光说总字数没用，
     * 要指出**具体是哪几条**在吃体量。只算没有触发词、且正文 ≥30 字的（太短的提醒也没意义）。 */
    const bigConst = [];
    for (const c of (readBase().cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || it.rel || !isItemOn(it)) continue;
        if (isPlayerItem(it) && !isGodMode()) continue;
        if (Array.isArray(it.trigger) && it.trigger.length) continue;
        const n = fieldsText(it, c.name, it.sub, PLAN_FIELD_KEYS).length;
        if (n >= 30) bigConst.push({ id: String(it.id || ''), t: String(it.title || '（无标题）'), n: n });
      }
    }
    bigConst.sort((a, b) => b.n - a.n);
    const topConst = bigConst.slice(0, 3);
    /* v2.1.0（U3）：大户名字做成直达按钮 —— 原提示只说"去条目里填"，用户还得自己翻分类找。 */
    const constTip = topConst.length
      ? '<div class="sjda-injtip">常驻大户：'
        + topConst.map((x) => '<button class="sjda-mini" data-sjda-gotoitem="' + esc(x.id) + '">' + esc(x.t) + '</button>（' + x.n + ' 字）').join('、')
        + ' —— 点名字直达条目，给它填「触发词」，就能把它从每轮注入里省掉。</div>'
      : '';

    /* 命中记录：与注入同一套口径（readHits 存的就是"第几楼提到"）。 */
    const fullBase = readBase();
    const hits = readHits();
    const len = chatLen();
    const sceneWokeIds = activeSceneWakeIds(fullBase);
    const sceneWokeSet = {};
    for (const id of sceneWokeIds) sceneWokeSet[id] = 1;
    const hitIdSet = {};
    const hitRows = [];
    for (const c of (ab.cats || [])) for (const it of (c.items || [])) {
      const at = (hits && typeof hits[it.id] === 'number') ? hits[it.id] : null;
      if (at != null && isEntryActive(it, hits, len)) {
        const sticky = (it.sticky != null) ? it.sticky : 1;
        const left = Math.max(0, sticky - (len - 1 - at));
        const inScene = !!sceneWokeSet[it.id];
        hitIdSet[it.id] = 1;
        hitRows.push('<div class="sjda-kv"><span class="sjda-k">' + esc(String(it.title || '（无标题）'))
          + (inScene ? ' <span class="sjda-scenebadge">场景在场</span>' : '') + '</span>'
          + '<span class="sjda-v">第 ' + (at + 1) + ' 楼 · 粘性剩 ' + left + ' 轮'
          + (it.rel ? ' · 关系' : '') + '</span></div>');
      }
    }
    /* v6.13.0：仅列出未靠触发命中、纯粹由场景自动唤醒的条目（不占 20 触发配额，不写 hits） */
    const sceneWokeRows = [];
    for (const id of sceneWokeIds) {
      if (hitIdSet[id]) continue;
      const oi = findItemById(fullBase, id);
      if (!oi || !oi.item || !isItemOn(oi.item)) continue;
      const kindLbl = oi.cat === '地理环境' ? '当前地点' : '在场人物';
      sceneWokeRows.push('<div class="sjda-kv"><span class="sjda-k">' + esc(String(oi.item.title || '（无标题）'))
        + ' <span class="sjda-scenebadge">场景在场</span></span>'
        + '<span class="sjda-v">' + kindLbl + ' · 不占触发配额</span></div>');
    }
    const hitHtml = (sceneWokeRows.length || hitRows.length)
      ? (sceneWokeRows.join('') + hitRows.join(''))
      : '<div class="sjda-injtip">本轮没有靠触发词命中的条目（常驻条目不需要命中）。</div>';

    /* v6.1.1 / v6.12.0：剧情块（当前场景 / 前情总览 / 分卷 / 事件）不在条目里、也不进体量分布，单独标出来让作者看得到 */
    const storyInj = storyInjectText(readBase());
    const storySel = storySelectChronicle(readStory());
    const storyMetaBits = [];
    if (storySel.counts.l2) storyMetaBits.push('总览 ' + storySel.counts.l2);
    if (storySel.counts.l1) storyMetaBits.push('分卷 ' + storySel.counts.l1);
    if (storySel.counts.ev) storyMetaBits.push('事件 ' + storySel.counts.ev);
    const storyMetaLabel = '场景 / 纪事' + (storyMetaBits.length ? ('（' + storyMetaBits.join(' · ') + '）') : '') + ' · ' + storyInj.length + ' 字';
    const planInj = planContextText(readBase());
    const planInjBlock = '<div class="sjda-injblock" data-sjda-injplan="1"><div class="sjda-injhead">人物长期规划<span class="sjda-injmeta">' + (planInj ? (planInj.trim().length + ' 字 · 仅在场') : '无') + '</span></div>'
      + '<div class="sjda-injbody">' + (planInj
        ? '<div class="sjda-injtip">只取自「当前场景 · 在场」的人物 / 玩家：<b>不在场不注入，动物不加</b>；软背景（可忽略），不要求本轮推进，并附时间线护栏（不得让角色凭空出现、切场或跳过时间）。当前拼出来的内容：</div><pre class="sjda-injtext sjda-injstorytext">' + esc(planInj.trim()) + '</pre>'
        : '<div class="sjda-injtip">当前在场人物没有填写「长期规划 / 规划进展」，本轮不注入。</div>') + '</div></div>';
    const storyBlock = storyInj
      ? '<div class="sjda-injblock" data-sjda-injstory="1"><div class="sjda-injhead">剧情注入<span class="sjda-injmeta">' + esc(storyMetaLabel) + '</span></div>'
        + '<div class="sjda-injbody"><div class="sjda-injtip">当前场景 / 前情总览 / 分卷总结 / 事件会拼进注入原文 <b>&lt;world_auto&gt;</b> 顶部的 <b>【当前场景】</b> / <b>【剧情纪事】</b>（在【玩家】之后、分类条目之前）；<b>不占 20 触发 / 7 跟随配额，也不计入上方「N 条」的条目数</b>，字数计入总字数。当前拼出来的内容：</div>'
        + '<pre class="sjda-injtext sjda-injstorytext">' + esc(storyInj) + '</pre></div></div>'
      : '<div class="sjda-injblock" data-sjda-injstory="1"><div class="sjda-injhead">剧情注入<span class="sjda-injmeta">无</span></div>'
        + '<div class="sjda-injbody"><div class="sjda-injtip">当前没有可注入的当前场景 / 大总结 / 事件流水（在「剧情」页填写，或副 API 管理员自动记录后，会以 <b>【当前场景】</b> / <b>【剧情纪事】</b> 出现在注入原文 <b>&lt;world_auto&gt;</b> 顶部）。</div></div></div>';
    /* v6.3.0：叙事视角块（玩家 / 观察 / 上帝三模式之一，附在注入最末、最靠近用户消息）
     * v6.5.0：与 injectCore 同源 —— 没有任何可注入内容（空设定 / 无下一步剧情 / 无人物长期规划）时不注入视角块 */
    const hasAnyWorld = !!(abBody || nextStoryBlock() || planInj);
    const playInj = hasAnyWorld ? playPerspectiveText() : '';
    const playInjBlock = '<div class="sjda-injblock" data-sjda-injplaymode="1"><div class="sjda-injhead">叙事视角<span class="sjda-injmeta">' + esc(PLAY_MODE_LABEL[readPlayMode()]) + ' · ' + playInj.length + ' 字</span></div>'
      + '<div class="sjda-injbody"><div class="sjda-injtip">由玩家页最顶上的「叙事视角」三选一决定（每局独立，默认玩家模式）；附在注入最末，靠近用户输入。与预设里旧的玩家主导权条目二选一，别同时开。</div>'
      + (playInj
        ? '<pre class="sjda-injtext sjda-injstorytext">' + esc(playInj) + '</pre>'
        : '<div class="sjda-formhint">当前没有任何可注入内容（空设定且无下一步剧情 / 人物长期规划），视角块本轮不注入。</div>')
      + '</div></div>';

    return weDiagCardHtml()
      + `
      <div class="sjda-injblock">
        <div class="sjda-injhead">注入原文<span class="sjda-injmeta">${nInj} 条 · ${sz.total} 字</span></div>
        ${body ? '<pre class="sjda-injtext">' + esc(body) + '</pre>' : '<div class="sjda-injbody sjda-injtip">当前没有启用的设定 —— 不会注入任何内容。</div>'}
      </div>

      <div class="sjda-injblock">
        <div class="sjda-injhead">体量分布<span class="sjda-injmeta">常驻 ${nConst} · 触发 ${nTrig}</span></div>
        <div class="sjda-injbody">
          ${distRows || '<div class="sjda-injtip">没有内容可分。</div>'}
          ${szTip}
          ${constTip}
          <div class="sjda-injtip">关系：共 ${relTotal} 条（关系随两端条目带出，不单独占块；历史被注入时连带关联目标）。</div>
        </div>
      </div>

      ${storyBlock}
      ${planInjBlock}
      ${playInjBlock}

      <div class="sjda-injblock">
        <div class="sjda-injhead">命中记录<span class="sjda-injmeta">${hitRows.length} 条</span></div>
        <div class="sjda-injbody">${hitHtml}</div>
      </div>

      <div class="sjda-footnote">这一页就是本轮真正发出去的东西，<b>没有折叠、没有下拉</b> —— 要核对就一次看全。</div>`;
  }

  /* ---------- 页 2 的顶部工具行（v1.9.0）----------
   * 模板 / 导入 / 导出 / 补齐默认分类，原来全塞在「⋯」菜单里（手机上要先点开菜单再点，
   * 两个动作、还容易点错）。它们都是**低频但对整份设定生效**的操作，摊成一行四个正合适。
   * 「补齐默认分类」写成「补齐分类」：390px 下四个按钮平分一行，六个字会被挤成两行。 */
  function curToolbarHtml() {
    return `
      <div class="sjda-toolrow">
        <button class="sjda-tool" data-sjda-tpl="1" title="设定模板：存在 ST 全局，新聊天会自动带上；本聊天的修改不会回写模板">模板</button>
        <button class="sjda-tool" data-sjda-import="1" title="从 JSON 文本 / 文件导入（版本 2；整体替换前会先存一份快照，可换回）">导入</button>
        <button class="sjda-tool" data-sjda-export="1" title="把本聊天的全部设定导出为 JSON 文本">导出</button>
        <button class="sjda-tool" data-sjda-catcfg="1" title="分类提示词与停用（本聊天）：停用的分类不注入提示词、AI 不能写；已有条目仍注入">分类</button>
        <button class="sjda-tool" data-sjda-maint="1" title="整库维护：整理 / 修复 / 简化 / 按分类重建（先预览再应用，可撤销）">维护</button>
        <button class="sjda-tool" data-sjda-restorecats="1" title="校验并恢复 8 个固定分类（不动已有分类与条目）">恢复 8 类</button>
      </div>`;
  }
  /* v6.0.0 分类配置浮层：启用开关 + 提示词（默认显示生效文本，可改写 / 恢复默认） */
  function openCatCfgSheet() {
    const cfg = readCatsCfg().cats;
    const rows = CAT_DEFS.map((def) => {
      const one = cfg[def.name] || {};
      const off = one.off === true;
      const cur = one.prompt || CAT_DEFAULT_PROMPTS[def.name] || '';
      return '<div class="sjda-catcfgrow" data-sjda-catcfgrow="' + esc(def.name) + '">'
        + '<label class="sjda-catcfghead"><input type="checkbox" data-sjda-catoff="' + esc(def.name) + '"' + (off ? ' checked' : '') + '>'
        + '<b>' + esc(def.name) + '</b><span class="sjda-formnote">停用：提示词不注入、AI 不能写这类（已有条目仍照常注入）</span></label>'
        + '<textarea class="sjda-textarea" data-sjda-catprompt="' + esc(def.name) + '" rows="3">' + esc(cur) + '</textarea>'
        + '<div class="sjda-itemrelacts"><span class="sjda-formnote"><span data-sjda-catcnt="' + esc(def.name) + '">' + cur.length + '</span> 字 · 留空 = 使用默认</span><span class="sjda-grow"></span>'
        + '<button type="button" class="sjda-mini" data-sjda-catreset="' + esc(def.name) + '">恢复默认</button></div>'
        + '</div>';
    }).join('');
    openSheet({
      title: '分类提示词与停用（本聊天）',
      body: '<div class="sjda-sheetnote" style="margin-top:0">默认提示词来自写入协议 03 里的分类段（字段键 + 该类写法）。改写保存后仅对本聊天的 AI 写入说明生效；<b>停用</b> = 该类提示词不注入、引擎挡下 AI 对该类的写入（含涉及它的关系），但已有条目仍照常注入、作者仍可手动编辑。设置属于本聊天，可随设定模板导出 / 导入。</div>'
        + rows
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-catcfgok="1">保存</button>',
    });
  }
  function catCfgCountRow(row, cat) {
    const ta = row && row.querySelector('[data-sjda-catprompt]');
    const cnt = row && row.querySelector('[data-sjda-catcnt]');
    if (ta && cnt) cnt.textContent = String(String(ta.value || '').replace(/\r\n?/g, '\n').trim().length);
  }
  function catCfgSave() {
    const sh = sheetEl(); if (!sh) return;
    const cfg = { v: 1, cats: {} };
    let nOff = 0, nPrompt = 0;
    const rows = Array.from(sh.querySelectorAll('[data-sjda-catcfgrow]'));
    for (const row of rows) {
      const cat = String(row.getAttribute('data-sjda-catcfgrow') || '');
      if (CAT_NAMES.indexOf(cat) < 0) continue;
      const offEl = row.querySelector('[data-sjda-catoff]');
      const off = !!(offEl && offEl.checked);
      const ta = row.querySelector('[data-sjda-catprompt]');
      let p = String(ta ? ta.value : '').replace(/\r\n?/g, '\n').trim().slice(0, 2000);
      const def = String(CAT_DEFAULT_PROMPTS[cat] || '').trim();
      if (!p || p === def) p = '';
      const one = {};
      if (off) { one.off = true; nOff++; }
      if (p) { one.prompt = p; nPrompt++; }
      if (one.off || one.prompt) cfg.cats[cat] = one;
    }
    writeCatsCfg(cfg);
    closeSheet();
    applyCatsRuntime();
    inject(); rerender({ top: true });
    toast('success', '分类设置已保存' + (nOff ? '（停用 ' + nOff + ' 类）' : '') + (nPrompt ? '（自定义提示词 ' + nPrompt + ' 类）' : '') + '。');
  }
