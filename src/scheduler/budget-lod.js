/* ============================================================
 * 世界基底（自动）v4.0 · LOD 预算分配器与发前精筛融合
 * ------------------------------------------------------------
 * 根治 v3.2.0「多传 / 漏传」：
 *   1. 三档预设（2k / 4k / 6k Token）+ 四大分区配比（55/20/15/10）；
 *   2. 严格硬预算：超限自动按 L2 → L1 → L0 优雅降级而非粗暴丢弃；
 *   3. 两遍分配（空闲溢出借用）：未用满的编年史/线索配额流转给高分刚需实体；
 *   4. 发前精筛结果融合时严禁丢弃 pinned / inScene 核心实体。
 * ============================================================ */
import { BUDGET_PRESETS, DEFAULT_BUDGET_RATIOS } from '../core/constants.js';
import {
  formatChronicleChapter,
  formatChronicleEvent,
  formatEntityL0,
  formatEntityL1,
  formatEntityL2,
  formatGoalHint,
  formatThreadLine,
} from './renderer.js';

const LOD_RANK = { L2: 2, L1: 1, L0: 0 };

export function estimateTokens(text) {
  const s = String(text == null ? '' : text);
  if (!s) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(cjk * 0.7 + other / 3.8);
}

export function resolveBudgetConfig(budgetOpts = {}) {
  const opts = budgetOpts && typeof budgetOpts === 'object' ? budgetOpts : {};
  const presetObj = BUDGET_PRESETS[opts.preset] || BUDGET_PRESETS.balanced;
  const rawTotal = Number(opts.totalTokens);
  const totalTokens = Number.isFinite(rawTotal)
    ? Math.max(500, Math.min(32000, Math.floor(rawTotal)))
    : presetObj.totalTokens;

  const merged = {
    archive: Number(opts.ratios && opts.ratios.archive != null ? opts.ratios.archive : DEFAULT_BUDGET_RATIOS.archive),
    chronicle: Number(opts.ratios && opts.ratios.chronicle != null ? opts.ratios.chronicle : DEFAULT_BUDGET_RATIOS.chronicle),
    threads: Number(opts.ratios && opts.ratios.threads != null ? opts.ratios.threads : DEFAULT_BUDGET_RATIOS.threads),
    index: Number(opts.ratios && opts.ratios.index != null ? opts.ratios.index : DEFAULT_BUDGET_RATIOS.index),
  };
  for (const k of Object.keys(merged)) {
    if (!Number.isFinite(merged[k]) || merged[k] < 0) merged[k] = 0;
  }
  const sum = merged.archive + merged.chronicle + merged.threads + merged.index;
  const ratios = sum > 0
    ? {
        archive: merged.archive / sum,
        chronicle: merged.chronicle / sum,
        threads: merged.threads / sum,
        index: merged.index / sum,
      }
    : { ...DEFAULT_BUDGET_RATIOS };

  return {
    preset: presetObj.id,
    totalTokens,
    ratios,
  };
}

function findEntryByIdOrName(clonedMap, idOrName) {
  const key = String(idOrName || '').trim();
  if (!key) return null;
  if (clonedMap.has(key)) return clonedMap.get(key);
  const lower = key.toLowerCase();
  for (const entry of clonedMap.values()) {
    if (String(entry.name || '').toLowerCase() === lower) return entry;
  }
  return null;
}

/**
 * 融合发前精筛（Mode B）返回值；硬性安全规则：drop 绝不能丢弃 pinned 或 inScene 实体。
 */
