/* ============================================================
 * 世界基底（自动）v4.0 · 1~2 跳图谱扩散引擎
 * ------------------------------------------------------------
 * 从高分种子实体沿关系、活跃伏笔/线索、随身持物与所在地点扩散：
 *   - 1 跳：继承 max(parent) × 0.55，单源上限 maxHop1PerSource=5 防枢纽爆炸；
 *   - 2 跳：继承 × 0.25，总候选上限 maxHop2Total=12，且单靠 2 跳绝不抢占 L2。
 * 纯函数实现，绝不修改传入的 state 或原始 scoresMap 条目。
 * ============================================================ */
import { resolveEntityRef } from '../core/schema.js';
import { DEFAULT_SCORER_CONFIG, classifyTargetLod } from './scorer.js';

export const DEFAULT_GRAPH_CONFIG = Object.freeze({
  hop1Factor: 0.55,
  hop2Factor: 0.25,
  maxHop1PerSource: 5,
  maxHop2Total: 12,
  minSeedScore: 35,
  maxHop1CapScore: 58,
  maxHop2CapScore: 55,
});

function addEdge(adj, fromId, targetId, kind, weight, label) {
  if (!fromId || !targetId || fromId === targetId) return;
  if (!adj.has(fromId)) adj.set(fromId, []);
  const list = adj.get(fromId);
  const existing = list.find((e) => e.targetId === targetId && e.kind === kind);
  if (existing) {
    if (weight > existing.weight) existing.weight = weight;
    return;
  }
  list.push({ targetId, kind, weight, label: String(label || '') });
}

export function buildEntityAdjacency(state) {
  const adj = new Map();
  const entities = (state && state.entities) || {};

  // 1. 显式关系边（双向）
  for (const rel of Object.values((state && state.relations) || {})) {
    if (!rel || !entities[rel.fromId] || !entities[rel.toId]) continue;
    const labelAB = rel.labelAB || rel.labelBA || '关系';
    const labelBA = rel.labelBA || rel.labelAB || '关系';
    addEdge(adj, rel.fromId, rel.toId, 'relation', 1.0, labelAB);
    addEdge(adj, rel.toId, rel.fromId, 'relation', 1.0, labelBA);
  }

  // 2. 活跃伏笔/线索共现边
  for (const th of Object.values((state && state.threads) || {})) {
    if (!th || (th.status !== 'active' && th.status !== 'dormant')) continue;
    const ids = (th.relatedEntityIds || []).filter((id) => !!entities[id]);
    const w = th.status === 'active' ? 0.85 : 0.5;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        addEdge(adj, ids[i], ids[j], 'thread', w, th.title);
        addEdge(adj, ids[j], ids[i], 'thread', w, th.title);
      }
    }
  }

  // 3. 随身持物与所在地点边
  for (const ent of Object.values(entities)) {
    if (!ent || !ent.state) continue;
    if (ent.state.locationId && entities[ent.state.locationId]) {
      addEdge(adj, ent.id, ent.state.locationId, 'location', 0.9, '位于');
      addEdge(adj, ent.state.locationId, ent.id, 'location', 0.75, '在此');
    }
    for (const itemName of ent.state.inventory || []) {
      const ref = resolveEntityRef(state, itemName);
      if (ref.entity && ref.entity.id !== ent.id) {
        addEdge(adj, ent.id, ref.entity.id, 'inventory', 0.92, `持有:${itemName}`);
        addEdge(adj, ref.entity.id, ent.id, 'inventory', 0.7, `归属:${ent.name}`);
      }
    }
  }

  // 排序确定化，确保枢纽截断结果完全稳定可测
  for (const list of adj.values()) {
    list.sort((a, b) => (b.weight - a.weight) || a.targetId.localeCompare(b.targetId));
  }
  return adj;
}

