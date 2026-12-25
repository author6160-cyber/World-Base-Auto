/* ============================================================
 * 世界基底（自动）v4.0 · UI 基础工具、XSS 转义与行级 Diff
 * ------------------------------------------------------------
 * 所有视图统一使用 escapeHtml() 进行 HTML 文本与属性转义，
 * 严禁拼接未经转义的用户输入或模型输出。
 * ============================================================ */
import { DEFAULT_BUDGET_RATIOS, USER_TOKEN } from '../core/constants.js';

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function hostWin(fallbackWin = null) {
  const base = fallbackWin || (typeof window !== 'undefined' ? window : globalThis);
  try {
    if (base && base.parent && base.parent !== base && base.parent.document && base.parent.document.body) {
      return base.parent;
    }
  } catch (e) {}
  return base;
}

export function hostDoc(fallbackWin = null) {
  const w = hostWin(fallbackWin);
  if (w && w.document) return w.document;
  if (typeof document !== 'undefined') return document;
  return null;
}

export function truncate(str, maxLen = 60) {
  const s = String(str == null ? '' : str).replace(/\s+/g, ' ').trim();
  const limit = Math.max(4, Number(maxLen) || 60);
  return s.length > limit ? `${s.slice(0, limit - 1)}…` : s;
}

export function formatTimeShort(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n);
  const pad = (x) => String(x).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 轻量 LCS 行级 Diff，供待审队列与时光机高亮对照。
 */