export function mergeSelectorOverrides(scoresMap, selectorResult) {
  const cloned = new Map();
  for (const [id, entry] of scoresMap.entries()) {
    cloned.set(id, {
      ...entry,
      breakdown: { ...entry.breakdown },
      matchedTerms: [...(entry.matchedTerms || [])],
    });
  }
  if (!selectorResult || typeof selectorResult !== 'object') return cloned;

  const l2Set = new Set(Array.isArray(selectorResult.l2) ? selectorResult.l2 : []);
  const l1Set = new Set(Array.isArray(selectorResult.l1) ? selectorResult.l1 : []);
  const dropSet = new Set(Array.isArray(selectorResult.drop) ? selectorResult.drop : []);

  for (const raw of dropSet) {
    const entry = findEntryByIdOrName(cloned, raw);
    if (!entry) continue;
    if (entry.pinned || entry.inScene) continue; // 硬保护：禁止精筛丢弃钉选或在场核心
    entry.droppedBySelector = true;
  }

  for (const raw of l1Set) {
    const entry = findEntryByIdOrName(cloned, raw);
    if (!entry) continue;
    entry.droppedBySelector = false;
    entry.selectorBoost = Math.max(entry.selectorBoost || 0, 80);
    entry.total = Number((entry.total + 80).toFixed(2));
    if (!entry.pinned && !entry.inScene && LOD_RANK[entry.targetLod] < LOD_RANK.L1) {
      entry.targetLod = 'L1';
    }
  }

  for (const raw of l2Set) {
    const entry = findEntryByIdOrName(cloned, raw);
    if (!entry) continue;
    entry.droppedBySelector = false;
    entry.selectorBoost = 200;
    entry.total = Number((entry.total + 200).toFixed(2));
    entry.targetLod = 'L2';
  }

  return cloned;
}

function lodChainFor(targetLod) {
  if (targetLod === 'L2') return ['L2', 'L1', 'L0'];
  if (targetLod === 'L1') return ['L1', 'L0'];
  return ['L0'];
}

