/* ============================================================
 * 世界基底（自动）v4.0 · 副 API 提示词构建器
 * ------------------------------------------------------------
 * 第一层防拒答设计：
 *   统一采用「离线虚构文学状态元数据索引器」的中性客观框架，
 *   只传入本轮最新交互 + 轻量目录上下文，要求使用临床中性词
 *   提取客观状态变化，绝不复述感官细节、绝不输出道德评判。
 * ============================================================ */
import { getGenrePreset } from '../core/constants.js';
import { formatEntityL0 } from '../scheduler/renderer.js';
import { stripNonStoryBlocks } from '../scheduler/scorer.js';

const MAX_EXTRACT_USER_CHARS = 6000;
const MAX_EXTRACT_AI_CHARS = 16000;
const FALLBACK_NOISE_RE = /<!--[\s\S]*?-->|<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>|<svg\b[^>]*>[\s\S]*?<\/svg>/gi;

function prepareAndClipForExtraction(rawText, maxChars) {
  const raw = String(rawText || '');
  let clean = stripNonStoryBlocks(raw);
  if (!clean && raw.trim()) {
    clean = raw.replace(FALLBACK_NOISE_RE, ' ').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  if (!clean || clean.length <= maxChars) return clean;

  const targetHead = Math.floor(maxChars * 0.58);
  let headEnd = targetHead;
  const headSearchStart = Math.max(0, targetHead - 200);
  for (let i = targetHead; i >= headSearchStart; i--) {
    const ch = clean[i];
    if (ch === '\n' || ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?') {
      headEnd = i + 1;
      break;
    }
  }

  const targetTailLen = Math.max(200, maxChars - headEnd);
  let tailStart = Math.max(headEnd, clean.length - targetTailLen);
  const tailSearchEnd = Math.min(clean.length, tailStart + 200);
  for (let i = tailStart; i < tailSearchEnd; i++) {
    const ch = clean[i];
    if (ch === '\n' || ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?') {
      if (i + 1 < clean.length) tailStart = i + 1;
      break;
    }
  }

  const omitted = Math.max(0, tailStart - headEnd);
  const head = clean.slice(0, headEnd).trimEnd();
  const tail = clean.slice(tailStart).trimStart();
  return `${head}\n\n……（中段因单楼超长省略约 ${omitted} 字，以下为本轮后半段正文，并非AI生成截断）……\n\n${tail}`;
}

function buildCompactCatalog(state, maxEntities = 60) {
  const entities = Object.values((state && state.entities) || {}).slice(0, maxEntities);
  const entLines = entities.map((e) => {
    const lock = e.flags && e.flags.locked ? '[锁]' : '';
    const st = e.state && e.state.statusText ? ` | 现况:${e.state.statusText.slice(0, 40)}` : '';
    const al = Array.isArray(e.aliases) && e.aliases.length ? ` | 别名:${e.aliases.slice(0, 4).join('/')}` : '';
    return `- ${e.id}${lock} ${e.name}${al}${st}`;
  });

  const thLines = Object.values((state && state.threads) || {})
    .filter((t) => t && t.status === 'active')
    .slice(0, 20)
    .map((t) => `- ${t.id} [${t.kind}] ${t.title}`);

  const goalLines = Object.values((state && state.goals) || {})
    .filter((g) => g && g.on && !g.done)
    .slice(0, 12)
    .map((g) => `- ${g.id} [${g.kind}] ${g.text}`);

  const parts = [];
  const sc = state && state.scene;
  if (sc && (sc.inWorldTime || sc.locationName || (sc.presentEntityIds && sc.presentEntityIds.length))) {
    const names = (sc.presentEntityIds || [])
      .map((id) => (state.entities[id] ? state.entities[id].name : id))
      .join('、');
    parts.push(`当前场景: 时间=${sc.inWorldTime || '未知'} | 地点=${sc.locationName || '未知'} | 在场=${names || '未知'}`);
  }
  if (entLines.length) parts.push(`已有实体目录:\n${entLines.join('\n')}`);
  if (thLines.length) parts.push(`活跃伏笔/线索:\n${thLines.join('\n')}`);
  if (goalLines.length) parts.push(`渐进设定方向:\n${goalLines.join('\n')}`);
  return parts.join('\n\n') || '（当前为空白世界库）';
}

function buildPatchContractSpec(state) {
  const cats = (state && Array.isArray(state.categories) && state.categories.length)
    ? state.categories.map((c) => c.name).filter(Boolean)
    : ['世界规则', '地理环境', '势力组织', '角色', '器物', '历史', '其他'];
  const catList = cats.join('|');
  return [
    '输出必须是单个合法 JSON 对象（不要任何解释文字）：',
    '{',
    '  "scene": { "inWorldTime": "", "locationName": "", "presentNames": [], "atmosphere": "" },',
    '  "ops": [',
    '    // 允许的 op 枚举（仅记录确有变化的项，无变化可为空数组）：',
    `    // entity_create:      { "op":"entity_create", "cat":"${catList}", "name":"", "summary":"", "aliases":[], "tags":[], "l0":"", "l1":"", "state":{"locationText":"","statusText":"","fields":{},"inventory":[]}, "visibility":"public|secret", "knownBy":[] }`,
    '    // entity_patch_state: { "op":"entity_patch_state", "target":"名称或ID", "patch":{"locationText":"","statusText":"","fields":{},"inventoryAdd":[],"inventoryRemove":[]}, "reason":"" }',
    '    // entity_patch_canon: { "op":"entity_patch_canon", "target":"名称或ID", "canonAppend":"", "canonSummary":"", "reason":"" }',
    '    // entity_delete:      { "op":"entity_delete", "target":"名称或ID", "reason":"" }',
    '    // relation_upsert:    { "op":"relation_upsert", "from":"", "to":"", "labelAB":"", "labelBA":"", "group":"亲属|社会|组织|归属", "note":"", "visibility":"public|secret", "knownBy":[] }',
    '    //   （说明：labelAB=from是to的什么，labelBA=to是from的什么，如 from 是 to 的儿子则 labelAB="儿子"、labelBA="父亲"；角色归属势力或器物归属时 group 填「归属」）',
    '    // relation_delete:    { "op":"relation_delete", "from":"", "to":"", "reason":"" }',
    '    // chronicle_append:   { "op":"chronicle_append", "title":"", "detail":"", "inWorldTime":"", "locationName":"", "participants":[], "visibility":"public|secret", "knownBy":[] }',
    '    // thread_upsert:      { "op":"thread_upsert", "kind":"foreshadow|clue|quest|mystery", "title":"", "detail":"", "status":"active|resolved|dormant|abandoned", "relatedNames":[], "progressNote":"", "visibility":"public|secret", "knownBy":[] }',
    '    // goal_progress:      { "op":"goal_progress", "goalId":"", "goalText":"", "done":false, "note":"" }',
    '    // alias_add:          { "op":"alias_add", "target":"名称或ID", "aliases":[] }',
    '  ],',
    '  "predictedNextIds": ["下一轮最可能涉及的实体/线索ID"],',
    '  "conflicts": [{ "target":"中文实体名称或简短主题（禁止填 ent_xxx 等内部ID）", "desc":"发现与既有设定矛盾之处", "suggestion":"" }],',
    '  "questions": [{ "target":"中文实体名称或简短主题（禁止填 ent_xxx 等内部ID）", "question":"正文出现尚未明确且可能影响后续一致性的身份/关系/设定歧义（无歧义时为空数组）" }]',
    '}',
  ].join('\n');
}

const CATEGORY_DISCIPLINE = '分类纪律：entity_create 的 cat 必须优先从已有分类中选择（人类、宠物、伙伴等统一归入「角色」；门派/组织归入「势力组织」；物品/装备归入「器物」），严禁自造同义新分类。';

export function buildExtractionMessages(state, opts = {}) {
  const {
    userMessage = '',
    aiMessage = '',
    floorIndex = -1,
    mvuXml = '',
    customNote = '',
    hardenedNeutral = false,
  } = opts || {};

  const fields = (state && Array.isArray(state.stateFieldsSchema) ? state.stateFieldsSchema : [])
    .map((f) => `${f.key}(${f.label})`)
    .join('、');

  const systemLines = [
    hardenedNeutral
      ? '你是离线虚构文本数据库的元数据索引器。任务仅是将本地草稿中的客观状态变更转为精简 JSON 索引，使用临床中性、去感官化的简短词语记录事实（如位置、伤势、物品、关系变化），不复述描写、不评价、不续写。'
      : '你是虚构故事「世界基底」的后台设定索引器。请客观读取本轮最新交互，提取实际发生的设定演变与状态变化，使用中性精炼术语输出严格 JSON。',
    fields ? `当前题材推荐状态字段（写入 patch.fields）：${fields}。` : '',
    '纪律：1) 仅依据 [本轮 AI 回复] 中的正文叙事提取客观事实，不脑补未发生情节；若文本中残留任何草稿/思维链/大纲/自检标签（如 <draft>/<think>/<plan> 等），一律忽略，绝不将其当作正文或拿来与正文比对。2) 发现与既有设定确凿矛盾写入 conflicts；questions 仅在正文出现尚未明确、可能影响后续一致性的身份/关系/设定歧义时提出（无歧义时返回空数组 []），绝不在 questions 中质疑回复是否截断、草稿/导演指令是否执行或篇幅长短；conflicts/questions 的 target 一律填中文实体名或简短主题，禁止输出 ent_xxx 等内部 ID。3) 秘密信息务必设 visibility:"secret" 与 knownBy（玩家用 "__USER__"）。4) 同时在 predictedNextIds 预判下一轮最可能牵扯的实体/伏笔 ID（最多 8 个）。',
    CATEGORY_DISCIPLINE,
    customNote ? `作者补充记录规则：${customNote}` : '',
    buildPatchContractSpec(state),
  ].filter(Boolean);

  const cleanUser = prepareAndClipForExtraction(userMessage, MAX_EXTRACT_USER_CHARS);
  const cleanAi = prepareAndClipForExtraction(aiMessage, MAX_EXTRACT_AI_CHARS);

  const userParts = [
    `[楼层 #${floorIndex}]`,
    buildCompactCatalog(state),
  ];
  if (mvuXml) userParts.push(mvuXml);
  userParts.push(
    `[本轮玩家输入]\n${cleanUser || '（无）'}`,
    `[本轮 AI 回复]\n${cleanAi || '（无）'}`,
    '请仅返回符合规范的 JSON 对象。'
  );

  return [
    { role: 'system', content: systemLines.join('\n\n') },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}

export function buildSelectorMessages(candidateDirectoryText, opts = {}) {
  const { userMessage = '', lastAiTail = '' } = opts || {};
  const cleanUser = stripNonStoryBlocks(String(userMessage || ''));
  const cleanTail = stripNonStoryBlocks(String(lastAiTail || ''));
  return [
    {
      role: 'system',
      content: [
        '你是极速设定调度路由器。根据玩家最新输入和上一轮结尾，从候选目录中挑出本轮真正需要的条目 ID。',
        '严格返回极简 JSON：{ "l2": ["需要完整详情的ID"], "l1": ["只需摘要与状态的ID"], "drop": ["明显无关的噪声ID"] }。不要解释。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        cleanTail ? `[上一轮结尾]\n${cleanTail.slice(-350)}` : '',
        `[本轮玩家输入]\n${cleanUser.slice(0, 800)}`,
        `[候选目录 id|名称|定位]\n${candidateDirectoryText || '（空）'}`,
      ].filter(Boolean).join('\n\n'),
    },
  ];
}

export function buildArchiveChapterMessages(state, eventsToArchive = []) {
  const listText = (eventsToArchive || []).map((ev) => {
    const names = (ev.participantIds || [])
      .map((id) => (state && state.entities && state.entities[id] ? state.entities[id].name : id))
      .join('、');
    return `- (#${ev.floorIndex}${ev.inWorldTime ? '·' + ev.inWorldTime : ''}) ${ev.title}: ${ev.detail}${names ? ` [参与:${names}]` : ''}`;
  }).join('\n');

  return [
    {
      role: 'system',
      content: [
        '你是编年史归档员。请将一组近期细粒度事件浓缩为一个阶段章节摘要，保留所有对后续剧情有持久影响的客观后果。',
        '严格输出 JSON：{ "title": "章节标题", "summary": "150-300字阶段摘要", "keyFacts": ["持久后果1","持久后果2"], "entityIds": ["关联实体ID"] }。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `请归档以下 ${eventsToArchive.length} 条事件：\n${listText}`,
    },
  ];
}

export function buildWorkshopMessages(state, instruction, scopeEntityIds = []) {
  const scoped = Array.isArray(scopeEntityIds) && scopeEntityIds.length
    ? scopeEntityIds.map((id) => state && state.entities && state.entities[id]).filter(Boolean)
    : [];
  const allEntities = Object.values((state && state.entities) || {}).slice(0, 50);
  const summaryLines = allEntities.map((e) => {
    const cat = (state && Array.isArray(state.categories) ? state.categories : []).find((c) => c.id === e.catId);
    const catLabel = cat ? cat.name : '其他';
    const sum = String((e.canon && e.canon.summary) || '').replace(/\s+/g, ' ').slice(0, 120);
    return `- ${e.id} [${catLabel}] ${e.name}${sum ? `：${sum}` : ''}`;
  });
  const scopeText = scoped.length
    ? `重点参考以下条目全文：\n${scoped.map((e) => `### ${e.id} ${e.name}\n核心: ${e.canon.summary}\n状态: ${e.state.statusText || '无'}`).join('\n\n')}`
    : (summaryLines.length ? `已有实体目录（含基础设定摘要）：\n${summaryLines.join('\n')}` : buildCompactCatalog(state, 50));

  return [
    {
      role: 'system',
      content: [
        '你是「世界基底 · AI 设定工坊」助理。请按作者指令直接生成结构化设定变更提案（ops），为新实体同时填写精炼的 aliases、tags、l0（15-25字名片）与 l1（50-90字摘要）。',
        [
          '工坊重要纪律：',
          '1) 给已有角色/势力/器物**增加**能力、技能、性格、经历、设定细节时，必须使用 entity_patch_canon 且**只填写 canonAppend**（严禁同时填 canonSummary，严禁覆盖或清空原有基础设定）；只有作者明确要求“重写/替换全部设定”时才填 canonSummary。',
          '2) 角色的个人能力、天赋、功法、特技属于该角色自身设定（追加到该角色 canonAppend），**不要**单独新建「世界规则」条目；只有作用于整个世界的普遍法则才归入「世界规则」。',
          '3) relation_upsert 的 from 和 to 必须是真实存在的实体名称或 ID（如角色、势力组织、器物、地理环境）或本批新建的实体，严禁把能力名/概念名当作关系端点。',
          '4) 对已有实体做修改时，target 尽量填实体名称（不要编造不存在的 ID）。',
          '5) 每个 op 的 reason 字段用简洁中文一句话说明这次修改做了什么，方便作者直接审阅。',
          '6) 角色的永久能力、天赋、性格、背景等设定必须写入 entity_patch_canon 的 canonAppend，不要写入 entity_patch_state，也不要自造英文 fields 键名（如 specialAbility）；entity_patch_state 仅用于位置、临时状态、情绪、伤势和随身物品。',
          '7) 「世界规则」和「历史」条目禁止作为 relation_upsert 的端点（from/to），关系连线只用于角色、势力组织、器物和地理环境。',
        ].join('\n'),
        CATEGORY_DISCIPLINE,
        buildPatchContractSpec(state),
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: [
        scopeText,
        `[作者工坊指令]\n${String(instruction || '').trim()}`,
        '请输出包含 ops 的 JSON 对象。',
      ].join('\n\n'),
    },
  ];
}

export function buildInitWorldMessages(rawSourceText, genrePreset = 'general') {
  const preset = getGenrePreset(genrePreset);
  const fields = preset.stateFields.map((f) => `${f.key}(${f.label})`).join('、');
  return [
    {
      role: 'system',
      content: [
        `你是「世界基底」开局构筑助理。请将用户提供的角色卡/世界观大纲拆解为结构化初始设定（题材模板：${preset.name}，推荐状态字段：${fields}）。`,
        '要求：1) 实体做到核心设定与实时状态分离；2) 除核心「世界规则」外都填写精准 aliases 与 tags；3) 为每个实体生成 l0 与 l1；4) 同时提取初始关系网（relation_upsert）与伏笔（thread_upsert）；5) 设定开局 scene。',
        CATEGORY_DISCIPLINE,
        buildPatchContractSpec(null),
      ].join('\n\n'),
    },
    {
      role: 'user',
      content: `[原始设定文本]\n${String(rawSourceText || '').slice(0, 14000)}\n\n请拆解并仅返回合法 JSON 对象。`,
    },
  ];
}

export function formatEntityPreviewForWorkshop(state, ent) {
  return `${ent.id} | ${formatEntityL0(state, ent)}`;
}
