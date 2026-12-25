/* ============================================================
 * 世界基底（自动）v5.0.0 · 零全局正则 <world_edit> 显示层隐藏控制器
 * ------------------------------------------------------------
 * 完整移植 v3.2.0 实战方案：
 *   - 仅重绘 .mes_text DOM（绝不改动 ctx.chat[i].mes 原文）；
 *   - 支持流式输出截尾隐藏与 MutationObserver 防闪烁兜底；
 *   - 使用 data-wb4-hide-fp 指纹避免重复重绘死循环；
 *   - 卸载或关闭隐藏开关时 100% 断开观察器并还原显示。
 * ============================================================ */
import { hashString } from '../core/schema.js';
import { WE_OPEN_RE, stripWorldEdit } from '../core/world-edit.js';

export function createWorldEditDisplayHider({ host, doc = null, isEnabled = () => true } = {}) {
  let observer = null;
  let scheduledTimer = null;

  function getDoc() {
    if (doc) return doc;
    return typeof document !== 'undefined' ? document : null;
  }

  function enabledNow() {
    try {
      return Boolean(isEnabled());
    } catch (e) {
      return true;
    }
  }

  function hideOneMessage(mesId, opts = {}) {
    if (!enabledNow()) return false;
    const d = getDoc();
    if (!d || typeof d.querySelector !== 'function') return false;
    const c = host && typeof host.getContext === 'function' ? host.getContext() : null;
    const chat = c && Array.isArray(c.chat) ? c.chat : [];
    const id = Number(mesId);
    if (!Number.isInteger(id) || id < 0 || id >= chat.length) return false;
    const msg = chat[id];
    if (!msg || msg.is_user) return false;

    const sourceMes = (opts && typeof opts.overrideMes === 'string' && opts.overrideMes)
      ? opts.overrideMes
      : (typeof msg.mes === 'string' ? msg.mes : '');
    if (!sourceMes || !WE_OPEN_RE.test(sourceMes)) return false;

    const el = d.querySelector(`#chat .mes[mesid="${id}"] .mes_text`);
    if (!el) return false;

    const streaming = Boolean(opts && opts.streaming);
    const cleanMes = stripWorldEdit(sourceMes, { streaming });
    const fp = `${streaming ? 'S' : 'F'}|${sourceMes.length}|${hashString(sourceMes)}`;

    if (el.dataset && el.dataset.wb4HideFp === fp && !WE_OPEN_RE.test(el.textContent || '')) {
      return false;
    }

    if (c && typeof c.messageFormatting === 'function') {
      try {
        const html = c.messageFormatting(cleanMes, msg.name, msg.is_system, msg.is_user, id);
        if (typeof html === 'string' && el.innerHTML !== html) {
          el.innerHTML = html;
        }
      } catch (e) {
        // 兜底：若宿主 messageFormatting 抛错，退回安全的 DOM 标签清理
        try {
          if (typeof el.querySelectorAll === 'function') {
            for (const n of el.querySelectorAll('world_edit, custom-world_edit')) {
              if (n && typeof n.remove === 'function') n.remove();
            }
          }
          const next = stripWorldEdit(el.innerHTML || '', { streaming });
          if (next !== el.innerHTML) el.innerHTML = next;
        } catch (err) {}
      }
    } else {
      try {
        if (typeof el.querySelectorAll === 'function') {
          for (const n of el.querySelectorAll('world_edit, custom-world_edit')) {
            if (n && typeof n.remove === 'function') n.remove();
          }
        }
        const cur = el.innerHTML || '';
        const next = stripWorldEdit(cur, { streaming });
        if (next !== cur) el.innerHTML = next;
      } catch (e) {}
    }

    if (el.dataset) el.dataset.wb4HideFp = fp;
    return true;
  }

  function hideAllRendered() {
    if (!enabledNow()) return 0;
    const d = getDoc();
    if (!d || typeof d.querySelectorAll !== 'function') return 0;
    let count = 0;
    for (const node of d.querySelectorAll('#chat .mes[mesid]')) {
      const mid = node.getAttribute('mesid');
      if (mid != null && mid !== '' && hideOneMessage(Number(mid), { streaming: false })) {
        count += 1;
      }
    }
    return count;
  }

  function restoreAllRendered() {
    const d = getDoc();
    if (!d || typeof d.querySelectorAll !== 'function') return;
    const c = host && typeof host.getContext === 'function' ? host.getContext() : null;
    const chat = c && Array.isArray(c.chat) ? c.chat : [];
    for (const node of d.querySelectorAll('#chat .mes[mesid]')) {
      const mid = Number(node.getAttribute('mesid'));
      const el = typeof node.querySelector === 'function' ? node.querySelector('.mes_text') : null;
      if (!el || !el.dataset || !el.dataset.wb4HideFp) continue;
      delete el.dataset.wb4HideFp;
      const msg = chat[mid];
      if (msg && c && typeof c.messageFormatting === 'function') {
        try {
          el.innerHTML = c.messageFormatting(msg.mes, msg.name, msg.is_system, msg.is_user, mid);
        } catch (e) {}
      }
    }
  }

  function stopObserver() {
    if (scheduledTimer) {
      clearTimeout(scheduledTimer);
      scheduledTimer = null;
    }
    if (observer) {
      try {
        observer.disconnect();
      } catch (e) {}
      observer = null;
    }
  }

  function startObserver() {
    stopObserver();
    if (!enabledNow()) return;
    const d = getDoc();
    const MO = typeof MutationObserver === 'function' ? MutationObserver : null;
    if (!d || !MO || typeof d.getElementById !== 'function') return;
    const chatEl = d.getElementById('chat');
    if (!chatEl) return;

    observer = new MO(() => {
      if (!enabledNow() || scheduledTimer) return;
      scheduledTimer = setTimeout(() => {
        scheduledTimer = null;
        if (enabledNow()) hideAllRendered();
      }, 30);
    });
    try {
      observer.observe(chatEl, { childList: true, subtree: true });
    } catch (e) {
      stopObserver();
    }
  }

  function teardown() {
    stopObserver();
    restoreAllRendered();
  }

  return {
    hideOneMessage,
    hideAllRendered,
    restoreAllRendered,
    startObserver,
    stopObserver,
    teardown,
  };
}
