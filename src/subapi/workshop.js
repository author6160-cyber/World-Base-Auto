/* ============================================================
 * 世界基底（自动）v4.0 · AI 设定工坊、编年史自动归档与开局拆解
 * ------------------------------------------------------------
 * 全部复用 primary 主力槽，支持拒答自动重试 1 次。
 * 预览函数绝不修改传入 state，经人工确认后由 commit 函数落库。
 * ============================================================ */
import { LIMITS, OP_TYPES } from '../core/constants.js';
import { applyOpToState, markManualBasis } from '../core/event-sourcing.js';
import {
  createChronicleChapter,
  deterministicId,
  isRuleCategory,
  normalizeState,
  resolveCategoryByIdOrName,
  resolveEntityRef,
  resolvePendingTargetDisplay,
} from '../core/schema.js';
import { classifyOpGovernance, extractJsonPayload, looksLikeTruncatedJson, validateSubApiExtraction } from '../core/validator.js';
import { normalizeSubApiConfig } from './client.js';
import { computeEscalatedMaxTokens } from './refusal.js';
import {
  buildArchiveChapterMessages,
  buildInitWorldMessages,
  buildWorkshopMessages,
} from './prompts.js';

function resolveDisplayName(state, idOrName) {
  const raw = String(idOrName || '').trim();
  if (!raw) return '';
  if (raw === '__USER__') return '玩家';
  if (state && state.entities && state.entities[raw]) {
    return state.entities[raw].name;
  }
  const ref = resolveEntityRef(state, raw);
  if (ref && ref.entity) return ref.entity.name;
  return raw;
}

function resolveCatDisplayName(state, catIdOrName) {
  const cat = resolveCategoryByIdOrName(state, catIdOrName);
  if (cat) return cat.name;
  return String(catIdOrName || '').trim();
}

