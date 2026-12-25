/* ============================================================
 * 世界基底（自动）v4.0 · 回合后异步提取队列与防拒答重试器
 * ------------------------------------------------------------
 * 并发与安全保证：
 *   1. 非阻塞串行写入队列：用户抢跑发送绝不阻塞，也不会并发覆盖状态；
 *   2. 同楼层 AbortController 抢占：Swipe / 重生成 / 编辑立即取消旧请求；
 *   3. 四层防拒答闭环：首轮拒答 → 自动挂包装预设 + 中性加固 Prompt 重试 1 次；
 *      双次拒答 → 绝不污染状态，标记 FLOOR_STATUS.REFUSED 交由微胶囊兜底；
 *   4. 支持 batch catch-up、跳过回合与 10 秒手动速记补录。
 * ============================================================ */
import { LIMITS } from '../core/constants.js';
import { applyFloorBatch, compactOpsLog, rebuildFromChat } from '../core/event-sourcing.js';
import { floorKeyOf } from '../core/schema.js';
import { extractJsonPayload, looksLikeTruncatedJson, validateSubApiExtraction } from '../core/validator.js';
import { readMvuSnapshot } from '../scheduler/mvu-bridge.js';
import { normalizeSubApiConfig } from './client.js';
import { buildExtractionMessages } from './prompts.js';
import { computeEscalatedMaxTokens } from './refusal.js';

export const FLOOR_STATUS = Object.freeze({
  IDLE: 'idle',
  QUEUED: 'queued',
  SYNCING: 'syncing',
  OK: 'ok',
  PENDING_REVIEW: 'pending_review',
  REFUSED: 'refused',
  ERROR: 'error',
  SKIPPED: 'skipped',
});

export function isOpeningGreetingTurn(chatMessages, floorIndex = null, eventType = '') {
  if (String(eventType || '').toLowerCase() === 'first_message') return true;
  if (!Array.isArray(chatMessages) || chatMessages.length === 0) return true;
  const idx = Number.isInteger(Number(floorIndex)) ? Number(floorIndex) : chatMessages.length - 1;
  if (idx <= 0) return true;
  for (let i = 0; i < idx && i < chatMessages.length; i++) {
    if (chatMessages[i] && chatMessages[i].is_user) return false;
  }
  return true;
}

export function listUnsyncedFloorIndices(chatMessages, opsLog = null, floorStatuses = null, opts = {}) {
  if (!Array.isArray(chatMessages)) return [];
  const includeOpening = !!(opts && opts.includeOpening);
  const patches = (opsLog && opsLog.patches && typeof opsLog.patches === 'object') ? opsLog.patches : {};
  const missing = [];
  for (let i = 0; i < chatMessages.length; i++) {
    const m = chatMessages[i];
    if (!m || m.is_user) continue;
    if (!includeOpening && isOpeningGreetingTurn(chatMessages, i)) continue;
    const fk = floorKeyOf(m);
    const st = floorStatuses && typeof floorStatuses === 'object' ? floorStatuses[fk] : null;
    if (st && st.status === FLOOR_STATUS.SKIPPED) continue;
    if (!patches[fk]) {
      missing.push(i);
    }
  }
  return missing;
}

export function countUnsyncedFloors(chatMessages, opsLog = null, floorStatuses = null, opts = {}) {
  return listUnsyncedFloorIndices(chatMessages, opsLog, floorStatuses, opts).length;
}

function countAiMessages(chatMessages) {
  if (!Array.isArray(chatMessages)) return 0;
  let n = 0;
  for (let i = 0; i < chatMessages.length; i++) {
    const m = chatMessages[i];
    if (!m || m.is_user) continue;
    // 跳过角色卡自带的第 0 层开场白，使「每隔 N 轮」从正式对话开始计数
    if (i === 0) continue;
    n += 1;
  }
  return n;
}

function findPrevUserIndex(chatMessages, aiFloorIndex) {
  if (!Array.isArray(chatMessages)) return -1;
  for (let i = aiFloorIndex - 1; i >= 0; i--) {
    const m = chatMessages[i];
    if (m && m.is_user && typeof m.mes === 'string') return i;
  }
  return -1;
}

