/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑨：副 API 双槽、破限包装层、预算题材、迁移与设置
 * ============================================================ */
import { BUDGET_PRESETS, GENRE_PRESETS } from '../../core/constants.js';
import { escapeHtml } from '../dom.js';

function slotFormHtml(prefix, title, slot, profiles, extraHeaderHtml = '') {
  const isProfile = slot.backend === 'st_profile';
  const profOpts = profiles.length
    ? profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${slot.stProfileId === p.id ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.model || p.api)})</option>`).join('')
    : '<option value="">（未检测到 ST Connection Profile）</option>';
  return `
    <div class="wb4-card" data-slot="${escapeHtml(prefix)}">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h3 class="wb4-card-title">${escapeHtml(title)}</h3></div>
        <div class="wb4-card-acts">
          ${extraHeaderHtml}
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:test_slot" data-slot="${escapeHtml(prefix)}">测试连通性</button>
        </div>
      </div>
      <div class="wb4-grid-2">
        <div class="wb4-field"><label>接入方式</label>
          <select class="wb4-select" data-set="${prefix}.backend">
            <option value="custom_openai" ${!isProfile ? 'selected' : ''}>独立 OpenAI 兼容端点</option>
            <option value="st_profile" ${isProfile ? 'selected' : ''}>复用 ST Connection Profile</option>
          </select>
        </div>
        <div class="wb4-field"><label>ST Profile</label><select class="wb4-select" data-set="${prefix}.stProfileId">${profOpts}</select></div>
      </div>
      <div class="wb4-grid-3">
        <div class="wb4-field"><label>API 地址 (baseUrl)</label><input class="wb4-input" data-set="${prefix}.baseUrl" value="${escapeHtml(slot.baseUrl)}" placeholder="https://api.example.com/v1" /></div>
        <div class="wb4-field"><label>API Key</label><input class="wb4-input" type="password" data-set="${prefix}.apiKey" value="${escapeHtml(slot.apiKey)}" placeholder="sk-..." /></div>
        <div class="wb4-field"><label>模型名</label><input class="wb4-input" data-set="${prefix}.model" value="${escapeHtml(slot.model)}" placeholder="如 gemini-2.5-flash" /></div>
      </div>
      <div class="wb4-grid-3">
        <div class="wb4-field"><label>最大输出 Token</label><input class="wb4-input" type="number" data-set="${prefix}.maxTokens" value="${escapeHtml(slot.maxTokens)}" /></div>
        <div class="wb4-field"><label>Temperature</label><input class="wb4-input" type="number" step="0.1" data-set="${prefix}.temperature" value="${escapeHtml(slot.temperature == null ? '' : slot.temperature)}" /></div>
        <div class="wb4-field"><label>超时 (ms)</label><input class="wb4-input" type="number" data-set="${prefix}.timeoutMs" value="${escapeHtml(slot.timeoutMs)}" /></div>
      </div>
    </div>`;
}

export function render(viewCtx) {
  const { subApiConfig, uiPrefs, stProfiles, legacyInfo, state, uiState } = viewCtx;
  const cfg = subApiConfig;
  const wp = cfg.wrapperPreset || {};
  const presetExtract = uiState.presetExtract || null;

  const extractHtml = presetExtract
    ? `<div style="margin-top:8px;border-top:1px solid var(--wb4-border);padding-top:8px;">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;">
          <strong>从「${escapeHtml(presetExtract.presetName)}」识别到 ${presetExtract.candidates.length} 段候选</strong>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="set:apply_preset_extract">应用勾选破限段</button>
        </div>
        ${presetExtract.candidates.map((c) => `
          <label class="wb4-row" style="font-size:12px;padding:3px 0;">
            <input type="checkbox" data-pe-id="${escapeHtml(c.identifier)}" ${c.recommendedSelected ? 'checked' : ''} />
            <strong>${escapeHtml(c.name)}</strong>
            <span class="wb4-badge">${escapeHtml(c.category)}</span>
            <span class="wb4-sub">${escapeHtml(c.length)} 字</span>
          </label>`).join('')}
      </div>`
    : '';

  const ratios = uiPrefs.budgetRatios || { archive: 0.55, chronicle: 0.2, threads: 0.15, index: 0.1 };
  const genreOpts = GENRE_PRESETS
    .map((p) => `<option value="${escapeHtml(p.id)}" ${state.genrePreset === p.id ? 'selected' : ''}>${escapeHtml(p.name)} — ${escapeHtml(p.description)}</option>`)
    .join('');

  return `
    <div data-wb4-settings-root>
      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">副 API 总控（双槽位精简架构）</h3><div class="wb4-sub">只保留「主力提取槽」与可选「发前精筛槽」，支持一键共用同一配置。</div></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="set:save">保存全部设置</button></div>
        </div>
        <div class="wb4-row" style="margin-bottom:10px;">
          <label class="wb4-row" style="gap:4px;font-size:12px;"><input type="checkbox" data-set="enabled" ${cfg.enabled ? 'checked' : ''} />启用后台副 API 自动维护</label>
          <label class="wb4-row" style="gap:4px;font-size:12px;"><input type="checkbox" data-set="enablePreTurnSelector" ${cfg.enablePreTurnSelector ? 'checked' : ''} />开启 Mode B 发前精筛</label>
          <label class="wb4-row" style="gap:4px;font-size:12px;"><input type="checkbox" data-set="mvuReadOnlyBridge" ${cfg.mvuReadOnlyBridge ? 'checked' : ''} />启用可选 MVU 只读桥接</label>
        </div>
        <div class="wb4-grid-3">
          <div class="wb4-field"><label>回后提取节奏</label>
            <select class="wb4-select" data-set="cadence">
              <option value="every_turn" ${cfg.cadence === 'every_turn' ? 'selected' : ''}>每轮静默异步（推荐）</option>
              <option value="every_n_turns" ${cfg.cadence === 'every_n_turns' ? 'selected' : ''}>每 N 轮批处理</option>
              <option value="manual" ${cfg.cadence === 'manual' ? 'selected' : ''}>仅手动同步</option>
            </select>
          </div>
          <div class="wb4-field"><label>批处理间隔轮数</label><input class="wb4-input" type="number" min="2" max="20" data-set="batchIntervalTurns" value="${escapeHtml(cfg.batchIntervalTurns)}" /></div>
          <div class="wb4-field"><label>发前精筛超时熔断 (ms)</label><input class="wb4-input" type="number" min="500" max="15000" data-set="selectorTimeoutMs" value="${escapeHtml(cfg.selectorTimeoutMs)}" /></div>
        </div>
      </div>

      ${slotFormHtml('primary', '槽位① 主力提取槽 (Primary)', cfg.primary, stProfiles || [])}
      ${slotFormHtml(
        'selector',
        '槽位② 发前精筛槽 (Selector · 可选)',
        cfg.selector,
        stProfiles || [],
        `<label class="wb4-row" style="gap:4px;font-size:12px;"><input type="checkbox" data-set="selector.sharePrimary" ${cfg.selector.sharePrimary ? 'checked' : ''} />共用主力槽</label>`
      )}

      <div class="wb4-card">
        <div class="wb4-card-head">
          <div class="wb4-card-info"><h3 class="wb4-card-title">四层防拒答 · 可插拔破限预设包装层</h3><div class="wb4-sub">默认「仅拒答重试时自动挂载」，日常零 Token 浪费。</div></div>
          <div class="wb4-card-acts"><button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:import_st_preset">从 ST 预设 JSON 抽取</button></div>
        </div>
        <div class="wb4-grid-3">
          <div class="wb4-field"><label>触发策略</label>
            <select class="wb4-select" data-set="wp.triggerMode">
              <option value="on_refusal" ${wp.triggerMode === 'on_refusal' ? 'selected' : ''}>仅拒答重试时挂载（推荐）</option>
              <option value="always" ${wp.triggerMode === 'always' ? 'selected' : ''}>始终启用</option>
              <option value="off" ${wp.triggerMode === 'off' ? 'selected' : ''}>关闭包装层</option>
            </select>
          </div>
          <div class="wb4-field"><label>Assistant Prefill 预填</label><input class="wb4-input" data-set="wp.prefill" value="${escapeHtml(wp.prefill || '')}" /></div>
          <div class="wb4-field"><label>Gemini 安全过滤</label><label class="wb4-row" style="gap:4px;margin-top:8px;font-size:12px;"><input type="checkbox" data-set="wp.geminiSafetyBlockNone" ${wp.geminiSafetyBlockNone !== false ? 'checked' : ''} />自动附带 BLOCK_NONE/OFF</label></div>
        </div>
        <div class="wb4-field"><label>包装壳 System 内容（支持 {{TASK_PROMPT}} / {{TRANSCRIPT}}）</label><textarea class="wb4-textarea" data-set="wp.systemText">${escapeHtml((wp.messages && wp.messages[0] && wp.messages[0].content) || '')}</textarea></div>
        ${extractHtml}
      </div>

      <div class="wb4-grid-2">
        <div class="wb4-card">
          <h3 class="wb4-card-title" style="margin-bottom:8px;">Token 预算与分区配比</h3>
          <div class="wb4-row" style="margin-bottom:8px;">
            ${Object.values(BUDGET_PRESETS).map((bp) => `<button type="button" class="wb4-btn wb4-btn-sm ${uiPrefs.budgetPreset === bp.id ? 'active' : ''}" data-wb4-action="set:budget_preset" data-val="${bp.id}">${escapeHtml(bp.name)} (${bp.totalTokens})</button>`).join('')}
          </div>
          <div class="wb4-field"><label>自定义总 Token 上限</label><input class="wb4-input" type="number" min="500" max="32000" data-set="ui.budgetCustomTokens" value="${escapeHtml(uiPrefs.budgetCustomTokens)}" /></div>
          <div class="wb4-grid-2">
            <div class="wb4-field"><label>档案/状态占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.archive" value="${escapeHtml(ratios.archive)}" /></div>
            <div class="wb4-field"><label>编年史占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.chronicle" value="${escapeHtml(ratios.chronicle)}" /></div>
            <div class="wb4-field"><label>伏笔/方向占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.threads" value="${escapeHtml(ratios.threads)}" /></div>
            <div class="wb4-field"><label>L0 目录占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.index" value="${escapeHtml(ratios.index)}" /></div>
          </div>
        </div>

        <div class="wb4-card">
          <h3 class="wb4-card-title" style="margin-bottom:8px;">题材预设、外观与迁移备份</h3>
          <div class="wb4-field"><label>当前聊天题材状态模板</label><select class="wb4-select" data-wb4-change="set:genre">${genreOpts}</select></div>
          <div class="wb4-field"><label>界面主题</label>
            <select class="wb4-select" data-set="ui.theme">
              <option value="dark" ${uiPrefs.theme === 'dark' ? 'selected' : ''}>精致暗色工作台（默认）</option>
              <option value="light" ${uiPrefs.theme === 'light' ? 'selected' : ''}>高对比浅色维基风</option>
              <option value="auto" ${uiPrefs.theme === 'auto' ? 'selected' : ''}>自动跟随系统明暗</option>
            </select>
          </div>
          <div class="wb4-row" style="margin-bottom:10px;">
            <label class="wb4-row" style="gap:4px;font-size:12px;"><input type="checkbox" data-set="ui.showHudBall" ${uiPrefs.showHudBall ? 'checked' : ''} />显示悬浮状态球</label>
            <label class="wb4-row" style="gap:4px;font-size:12px;"><input type="checkbox" data-set="ui.showFloorCapsules" ${uiPrefs.showFloorCapsules ? 'checked' : ''} />显示楼层微胶囊</label>
          </div>
          <div class="wb4-row">
            ${legacyInfo && legacyInfo.found ? '<button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="set:migrate_v3">一键无损迁移 v3 数据</button>' : ''}
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:export_json">导出全库 JSON</button>
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:import_json">导入 JSON</button>
          </div>
        </div>
      </div>
    </div>`;
}

function collectSettings(panelEl, currentSubApi, currentUiPrefs) {
  const root = panelEl.querySelector('[data-wb4-settings-root]');
  if (!root) return { subApi: currentSubApi, uiPrefs: currentUiPrefs };
  const val = (k) => root.querySelector(`[data-set="${k}"]`)?.value;
  const chk = (k) => !!root.querySelector(`[data-set="${k}"]`)?.checked;
  const num = (k, fb) => {
    const n = Number(val(k));
    return Number.isFinite(n) ? n : fb;
  };
  const nextSub = {
    ...currentSubApi,
    enabled: chk('enabled'),
    enablePreTurnSelector: chk('enablePreTurnSelector'),
    mvuReadOnlyBridge: chk('mvuReadOnlyBridge'),
    cadence: val('cadence') || 'every_turn',
    batchIntervalTurns: num('batchIntervalTurns', 3),
    selectorTimeoutMs: num('selectorTimeoutMs', 3000),
    primary: {
      ...currentSubApi.primary,
      backend: val('primary.backend') || 'custom_openai',
      stProfileId: val('primary.stProfileId') || '',
      baseUrl: val('primary.baseUrl') || '',
      apiKey: val('primary.apiKey') || '',
      model: val('primary.model') || '',
      maxTokens: num('primary.maxTokens', 1800),
      temperature: val('primary.temperature') === '' ? null : num('primary.temperature', 0.2),
      timeoutMs: num('primary.timeoutMs', 45000),
      geminiSafetyBlockNone: chk('wp.geminiSafetyBlockNone'),
    },
    selector: {
      ...currentSubApi.selector,
      sharePrimary: chk('selector.sharePrimary'),
      backend: val('selector.backend') || 'custom_openai',
      stProfileId: val('selector.stProfileId') || '',
      baseUrl: val('selector.baseUrl') || '',
      apiKey: val('selector.apiKey') || '',
      model: val('selector.model') || '',
      maxTokens: num('selector.maxTokens', 256),
      temperature: val('selector.temperature') === '' ? null : num('selector.temperature', 0),
      timeoutMs: num('selector.timeoutMs', 3000),
      geminiSafetyBlockNone: chk('wp.geminiSafetyBlockNone'),
    },
    wrapperPreset: {
      ...currentSubApi.wrapperPreset,
      triggerMode: val('wp.triggerMode') || 'on_refusal',
      prefill: val('wp.prefill') ?? '',
      geminiSafetyBlockNone: chk('wp.geminiSafetyBlockNone'),
      messages: [{ role: 'system', content: val('wp.systemText') || '' }],
    },
  };
  const nextUi = {
    ...currentUiPrefs,
    theme: val('ui.theme') || 'dark',
    showHudBall: chk('ui.showHudBall'),
    showFloorCapsules: chk('ui.showFloorCapsules'),
    budgetCustomTokens: num('ui.budgetCustomTokens', 4000),
    budgetRatios: {
      archive: num('ratio.archive', 0.55),
      chronicle: num('ratio.chronicle', 0.2),
      threads: num('ratio.threads', 0.15),
      index: num('ratio.index', 0.1),
    },
  };
  return { subApi: nextSub, uiPrefs: nextUi };
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, panelEl, subApiConfig, uiPrefs, uiState } = viewCtx;
  if (action === 'set:save') {
    const next = collectSettings(panelEl, subApiConfig, uiPrefs);
    actions.saveSettings(next.subApi, next.uiPrefs);
    modal.toast('设置已保存', 'info');
    return true;
  }
  if (action === 'set:test_slot') {
    const next = collectSettings(panelEl, subApiConfig, uiPrefs);
    actions.saveSettings(next.subApi, next.uiPrefs);
    await actions.testSubApiSlot(el.getAttribute('data-slot') || 'primary');
    return true;
  }
  if (action === 'set:budget_preset') {
    const presetId = el.getAttribute('data-val');
    const bp = BUDGET_PRESETS[presetId];
    if (bp) {
      actions.saveSettings(subApiConfig, { ...uiPrefs, budgetPreset: bp.id, budgetCustomTokens: bp.totalTokens });
    }
    return true;
  }
  if (action === 'set:genre') {
    actions.applyGenrePreset(el.value);
    return true;
  }
  if (action === 'set:migrate_v3') {
    await actions.runLegacyMigration();
    return true;
  }
  if (action === 'set:import_st_preset') {
    const raw = await modal.promptInput({
      title: '粘贴 SillyTavern Chat Completion Preset JSON',
      placeholder: '{"name":"...","prompts":[...],"prompt_order":[...]}',
      multiline: true,
      confirmText: '解析候选',
    });
    if (!raw) return true;
    const ex = actions.parseStPresetJson(raw);
    if (ex) {
      uiState.presetExtract = ex;
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'set:apply_preset_extract') {
    if (!uiState.presetExtract) return true;
    const ids = [];
    for (const chk of panelEl.querySelectorAll('[data-pe-id]')) {
      if (chk.checked) ids.push(chk.getAttribute('data-pe-id'));
    }
    const wrapper = uiState.presetExtract.buildWrapper(ids);
    actions.saveSettings({ ...subApiConfig, wrapperPreset: wrapper }, uiPrefs);
    uiState.presetExtract = null;
    modal.toast('已应用抽取的破限包装壳', 'info');
    viewCtx.rerender();
    return true;
  }
  if (action === 'set:export_json') {
    actions.exportWorldJson();
    return true;
  }
  if (action === 'set:import_json') {
    const raw = await modal.promptInput({
      title: '导入世界基底 v4 JSON（或 v3 便携中文 JSON）',
      multiline: true,
      confirmText: '导入',
    });
    if (raw) actions.importWorldJson(raw);
    return true;
  }
  return false;
}