export function normalizeWorkshopOps(state, rawOps = [], existingRejected = [], opts = {}) {
  const ops = [];
  const rejectedOps = Array.isArray(existingRejected) ? existingRejected.slice() : [];
  const rawList = Array.isArray(rawOps) ? rawOps : [];
  const instr = String((opts && opts.instruction) || '').trim();
  const isAdditiveInstr = /(?:增加|添加|补充|新增|赋予|加上|加一个|加一条|加个|获得)/.test(instr)
    && !/(?:重写|替换|覆盖|改写全部|推翻|清空|重构)/.test(instr);
  const asksForRule = /(?:世界规则|规则|法则|定律|铁律|世界观)/.test(instr);

  const createdEntities = new Map(); // nameLower -> resolvedCatId
  let hasCharPatch = false;

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.op === OP_TYPES.ENTITY_CREATE && raw.name) {
      const cat = resolveCategoryByIdOrName(state, raw.catId || raw.cat || '其他');
      createdEntities.set(String(raw.name).trim().toLowerCase(), cat ? cat.id : 'cat_other');
    } else if (raw.op === OP_TYPES.ENTITY_PATCH_CANON || raw.op === OP_TYPES.ENTITY_PATCH_STATE) {
      const ref = resolveEntityRef(state, raw.target);
      if (ref && ref.entity && ref.entity.catId === 'cat_char') {
        hasCharPatch = true;
      }
    }
  }

  const resolveEndpointCatId = (idOrName) => {
    const key = String(idOrName || '').trim();
    if (!key) return null;
    if (key === '__USER__') return 'cat_char';
    const ref = resolveEntityRef(state, key);
    if (ref && ref.entity) return ref.entity.catId || 'cat_other';
    const createdCat = createdEntities.get(key.toLowerCase());
    if (createdCat) return createdCat;
    return null;
  };

  // 先处理实体创建/过滤（使被过滤掉的多余世界规则同步从 createdEntities 中移除）
  const skippedCreateIndices = new Set();
  for (let i = 0; i < rawList.length; i++) {
    const orig = rawList[i];
    if (!orig || typeof orig !== 'object' || orig.op !== OP_TYPES.ENTITY_CREATE) continue;
    const cat = resolveCategoryByIdOrName(state, orig.catId || orig.cat || '其他');
    const isRule = !!(cat && isRuleCategory(state, cat.id));
    if (isRule && !asksForRule && hasCharPatch) {
      skippedCreateIndices.add(i);
      if (orig.name) createdEntities.delete(String(orig.name).trim().toLowerCase());
      rejectedOps.push({
        index: i,
        raw: orig,
        error: '角色的个人能力/设定已写入角色条目，自动过滤多余的「世界规则」条目',
      });
    }
  }

  const canResolve = (idOrName) => {
    const key = String(idOrName || '').trim();
    if (!key) return false;
    if (key === '__USER__') return true;
    if (createdEntities.has(key.toLowerCase())) return true;
    const ref = resolveEntityRef(state, key);
    return !!(ref && ref.entity) || (ref && ref.status === 'ambiguous');
  };

  for (let i = 0; i < rawList.length; i++) {
    if (skippedCreateIndices.has(i)) continue;
    const orig = rawList[i];
    if (!orig || typeof orig !== 'object') continue;
    const op = { ...orig };

    if (op.op === OP_TYPES.ENTITY_PATCH_CANON) {
      const ref = resolveEntityRef(state, op.target);
      const ent = ref && ref.entity;
      if (!ent && !(ref && ref.status === 'ambiguous') && !createdEntities.has(String(op.target || '').trim().toLowerCase())) {
        rejectedOps.push({ index: i, raw: orig, error: `未找到目标条目「${op.target}」` });
        continue;
      }
      if (ent) {
        const oldSummary = String((ent.canon && ent.canon.summary) || '').trim();
        if (oldSummary) {
          // 模型同时给出 canonSummary 与 canonAppend 时，优先保留 canonAppend，避免覆盖清空原有人设
          if (op.canonSummary && op.canonAppend) {
            delete op.canonSummary;
          } else if (op.canonSummary && !op.canonAppend && isAdditiveInstr && !String(op.canonSummary).includes(oldSummary)) {
            op.canonAppend = op.canonSummary;
            delete op.canonSummary;
          }
        }
        if (ent.name) op.target = ent.id;
      }
    } else if (op.op === OP_TYPES.ENTITY_PATCH_STATE || op.op === OP_TYPES.ALIAS_ADD || op.op === OP_TYPES.ENTITY_DELETE) {
      const ref = resolveEntityRef(state, op.target);
      const ent = ref && ref.entity;
      if (!ent && !(ref && ref.status === 'ambiguous') && !createdEntities.has(String(op.target || '').trim().toLowerCase())) {
        rejectedOps.push({ index: i, raw: orig, error: `未找到目标条目「${op.target}」` });
        continue;
      }
      if (ent && ent.name) {
        op.target = ent.id;
      }
    } else if (op.op === OP_TYPES.RELATION_UPSERT || op.op === OP_TYPES.RELATION_DELETE) {
      if (op.op === OP_TYPES.RELATION_UPSERT || (op.from && op.to)) {
        if (!canResolve(op.from) || !canResolve(op.to)) {
          const fromLabel = resolveDisplayName(state, op.from);
          const toLabel = resolveDisplayName(state, op.to);
          rejectedOps.push({ index: i, raw: orig, error: `关系端点不存在：${fromLabel} ↔ ${toLabel}` });
          continue;
        }
        const fromRef = resolveEntityRef(state, op.from);
        const toRef = resolveEntityRef(state, op.to);
        if (fromRef && fromRef.entity && toRef && toRef.entity && fromRef.entity.id === toRef.entity.id) {
          rejectedOps.push({ index: i, raw: orig, error: `关系两端不能为同一条目：${fromRef.entity.name}` });
          continue;
        }
        if (op.op === OP_TYPES.RELATION_UPSERT) {
          const fromCatId = resolveEndpointCatId(op.from);
          const toCatId = resolveEndpointCatId(op.to);
          const isDisallowedCat = (cid) => cid === 'cat_rules' || cid === 'cat_history' || (cid && isRuleCategory(state, cid));
          if (isDisallowedCat(fromCatId) || isDisallowedCat(toCatId)) {
            rejectedOps.push({ index: i, raw: orig, error: '世界规则/历史条目不应建立关系连线' });
            continue;
          }
        }
      }
    }

    ops.push(op);
  }

  return { ops, rejectedOps };
}