function findPrevUserMessage(chatMessages, aiFloorIndex) {
  const idx = findPrevUserIndex(chatMessages, aiFloorIndex);
  return idx >= 0 ? chatMessages[idx].mes : '';
}

export function collectExtractionHistory(chatMessages, floorIndex, opts = {}) {
  if (!Array.isArray(chatMessages) || !Number.isFinite(Number(floorIndex))) return [];
  const targetIdx = Math.floor(Number(floorIndex));
  if (targetIdx <= 0) return [];

  const prevUserIdx = findPrevUserIndex(chatMessages, targetIdx);
  const includeOpening = opts.extractIncludeOpening !== false;
  const historyRounds = Number.isFinite(Number(opts.extractHistoryRounds))
    ? Math.max(0, Math.min(6, Math.floor(Number(opts.extractHistoryRounds))))
    : 2;

  const firstMsg = chatMessages[0];
  const hasOpening = !!(firstMsg && !firstMsg.is_user && typeof firstMsg.mes === 'string' && isOpeningGreetingTurn(chatMessages, 0));
  const startFloor = hasOpening ? 1 : 0;

  const recentRev = [];
  if (historyRounds > 0) {
    let aiCount = 0;
    for (let i = targetIdx - 1; i >= startFloor; i--) {
      if (i === prevUserIdx) continue;
      const m = chatMessages[i];
      if (!m || typeof m.mes !== 'string') continue;
      if (!m.is_user) {
        if (aiCount >= historyRounds) break;
        recentRev.push({
          floorIndex: i,
          isUser: false,
          isOpening: false,
          name: m.name || '',
          mes: m.mes,
        });
        aiCount += 1;
      } else {
        recentRev.push({
          floorIndex: i,
          isUser: true,
          isOpening: false,
          name: m.name || '',
          mes: m.mes,
        });
        if (aiCount >= historyRounds) break;
      }
    }
  }

  const out = recentRev.reverse();
  if (hasOpening && includeOpening) {
    out.unshift({
      floorIndex: 0,
      isUser: false,
      isOpening: true,
      name: firstMsg.name || '',
      mes: firstMsg.mes,
    });
  }
  return out;
}

