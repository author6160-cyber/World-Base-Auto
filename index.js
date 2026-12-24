/* ============================================================
 * 世界基底（自动）v4.0.0 · SillyTavern 原生扩展入口
 * ------------------------------------------------------------
 * 模块化纯前端架构，零酒馆助手（Tavern Helper）依赖：
 *   - Core: Schema / Validator / Store / EventSourcing / MigrateV3
 *   - Director: 单轮导演指令（oneShotAlive）/ 上帝模式 / 场景覆写
 *   - Scheduler: 多维本地评分 + 图谱扩展 + 三档 LOD 硬预算 + 4 槽注入
 *   - Sub-API: 严格双槽（primary + 可选 selector）+ 四层防拒答体系
 *   - UI: 9 视图双端暗/浅色工作台 + 聊天楼层微胶囊 + 可折叠悬浮球
 * ============================================================ */
import { WB4_VERSION } from './src/core/constants.js';
import { createWorldBaseV4Runtime, stripLegacyWorldEdit } from './src/runtime/app.js';

export { WB4_VERSION, stripLegacyWorldEdit };

const EXT_TAG = '[世界基底（自动）v4]';
const warn = (...a) => {
  try {
    console.warn(EXT_TAG, ...a);
  } catch (e) {}
};

let runtime = null;
let extActive = false;

export async function worldBaseV4Interceptor(chat, contextSize, abort, type) {
  if (!extActive || !runtime) return;
  await runtime.interceptor(chat, contextSize, abort, type);
}

// 必须挂载到 globalThis，供 SillyTavern 按 manifest.generate_interceptor 名称调用
globalThis.worldBaseV4Interceptor = worldBaseV4Interceptor;

export function activate(opts = {}) {
  if (extActive && runtime) return runtime;
  const getST = opts.getST || (() => globalThis.SillyTavern);
  let st = null;
  try {
    st = getST();
  } catch (e) {
    st = null;
  }
  if (!st || typeof st.getContext !== 'function') {
    warn('拿不到 SillyTavern 上下文，跳过启动。');
    return null;
  }

  runtime = createWorldBaseV4Runtime(opts);
  runtime.activate();
  extActive = true;

  globalThis.__worldBaseV4Ext = {
    version: WB4_VERSION,
    openWorkbench: (tab = null) => runtime && runtime.openWorkbench(tab),
    closeWorkbench: () => runtime && runtime.closeWorkbench(),
    getLatestSchedule: () => (runtime ? runtime.getLatestSchedule() : null),
    getState: () => (runtime ? runtime.getState() : null),
    getFloorStatuses: () => (runtime ? runtime.getFloorStatuses() : {}),
    teardown: teardownExtension,
  };

  return runtime;
}

export function teardownExtension() {
  if (!extActive && !runtime) return;
  extActive = false;
  const current = runtime;
  runtime = null;
  if (current) {
    try {
      current.teardown();
    } catch (e) {
      warn('卸载清理异常：', e);
    }
  }
  delete globalThis.__worldBaseV4Ext;
}

export function onEnable() {
  return activate();
}

export function onDisable() {
  teardownExtension();
}

export function onDelete() {
  teardownExtension();
}

/* 兼容未自动调用 hooks.activate 的 ST 版本：DOM 就绪后幂等启动 */
function autoBoot() {
  if (globalThis.__WB4_EXT_NO_AUTOBOOT) return;
  if (typeof globalThis.$ === 'function') {
    globalThis.$(() => {
      if (!extActive && globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
        activate();
      }
    });
  } else if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          if (!extActive && globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
            activate();
          }
        },
        { once: true },
      );
    } else if (globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
      activate();
    }
  }
}

autoBoot();