export function formatWorkshopOpPreview(state, op, governance = null) {
  if (!op || typeof op !== 'object') {
    return { title: '未知变更', detail: '', isOverwrite: false, defaultChecked: false };
  }
  const reason = op.reason ? String(op.reason).trim() : '';

  switch (op.op) {
    case OP_TYPES.ENTITY_CREATE: {
      const catName = resolveCatDisplayName(state, op.catId || op.cat || '其他');
      const sum = String(op.summary || op.l1 || op.l0 || '').trim();
      const isRule = catName === '世界规则';
      return {
        title: `${op.name || '未命名'}${catName ? `（${catName}）` : ''}`,
        detail: sum || reason || '新建条目',
        isOverwrite: false,
        defaultChecked: !isRule,
      };
    }
    case OP_TYPES.ENTITY_PATCH_CANON: {
      const entName = resolveDisplayName(state, op.target);
      const ref = resolveEntityRef(state, op.target);
      const ent = ref && ref.entity;
      if (op.canonAppend && !op.canonSummary) {
        return {
          title: entName,
          detail: `追加设定：${String(op.canonAppend).trim()}`,
          isOverwrite: false,
          defaultChecked: true,
        };
      }
      if (op.canonSummary) {
        const oldSum = ent && ent.canon && ent.canon.summary ? String(ent.canon.summary).trim() : '';
        const willOverwrite = oldSum.length > 0 && op.canonSummary !== oldSum;
        const shortOld = oldSum.length > 40 ? `${oldSum.slice(0, 40)}…` : oldSum;
        const shortNew = String(op.canonSummary).trim();
        return {
          title: entName,
          detail: willOverwrite
            ? `原设定：${shortOld} → 将替换为：${shortNew}`
            : `设定为：${shortNew}`,
          isOverwrite: willOverwrite,
          defaultChecked: !willOverwrite,
        };
      }
      return {
        title: entName,
        detail: reason || (op.l1 ? `更新概要：${op.l1}` : (op.l0 ? `更新名片：${op.l0}` : '更新基础设定')),
        isOverwrite: false,
        defaultChecked: true,
      };
    }
    case OP_TYPES.ENTITY_PATCH_STATE: {
      const entName = resolveDisplayName(state, op.target);
      const p = op.patch || {};
      const parts = [];
      const fieldLabels = {};
      for (const fd of (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : [])) {
        if (fd && fd.key) fieldLabels[fd.key] = fd.label || fd.key;
      }
      if (p.locationText) parts.push(`位置→${p.locationText}`);
      if (p.statusText) parts.push(`状态→${p.statusText}`);
      if (p.fields && typeof p.fields === 'object') {
        const fText = Object.entries(p.fields)
          .filter(([, v]) => v !== '' && v != null)
          .map(([k, v]) => `${fieldLabels[k] || k}：${v}`)
          .join('，');
        if (fText) parts.push(fText);
      }
      if (Array.isArray(p.inventoryAdd) && p.inventoryAdd.length) {
        parts.push(`获得：${p.inventoryAdd.join('、')}`);
      }
      if (Array.isArray(p.inventoryRemove) && p.inventoryRemove.length) {
        parts.push(`移除：${p.inventoryRemove.join('、')}`);
      }
      if (Array.isArray(p.inventorySet) && p.inventorySet.length) {
        parts.push(`持物：${p.inventorySet.join('、')}`);
      }
      return {
        title: entName,
        detail: parts.join('；') || reason || '更新当前状态',
        isOverwrite: false,
        defaultChecked: true,
      };
    }
    case OP_TYPES.ENTITY_DELETE: {
      const entName = resolveDisplayName(state, op.target);
      return {
        title: entName,
        detail: reason ? `将删除此条目（${reason}）` : '将删除此条目及其关联关系',
        isOverwrite: true,
        defaultChecked: false,
      };
    }
    case OP_TYPES.RELATION_UPSERT: {
      const fromName = resolveDisplayName(state, op.from);
      const toName = resolveDisplayName(state, op.to);
      const desc = op.labelBA && op.labelBA !== op.labelAB
        ? `${fromName}是${toName}的${op.labelAB}，${toName}是${fromName}的${op.labelBA}`
        : `${fromName}与${toName}：${op.labelAB || '关系'}`;
      const groupPart = op.group ? `（${op.group}）` : '';
      const notePart = op.note ? ` · ${op.note}` : '';
      return {
        title: `${fromName} ↔ ${toName}`,
        detail: `${desc}${groupPart}${notePart}`,
        isOverwrite: false,
        defaultChecked: true,
      };
    }
    case OP_TYPES.RELATION_DELETE: {
      const fromName = resolveDisplayName(state, op.from);
      const toName = resolveDisplayName(state, op.to);
      return {
        title: fromName && toName ? `${fromName} ↔ ${toName}` : '解除关系',
        detail: reason || '移除这段关系记录',
        isOverwrite: true,
        defaultChecked: false,
      };
    }
    case OP_TYPES.CHRONICLE_APPEND:
      return {
        title: op.title || '新增往事记录',
        detail: String(op.detail || '').trim(),
        isOverwrite: false,
        defaultChecked: true,
      };
    case OP_TYPES.THREAD_UPSERT: {
      const kindLabels = { foreshadow: '伏笔', clue: '线索', quest: '任务', mystery: '谜团' };
      return {
        title: `${op.title || '线索'}${op.kind ? `（${kindLabels[op.kind] || op.kind}）` : ''}`,
        detail: String(op.progressNote || op.detail || '').trim() || '更新线索进度',
        isOverwrite: false,
        defaultChecked: true,
      };
    }
    case OP_TYPES.GOAL_PROGRESS:
      return {
        title: op.goalText || '设定方向进度',
        detail: `${op.done ? '标为已完成' : '更新进度'}${op.note ? `：${op.note}` : ''}`,
        isOverwrite: false,
        defaultChecked: true,
      };
    case OP_TYPES.ALIAS_ADD: {
      const entName = resolveDisplayName(state, op.target);
      return {
        title: entName,
        detail: `补充别名：${(op.aliases || []).join('、')}`,
        isOverwrite: false,
        defaultChecked: true,
      };
    }
    default:
      return {
        title: resolveDisplayName(state, op.name || op.target || op.title || ''),
        detail: reason || (governance && governance.note) || '变更提案',
        isOverwrite: false,
        defaultChecked: !(governance && governance.decision === 'pending'),
      };
  }
}

function isMaxTokensHttp400(r) {
  return Boolean(
    r
    && r.httpStatus === 400
    && /max[_\s-]?(?:output[_\s-]?)?(?:completion[_\s-]?)?tokens|token[_\s-]?limit|range|too\s+large|exceed/i.test(String(r.error || ''))
  );
}