export function allocateLodBudget(
  state,
  scoredEntitiesMap,
  scoredChronicle = { events: [], chapters: [] },
  scoredThreads = [],
  budgetOpts = {},
  renderFns = null
) {
  const cfg = resolveBudgetConfig(budgetOpts);
  const fns = {
    renderEntity: (ent, lod) => {
      if (lod === 'L2') return formatEntityL2(state, ent);
      if (lod === 'L1') return formatEntityL1(state, ent);
      return formatEntityL0(state, ent);
    },
    renderEvent: (ev) => formatChronicleEvent(state, ev),
    renderChapter: (ch) => formatChronicleChapter(ch),
    renderThread: (th) => formatThreadLine(state, th),
    renderGoal: (g) => formatGoalHint(g),
    sceneTokens: 0,
    rulesTokens: 0,
    ...(renderFns || {}),
  };

  const totalBudget = cfg.totalTokens;
  const reservedTokens = Math.min(
    Math.floor(totalBudget * 0.35),
    Math.max(0, (Number(fns.sceneTokens) || 0) + (Number(fns.rulesTokens) || 0))
  );
  const pool = Math.max(0, totalBudget - reservedTokens);

  const limits = {
    archive: Math.floor(pool * cfg.ratios.archive),
    chronicle: Math.floor(pool * cfg.ratios.chronicle),
    threads: Math.floor(pool * cfg.ratios.threads),
    index: Math.floor(pool * cfg.ratios.index),
  };

  const used = {
    reserved: reservedTokens,
    archive: 0,
    chronicle: 0,
    threads: 0,
    index: 0,
  };

  const selectedEntities = { L2: [], L1: [], L0: [] };
  const selectedChapters = [];
  const selectedEvents = [];
  const selectedThreads = [];
  const selectedGoals = [];
  const decisions = [];

  // 1. Chronicle 分区（先章节摘要，再近期明细）
  const chapterById = new Map(((state.chronicle && state.chronicle.chapters) || []).map((c) => [c.id, c]));
  const eventById = new Map(((state.chronicle && state.chronicle.events) || []).map((e) => [e.id, e]));
  const skippedChapters = [];
  const skippedEvents = [];

  for (const sc of scoredChronicle.chapters || []) {
    const ch = chapterById.get(sc.id);
    if (!ch) continue;
    const cost = estimateTokens(fns.renderChapter(ch));
    if (used.chronicle + cost <= limits.chronicle) {
      used.chronicle += cost;
      selectedChapters.push(ch);
    } else {
      skippedChapters.push({ ch, cost });
    }
  }
  for (const sc of scoredChronicle.events || []) {
    const ev = eventById.get(sc.id);
    if (!ev) continue;
    const cost = estimateTokens(fns.renderEvent(ev));
    if (used.chronicle + cost <= limits.chronicle) {
      used.chronicle += cost;
      selectedEvents.push(ev);
    } else {
      skippedEvents.push({ ev, cost });
    }
  }

  // 2. Threads & Goals 分区
  const activeGoals = Object.values((state && state.goals) || {}).filter((g) => g && g.on && !g.done);
  const skippedGoals = [];
  for (const g of activeGoals) {
    const cost = estimateTokens(fns.renderGoal(g));
    if (used.threads + cost <= limits.threads) {
      used.threads += cost;
      selectedGoals.push(g);
    } else {
      skippedGoals.push({ g, cost });
    }
  }
  const skippedThreads = [];
  for (const st of scoredThreads || []) {
    const th = state.threads && state.threads[st.id];
    if (!th) continue;
    const cost = estimateTokens(fns.renderThread(th));
    if (used.threads + cost <= limits.threads) {
      used.threads += cost;
      selectedThreads.push(th);
    } else {
      skippedThreads.push({ th, cost });
    }
  }

  // 3. Archive 分区（P0 pinned / inScene 优先，其余按得分降序 + 优雅降级）
  const entries = Array.from(scoredEntitiesMap.values()).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.inScene !== b.inScene) return a.inScene ? -1 : 1;
    if (b.total !== a.total) return b.total - a.total;
    return String(a.entityId).localeCompare(String(b.entityId));
  });

  const decisionById = new Map();
  const l0Candidates = [];
  const upgradeCandidates = [];

  for (const entry of entries) {
    const ent = state.entities && state.entities[entry.entityId];
    if (!ent) continue;

    if (entry.droppedBySelector) {
      const rec = {
        entityId: ent.id,
        name: ent.name,
        score: entry.total,
        targetLod: entry.targetLod,
        finalLod: 'dropped',
        tokens: 0,
        reason: 'selector_drop',
        breakdown: { ...entry.breakdown },
        matchedTerms: [...(entry.matchedTerms || [])],
      };
      decisions.push(rec);
      decisionById.set(ent.id, rec);
      continue;
    }

    const chain = lodChainFor(entry.targetLod);
    const costs = {
      L2: estimateTokens(fns.renderEntity(ent, 'L2')),
      L1: estimateTokens(fns.renderEntity(ent, 'L1')),
      L0: estimateTokens(fns.renderEntity(ent, 'L0')),
    };

    let placed = false;
    for (const lod of chain) {
      if (lod === 'L0') break;
      if (used.archive + costs[lod] <= limits.archive) {
        used.archive += costs[lod];
        selectedEntities[lod].push(ent);
        const downgraded = LOD_RANK[lod] < LOD_RANK[entry.targetLod];
        const rec = {
          entityId: ent.id,
          name: ent.name,
          score: entry.total,
          targetLod: entry.targetLod,
          finalLod: lod,
          tokens: costs[lod],
          reason: downgraded
            ? `downgraded_${entry.targetLod}_to_${lod}`
            : (entry.pinned ? 'pinned' : (entry.inScene ? 'in_scene' : (entry.breakdown && entry.breakdown.protagonist > 0 ? 'protagonist' : 'budget_fit'))),
          breakdown: { ...entry.breakdown },
          matchedTerms: [...(entry.matchedTerms || [])],
        };
        decisions.push(rec);
        decisionById.set(ent.id, rec);
        if (downgraded) {
          upgradeCandidates.push({ ent, entry, currentLod: lod, costs, rec });
        }
        placed = true;
        break;
      }
    }

    if (!placed) {
      l0Candidates.push({ ent, entry, costs });
    }
  }

  // 4. Index 分区（装入 L0 候选）
  const droppedL0 = [];
  for (const cand of l0Candidates) {
    if (used.index + cand.costs.L0 <= limits.index) {
      used.index += cand.costs.L0;
      selectedEntities.L0.push(cand.ent);
      const downgraded = LOD_RANK.L0 < LOD_RANK[cand.entry.targetLod];
      const rec = {
        entityId: cand.ent.id,
        name: cand.ent.name,
        score: cand.entry.total,
        targetLod: cand.entry.targetLod,
        finalLod: 'L0',
        tokens: cand.costs.L0,
        reason: downgraded ? `downgraded_${cand.entry.targetLod}_to_L0` : 'index_fit',
        breakdown: { ...cand.entry.breakdown },
        matchedTerms: [...(cand.entry.matchedTerms || [])],
      };
      decisions.push(rec);
      decisionById.set(cand.ent.id, rec);
      if (downgraded) {
        upgradeCandidates.push({ ent: cand.ent, entry: cand.entry, currentLod: 'L0', costs: cand.costs, rec });
      }
    } else {
      droppedL0.push(cand);
    }
  }

  // 5. Pass 2：空闲分区溢出借用（严格维持 totalUsed <= totalBudget）
  const totalUsedNow = () => used.reserved + used.archive + used.chronicle + used.threads + used.index;
  let overflow = Math.max(0, totalBudget - totalUsedNow());

  // 5a. 先把已降级的刚需实体尽量升回目标粒度
  upgradeCandidates.sort((a, b) => {
    if (a.entry.pinned !== b.entry.pinned) return a.entry.pinned ? -1 : 1;
    if (a.entry.inScene !== b.entry.inScene) return a.entry.inScene ? -1 : 1;
    return b.entry.total - a.entry.total;
  });

  for (const up of upgradeCandidates) {
    if (overflow <= 0) break;
    const oldLod = up.currentLod;
    const oldCost = up.costs[oldLod];
    const desired = lodChainFor(up.entry.targetLod).filter((l) => LOD_RANK[l] > LOD_RANK[oldLod]);
    for (const newLod of desired) {
      const delta = up.costs[newLod] - oldCost;
      if (delta <= overflow) {
        // 从旧桶移除，记入 archive 桶（严格追踪总用量）
        selectedEntities[oldLod] = selectedEntities[oldLod].filter((e) => e.id !== up.ent.id);
        if (oldLod === 'L0') used.index -= oldCost;
        else used.archive -= oldCost;
        used.archive += up.costs[newLod];
        selectedEntities[newLod].push(up.ent);
        overflow = Math.max(0, totalBudget - totalUsedNow());
        up.currentLod = newLod;
        up.rec.finalLod = newLod;
        up.rec.tokens = up.costs[newLod];
        up.rec.reason = newLod === up.entry.targetLod ? 'overflow_restored' : `overflow_upgraded_to_${newLod}`;
        break;
      }
    }
  }

  // 5b. 再用剩余溢出空间尝试塞入原本被预算卡掉的 L0 候选
  for (const cand of droppedL0) {
    if (overflow >= cand.costs.L0) {
      used.index += cand.costs.L0;
      selectedEntities.L0.push(cand.ent);
      overflow = Math.max(0, totalBudget - totalUsedNow());
      const rec = {
        entityId: cand.ent.id,
        name: cand.ent.name,
        score: cand.entry.total,
        targetLod: cand.entry.targetLod,
        finalLod: 'L0',
        tokens: cand.costs.L0,
        reason: cand.entry.targetLod === 'L0' ? 'overflow_index_fit' : `downgraded_${cand.entry.targetLod}_to_L0_overflow`,
        breakdown: { ...cand.entry.breakdown },
        matchedTerms: [...(cand.entry.matchedTerms || [])],
      };
      decisions.push(rec);
      decisionById.set(cand.ent.id, rec);
    } else {
      const rec = {
        entityId: cand.ent.id,
        name: cand.ent.name,
        score: cand.entry.total,
        targetLod: cand.entry.targetLod,
        finalLod: 'dropped',
        tokens: 0,
        reason: 'budget_exhausted',
        breakdown: { ...cand.entry.breakdown },
        matchedTerms: [...(cand.entry.matchedTerms || [])],
      };
      decisions.push(rec);
      decisionById.set(cand.ent.id, rec);
    }
  }

  // 5c. 若仍有溢出空间，补入编年史/目标/线索
  for (const sc of skippedChapters) {
    if (overflow >= sc.cost) {
      used.chronicle += sc.cost;
      selectedChapters.push(sc.ch);
      overflow = Math.max(0, totalBudget - totalUsedNow());
    }
  }
  for (const sc of skippedEvents) {
    if (overflow >= sc.cost) {
      used.chronicle += sc.cost;
      selectedEvents.push(sc.ev);
      overflow = Math.max(0, totalBudget - totalUsedNow());
    }
  }
  for (const sg of skippedGoals) {
    if (overflow >= sg.cost) {
      used.threads += sg.cost;
      selectedGoals.push(sg.g);
      overflow = Math.max(0, totalBudget - totalUsedNow());
    }
  }
  for (const st of skippedThreads) {
    if (overflow >= st.cost) {
      used.threads += st.cost;
      selectedThreads.push(st.th);
      overflow = Math.max(0, totalBudget - totalUsedNow());
    }
  }

  // 5d. 空闲预算富余时自动升档（避免开局或低负载回合把角色压成只有名字的 L0 名片，丢失人设与关系）
  if (overflow > 0) {
    const scoreById = (id) => {
      const e = scoredEntitiesMap.get(id);
      return e ? e.total : 0;
    };
    const catRank = (ent) => {
      if (!ent) return 2;
      if (ent.catId === 'cat_rules' || ent.catId === 'cat_char') return 0;
      if (ent.catId === 'cat_faction' || ent.catId === 'cat_item') return 1;
      return 2;
    };
    const promoteL0 = selectedEntities.L0.slice().sort((a, b) => {
      const ra = catRank(a);
      const rb = catRank(b);
      if (ra !== rb) return ra - rb;
      return scoreById(b.id) - scoreById(a.id);
    });
    for (const ent of promoteL0) {
      if (overflow <= 0) break;
      const entry = scoredEntitiesMap.get(ent.id);
      if (!entry || entry.droppedBySelector) continue;
      const costL0 = estimateTokens(fns.renderEntity(ent, 'L0'));
      const costL1 = estimateTokens(fns.renderEntity(ent, 'L1'));
      const delta = costL1 - costL0;
      if (delta <= overflow) {
        selectedEntities.L0 = selectedEntities.L0.filter((e) => e.id !== ent.id);
        used.index -= costL0;
        used.archive += costL1;
        selectedEntities.L1.push(ent);
        overflow = Math.max(0, totalBudget - totalUsedNow());
        const rec = decisionById.get(ent.id);
        if (rec) {
          rec.finalLod = 'L1';
          rec.tokens = costL1;
          rec.reason = 'idle_budget_upgrade_L1';
        }
      }
    }
    const promoteL1 = selectedEntities.L1.slice().sort((a, b) => {
      const ra = catRank(a);
      const rb = catRank(b);
      if (ra !== rb) return ra - rb;
      return scoreById(b.id) - scoreById(a.id);
    });
    for (const ent of promoteL1) {
      if (overflow <= 0) break;
      const entry = scoredEntitiesMap.get(ent.id);
      if (!entry || entry.droppedBySelector) continue;
      if (catRank(ent) > 1 && entry.total <= 0 && overflow <= totalBudget * 0.25) continue;
      const costL1 = estimateTokens(fns.renderEntity(ent, 'L1'));
      const costL2 = estimateTokens(fns.renderEntity(ent, 'L2'));
      const delta = costL2 - costL1;
      if (delta <= overflow) {
        selectedEntities.L1 = selectedEntities.L1.filter((e) => e.id !== ent.id);
        used.archive += delta;
        selectedEntities.L2.push(ent);
        overflow = Math.max(0, totalBudget - totalUsedNow());
        const rec = decisionById.get(ent.id);
        if (rec) {
          rec.finalLod = 'L2';
          rec.tokens = costL2;
          rec.reason = 'idle_budget_upgrade_L2';
        }
      }
    }
  }

  let downgradedCount = 0;
  let droppedCount = 0;
  for (const d of decisions) {
    if (d.finalLod === 'dropped') droppedCount += 1;
    else if (LOD_RANK[d.finalLod] < LOD_RANK[d.targetLod]) downgradedCount += 1;
  }

  return {
    selectedEntities,
    selectedChapters,
    selectedEvents,
    selectedThreads,
    selectedGoals,
    decisions,
    stats: {
      preset: cfg.preset,
      totalBudget,
      totalUsed: totalUsedNow(),
      byBucket: { ...used },
      limits,
      downgradedCount,
      droppedCount,
    },
  };
}
