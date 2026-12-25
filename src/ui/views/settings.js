/* ============================================================
 * 世界基底（自动）v4.0 · 视图⑨：副 API 双槽、破限包装层、预算题材、迁移与设置
 * ============================================================ */
import { BUDGET_PRESETS, GENRE_PRESETS } from '../../core/constants.js';
import { escapeHtml } from '../dom.js';

function slotConnectionHtml(prefix, slot, profiles) {
  const isProfile = slot.backend === 'st_profile';
  const profOpts = profiles.length
    ? [
        `<option value="" ${!slot.stProfileId ? 'selected' : ''}>— 请选择酒馆连接配置 —</option>`,
        ...profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${slot.stProfileId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}${p.model ? ` (${escapeHtml(p.model)})` : ''}</option>`),
      ].join('')
    : '<option value="">（未检测到酒馆连接配置）</option>';

  const selectedProfile = isProfile ? profiles.find((p) => p.id === slot.stProfileId) || null : null;
  const profileSummaryHtml = selectedProfile
    ? `<div class="wb4-profile-summary">
         <div><strong>已选中：</strong>${escapeHtml(selectedProfile.name)}</div>
         <div class="wb4-sub">默认模型：${escapeHtml(selectedProfile.model || '未指定')} · 来源：${escapeHtml(selectedProfile.source || selectedProfile.api || '酒馆配置')}</div>
         <div class="wb4-sub">接口地址与密钥自动沿用此配置，无需在下方重复填写。</div>
       </div>`
    : `<div class="wb4-profile-summary">
         <div class="wb4-sub">选择一个已在酒馆「连接管理」中配好的预设，即可直接复用其接口地址与密钥；如需完全独立的地址或密钥，请切换回「独立 OpenAI 兼容接口」。</div>
       </div>`;

  const connectionFieldsHtml = isProfile
    ? `
      <div class="wb4-field">
        <label>酒馆连接配置</label>
        <select class="wb4-select" data-set="${prefix}.stProfileId" data-wb4-change="set:sync_form">${profOpts}</select>
      </div>
      ${profileSummaryHtml}
      <div class="wb4-field">
        <label>覆盖模型名（选填）</label>
        <input class="wb4-input" data-set="${prefix}.model" value="${escapeHtml(slot.model)}" placeholder="留空沿用配置默认模型；填写则仅临时切换模型名（如 gemini-2.5-flash）" />
      </div>`
    : `
      <div class="wb4-grid-3">
        <div class="wb4-field"><label>接口地址</label><input class="wb4-input" data-set="${prefix}.baseUrl" value="${escapeHtml(slot.baseUrl)}" placeholder="https://api.example.com/v1" /></div>
        <div class="wb4-field"><label>密钥（API Key）</label><input class="wb4-input" type="password" data-set="${prefix}.apiKey" value="${escapeHtml(slot.apiKey)}" placeholder="sk-..." /></div>
        <div class="wb4-field"><label>模型名</label><input class="wb4-input" data-set="${prefix}.model" value="${escapeHtml(slot.model)}" placeholder="如 gemini-2.5-flash" /></div>
      </div>`;

  return `
    <div class="wb4-field">
      <label>连接方式</label>
      <select class="wb4-select" data-set="${prefix}.backend" data-wb4-change="set:sync_form">
        <option value="custom_openai" ${!isProfile ? 'selected' : ''}>独立 OpenAI 兼容接口</option>
        <option value="st_profile" ${isProfile ? 'selected' : ''}>复用酒馆连接配置</option>
      </select>
    </div>
    ${connectionFieldsHtml}`;
}

function slotTestResultHtml(slotName, uiState) {
  const res = uiState && uiState.slotTestResult;
  if (!res || res.slot !== slotName || !res.message) return '';
  const cls = res.ok ? 'wb4-inline-alert-ok' : 'wb4-inline-alert-error';
  return `<div class="wb4-inline-alert ${cls}" data-slot-test-result="${escapeHtml(slotName)}" role="${res.ok ? 'status' : 'alert'}">
    <div class="wb4-inline-alert-text">${escapeHtml(res.message)}</div>
  </div>`;
}

function slotFormHtml(prefix, title, slot, profiles, opts = {}) {
  const { extraHeaderHtml = '', sharePrimary = false, uiState = null } = opts;
  const testing = !!(uiState && uiState.testingSlot === prefix);
  const resultHtml = slotTestResultHtml(prefix, uiState);
  if (sharePrimary) {
    return `
      <div class="wb4-card" style="background:var(--wb4-bg);" data-slot="${escapeHtml(prefix)}">
        <div class="wb4-card-head">
          <div class="wb4-card-info">
            <h4 class="wb4-card-title" style="font-size:13px;">${escapeHtml(title)}</h4>
            <div class="wb4-sub">当前共用主力模型的连接与模型，下方仅调整辅助挑选时的长度与超时限制。</div>
          </div>
          <div class="wb4-card-acts">
            ${extraHeaderHtml}
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:test_slot" data-slot="${escapeHtml(prefix)}" ${testing ? 'disabled' : ''}>${testing ? '测试中…' : '测试连通'}</button>
          </div>
        </div>
        <div class="wb4-grid-3">
          <div class="wb4-field"><label>最大输出长度（留空自动）</label><input class="wb4-input" type="number" min="0" data-set="${prefix}.maxTokens" value="${escapeHtml(slot.maxTokens > 0 ? slot.maxTokens : '')}" placeholder="${prefix === 'selector' ? '自动（常规 1024 / 推理 2048）' : '自动（常规 8192 / 推理 16384）'}" /></div>
          <div class="wb4-field"><label>随机度（Temperature）</label><input class="wb4-input" type="number" step="0.1" data-set="${prefix}.temperature" value="${escapeHtml(slot.temperature == null ? '' : slot.temperature)}" /></div>
          <div class="wb4-field"><label>超时时间（毫秒）</label><input class="wb4-input" type="number" data-set="${prefix}.timeoutMs" value="${escapeHtml(slot.timeoutMs)}" /></div>
        </div>
        ${resultHtml}
      </div>`;
  }

  return `
    <div class="wb4-card" style="background:var(--wb4-bg);" data-slot="${escapeHtml(prefix)}">
      <div class="wb4-card-head">
        <div class="wb4-card-info"><h4 class="wb4-card-title" style="font-size:13px;">${escapeHtml(title)}</h4></div>
        <div class="wb4-card-acts">
          ${extraHeaderHtml}
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:test_slot" data-slot="${escapeHtml(prefix)}" ${testing ? 'disabled' : ''}>${testing ? '测试中…' : '测试连通'}</button>
        </div>
      </div>
      ${slotConnectionHtml(prefix, slot, profiles)}
      <div class="wb4-grid-3">
        <div class="wb4-field"><label>最大输出长度（留空自动）</label><input class="wb4-input" type="number" min="0" data-set="${prefix}.maxTokens" value="${escapeHtml(slot.maxTokens > 0 ? slot.maxTokens : '')}" placeholder="${prefix === 'selector' ? '自动（常规 1024 / 推理 2048）' : '自动（常规 8192 / 推理 16384）'}" /></div>
        <div class="wb4-field"><label>随机度（Temperature）</label><input class="wb4-input" type="number" step="0.1" data-set="${prefix}.temperature" value="${escapeHtml(slot.temperature == null ? '' : slot.temperature)}" /></div>
        <div class="wb4-field"><label>超时时间（毫秒）</label><input class="wb4-input" type="number" data-set="${prefix}.timeoutMs" value="${escapeHtml(slot.timeoutMs)}" /></div>
      </div>
      ${resultHtml}
    </div>`;
}

export function render(viewCtx) {
  const { subApiConfig, uiPrefs, stProfiles, state, uiState } = viewCtx;
  const cfg = subApiConfig;
  const wp = cfg.wrapperPreset || {};
  const presetExtract = (uiState && uiState.presetExtract) || null;
  const advOpen = Boolean(presetExtract || (uiState && uiState.settingsAdvOpen));
  const floorCapsuleMode = ['issues', 'all', 'off'].includes(uiPrefs && uiPrefs.floorCapsuleMode)
    ? uiPrefs.floorCapsuleMode
    : (uiPrefs && uiPrefs.showFloorCapsules === false ? 'off' : 'issues');

  const extractHtml = presetExtract
    ? `<div style="margin-top:8px;border-top:1px solid var(--wb4-border);padding-top:8px;">
        <div class="wb4-row" style="justify-content:space-between;margin-bottom:6px;">
          <strong>从「${escapeHtml(presetExtract.presetName)}」识别到 ${presetExtract.candidates.length} 段候选</strong>
          <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="set:apply_preset_extract">应用勾选段落</button>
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

  const stMainInfo = viewCtx.stMainPresetInfo || { supported: false, activeName: '', presetNames: [], liveSummary: null };
  const wpSourceMode = wp.sourceMode === 'st_main_live' ? 'st_main_live' : 'custom';
  const isLiveMain = wpSourceMode === 'st_main_live';
  const liveSum = stMainInfo.liveSummary;
  const stPresetSelectOpts = (Array.isArray(stMainInfo.presetNames) && stMainInfo.presetNames.length)
    ? stMainInfo.presetNames.map((nm) => `<option value="${escapeHtml(nm)}" ${nm === stMainInfo.activeName ? 'selected' : ''}>${escapeHtml(nm)}${nm === stMainInfo.activeName ? '（当前）' : ''}</option>`).join('')
    : '';
  const liveStatusHtml = isLiveMain
    ? (liveSum && liveSum.ok
        ? `<div class="wb4-profile-summary" style="margin-bottom:8px;">
             <div><strong>当前酒馆主预设：</strong>${escapeHtml(liveSum.presetName || stMainInfo.activeName || '当前主预设')}</div>
             <div class="wb4-sub">已自动识别 ${escapeHtml(wp.includeAllMainPrompts ? liveSum.totalCount : liveSum.selectedCount)} 段可用提示（共 ${escapeHtml(liveSum.totalCount)} 段非占位段落）；在酒馆切换主预设时自动跟随，无需手动复制粘贴。</div>
           </div>`
        : `<div class="wb4-profile-summary" style="margin-bottom:8px;">
             <div class="wb4-sub">未检测到可用的酒馆主预设（当前 API 可能不是 Chat Completion 或预设尚未加载）；重试时将自动回退到内置中性提示。</div>
           </div>`)
    : '';
  const presetPullControls = stMainInfo.supported
    ? `${stPresetSelectOpts ? `<select class="wb4-select wb4-select-inline" data-set-st-preset style="max-width:170px;">${stPresetSelectOpts}</select>` : ''}
       <button type="button" class="wb4-btn wb4-btn-sm wb4-btn-primary" data-wb4-action="set:pull_st_preset">直接读取当前主预设</button>`
    : '';

  const showBatchInterval = cfg.cadence === 'every_n_turns';
  const primaryTesting = !!(uiState && uiState.testingSlot === 'primary');
  const selectorSectionHtml = cfg.enablePreTurnSelector
    ? `
      <div class="wb4-field" style="max-width:260px;margin-top:8px;">
        <label>发送前挑选等待上限（毫秒）</label>
        <input class="wb4-input" type="number" min="500" max="15000" data-set="selectorTimeoutMs" value="${escapeHtml(cfg.selectorTimeoutMs)}" />
      </div>
      ${slotFormHtml(
        'selector',
        '发送前辅助挑选模型',
        cfg.selector,
        stProfiles || [],
        {
          sharePrimary: !!cfg.selector.sharePrimary,
          uiState,
          extraHeaderHtml: `<label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-set="selector.sharePrimary" data-wb4-change="set:sync_form" ${cfg.selector.sharePrimary ? 'checked' : ''} />共用主力模型</label>`,
        }
      )}`
    : '';

  return `
    <div data-wb4-settings-root>
      <div class="wb4-card" data-slot="primary">
        <div class="wb4-card-head">
          <div class="wb4-card-info">
            <h3 class="wb4-card-title">后台自动整理</h3>
            <div class="wb4-sub">在每轮对话后自动记录设定与状态变化，不拖慢正文生成。</div>
          </div>
          <div class="wb4-card-acts">
            <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:test_slot" data-slot="primary" ${primaryTesting ? 'disabled' : ''}>${primaryTesting ? '测试中…' : '测试连通'}</button>
            <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="set:save">保存全部设置</button>
          </div>
        </div>
        <div class="wb4-row" style="margin-bottom:10px;justify-content:space-between;">
          <label class="wb4-row" style="gap:6px;font-size:13px;font-weight:600;"><input type="checkbox" data-set="enabled" ${cfg.enabled ? 'checked' : ''} />启用后台自动整理</label>
        </div>
        <div class="${showBatchInterval ? 'wb4-grid-2' : 'wb4-field'}">
          <div class="wb4-field"><label>整理频率</label>
            <select class="wb4-select" data-set="cadence" data-wb4-change="set:sync_form">
              <option value="every_turn" ${cfg.cadence === 'every_turn' ? 'selected' : ''}>每轮自动整理（推荐）</option>
              <option value="every_n_turns" ${cfg.cadence === 'every_n_turns' ? 'selected' : ''}>每隔几轮批量整理</option>
              <option value="manual" ${cfg.cadence === 'manual' ? 'selected' : ''}>仅手动触发</option>
            </select>
          </div>
          ${showBatchInterval ? `<div class="wb4-field"><label>批量间隔轮数</label><input class="wb4-input" type="number" min="2" max="20" data-set="batchIntervalTurns" value="${escapeHtml(cfg.batchIntervalTurns)}" /></div>` : ''}
        </div>
        ${slotConnectionHtml('primary', cfg.primary, stProfiles || [])}
        ${slotTestResultHtml('primary', uiState)}
      </div>

      <div class="wb4-card">
        <h3 class="wb4-card-title" style="margin-bottom:10px;">记忆与外观</h3>
        <div class="wb4-field">
          <label>记忆带入篇幅</label>
          <div class="wb4-row">
            ${Object.values(BUDGET_PRESETS).map((bp) => `<button type="button" class="wb4-btn wb4-btn-sm ${uiPrefs.budgetPreset === bp.id ? 'active' : ''}" data-wb4-action="set:budget_preset" data-val="${bp.id}">${escapeHtml(bp.name)}</button>`).join('')}
          </div>
        </div>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>当前聊天题材模板</label><select class="wb4-select" data-wb4-change="set:genre">${genreOpts}</select></div>
          <div class="wb4-field"><label>界面主题</label>
            <select class="wb4-select" data-set="ui.theme" data-wb4-change="set:sync_form">
              <option value="dark" ${uiPrefs.theme === 'dark' ? 'selected' : ''}>精致暗色（默认）</option>
              <option value="light" ${uiPrefs.theme === 'light' ? 'selected' : ''}>高对比浅色</option>
              <option value="auto" ${uiPrefs.theme === 'auto' ? 'selected' : ''}>跟随系统明暗</option>
            </select>
          </div>
        </div>
        <div class="wb4-grid-2">
          <div class="wb4-field"><label>聊天楼层提示</label>
            <select class="wb4-select" data-set="ui.floorCapsuleMode" data-wb4-change="set:sync_form">
              <option value="issues" ${floorCapsuleMode === 'issues' ? 'selected' : ''}>仅异常或待确认时提示（推荐）</option>
              <option value="all" ${floorCapsuleMode === 'all' ? 'selected' : ''}>每层显示状态条</option>
              <option value="off" ${floorCapsuleMode === 'off' ? 'selected' : ''}>隐藏楼层状态条</option>
            </select>
          </div>
          <div class="wb4-field" style="display:flex;align-items:flex-end;padding-bottom:6px;">
            <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-set="ui.showHudBall" ${uiPrefs.showHudBall ? 'checked' : ''} />显示悬浮球</label>
          </div>
        </div>
        <div class="wb4-row" style="margin-top:4px;">
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:export_json">导出备份 JSON</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:import_json_merge">合并导入 JSON</button>
          <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:import_json">覆盖导入 JSON</button>
        </div>
      </div>

      <div class="wb4-card">
        <details class="wb4-details" data-set-adv ${advOpen ? 'open' : ''}>
          <summary>高级与诊断（防拒答包装、底层参数、辅助挑选与预览）</summary>
          <div style="margin-top:12px;">
            <div style="margin-bottom:14px;">
              <div class="wb4-card-head" style="margin-bottom:6px;">
                <div class="wb4-card-info"><h4 class="wb4-card-title" style="font-size:13px;">防拒答重试与预设包装</h4><div class="wb4-sub">默认只在后台模型拒答或未返回有效内容时自动挂载重试一次，平时零额外开销。</div></div>
                <div class="wb4-card-acts">
                  ${presetPullControls}
                  <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="set:import_st_preset">粘贴 JSON 提取</button>
                </div>
              </div>
              <div class="wb4-grid-2">
                <div class="wb4-field"><label>预设来源</label>
                  <select class="wb4-select" data-set="wp.sourceMode" data-wb4-change="set:sync_form">
                    <option value="custom" ${!isLiveMain ? 'selected' : ''}>使用内置 / 手动配置提示词</option>
                    <option value="st_main_live" ${isLiveMain ? 'selected' : ''}>直接使用酒馆当前主预设（自动跟随）</option>
                  </select>
                </div>
                <div class="wb4-field"><label>启用策略</label>
                  <select class="wb4-select" data-set="wp.triggerMode">
                    <option value="on_refusal" ${wp.triggerMode === 'on_refusal' ? 'selected' : ''}>仅拒答重试时挂载（推荐）</option>
                    <option value="always" ${wp.triggerMode === 'always' ? 'selected' : ''}>每次请求都附带</option>
                    <option value="off" ${wp.triggerMode === 'off' ? 'selected' : ''}>关闭</option>
                  </select>
                </div>
              </div>
              ${liveStatusHtml}
              ${isLiveMain ? `<div class="wb4-row" style="margin-bottom:8px;"><label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-set="wp.includeAllMainPrompts" data-wb4-change="set:sync_form" ${wp.includeAllMainPrompts ? 'checked' : ''} />保留主预设全部非占位段落（可能较长）</label></div>` : ''}
              <div class="wb4-grid-2">
                <div class="wb4-field"><label>回复开头预填（仅挂载包装时生效，可选）</label><textarea class="wb4-textarea" style="min-height:46px;" data-set="wp.prefill" placeholder="留空最稳妥；仅当需要强制续写开头时填写">${escapeHtml(wp.prefill || '')}</textarea></div>
                <div class="wb4-field"><label>Gemini 安全过滤</label><label class="wb4-row" style="gap:6px;margin-top:8px;font-size:12px;"><input type="checkbox" data-set="wp.geminiSafetyBlockNone" ${wp.geminiSafetyBlockNone !== false ? 'checked' : ''} />自动尝试放宽安全阈值</label></div>
              </div>
              ${isLiveMain ? '' : `<div class="wb4-field"><label>辅助提示词内容（支持 {{TASK_PROMPT}} 与 {{TRANSCRIPT}} 占位）</label><textarea class="wb4-textarea" data-set="wp.systemText">${escapeHtml((wp.messages && wp.messages[0] && wp.messages[0].content) || '')}</textarea></div>`}
              ${extractHtml}
            </div>

            <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
            <div style="margin-bottom:14px;">
              <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">主力模型高级参数</h4>
              <div class="wb4-grid-3">
                <div class="wb4-field"><label>最大输出长度（留空自动）</label><input class="wb4-input" type="number" min="0" data-set="primary.maxTokens" value="${escapeHtml(cfg.primary.maxTokens > 0 ? cfg.primary.maxTokens : '')}" placeholder="自动（常规 8192 / 推理 16384）" /></div>
                <div class="wb4-field"><label>随机度（Temperature）</label><input class="wb4-input" type="number" step="0.1" data-set="primary.temperature" value="${escapeHtml(cfg.primary.temperature == null ? '' : cfg.primary.temperature)}" /></div>
                <div class="wb4-field"><label>超时时间（毫秒）</label><input class="wb4-input" type="number" data-set="primary.timeoutMs" value="${escapeHtml(cfg.primary.timeoutMs)}" /></div>
              </div>
            </div>

            <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
            <div style="margin-bottom:14px;">
              <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">发送前 AI 辅助挑选（进阶）</h4>
              <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-set="enablePreTurnSelector" data-wb4-change="set:sync_form" ${cfg.enablePreTurnSelector ? 'checked' : ''} />启用发送前 AI 辅助挑选设定</label>
              ${selectorSectionHtml}
            </div>

            <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
            <div style="margin-bottom:14px;">
              <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">外部变量兼容</h4>
              <label class="wb4-row" style="gap:6px;font-size:12px;"><input type="checkbox" data-set="mvuReadOnlyBridge" ${cfg.mvuReadOnlyBridge ? 'checked' : ''} />只读参考其他变量状态</label>
            </div>

            <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
            <div style="margin-bottom:14px;">
              <h4 class="wb4-card-title" style="font-size:13px;margin-bottom:6px;">自定义记忆篇幅与分配比例</h4>
              <div class="wb4-field" style="max-width:260px;"><label>自定义总字数上限（估算值）</label><input class="wb4-input" type="number" min="500" max="32000" data-set="ui.budgetCustomTokens" value="${escapeHtml(uiPrefs.budgetCustomTokens)}" /></div>
              <div class="wb4-grid-2">
                <div class="wb4-field"><label>档案与状态占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.archive" value="${escapeHtml(ratios.archive)}" /></div>
                <div class="wb4-field"><label>编年史占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.chronicle" value="${escapeHtml(ratios.chronicle)}" /></div>
                <div class="wb4-field"><label>伏笔与方向占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.threads" value="${escapeHtml(ratios.threads)}" /></div>
                <div class="wb4-field"><label>简要名片目录占比</label><input class="wb4-input" type="number" step="0.05" data-set="ratio.index" value="${escapeHtml(ratios.index)}" /></div>
              </div>
            </div>

            <hr style="border:0;border-top:1px solid var(--wb4-border);margin:12px 0;" />
            <div class="wb4-row" style="justify-content:space-between;">
              <div>
                <h4 class="wb4-card-title" style="font-size:13px;">调度诊断工具</h4>
                <div class="wb4-sub">查看本轮实际带入了哪些设定、各分区占用与模拟试跑结果。</div>
              </div>
              <button type="button" class="wb4-btn wb4-btn-sm" data-wb4-action="nav:xray">打开上下文调度预览</button>
            </div>
          </div>
        </details>
      </div>

      <div class="wb4-editor-foot wb4-card" style="margin-top:12px;">
        <span class="wb4-sub" style="margin-right:auto;">修改上方各项配置后请保存</span>
        <button type="button" class="wb4-btn wb4-btn-primary" data-wb4-action="set:save">保存全部设置</button>
      </div>
    </div>`;
}

function collectSettings(panelEl, currentSubApi, currentUiPrefs) {
  const root = panelEl.querySelector('[data-wb4-settings-root]');
  if (!root) return { subApi: currentSubApi, uiPrefs: currentUiPrefs };
  const find = (k) => root.querySelector(`[data-set="${k}"]`);
  const valOrKeep = (k, fallback) => {
    const el = find(k);
    return el ? el.value : fallback;
  };
  const chkOrKeep = (k, fallback) => {
    const el = find(k);
    return el ? !!el.checked : fallback;
  };
  const numOrKeep = (k, fallback) => {
    const el = find(k);
    if (!el) return fallback;
    const n = Number(el.value);
    return Number.isFinite(n) ? n : fallback;
  };
  const maxTokensOrKeep = (k, fallback) => {
    const el = find(k);
    if (!el) return fallback;
    const raw = String(el.value == null ? '' : el.value).trim();
    if (!raw) return 0;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return n <= 0 ? 0 : Math.floor(n);
  };
  const tempOrKeep = (k, fallback) => {
    const el = find(k);
    if (!el) return fallback;
    if (el.value === '') return null;
    const n = Number(el.value);
    return Number.isFinite(n) ? n : fallback;
  };

  const nextSub = {
    ...currentSubApi,
    enabled: chkOrKeep('enabled', currentSubApi.enabled),
    enablePreTurnSelector: chkOrKeep('enablePreTurnSelector', currentSubApi.enablePreTurnSelector),
    mvuReadOnlyBridge: chkOrKeep('mvuReadOnlyBridge', currentSubApi.mvuReadOnlyBridge),
    cadence: valOrKeep('cadence', currentSubApi.cadence || 'every_turn'),
    batchIntervalTurns: numOrKeep('batchIntervalTurns', currentSubApi.batchIntervalTurns || 3),
    selectorTimeoutMs: numOrKeep('selectorTimeoutMs', currentSubApi.selectorTimeoutMs || 3000),
    primary: {
      ...currentSubApi.primary,
      backend: valOrKeep('primary.backend', currentSubApi.primary.backend || 'custom_openai'),
      stProfileId: valOrKeep('primary.stProfileId', currentSubApi.primary.stProfileId || ''),
      baseUrl: valOrKeep('primary.baseUrl', currentSubApi.primary.baseUrl || ''),
      apiKey: valOrKeep('primary.apiKey', currentSubApi.primary.apiKey || ''),
      model: valOrKeep('primary.model', currentSubApi.primary.model || ''),
      maxTokens: maxTokensOrKeep('primary.maxTokens', currentSubApi.primary.maxTokens != null ? currentSubApi.primary.maxTokens : 0),
      temperature: tempOrKeep('primary.temperature', currentSubApi.primary.temperature),
      timeoutMs: numOrKeep('primary.timeoutMs', currentSubApi.primary.timeoutMs || 90000),
      geminiSafetyBlockNone: chkOrKeep('wp.geminiSafetyBlockNone', currentSubApi.primary.geminiSafetyBlockNone !== false),
    },
    selector: {
      ...currentSubApi.selector,
      sharePrimary: chkOrKeep('selector.sharePrimary', currentSubApi.selector.sharePrimary),
      backend: valOrKeep('selector.backend', currentSubApi.selector.backend || 'custom_openai'),
      stProfileId: valOrKeep('selector.stProfileId', currentSubApi.selector.stProfileId || ''),
      baseUrl: valOrKeep('selector.baseUrl', currentSubApi.selector.baseUrl || ''),
      apiKey: valOrKeep('selector.apiKey', currentSubApi.selector.apiKey || ''),
      model: valOrKeep('selector.model', currentSubApi.selector.model || ''),
      maxTokens: maxTokensOrKeep('selector.maxTokens', currentSubApi.selector.maxTokens != null ? currentSubApi.selector.maxTokens : 0),
      temperature: tempOrKeep('selector.temperature', currentSubApi.selector.temperature),
      timeoutMs: numOrKeep('selector.timeoutMs', currentSubApi.selector.timeoutMs || 3000),
      geminiSafetyBlockNone: chkOrKeep('wp.geminiSafetyBlockNone', currentSubApi.selector.geminiSafetyBlockNone !== false),
    },
    wrapperPreset: {
      ...currentSubApi.wrapperPreset,
      sourceMode: valOrKeep('wp.sourceMode', (currentSubApi.wrapperPreset && currentSubApi.wrapperPreset.sourceMode) || 'custom'),
      includeAllMainPrompts: chkOrKeep('wp.includeAllMainPrompts', !!(currentSubApi.wrapperPreset && currentSubApi.wrapperPreset.includeAllMainPrompts)),
      triggerMode: valOrKeep('wp.triggerMode', (currentSubApi.wrapperPreset && currentSubApi.wrapperPreset.triggerMode) || 'on_refusal'),
      prefill: valOrKeep('wp.prefill', (currentSubApi.wrapperPreset && currentSubApi.wrapperPreset.prefill) || ''),
      geminiSafetyBlockNone: chkOrKeep('wp.geminiSafetyBlockNone', !(currentSubApi.wrapperPreset && currentSubApi.wrapperPreset.geminiSafetyBlockNone === false)),
      messages: find('wp.systemText')
        ? [{ role: 'system', content: find('wp.systemText').value }]
        : (currentSubApi.wrapperPreset && Array.isArray(currentSubApi.wrapperPreset.messages) && currentSubApi.wrapperPreset.messages.length
            ? currentSubApi.wrapperPreset.messages
            : [{ role: 'system', content: '' }]),
    },
  };
  const prevRatios = currentUiPrefs.budgetRatios || { archive: 0.55, chronicle: 0.2, threads: 0.15, index: 0.1 };
  const prevMode = ['issues', 'all', 'off'].includes(currentUiPrefs.floorCapsuleMode)
    ? currentUiPrefs.floorCapsuleMode
    : (currentUiPrefs.showFloorCapsules === false ? 'off' : 'issues');
  const nextMode = valOrKeep('ui.floorCapsuleMode', prevMode);
  const floorCapsuleMode = ['issues', 'all', 'off'].includes(nextMode) ? nextMode : 'issues';
  const nextUi = {
    ...currentUiPrefs,
    theme: valOrKeep('ui.theme', currentUiPrefs.theme || 'dark'),
    showHudBall: chkOrKeep('ui.showHudBall', currentUiPrefs.showHudBall),
    floorCapsuleMode,
    showFloorCapsules: floorCapsuleMode !== 'off',
    budgetCustomTokens: numOrKeep('ui.budgetCustomTokens', currentUiPrefs.budgetCustomTokens || 4000),
    budgetRatios: {
      archive: numOrKeep('ratio.archive', prevRatios.archive),
      chronicle: numOrKeep('ratio.chronicle', prevRatios.chronicle),
      threads: numOrKeep('ratio.threads', prevRatios.threads),
      index: numOrKeep('ratio.index', prevRatios.index),
    },
  };
  return { subApi: nextSub, uiPrefs: nextUi };
}

export async function handleAction(action, el, viewCtx) {
  const { actions, modal, panelEl, subApiConfig, uiPrefs, uiState } = viewCtx;
  if (action === 'set:sync_form') {
    if (el && typeof el.closest === 'function' && el.closest('[data-set-adv]') && uiState) {
      uiState.settingsAdvOpen = true;
    }
    const next = collectSettings(panelEl, subApiConfig, uiPrefs);
    actions.saveSettings(next.subApi, next.uiPrefs);
    return true;
  }
  if (action === 'set:save') {
    const next = collectSettings(panelEl, subApiConfig, uiPrefs);
    actions.saveSettings(next.subApi, next.uiPrefs);
    modal.toast('设置已保存', 'info');
    return true;
  }
  if (action === 'set:test_slot') {
    const slot = el.getAttribute('data-slot') || 'primary';
    if (uiState && uiState.testingSlot === slot) return true;
    if (slot === 'selector' && uiState) uiState.settingsAdvOpen = true;
    const next = collectSettings(panelEl, subApiConfig, uiPrefs);
    actions.saveSettings(next.subApi, next.uiPrefs);
    if (uiState) {
      uiState.testingSlot = slot;
      uiState.slotTestResult = null;
    }
    viewCtx.rerender();
    try {
      const res = await actions.testSubApiSlot(slot);
      if (uiState) {
        uiState.slotTestResult = res && res.ok
          ? { slot, ok: true, message: `连通成功（${res.elapsedMs}ms${res.model ? ` · ${res.model}` : ''}）` }
          : { slot, ok: false, message: `连接失败：${(res && (res.error || (res.refusal && res.refusal.reason))) || '未知错误'}` };
      }
    } catch (err) {
      const msg = `连接异常：${(err && err.message) || err}`;
      if (uiState) uiState.slotTestResult = { slot, ok: false, message: msg };
      if (modal && typeof modal.toast === 'function') modal.toast(msg, 'error');
    } finally {
      if (uiState) uiState.testingSlot = '';
      viewCtx.rerender();
    }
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
  if (action === 'set:pull_st_preset') {
    if (uiState) uiState.settingsAdvOpen = true;
    const sel = panelEl && panelEl.querySelector('[data-set-st-preset]');
    const presetName = sel ? sel.value : '';
    if (typeof actions.loadStMainPresetForExtract !== 'function') return true;
    const ex = actions.loadStMainPresetForExtract(presetName);
    if (ex) {
      uiState.presetExtract = ex;
      modal.toast(`已读取「${ex.presetName}」，请勾选需要的段落后应用`, 'info');
      viewCtx.rerender();
    }
    return true;
  }
  if (action === 'set:import_st_preset') {
    if (uiState) uiState.settingsAdvOpen = true;
    const raw = await modal.promptInput({
      title: '粘贴酒馆预设 JSON 内容',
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
    uiState.settingsAdvOpen = true;
    const ids = [];
    for (const chk of panelEl.querySelectorAll('[data-pe-id]')) {
      if (chk.checked) ids.push(chk.getAttribute('data-pe-id'));
    }
    const wrapper = uiState.presetExtract.buildWrapper(ids);
    const mergedWrapper = {
      ...wrapper,
      sourceMode: 'custom',
      triggerMode: (subApiConfig.wrapperPreset && subApiConfig.wrapperPreset.triggerMode) || wrapper.triggerMode || 'on_refusal',
      prefill: (subApiConfig.wrapperPreset && subApiConfig.wrapperPreset.prefill !== undefined) ? subApiConfig.wrapperPreset.prefill : wrapper.prefill,
    };
    actions.saveSettings({ ...subApiConfig, wrapperPreset: mergedWrapper }, uiPrefs);
    uiState.presetExtract = null;
    modal.toast('已应用提取的辅助提示词', 'info');
    viewCtx.rerender();
    return true;
  }
  if (action === 'set:export_json') {
    actions.exportWorldJson();
    return true;
  }
  if (action === 'set:import_json_merge') {
    const raw = await modal.promptInput({
      title: '合并导入世界备份 JSON（保留现有设定，自动去重）',
      multiline: true,
      confirmText: '合并导入',
    });
    if (raw) actions.importWorldJson(raw, { mode: 'merge' });
    return true;
  }
  if (action === 'set:import_json') {
    const raw = await modal.promptInput({
      title: '覆盖导入世界备份 JSON（导入前自动备份）',
      multiline: true,
      confirmText: '覆盖导入',
    });
    if (raw) actions.importWorldJson(raw, { mode: 'replace' });
    return true;
  }
  return false;
}