function needsTruncationEscalation(r) {
  if (!r || r.aborted) return false;
  if (r.truncated && !r.ok) return true;
  if (r.ok && !extractJsonPayload(r.content).ok && looksLikeTruncatedJson(r.content)) return true;
  return false;
}

async function callPrimaryForJson(client, config, messages, { signal = null, applyPrefill = false, minMaxTokens = 0 } = {}) {
  const cfg = normalizeSubApiConfig(config);
  const retryTimeoutMs = Math.max(cfg.primary.timeoutMs || 90000, 90000);
  let curMax = typeof client.resolveEffectiveMaxTokens === 'function'
    ? client.resolveEffectiveMaxTokens(cfg, 'primary', { minMaxTokens })
    : Math.max(cfg.primary.maxTokens || 8192, Number(minMaxTokens) || 0);
  let escStep = 0;
  let retriedForMaxTokens = false;
  let providerCapped = false;
  let didFormatRetry = false;

  let resp = await client.sendSlotRequest(cfg, 'primary', messages, {
    signal,
    isRetry: false,
    applyPrefill,
    maxTokens: curMax,
  });
  if (resp && Number(resp.usedMaxTokens) > 0) curMax = Number(resp.usedMaxTokens);

  while (needsTruncationEscalation(resp) && escStep < 2) {
    const nextMax = computeEscalatedMaxTokens(curMax, escStep + 1);
    if (nextMax <= curMax) break;
    const prevResp = resp;
    const r2 = await client.sendSlotRequest(cfg, 'primary', messages, {
      signal,
      isRetry: false,
      applyPrefill: false,
      maxTokens: nextMax,
      minUsefulMaxTokens: curMax,
      timeoutMs: retryTimeoutMs,
    });
    if (r2.aborted) {
      return {
        ok: false,
        resp: r2,
        extracted: null,
        truncated: false,
        retriedForMaxTokens,
        usedMaxTokens: nextMax,
        error: r2.error || '请求已取消',
      };
    }
    if (isMaxTokensHttp400(r2)) {
      providerCapped = true;
      resp = prevResp;
      break;
    }
    if (!r2.ok && r2.truncated && Number(r2.usedMaxTokens) > 0 && Number(r2.usedMaxTokens) <= curMax) {
      providerCapped = true;
      resp = r2;
      break;
    }
    resp = r2;
    curMax = Number(r2.usedMaxTokens) > 0 ? Number(r2.usedMaxTokens) : nextMax;
    escStep += 1;
    retriedForMaxTokens = true;
  }

  if (resp.refusal && resp.refusal.refused && !resp.aborted) {
    resp = await client.sendSlotRequest(cfg, 'primary', messages, {
      signal,
      isRetry: true,
      applyPrefill,
      maxTokens: curMax,
    });
    if (resp && Number(resp.usedMaxTokens) > 0) curMax = Number(resp.usedMaxTokens);
    if (!resp.aborted && needsTruncationEscalation(resp)) {
      const nextMax = computeEscalatedMaxTokens(curMax, 1);
      if (nextMax > curMax) {
        const prevResp = resp;
        const rEsc = await client.sendSlotRequest(cfg, 'primary', messages, {
          signal,
          isRetry: true,
          applyPrefill: false,
          maxTokens: nextMax,
          minUsefulMaxTokens: curMax,
          timeoutMs: retryTimeoutMs,
        });
        if (rEsc.aborted) {
          return {
            ok: false,
            resp: rEsc,
            extracted: null,
            truncated: false,
            retriedForMaxTokens: true,
            usedMaxTokens: nextMax,
            error: rEsc.error || '请求已取消',
          };
        }
        if (isMaxTokensHttp400(rEsc)) {
          providerCapped = true;
          resp = prevResp;
        } else if (!rEsc.ok && rEsc.truncated && Number(rEsc.usedMaxTokens) > 0 && Number(rEsc.usedMaxTokens) <= curMax) {
          providerCapped = true;
          resp = rEsc;
        } else {
          resp = rEsc;
          curMax = Number(rEsc.usedMaxTokens) > 0 ? Number(rEsc.usedMaxTokens) : nextMax;
          retriedForMaxTokens = true;
        }
      }
    }
  }

  let extracted = resp.ok ? extractJsonPayload(resp.content) : null;
  if (resp.ok && extracted && !extracted.ok && !needsTruncationEscalation(resp) && !didFormatRetry) {
    didFormatRetry = true;
    const rFmt = await client.sendSlotRequest(cfg, 'primary', messages, {
      signal,
      isRetry: true,
      applyPrefill: false,
      maxTokens: curMax,
    });
    if (rFmt.aborted) {
      return {
        ok: false,
        resp: rFmt,
        extracted: null,
        truncated: false,
        retriedForMaxTokens,
        usedMaxTokens: curMax,
        error: rFmt.error || '请求已取消',
      };
    }
    if (rFmt.refusal && rFmt.refusal.refused) {
      resp = rFmt;
      extracted = null;
    } else if (rFmt.ok) {
      const ex2 = extractJsonPayload(rFmt.content);
      if (ex2.ok) {
        resp = rFmt;
        extracted = ex2;
      } else {
        resp = rFmt;
        extracted = ex2;
      }
    } else if (rFmt.truncated) {
      resp = rFmt;
      extracted = null;
    }
  }

  const isTruncated = Boolean(
    !resp.aborted
    && (
      (resp.truncated && !resp.ok)
      || (resp.ok && extracted && !extracted.ok && looksLikeTruncatedJson(resp.content))
    )
  );

  if (resp.ok && extracted && extracted.ok) {
    if (retriedForMaxTokens && typeof client.noteAdaptiveFloor === 'function') {
      client.noteAdaptiveFloor(cfg, 'primary', curMax);
    }
    return {
      ok: true,
      resp,
      extracted,
      truncated: false,
      retriedForMaxTokens,
      usedMaxTokens: curMax,
      error: null,
    };
  }

  let error = '';
  if (isTruncated && providerCapped) {
    error = `生成内容超过当前接口允许的最大输出长度（${curMax}），请精简本次指令分批生成。`;
  } else if (isTruncated) {
    error = `生成内容超过模型输出上限（已自动扩容至 ${curMax} 仍被截断${resp.hasReasoning ? '，可能因思考过程占用较多长度' : ''}）。请精简本次指令分批生成，或在「设置 → 高级与诊断」中调大最大输出长度。`;
  } else if (resp.refusal && resp.refusal.refused) {
    error = `后台模型拒绝生成：${resp.refusal.reason}`;
  } else if (!resp.ok) {
    error = resp.error || '后台请求失败';
  } else {
    error = `后台模型未返回有效设定格式（${(extracted && extracted.error) || '解析失败'}），请重试或更换更稳定的模型。`;
  }

  return {
    ok: false,
    resp,
    extracted,
    truncated: isTruncated,
    retriedForMaxTokens,
    usedMaxTokens: curMax,
    error,
  };
}