export function expandGraphScores(state, scoresMap, config = {}) {
  const cfg = { ...DEFAULT_GRAPH_CONFIG, ...(config || {}) };
  const scorerCfg = { ...DEFAULT_SCORER_CONFIG, ...((config && config.scorerConfig) || {}) };

  const cloned = new Map();
  for (const [id, entry] of scoresMap.entries()) {
    cloned.set(id, {
      ...entry,
      breakdown: { ...entry.breakdown },
      matchedTerms: [...(entry.matchedTerms || [])],
    });
  }

  const adj = buildEntityAdjacency(state);
  const seeds = [];
  for (const entry of cloned.values()) {
    const baseScore = Math.min(entry.total, 150); // 防止 pinned=10000 传染爆表
    if (entry.inScene || entry.pinned || entry.total >= cfg.minSeedScore) {
      seeds.push({ id: entry.entityId, baseScore });
    }
  }
  seeds.sort((a, b) => (b.baseScore - a.baseScore) || a.id.localeCompare(b.id));

  const hop1Best = new Map(); // targetId -> { score, fromId, kind, label }
  const edges = [];

  // 第一跳扩散（每源最多 maxHop1PerSource 条，抑制枢纽爆炸）
  for (const seed of seeds) {
    const neighbors = (adj.get(seed.id) || []).filter((e) => cloned.has(e.targetId));
    let taken = 0;
    for (const edge of neighbors) {
      if (taken >= cfg.maxHop1PerSource) break;
      const contrib = Number((seed.baseScore * cfg.hop1Factor * edge.weight).toFixed(2));
      if (contrib <= 0) continue;
      const prev = hop1Best.get(edge.targetId);
      if (!prev || contrib > prev.score) {
        hop1Best.set(edge.targetId, {
          score: contrib,
          fromId: seed.id,
          kind: edge.kind,
          label: edge.label,
        });
      }
      edges.push({ hop: 1, fromId: seed.id, toId: edge.targetId, kind: edge.kind, label: edge.label, score: contrib });
      taken += 1;
    }
  }

  // 第二跳扩散（从一跳节点出发，总量受 maxHop2Total 限制）
  const seedIds = new Set(seeds.map((s) => s.id));
  const hop2Candidates = new Map();
  const sortedHop1 = Array.from(hop1Best.entries()).sort((a, b) => (b[1].score - a[1].score) || a[0].localeCompare(b[0]));

  for (const [midId, midInfo] of sortedHop1) {
    const neighbors = (adj.get(midId) || []).filter((e) => cloned.has(e.targetId) && !seedIds.has(e.targetId) && !hop1Best.has(e.targetId));
    for (const edge of neighbors) {
      const midBase = Math.max(midInfo.score, cloned.get(midId).total);
      const contrib = Number((Math.min(midBase, 120) * cfg.hop2Factor * edge.weight).toFixed(2));
      if (contrib <= 0) continue;
      const prev = hop2Candidates.get(edge.targetId);
      if (!prev || contrib > prev.score) {
        hop2Candidates.set(edge.targetId, {
          score: contrib,
          fromId: midId,
          kind: edge.kind,
          label: edge.label,
        });
      }
    }
  }

  const hop2Selected = Array.from(hop2Candidates.entries())
    .sort((a, b) => (b[1].score - a[1].score) || a[0].localeCompare(b[0]))
    .slice(0, cfg.maxHop2Total);

  for (const [targetId, info] of hop1Best.entries()) {
    const entry = cloned.get(targetId);
    if (!entry) continue;
    const preGraph =
      entry.breakdown.override +
      entry.breakdown.scene +
      (entry.breakdown.protagonist || 0) +
      entry.breakdown.mention +
      entry.breakdown.prewarm +
      entry.breakdown.decay;
    // 单靠 1 跳图谱扩散绝不越过 L2 阈值，避免不在场邻居涌入 IN_CHAT d1
    const allowedGraph = Math.max(0, Math.min(info.score, cfg.maxHop1CapScore - preGraph));
    if (allowedGraph > 0) {
      entry.breakdown.graph = Number(Math.max(entry.breakdown.graph, allowedGraph).toFixed(2));
      entry.total = Number((preGraph + entry.breakdown.graph).toFixed(2));
      entry.targetLod = classifyTargetLod(entry.total, scorerCfg, { pinned: entry.pinned, inScene: entry.inScene });
    }
  }

  for (const [targetId, info] of hop2Selected) {
    const entry = cloned.get(targetId);
    if (!entry) continue;
    const preGraph =
      entry.breakdown.override +
      entry.breakdown.scene +
      (entry.breakdown.protagonist || 0) +
      entry.breakdown.mention +
      entry.breakdown.prewarm +
      entry.breakdown.decay;
    // 单靠 2 跳弱关联绝不挤占 L2（上限 maxHop2CapScore < l2Threshold）
    const allowedGraph = Math.max(0, Math.min(info.score, cfg.maxHop2CapScore - preGraph));
    if (allowedGraph > 0) {
      entry.breakdown.graph = Number(Math.max(entry.breakdown.graph, allowedGraph).toFixed(2));
      entry.total = Number((preGraph + entry.breakdown.graph).toFixed(2));
      entry.targetLod = classifyTargetLod(entry.total, scorerCfg, { pinned: entry.pinned, inScene: entry.inScene });
      edges.push({ hop: 2, fromId: info.fromId, toId: targetId, kind: info.kind, label: info.label, score: entry.breakdown.graph });
    }
  }

  return { scoresMap: cloned, edges };
}