export function createExtractionManager(deps = {}) {
  const { client, store, host = null, onStatusChange = null } = deps;
  const floorStatuses = new Map();
  const inFlight = new Map();
  let writeChain = Promise.resolve();

  function setStatus(floorKey, record) {
    const next = {
      floorKey,
      status: FLOOR_STATUS.IDLE,
      floorIndex: -1,
      appliedCount: 0,
      pendingCount: 0,
      rejectedCount: 0,
      summaries: [],
      refusalReason: '',
      error: '',
      retryable: false,
      usedWrapperRetry: false,
      updatedAt: Date.now(),
      ...(floorStatuses.get(floorKey) || {}),
      ...record,
    };
    floorStatuses.set(floorKey, next);
    if (typeof onStatusChange === 'function') {
      try { onStatusChange(floorKey, { ...next }); } catch (e) {}
    }
    return next;
  }

  function clearAbortedSyncing(floorKey) {
    const cur = floorStatuses.get(floorKey);
    if (cur && cur.status === FLOOR_STATUS.SYNCING) {
      floorStatuses.delete(floorKey);
      if (typeof onStatusChange === 'function') {
        try { onStatusChange(floorKey, null); } catch (e) {}
      }
    }
  }

  function runSerial(task) {
    const p = writeChain.then(task, task);
    writeChain = p.catch(() => {});
    return p;
  }

  function shouldAutoExtractOnTurn(config, chatMessages, opts = {}) {
    const cfg = normalizeSubApiConfig(config);
    if (!cfg.enabled) return false;
    if (cfg.cadence === 'manual') return false;
    if (isOpeningGreetingTurn(chatMessages, opts && opts.floorIndex, opts && opts.eventType)) {
      return false;
    }
    if (cfg.cadence === 'every_n_turns') {
      const depth = countAiMessages(chatMessages);
      return depth > 0 && depth % cfg.batchIntervalTurns === 0;
    }
    return true;
  }

  function cancelFloor(floorKey) {
    const ctrl = inFlight.get(floorKey);
    if (ctrl) {
      inFlight.delete(floorKey);
      try { ctrl.abort(new Error('FLOOR_CANCELED')); } catch (e) {}
      return true;
    }
    return false;
  }

  function cancelAll() {
    let count = 0;
    for (const [fk, ctrl] of inFlight.entries()) {
      inFlight.delete(fk);
      try { ctrl.abort(new Error('ALL_CANCELED')); } catch (e) {}
      count += 1;
    }
    return count;
  }

  function cancelStaleFloors(validFloorKeys) {
    const validSet = validFloorKeys instanceof Set
      ? validFloorKeys
      : new Set(Array.isArray(validFloorKeys) ? validFloorKeys : []);
    let count = 0;
    for (const [fk, ctrl] of Array.from(inFlight.entries())) {
      if (validSet.has(fk)) continue;
      inFlight.delete(fk);
      try { ctrl.abort(new Error('STALE_FLOOR_CANCELED')); } catch (e) {}
      count += 1;
    }
    for (const fk of Array.from(floorStatuses.keys())) {
      if (validSet.has(fk)) continue;
      floorStatuses.delete(fk);
      if (typeof onStatusChange === 'function') {
        try { onStatusChange(fk, null); } catch (e) {}
      }
      count += 1;
    }
    return count;
  }

  async function extractFloor({ config, chatMessages, floorIndex, force = false } = {}) {
    const cfg = normalizeSubApiConfig(config);
    if (!Array.isArray(chatMessages) || floorIndex < 0 || floorIndex >= chatMessages.length) {
      return { ok: false, error: '无效楼层下标' };
    }
    const aiMsg = chatMessages[floorIndex];
    if (!aiMsg || aiMsg.is_user) {
      return { ok: false, error: '目标楼层不是 AI 回复' };
    }
    if (!cfg.enabled && !force) {
      return { ok: false, skipped: true, error: '副 API 未启用' };
    }
    if (!client || typeof client.sendSlotRequest !== 'function') {
      return { ok: false, error: '缺少副 API 客户端' };
    }

    const floorKey = floorKeyOf(aiMsg);
    const prevRec = floorStatuses.get(floorKey);
    if (!force && prevRec && prevRec.status === FLOOR_STATUS.SKIPPED) {
      return { ok: false, skipped: true, floorKey };
    }

    const initCtx = host && typeof host.getContext === 'function' ? host.getContext() : null;
    const initLiveChat = initCtx && Array.isArray(initCtx.chat) ? initCtx.chat : null;
    const startedInLiveChat = Boolean(
      initLiveChat && initLiveChat.some((m) => m && !m.is_user && floorKeyOf(m) === floorKey)
    );

    // 同楼层抢占取消旧请求
    cancelFloor(floorKey);
    const controller = new AbortController();
    inFlight.set(floorKey, controller);

    setStatus(floorKey, {
      status: FLOOR_STATUS.SYNCING,
      floorIndex,
      refusalReason: '',
      error: '',
      retryable: false,
      usedWrapperRetry: false,
    });

    try {
      const stateSnapshot = store.loadState();
      const userMessage = findPrevUserMessage(chatMessages, floorIndex);
      const aiMessage = typeof aiMsg.mes === 'string' ? aiMsg.mes : '';
      const historyMessages = collectExtractionHistory(chatMessages, floorIndex, cfg);
      const ctx = initCtx;
      const mvu = readMvuSnapshot(ctx, { enabled: cfg.mvuReadOnlyBridge });

      const extractPromptOpts = {
        userMessage,
        aiMessage,
        floorIndex,
        historyMessages,
        maxHistoryChars: cfg.extractHistoryMaxChars,
        maxWorldChars: cfg.extractWorldMaxChars,
        mvuXml: mvu.xmlBlock,
        customNote: cfg.customExtractionNote,
      };

      const messages1 = buildExtractionMessages(stateSnapshot, {
        ...extractPromptOpts,
        hardenedNeutral: false,
      });

      const isMaxTokensHttp400 = (r) => Boolean(
        r
        && r.httpStatus === 400
        && /max[_\s-]?(?:output[_\s-]?)?(?:completion[_\s-]?)?tokens|token[_\s-]?limit|range|too\s+large|exceed/i.test(String(r.error || ''))
      );
      const needsEscalation = (r) => Boolean(
        r
        && !r.aborted
        && ((r.truncated && !r.ok) || (r.ok && !extractJsonPayload(r.content).ok && looksLikeTruncatedJson(r.content)))
      );

      let usedWrapperRetry = false;
      let retriedForMaxTokens = false;
      let curMaxTokens = typeof client.resolveEffectiveMaxTokens === 'function'
        ? client.resolveEffectiveMaxTokens(cfg, 'primary')
        : (cfg.primary.maxTokens || 8192);
      const retryTimeoutMs = Math.max(cfg.primary.timeoutMs || 90000, 90000);
      let escStep = 0;
      let providerCapped = false;

      let resp = await client.sendSlotRequest(cfg, 'primary', messages1, {
        signal: controller.signal,
        isRetry: false,
        applyPrefill: true,
        maxTokens: curMaxTokens,
      });
      if (resp && Number(resp.usedMaxTokens) > 0) curMaxTokens = Number(resp.usedMaxTokens);

      if (controller.signal.aborted || resp.aborted) {
        if (inFlight.get(floorKey) === controller) inFlight.delete(floorKey);
        clearAbortedSyncing(floorKey);
        return { ok: false, aborted: true, floorKey };
      }

      while (needsEscalation(resp) && escStep < 2) {
        const nextMax = computeEscalatedMaxTokens(curMaxTokens, escStep + 1);
        if (nextMax <= curMaxTokens) break;
        const prevResp = resp;
        const rEsc = await client.sendSlotRequest(cfg, 'primary', messages1, {
          signal: controller.signal,
          isRetry: false,
          applyPrefill: false,
          maxTokens: nextMax,
          minUsefulMaxTokens: curMaxTokens,
          timeoutMs: retryTimeoutMs,
        });
        if (controller.signal.aborted || rEsc.aborted) {
          if (inFlight.get(floorKey) === controller) inFlight.delete(floorKey);
          clearAbortedSyncing(floorKey);
          return { ok: false, aborted: true, floorKey };
        }
        if (isMaxTokensHttp400(rEsc)) {
          providerCapped = true;
          resp = prevResp;
          break;
        }
        if (!rEsc.ok && rEsc.truncated && Number(rEsc.usedMaxTokens) > 0 && Number(rEsc.usedMaxTokens) <= curMaxTokens) {
          providerCapped = true;
          resp = rEsc;
          break;
        }
        resp = rEsc;
        curMaxTokens = Number(rEsc.usedMaxTokens) > 0 ? Number(rEsc.usedMaxTokens) : nextMax;
        escStep += 1;
        retriedForMaxTokens = true;
      }

      // 第四层防拒答：首次拒答 → 自动挂载包装预设 + 中性加固模板静默重试 1 次
      if (resp.refusal && resp.refusal.refused) {
        usedWrapperRetry = true;
        const messages2 = buildExtractionMessages(stateSnapshot, {
          ...extractPromptOpts,
          hardenedNeutral: true,
        });
        resp = await client.sendSlotRequest(cfg, 'primary', messages2, {
          signal: controller.signal,
          isRetry: true,
          applyPrefill: true,
          maxTokens: curMaxTokens,
        });
        if (resp && Number(resp.usedMaxTokens) > 0) curMaxTokens = Number(resp.usedMaxTokens);

        if (controller.signal.aborted || resp.aborted) {
          if (inFlight.get(floorKey) === controller) inFlight.delete(floorKey);
          clearAbortedSyncing(floorKey);
          return { ok: false, aborted: true, floorKey };
        }

        if (needsEscalation(resp)) {
          const nextMax = computeEscalatedMaxTokens(curMaxTokens, 1);
          if (nextMax > curMaxTokens) {
            const prevResp = resp;
            const rEsc = await client.sendSlotRequest(cfg, 'primary', messages2, {
              signal: controller.signal,
              isRetry: true,
              applyPrefill: false,
              maxTokens: nextMax,
              minUsefulMaxTokens: curMaxTokens,
              timeoutMs: retryTimeoutMs,
            });
            if (controller.signal.aborted || rEsc.aborted) {
              if (inFlight.get(floorKey) === controller) inFlight.delete(floorKey);
              clearAbortedSyncing(floorKey);
              return { ok: false, aborted: true, floorKey };
            }
            if (isMaxTokensHttp400(rEsc)) {
              providerCapped = true;
              resp = prevResp;
            } else if (!rEsc.ok && rEsc.truncated && Number(rEsc.usedMaxTokens) > 0 && Number(rEsc.usedMaxTokens) <= curMaxTokens) {
              providerCapped = true;
              resp = rEsc;
            } else {
              resp = rEsc;
              curMaxTokens = Number(rEsc.usedMaxTokens) > 0 ? Number(rEsc.usedMaxTokens) : nextMax;
              retriedForMaxTokens = true;
            }
          }
        }
      }

      if (resp.refusal && resp.refusal.refused) {
        const reason = resp.refusal.reason || '副 API 拒绝生成';
        setStatus(floorKey, {
          status: FLOOR_STATUS.REFUSED,
          floorIndex,
          refusalReason: reason,
          error: reason,
          retryable: true,
          usedWrapperRetry,
        });
        return { ok: false, refused: true, refusal: resp.refusal, floorKey, usedWrapperRetry };
      }

      if (!resp.ok) {
        const isTrunc = !!resp.truncated;
        const errText = isTrunc
          ? (providerCapped
              ? `输出达到当前接口允许的长度上限（${curMaxTokens}），可在「设置 → 高级与诊断」确认模型上限后重试`
              : `输出达到长度上限（已自动扩容至 ${curMaxTokens} 仍被截断），可在「设置 → 高级与诊断」调大最大输出长度后重试`)
          : (resp.error || '副 API 请求失败');
        setStatus(floorKey, {
          status: FLOOR_STATUS.ERROR,
          floorIndex,
          error: errText,
          retryable: true,
          usedWrapperRetry,
        });
        return { ok: false, error: errText, floorKey, usedWrapperRetry, ...(isTrunc ? { truncated: true } : {}) };
      }

      let extracted = extractJsonPayload(resp.content);
      if (!extracted.ok && !usedWrapperRetry && !needsEscalation(resp)) {
        usedWrapperRetry = true;
        const messagesRetry = buildExtractionMessages(stateSnapshot, {
          ...extractPromptOpts,
          hardenedNeutral: true,
        });
        const resp2 = await client.sendSlotRequest(cfg, 'primary', messagesRetry, {
          signal: controller.signal,
          isRetry: true,
          applyPrefill: false,
          maxTokens: curMaxTokens,
        });
        if (controller.signal.aborted || resp2.aborted) {
          if (inFlight.get(floorKey) === controller) inFlight.delete(floorKey);
          clearAbortedSyncing(floorKey);
          return { ok: false, aborted: true, floorKey };
        }
        if (resp2.refusal && resp2.refusal.refused) {
          resp = resp2;
        } else if (resp2.ok) {
          const ex2 = extractJsonPayload(resp2.content);
          if (ex2.ok) {
            resp = resp2;
            extracted = ex2;
          } else {
            extracted = ex2;
          }
        } else if (resp2.truncated) {
          resp = resp2;
        }
      }

      if (resp.refusal && resp.refusal.refused) {
        const reason = resp.refusal.reason || '后台模型拒绝生成';
        setStatus(floorKey, {
          status: FLOOR_STATUS.REFUSED,
          floorIndex,
          refusalReason: reason,
          error: reason,
          retryable: true,
          usedWrapperRetry,
        });
        return { ok: false, refused: true, refusal: resp.refusal, floorKey, usedWrapperRetry };
      }

      if (!extracted.ok) {
        const isTrunc = Boolean(resp.truncated || looksLikeTruncatedJson(resp.content));
        const errText = isTrunc
          ? `输出达到长度上限（已自动扩容至 ${curMaxTokens} 仍被截断），可在「设置 → 高级与诊断」调大最大输出长度后重试`
          : `模型未返回有效设定格式（${extracted.error}）`;
        setStatus(floorKey, {
          status: FLOOR_STATUS.ERROR,
          floorIndex,
          error: errText,
          retryable: true,
          usedWrapperRetry,
        });
        return { ok: false, error: errText, floorKey, usedWrapperRetry, ...(isTrunc ? { truncated: true } : {}) };
      }

      const validated = validateSubApiExtraction(extracted.data);
      if (!validated.ok) {
        const errText = `结构校验失败：${validated.error}`;
        setStatus(floorKey, {
          status: FLOOR_STATUS.ERROR,
          floorIndex,
          error: errText,
          retryable: true,
          usedWrapperRetry,
        });
        return { ok: false, error: errText, floorKey, usedWrapperRetry };
      }

      if (retriedForMaxTokens && typeof client.noteAdaptiveFloor === 'function') {
        client.noteAdaptiveFloor(cfg, 'primary', curMaxTokens);
      }

      // 串行提交，绝不与其他在途提取竞态覆盖
      return await runSerial(() => {
        if (controller.signal.aborted) {
          clearAbortedSyncing(floorKey);
          return { ok: false, aborted: true, floorKey };
        }
        const liveCtx = host && typeof host.getContext === 'function' ? host.getContext() : null;
        const liveChat = liveCtx && Array.isArray(liveCtx.chat) ? liveCtx.chat : null;
        if (startedInLiveChat && liveChat) {
          const stillAlive = liveChat.some((m) => m && !m.is_user && floorKeyOf(m) === floorKey);
          if (!stillAlive) {
            clearAbortedSyncing(floorKey);
            return { ok: false, aborted: true, stale: true, floorKey };
          }
        }
        const effectiveChat = (startedInLiveChat && liveChat) ? liveChat : chatMessages;

        const curState = store.loadState();
        const curOps = store.loadOps();
        const hadPendingForFloor = Array.isArray(curState.pendingQueue)
          && curState.pendingQueue.some((p) => p && p.floorKey === floorKey);
        const cleanedState = hadPendingForFloor
          ? { ...curState, pendingQueue: curState.pendingQueue.filter((p) => !p || p.floorKey !== floorKey) }
          : curState;

        let baseState = cleanedState;
        let baseOps = curOps;
        const laterPatches = [];
        if (curOps.patches && curOps.patches[floorKey] && curOps.basis) {
          const liveIndexByKey = new Map();
          effectiveChat.forEach((msg, idx) => {
            if (msg && !msg.is_user) liveIndexByKey.set(floorKeyOf(msg), idx);
          });
          const prePatches = {};
          const preOrder = [];
          const seenKeys = new Set();
          const orderedKeys = [
            ...(Array.isArray(curOps.patchOrder) ? curOps.patchOrder : []),
            ...Object.keys(curOps.patches),
          ];
          for (const k of orderedKeys) {
            if (seenKeys.has(k)) continue;
            seenKeys.add(k);
            const p = curOps.patches[k];
            if (!p || k === floorKey) continue;
            const kIdx = liveIndexByKey.has(k) ? liveIndexByKey.get(k) : Number(p.floorIndex);
            if (kIdx > floorIndex) {
              laterPatches.push([k, p]);
            } else {
              prePatches[k] = p;
              preOrder.push(k);
            }
          }
          const preOps = { ...curOps, patches: prePatches, patchOrder: preOrder };
          const preRebuilt = rebuildFromChat(preOps, effectiveChat, cleanedState);
          baseState = preRebuilt.state;
          baseOps = preRebuilt.opsLog;
        }

        const applied = applyFloorBatch(baseState, baseOps, {
          floorKey,
          floorIndex,
          scene: validated.scene,
          ops: validated.ops,
          predictedNextIds: validated.predictedNextIds,
          conflicts: validated.conflicts,
          questions: validated.questions,
          autoGovernance: true,
          aiCreated: true,
        });

        let finalState = applied.state;
        let finalOps = applied.opsLog;
        if (laterPatches.length > 0) {
          for (const [lk, lp] of laterPatches) {
            finalOps.patches[lk] = lp;
            if (!finalOps.patchOrder.includes(lk)) finalOps.patchOrder.push(lk);
          }
          const fullRebuilt = rebuildFromChat(finalOps, effectiveChat, applied.state);
          finalState = fullRebuilt.state;
          finalOps = fullRebuilt.opsLog;
        }

        const { opsLog: compacted } = compactOpsLog(finalOps, effectiveChat, LIMITS.MAX_OPS_WINDOW);
        store.saveState(finalState);
        store.saveOps(compacted);

        const status = applied.pendingAdded.length > 0 ? FLOOR_STATUS.PENDING_REVIEW : FLOOR_STATUS.OK;
        setStatus(floorKey, {
          status,
          floorIndex,
          appliedCount: applied.appliedOps.length,
          pendingCount: applied.pendingAdded.length,
          rejectedCount: validated.rejectedOps.length,
          summaries: applied.auditEntry.summaries || [],
          refusalReason: '',
          error: '',
          retryable: false,
          usedWrapperRetry,
        });

        return {
          ok: true,
          floorKey,
          status,
          appliedCount: applied.appliedOps.length,
          pendingCount: applied.pendingAdded.length,
          rejectedOps: validated.rejectedOps,
          usedWrapperRetry,
          state: finalState,
          opsLog: compacted,
        };
      });
    } catch (err) {
      if (controller.signal.aborted) {
        clearAbortedSyncing(floorKey);
        return { ok: false, aborted: true, floorKey };
      }
      const msg = String((err && err.message) || err || '提取异常');
      setStatus(floorKey, {
        status: FLOOR_STATUS.ERROR,
        floorIndex,
        error: msg,
        retryable: true,
      });
      return { ok: false, error: msg, floorKey };
    } finally {
      if (inFlight.get(floorKey) === controller) {
        inFlight.delete(floorKey);
      }
    }
  }

  async function catchUpUnsyncedFloors({ config, chatMessages, maxFloors = 10, includeOpening = false } = {}) {
    if (!Array.isArray(chatMessages)) return { ok: true, results: [] };
    const ops = store.loadOps();
    const missing = listUnsyncedFloorIndices(chatMessages, ops, Object.fromEntries(floorStatuses.entries()), { includeOpening });
    const targetIndices = missing.slice(-Math.max(1, maxFloors));
    const results = [];
    for (const idx of targetIndices) {
      const r = await extractFloor({ config, chatMessages, floorIndex: idx, force: true });
      results.push(r);
    }
    return { ok: true, results };
  }

  function skipFloor(floorKey) {
    cancelFloor(floorKey);
    return setStatus(floorKey, {
      status: FLOOR_STATUS.SKIPPED,
      error: '',
      refusalReason: '',
      retryable: false,
    });
  }

  function applyQuickNote({ floorKey, floorIndex = -1, scenePatch = null, ops = [] } = {}) {
    const curState = store.loadState();
    const curOps = store.loadOps();
    const applied = applyFloorBatch(curState, curOps, {
      floorKey: String(floorKey || ''),
      floorIndex,
      scene: scenePatch,
      ops,
      autoGovernance: false,
      aiCreated: false,
    });
    store.saveState(applied.state, { immediate: true });
    store.saveOps(applied.opsLog, { immediate: true });
    if (floorKey) {
      setStatus(floorKey, {
        status: FLOOR_STATUS.OK,
        floorIndex,
        appliedCount: applied.appliedOps.length,
        pendingCount: 0,
        summaries: applied.auditEntry.summaries || [],
        refusalReason: '',
        error: '',
        retryable: false,
      });
    }
    return {
      ok: true,
      state: applied.state,
      opsLog: applied.opsLog,
      appliedCount: applied.appliedOps.length,
    };
  }

  return {
    shouldAutoExtractOnTurn,
    extractFloor,
    catchUpUnsyncedFloors,
    skipFloor,
    applyQuickNote,
    cancelFloor,
    cancelAll,
    cancelStaleFloors,
    getFloorStatus: (fk) => (floorStatuses.has(fk) ? { ...floorStatuses.get(fk) } : null),
    getAllStatuses: () => Object.fromEntries(Array.from(floorStatuses.entries()).map(([k, v]) => [k, { ...v }])),
    isBusy: () => inFlight.size > 0,
  };
}