async function callMainApiForJson(mainApi, config, messages, { applyPrefill = false, minMaxTokens = 0 } = {}) {
  const cfg = normalizeSubApiConfig(config);
  if (!mainApi || typeof mainApi.sendRawRequest !== 'function') {
    return {
      ok: false,
      resp: null,
      extracted: null,
      truncated: false,
      retriedForMaxTokens: false,
      usedMaxTokens: 0,
      error: '当前环境未挂载主 API 调用器，请刷新或切换至独立副 API 模式。',
    };
  }
  let curMax = Math.max(8192, Number(minMaxTokens) || 0);
  let escStep = 0;
  let retriedForMaxTokens = false;

  let resp = await mainApi.sendRawRequest(cfg, messages, {
    isRetry: false,
    maxTokens: curMax,
    applyPrefill,
  });
  if (resp && Number(resp.usedMaxTokens) > 0) curMax = Number(resp.usedMaxTokens);

  while (needsTruncationEscalation(resp) && escStep < 1) {
    const nextMax = computeEscalatedMaxTokens(curMax, escStep + 1);
    if (nextMax <= curMax) break;
    resp = await mainApi.sendRawRequest(cfg, messages, {
      isRetry: false,
      maxTokens: nextMax,
      applyPrefill: false,
    });
    curMax = Number(resp && resp.usedMaxTokens) > 0 ? Number(resp.usedMaxTokens) : nextMax;
    escStep += 1;
    retriedForMaxTokens = true;
  }

  if (resp && resp.refusal && resp.refusal.refused && !resp.aborted) {
    resp = await mainApi.sendRawRequest(cfg, messages, {
      isRetry: true,
      maxTokens: curMax,
      applyPrefill,
    });
  }

  let extracted = resp && resp.ok ? extractJsonPayload(resp.content) : null;
  if (resp && resp.ok && extracted && !extracted.ok && !needsTruncationEscalation(resp)) {
    const rFmt = await mainApi.sendRawRequest(cfg, messages, {
      isRetry: true,
      maxTokens: curMax,
      applyPrefill: false,
    });
    if (rFmt && rFmt.ok) {
      resp = rFmt;
      extracted = extractJsonPayload(rFmt.content);
    } else if (rFmt && rFmt.refusal && rFmt.refusal.refused) {
      resp = rFmt;
      extracted = null;
    }
  }

  const isTruncated = Boolean(
    resp && !resp.aborted
    && (
      (resp.truncated && !resp.ok)
      || (resp.ok && extracted && !extracted.ok && looksLikeTruncatedJson(resp.content))
    )
  );

  if (resp && resp.ok && extracted && extracted.ok) {
    return {
      ok: true,
      resp,
      extracted,
      truncated: false,
      retriedForMaxTokens,
      usedMaxTokens: curMax,
      error: null,
    };
  }

  let error = '';
  if (isTruncated) {
    error = `主 API 输出达到长度上限（${curMax}）被截断，请精简本次指令分批生成。`;
  } else if (resp && resp.refusal && resp.refusal.refused) {
    error = `主 API 拒绝生成：${resp.refusal.reason}`;
  } else if (!resp || !resp.ok) {
    error = (resp && resp.error) || '主 API 请求失败';
  } else {
    error = `主 API 未返回有效设定格式（${(extracted && extracted.error) || '解析失败'}），请重试或切换为独立副 API 模式。`;
  }

  return {
    ok: false,
    resp,
    extracted,
    truncated: isTruncated,
    retriedForMaxTokens,
    usedMaxTokens: curMax,
    error,
  };
}