export function diffLinesSimple(beforeText, afterText) {
  const a = String(beforeText == null ? '' : beforeText).replace(/\r\n/g, '\n').split('\n');
  const b = String(afterText == null ? '' : afterText).replace(/\r\n/g, '\n').split('\n');
  if (a.length === 1 && a[0] === '' && b.length === 1 && b[0] === '') return [];
  if (a.length === 1 && a[0] === '') return b.map((text) => ({ type: 'add', text }));
  if (b.length === 1 && b[0] === '') return a.map((text) => ({ type: 'del', text }));

  // 对超长文本做安全截断，防 O(n*m) 卡顿
  const MAX = 160;
  const la = a.slice(0, MAX);
  const lb = b.slice(0, MAX);
  const n = la.length;
  const m = lb.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (la[i] === lb[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (la[i] === lb[j]) {
      out.push({ type: 'same', text: la[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'del', text: la[i] });
      i += 1;
    } else {
      out.push({ type: 'add', text: lb[j] });
      j += 1;
    }
  }
  while (i < n) {
    out.push({ type: 'del', text: la[i] });
    i += 1;
  }
  while (j < m) {
    out.push({ type: 'add', text: lb[j] });
    j += 1;
  }
  if (a.length > MAX || b.length > MAX) {
    out.push({ type: 'same', text: '…（后续超长行已省略）' });
  }
  return out;
}

export function renderDiffHtml(beforeText, afterText) {
  const lines = diffLinesSimple(beforeText, afterText);
  if (!lines.length) return '<div class="wb4-empty-inline">（无文本差异）</div>';
  return `<div class="wb4-diff">${lines
    .map((line) => {
      const sign = line.type === 'add' ? '+' : (line.type === 'del' ? '-' : ' ');
      return `<div class="wb4-diff-line wb4-diff-${line.type}"><span class="wb4-diff-sign">${sign}</span><span class="wb4-diff-text">${escapeHtml(line.text)}</span></div>`;
    })
    .join('')}</div>`;
}

export function createDefaultUiPrefs() {
  return {
    theme: 'dark', // 'dark' | 'light' | 'auto'
    mainApiAutoEdit: true,
    hideWorldEdit: true,
    showHudBall: true,
    showFloorCapsules: false,
    floorCapsuleMode: 'off',
    hudBallPos: { right: 18, bottom: 88 },
    budgetPreset: 'balanced', // 'compact' | 'balanced' | 'deep' | 'custom'
    budgetCustomTokens: 4000,
    budgetRatios: { ...DEFAULT_BUDGET_RATIOS },
  };
}

export function normalizeUiPrefs(raw) {
  const def = createDefaultUiPrefs();
  if (!raw || typeof raw !== 'object') return def;
  const theme = ['dark', 'light', 'auto'].includes(raw.theme) ? raw.theme : def.theme;
  const mainApiAutoEdit = raw.mainApiAutoEdit !== false;
  const hideWorldEdit = raw.hideWorldEdit !== false;
  const floorCapsuleMode = ['issues', 'all', 'off'].includes(raw.floorCapsuleMode)
    ? raw.floorCapsuleMode
    : (raw.showFloorCapsules === true ? 'issues' : 'off');
  const budgetPreset = ['compact', 'balanced', 'deep', 'custom'].includes(raw.budgetPreset)
    ? raw.budgetPreset
    : def.budgetPreset;
  const budgetCustomTokens = Number.isFinite(Number(raw.budgetCustomTokens))
    ? Math.max(500, Math.min(32000, Math.floor(Number(raw.budgetCustomTokens))))
    : def.budgetCustomTokens;
  const pos = raw.hudBallPos && typeof raw.hudBallPos === 'object' ? raw.hudBallPos : {};
  const ratiosIn = raw.budgetRatios && typeof raw.budgetRatios === 'object' ? raw.budgetRatios : {};
  const ratios = {
    archive: Number.isFinite(Number(ratiosIn.archive)) ? Math.max(0, Number(ratiosIn.archive)) : DEFAULT_BUDGET_RATIOS.archive,
    chronicle: Number.isFinite(Number(ratiosIn.chronicle)) ? Math.max(0, Number(ratiosIn.chronicle)) : DEFAULT_BUDGET_RATIOS.chronicle,
    threads: Number.isFinite(Number(ratiosIn.threads)) ? Math.max(0, Number(ratiosIn.threads)) : DEFAULT_BUDGET_RATIOS.threads,
    index: Number.isFinite(Number(ratiosIn.index)) ? Math.max(0, Number(ratiosIn.index)) : DEFAULT_BUDGET_RATIOS.index,
  };
  return {
    theme,
    mainApiAutoEdit,
    hideWorldEdit,
    showHudBall: raw.showHudBall !== false,
    showFloorCapsules: floorCapsuleMode !== 'off',
    floorCapsuleMode,
    hudBallPos: {
      right: Number.isFinite(Number(pos.right)) ? Math.max(8, Math.floor(Number(pos.right))) : def.hudBallPos.right,
      bottom: Number.isFinite(Number(pos.bottom)) ? Math.max(12, Math.floor(Number(pos.bottom))) : def.hudBallPos.bottom,
    },
    budgetPreset,
    budgetCustomTokens,
    budgetRatios: ratios,
  };
}

export function resolveEffectiveTheme(themePref, win = null) {
  if (themePref === 'light' || themePref === 'dark') return themePref;
  const w = hostWin(win);
  try {
    if (w && typeof w.matchMedia === 'function') {
      return w.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
  } catch (e) {}
  return 'dark';
}

export const USER_LABEL = '玩家本人';
export const USER_OPTION_LABEL = '玩家本人（我）';

export function formatParticipantName(state, idOrName) {
  const s = String(idOrName == null ? '' : idOrName).trim();
  if (!s) return '';
  if (s === USER_TOKEN) return USER_LABEL;
  const ent = state && state.entities && state.entities[s];
  return (ent && ent.name) || s;
}

export function formatKnownByList(state, knownBy = []) {
  const arr = Array.isArray(knownBy) ? knownBy : [];
  return arr.map((x) => formatParticipantName(state, x)).filter(Boolean);
}

const USER_ALIASES_LOWER = new Set(['玩家', '玩家本人', '玩家本人（我）', '我', USER_TOKEN.toLowerCase()]);

export function normalizeKnownByToken(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (USER_ALIASES_LOWER.has(s.toLowerCase())) return USER_TOKEN;
  return s;
}

export function parseKnownByInput(checkedIds = [], extraCsv = '') {
  const extra = String(extraCsv || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
  const rawList = [...(Array.isArray(checkedIds) ? checkedIds : []), ...extra];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    const tok = normalizeKnownByToken(item);
    if (!tok) continue;
    const key = tok.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tok);
  }
  return out;
}

export const CHAR_REL_PRESETS = Object.freeze([
  Object.freeze({ label: '朋友', ab: '朋友', ba: '朋友', group: '社会' }),
  Object.freeze({ label: '恋人', ab: '恋人', ba: '恋人', group: '社会' }),
  Object.freeze({ label: '师徒', ab: '徒弟', ba: '师父', group: '组织' }),
  Object.freeze({ label: '亲属', ab: '亲属', ba: '亲属', group: '亲属' }),
  Object.freeze({ label: '宿敌', ab: '宿敌', ba: '宿敌', group: '社会' }),
  Object.freeze({ label: '上下级', ab: '下属', ba: '上级', group: '组织' }),
  Object.freeze({ label: '伙伴/宠物', ab: '伙伴', ba: '主人', group: '社会' }),
]);

export const FACTION_REL_PRESETS = Object.freeze([
  Object.freeze({ label: '成员', ab: '成员', ba: '所属势力', group: '归属' }),
  Object.freeze({ label: '首领', ab: '首领', ba: '统领', group: '归属' }),
  Object.freeze({ label: '盟友', ab: '盟友', ba: '盟友', group: '组织' }),
  Object.freeze({ label: '敌对', ab: '敌对', ba: '敌对', group: '组织' }),
  Object.freeze({ label: '下属机构', ab: '下属', ba: '上级', group: '组织' }),
]);

export const ITEM_OWNER_PRESETS = Object.freeze(['持有', '佩剑', '贴身信物', '镇派之宝', '秘密收藏']);

export function formatRelationPerspective(rel, selfId) {
  if (!rel || typeof rel !== 'object') {
    return { otherId: '', otherRole: '', selfRole: '', summary: '' };
  }
  const isFrom = rel.fromId === selfId;
  const otherId = isFrom ? rel.toId : rel.fromId;
  const selfRole = String(isFrom ? (rel.labelAB || '') : (rel.labelBA || '')).trim();
  const otherRole = String(isFrom ? (rel.labelBA || '') : (rel.labelAB || '')).trim();

  let summary = '';
  if (otherRole && selfRole) {
    summary = otherRole === selfRole ? otherRole : `${otherRole} · 本方：${selfRole}`;
  } else if (otherRole) {
    summary = otherRole;
  } else if (selfRole) {
    summary = `本方是其${selfRole}`;
  }
  return { otherId, otherRole, selfRole, summary };
}