async function callWorkshopForJson({ client, mainApi = null, config, messages, signal = null, applyPrefill = false, minMaxTokens = 0 } = {}) {
  const cfg = normalizeSubApiConfig(config);
  const usedMode = cfg.workshopMode === 'sub_api' ? 'sub_api' : 'main_api';
  if (usedMode === 'main_api' && mainApi) {
    const res = await callMainApiForJson(mainApi, cfg, messages, { applyPrefill, minMaxTokens });
    return { ...res, usedMode };
  }
  const res = await callPrimaryForJson(client, cfg, messages, { signal, applyPrefill, minMaxTokens });
  return { ...res, usedMode: 'sub_api' };
}

export async function runWorkshopInstruction({
  client,
  mainApi = null,
  config,
  state,
  instruction,
  scopeEntityIds = [],
  signal = null,
} = {}) {
  const text = String(instruction || '').trim();
  if (!text) return { ok: false, ops: [], rejectedOps: [], previews: [], refusal: null, error: '指令不能为空', truncated: false, retriedForMaxTokens: false, usedMaxTokens: 0, usedMode: (config && config.workshopMode) || 'main_api' };
  const messages = buildWorkshopMessages(state, text, scopeEntityIds);
  const call = await callWorkshopForJson({ client, mainApi, config, messages, signal, applyPrefill: false });
  if (!call.ok) {
    return {
      ok: false,
      ops: [],
      rejectedOps: [],
      previews: [],
      refusal: call.resp && call.resp.refusal && call.resp.refusal.refused ? call.resp.refusal : null,
      error: call.error || '工坊请求失败',
      truncated: call.truncated,
      retriedForMaxTokens: call.retriedForMaxTokens,
      usedMaxTokens: call.usedMaxTokens,
      usedMode: call.usedMode,
    };
  }
  const val = validateSubApiExtraction(call.extracted.data);
  const normalized = normalizeWorkshopOps(state, val.ops, val.rejectedOps, { instruction: text });
  const previews = normalized.ops.map((op) => {
    const governance = classifyOpGovernance(state, op);
    return {
      op,
      governance,
      display: formatWorkshopOpPreview(state, op, governance),
    };
  });
  return {
    ok: true,
    ops: normalized.ops,
    rejectedOps: normalized.rejectedOps,
    previews,
    refusal: null,
    error: null,
    truncated: false,
    retriedForMaxTokens: call.retriedForMaxTokens,
    usedMaxTokens: call.usedMaxTokens,
    usedMode: call.usedMode,
  };
}

export function commitWorkshopPreview(state, opsLog, approvedOps = [], reason = 'AI 设定工坊采纳', opts = {}) {
  let nextState = normalizeState(state);
  for (const op of Array.isArray(approvedOps) ? approvedOps : []) {
    nextState = applyOpToState(nextState, op, { floorKey: '', floorIndex: -1, aiCreated: false });
  }
  return markManualBasis(nextState, opsLog, reason, opts);
}

export function shouldAutoArchiveChronicle(state, threshold = LIMITS.CHRONICLE_ARCHIVE_THRESHOLD) {
  const events = (state && state.chronicle && Array.isArray(state.chronicle.events))
    ? state.chronicle.events
    : [];
  const unarchivedCount = events.filter((e) => e && !e.chapterId).length;
  return unarchivedCount >= Math.max(2, Number(threshold) || LIMITS.CHRONICLE_ARCHIVE_THRESHOLD);
}

export async function archiveChronicleEvents({
  client,
  mainApi = null,
  config,
  state,
  eventIds = null,
  keepRecent = 5,
  signal = null,
} = {}) {
  const nextState = normalizeState(state);
  const unarchived = nextState.chronicle.events.filter((e) => e && !e.chapterId);
  let targets;
  if (Array.isArray(eventIds) && eventIds.length) {
    const pick = new Set(eventIds.map(String));
    targets = unarchived.filter((e) => pick.has(e.id));
  } else {
    const cut = Math.max(0, unarchived.length - Math.max(0, Number(keepRecent) || 0));
    targets = unarchived.slice(0, cut);
  }
  if (!targets.length) {
    return { ok: false, state: nextState, chapter: null, archivedCount: 0, refusal: null, error: '没有可归档的事件' };
  }

  const messages = buildArchiveChapterMessages(nextState, targets);
  const call = await callWorkshopForJson({ client, mainApi, config, messages, signal, applyPrefill: false });
  if (!call.ok) {
    return {
      ok: false,
      state: normalizeState(state),
      chapter: null,
      archivedCount: 0,
      refusal: call.resp && call.resp.refusal && call.resp.refusal.refused ? call.resp.refusal : null,
      error: call.error || '章节归档请求失败',
      truncated: call.truncated,
      retriedForMaxTokens: call.retriedForMaxTokens,
      usedMaxTokens: call.usedMaxTokens,
      usedMode: call.usedMode,
    };
  }
  const exData = call.extracted.data;

  const floors = targets.map((e) => e.floorIndex).filter((n) => Number.isFinite(n) && n >= 0);
  const floorRange = floors.length ? [Math.min(...floors), Math.max(...floors)] : [0, 0];
  const entityIds = Array.isArray(exData.entityIds) && exData.entityIds.length
    ? exData.entityIds
    : Array.from(new Set(targets.flatMap((e) => e.participantIds || [])));
  const chapter = createChronicleChapter({
    id: deterministicId('chap', `${floorRange[0]}-${floorRange[1]}|${exData.title || targets.length}`),
    title: String(exData.title || `阶段归档 #${floorRange[0]}-${floorRange[1]}`).trim(),
    floorRange,
    summary: String(exData.summary || '').trim(),
    keyFacts: Array.isArray(exData.keyFacts) ? exData.keyFacts : [],
    entityIds,
    eventIds: targets.map((e) => e.id),
  });

  nextState.chronicle.chapters.push(chapter);
  const targetIdSet = new Set(targets.map((e) => e.id));
  for (const ev of nextState.chronicle.events) {
    if (targetIdSet.has(ev.id)) {
      ev.chapterId = chapter.id;
    }
  }

  return {
    ok: true,
    state: nextState,
    chapter,
    archivedCount: targets.length,
    refusal: null,
    error: null,
    truncated: false,
    retriedForMaxTokens: call.retriedForMaxTokens,
    usedMaxTokens: call.usedMaxTokens,
    usedMode: call.usedMode,
  };
}

export async function runOnboardingDecompose({
  client,
  mainApi = null,
  config,
  rawSourceText,
  genrePreset = 'general',
  signal = null,
} = {}) {
  const src = String(rawSourceText || '').trim();
  if (!src) return { ok: false, scene: null, ops: [], rejectedOps: [], refusal: null, error: '设定文本不能为空', truncated: false, retriedForMaxTokens: false, usedMaxTokens: 0, usedMode: (config && config.workshopMode) || 'main_api' };
  const messages = buildInitWorldMessages(src, genrePreset);
  const call = await callWorkshopForJson({ client, mainApi, config, messages, signal, applyPrefill: false, minMaxTokens: 4096 });
  if (!call.ok) {
    return {
      ok: false,
      scene: null,
      ops: [],
      rejectedOps: [],
      refusal: call.resp && call.resp.refusal && call.resp.refusal.refused ? call.resp.refusal : null,
      error: call.error || '开局拆解失败',
      truncated: call.truncated,
      retriedForMaxTokens: call.retriedForMaxTokens,
      usedMaxTokens: call.usedMaxTokens,
      usedMode: call.usedMode,
    };
  }
  const val = validateSubApiExtraction(call.extracted.data);
  return {
    ok: true,
    scene: val.scene,
    ops: val.ops,
    rejectedOps: val.rejectedOps,
    refusal: null,
    error: null,
    truncated: false,
    retriedForMaxTokens: call.retriedForMaxTokens,
    usedMaxTokens: call.usedMaxTokens,
    usedMode: call.usedMode,
  };
}

/**
 * 将「AI 提问待确认」转化为工坊增量补充指令（严禁包含“覆盖/清空/重写/替换”等字眼，确保走追加模式）。
 */
export function buildQuestionResolutionInstruction(state, pendingItem, opts = {}) {
  const { mode = 'ai_decide', answerText = '', floorExcerpt = '' } = opts || {};
  const targetName = resolvePendingTargetDisplay(state, pendingItem);
  const question = String((pendingItem && pendingItem.note) || '').trim();
  const excerpt = String(floorExcerpt || '').trim();

  if (mode === 'answer') {
    const lines = [
      '请根据作者的明确答复，为世界库补充最精简的结构化设定（仅做增量补充，保留原有人设）：',
      `相关对象：${targetName}`,
      `原疑问：${question}`,
      `作者拍板答复：${String(answerText || '').trim()}`,
      excerpt ? `对应楼层正文摘录：\n${excerpt}` : '',
      '要求：若答复引入了新人物/亲属/保姆等，可新建简短的「角色」条目并用 relation_upsert 建立关系；若只是补充已有对象的背景细节，则用 entity_patch_canon 的 canonAppend 追加 1-2 句。保持克制自然，不要改动无关设定。',
    ].filter(Boolean);
    return lines.join('\n');
  }

  const lines = [
    '作者暂时还没决定下面这个细节，请帮作者补充一个自然、克制、贴合现有设定的方案（仅做增量补充，保留原有人设）：',
    `相关对象：${targetName}`,
    `待定疑问：${question}`,
    excerpt ? `对应楼层正文摘录：\n${excerpt}` : '',
    '要求：若疑问涉及未明确的人物/亲属/帮手，请新建一个接地气、简练的「角色」条目（附简短简介、标签与与相关角色的关系连线）；若只是背景细节，请用 entity_patch_canon 的 canonAppend 追加 1-2 句说明。避免狗血与过度加戏。',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * 将多条「AI 提问待确认 / 设定冲突」合并为单次工坊增量补充指令（不含覆盖/清空/重写/替换等字眼，确保走追加模式）。
 */
export function buildBatchQuestionResolutionInstruction(state, pendingItems = [], opts = {}) {
  const items = Array.isArray(pendingItems) ? pendingItems.filter((it) => it && typeof it === 'object') : [];
  if (!items.length) return '';

  const excerptsByFloor = (opts && opts.excerptsByFloor && typeof opts.excerptsByFloor === 'object') ? opts.excerptsByFloor : {};
  const excerptsById = (opts && opts.excerptsById && typeof opts.excerptsById === 'object') ? opts.excerptsById : {};

  if (items.length === 1) {
    const only = items[0];
    const floorExcerpt = (only.floorIndex >= 0 && excerptsByFloor[only.floorIndex]) || excerptsById[only.id] || '';
    return buildQuestionResolutionInstruction(state, only, { mode: 'ai_decide', floorExcerpt });
  }

  const itemLines = items.map((item, idx) => {
    const targetName = resolvePendingTargetDisplay(state, item);
    const kindLabel = item.riskReason === 'CONFLICT' ? '设定冲突' : '待定疑问';
    const floorTag = item.floorIndex >= 0 ? `｜楼层 #${item.floorIndex}` : '';
    const question = String(item.note || '').trim();
    return `${idx + 1}. [相关对象：${targetName}｜${kindLabel}${floorTag}] ${question}`;
  });

  const excerptBlocks = [];
  const seenFloors = new Set();
  const seenExcerptTexts = new Set();
  let totalExcerptLen = 0;
  for (const item of items) {
    if (excerptBlocks.length >= 4 || totalExcerptLen >= 2000) break;
    const hasFloor = Number.isFinite(Number(item.floorIndex)) && Number(item.floorIndex) >= 0;
    const fi = hasFloor ? Number(item.floorIndex) : -1;
    let rawText = '';
    if (hasFloor && excerptsByFloor[fi]) {
      if (seenFloors.has(fi)) continue;
      seenFloors.add(fi);
      rawText = String(excerptsByFloor[fi] || '').trim();
    } else if (excerptsById[item.id]) {
      rawText = String(excerptsById[item.id] || '').trim();
    }
    if (!rawText) continue;
    const clipped = rawText.slice(0, 600);
    if (seenExcerptTexts.has(clipped)) continue;
    const remaining = 2000 - totalExcerptLen;
    if (remaining <= 40) break;
    const finalText = clipped.length > remaining ? clipped.slice(0, remaining) : clipped;
    seenExcerptTexts.add(clipped);
    excerptBlocks.push(hasFloor ? `【楼层 #${fi} 摘录】\n${finalText}` : finalText);
    totalExcerptLen += finalText.length;
  }

  const lines = [
    `作者希望一次合并处理以下 ${items.length} 条待定细节。请针对每一条给出自然、克制、贴合现有设定的增量补充方案，统一输出在一个 ops 数组中（仅做增量补充，保留原有人设）：`,
    itemLines.join('\n'),
    excerptBlocks.length ? `对应楼层正文摘录：\n${excerptBlocks.join('\n\n')}` : '',
    '要求：若某条涉及未明确的人物/亲属/帮手，请新建简练的「角色」条目（summary 控制在 1-2 句，不强求完整履历）并酌情用 relation_upsert 建立关系；若只是已有对象的背景细节，请用 entity_patch_canon 的 canonAppend 追加 1-2 句；每个 op 的 reason 中简要注明对应第几条；避免狗血、过度加戏和无关改动。',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * 当用户选择「回答并入库」且尚未配置后台模型时，生成本地可预览的增量补充方案。
 */
export function buildLocalAnswerFallbackPreview(state, pendingItem, answerText) {
  const ans = String(answerText || '').trim();
  const targetName = resolvePendingTargetDisplay(state, pendingItem);
  const question = String((pendingItem && pendingItem.note) || '').trim();
  const entRef = resolveEntityRef(state, (pendingItem && (pendingItem.targetId || pendingItem.targetName)) || '');

  const op = (entRef && entRef.entity)
    ? {
        op: OP_TYPES.ENTITY_PATCH_CANON,
        target: entRef.entity.id,
        canonAppend: ans,
        reason: '补充作者答复的设定细节',
      }
    : {
        op: OP_TYPES.THREAD_UPSERT,
        kind: 'clue',
        title: `${targetName !== '待确认项' ? `${targetName} · ` : ''}设定补充`,
        detail: `${question}\n答复：${ans}`.trim(),
        status: 'active',
      };

  const governance = classifyOpGovernance(state, op);
  const display = formatWorkshopOpPreview(state, op, governance);
  return {
    ok: true,
    ops: [op],
    rejectedOps: [],
    previews: [{ op, governance, display }],
    refusal: null,
    error: null,
    localFallback: true,
  };
}
